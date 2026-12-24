import asyncio
import unittest
from unittest.mock import patch

from aiohttp import WSMsgType
from aiohttp.test_utils import TestClient, TestServer

from backend.rooms import Rooms
from backend.server import create_app, lan_addresses


async def receive(ws, kind="state", predicate=lambda m: True):
    async with asyncio.timeout(5):
        while True:
            data = await ws.receive_json()
            if data["type"] == kind and predicate(data):
                return data
            if data["type"] == "error":
                raise AssertionError(data["message"])


class RoomLifecycleTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.game = Rooms()
        self.addCleanup(self.game.close)

    def test_last_explicit_leave_releases_room_but_disconnect_keeps_the_seat(self):
        game = self.game
        host = game.connect({"name": "Host"}, lambda data: None)
        other = game.connect({"name": "Guest"}, lambda data: None)
        game.create(host, {})
        code = host.code
        game.join(other, code)
        game.disconnect(other)
        game.leave(host)
        self.assertIn(code, game.rooms)
        game.connect({"token": other.token}, lambda data: None)
        self.assertEqual(other.code, code)
        game.leave(other)
        self.assertNotIn(code, game.rooms)

    def test_expired_offline_seat_is_released_in_an_occupied_room(self):
        game = self.game
        updates = []
        host = game.connect({"name": "Host"}, updates.append)
        other = game.connect({"name": "Guest"}, lambda data: None)
        game.create(host, {})
        game.join(other, host.code)
        game.disconnect(other)
        game.expire()
        self.assertEqual(len(updates[-1]["table"]["players"]), 2)
        other.last_seen -= 86_400_001
        game.expire()
        self.assertEqual([p["id"] for p in updates[-1]["table"]["players"]], [host.id])
        self.assertNotIn(other.token, game.sessions)

    async def test_leaving_practice_cancels_the_timer_and_releases_the_room(self):
        game = self.game
        host = game.connect({}, lambda data: None)
        for config in ({"mode": "classic"}, {"mode": "career", "preview": "feast"}):
            game.create(host, {"practice": True, **config})
            room = game.rooms[host.code]
            timer = room.timer
            game.leave(host)
            self.assertNotIn(room.code, game.rooms)
            self.assertTrue(timer.cancelled())


class ServerTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.client = TestClient(TestServer(create_app(bot_delay_ms=10_000, auto_next_ms=120_000)))
        await self.client.start_server()
        self.addAsyncCleanup(self.client.close)

    async def connect(self, name, token=None):
        ws = await self.client.ws_connect("/")
        await ws.send_json({"type": "hello", "name": name, "token": token})
        return ws, await receive(ws, "welcome")

    async def test_http_boundary(self):
        for path in ("/", "/app.mjs", "/shared/catalog.json", "/health"):
            self.assertEqual((await self.client.get(path)).status, 200)
        for path in ("/backend/server.py", "/requirements.txt", "/server.mjs"):
            self.assertEqual((await self.client.get(path)).status, 404)
        self.assertIn("Pixel Poker Club", await (await self.client.get("/")).text())

    @patch("backend.server.socket.getaddrinfo")
    def test_only_lan_listeners_advertise_private_addresses(self, resolve):
        resolve.return_value = [(0, 0, 0, "", (ip, 0)) for ip in (
            "127.0.0.1", "0.0.0.0", "169.254.1.2", "192.168.1.9", "192.168.1.9", "10.0.0.4", "203.0.113.1",
        )]
        self.assertEqual(lan_addresses("127.0.0.1"), [])
        resolve.assert_not_called()
        self.assertEqual(lan_addresses("0.0.0.0"), ["10.0.0.4", "192.168.1.9"])

    async def test_lan_hosts_are_only_shared_with_the_local_browser(self):
        async with TestClient(TestServer(create_app(lan_hosts=["192.168.1.9"]))) as client:
            for host in ("localhost", "poker.example"):
                ws = await client.ws_connect("/", headers={"Host": host}, origin=f"http://{host}")
                await ws.send_json({"type": "hello"})
                response = await receive(ws, "welcome")
                self.assertEqual(response.get("lanHosts", []), ["192.168.1.9"] if host == "localhost" else [])
                await ws.close()

    async def test_career_invitations_close_only_after_seats_lock(self):
        host, _ = await self.connect("Host")
        await host.send_json({"type": "create", "mode": "career"})
        lobby = await receive(host)
        self.assertIsNone(lobby["room"]["inviteError"])
        await host.send_json({"type": "addBots"})
        await receive(host)
        await host.send_json({"type": "start"})
        started = await receive(host)
        self.assertIn("锁定", started["room"]["inviteError"])
        guest, _ = await self.connect("Guest")
        await guest.send_json({"type": "join", "code": lobby["room"]["code"]})
        self.assertEqual((await receive(guest, "error"))["message"], started["room"]["inviteError"])

    async def test_coaching_is_private_untimed_and_manually_advanced(self):
        host, identity = await self.connect("Student")
        guest, _ = await self.connect("Other")
        await host.send_json({"type": "create", "mode": "gto"})
        first = await receive(host)
        self.assertIsNone(first["room"]["botLevel"])
        self.assertEqual(len(first["table"]["players"]), 6)
        self.assertEqual(sum(p["isBot"] for p in first["table"]["players"]), 5)
        self.assertEqual(first["table"]["coach"]["position"], "UTG")
        self.assertEqual(first["table"]["toAct"], identity["playerId"])
        self.assertIsNone(first["actionDeadline"])
        self.assertTrue(first["room"]["practice"])
        await guest.send_json({"type": "join", "code": first["room"]["code"]})
        self.assertIn("教学桌", (await receive(guest, "error"))["message"])
        for message in [{"type": "addBots"}, {"type": "rebuy"}, {"type": "skill"},
                        {"type": "create", "mode": "party"}, {"type": "create", "mode": "gto", "lesson": "river"},
                        {"type": "create", "mode": "gto", "position": "invalid"}]:
            await host.send_json(message)
            await receive(host, "error")
        await host.send_json({"type": "action", "turnId": first["table"]["turnId"], "action": "fold"})
        done = await receive(host, predicate=lambda m: m["table"]["phase"] == "showdown")
        self.assertIsNone(done["nextHandAt"])
        self.assertEqual(done["table"]["coach"]["reviews"][0]["decisions"][0]["opponents"], 5)
        await host.close()
        host, _ = await self.connect("Student", identity["token"])
        restored = await receive(host)
        self.assertEqual(restored["table"]["coach"]["reviews"], done["table"]["coach"]["reviews"])
        await host.send_json({"type": "start"})
        second = await receive(host, predicate=lambda m: m["table"]["toAct"] == identity["playerId"])
        self.assertEqual(second["table"]["handNo"], 2)
        self.assertEqual(second["table"]["coach"]["position"], "BB")
        self.assertEqual(len(second["table"]["players"]), 6)
        self.assertIsNone(second["actionDeadline"])

    async def test_classic_bot_level_belongs_to_room(self):
        host, _ = await self.connect("Host")
        guest, _ = await self.connect("Guest")
        await host.send_json({"type": "create", "botLevel": "hard"})
        initial = await receive(host)
        for value in ("expert", [], None):
            await host.send_json({"type": "create", "botLevel": value})
            self.assertIn("难度", (await receive(host, "error"))["message"])
        await guest.send_json({"type": "join", "code": initial["room"]["code"], "botLevel": "easy"})
        self.assertEqual((await receive(guest))["room"]["botLevel"], "hard")
        await host.send_json({"type": "addBots", "botLevel": "easy"})
        added = await receive(guest)
        self.assertEqual(added["room"]["botLevel"], "hard")
        self.assertTrue(added["table"]["players"][-1]["isBot"])

    async def test_capacity_authority_and_reconnect(self):
        host, _ = await self.connect("Host")
        friend, identity = await self.connect("Friend")
        extra, _ = await self.connect("Extra")
        await host.send_json({"type": "create"})
        code = (await receive(host))["room"]["code"]
        self.assertRegex(code, "^[A-Z0-9]{6}$")
        await friend.send_json({"type": "join", "code": code})
        await receive(friend)
        await friend.send_json({"type": "start"})
        self.assertIn("房主", (await receive(friend, "error"))["message"])
        await host.send_json({"type": "addBots", "count": "fill"})
        full = await receive(host, predicate=lambda m: len(m["table"]["players"]) == 10)
        self.assertEqual(sum(p["isBot"] for p in full["table"]["players"]), 8)
        self.assertIn("10 人", full["room"]["inviteError"])
        await extra.send_json({"type": "join", "code": code})
        self.assertIn("10 人", (await receive(extra, "error"))["message"])
        await host.send_json({"type": "start"})
        playing = await receive(host, predicate=lambda m: m["table"]["phase"] == "preflop")
        self.assertNotIn("party", playing["table"])
        self.assertNotIn("deck", playing["table"])
        await host.send_json({"type": "skill", "skill": "wild", "turnId": playing["table"]["turnId"]})
        self.assertIn("普通桌", (await receive(host, "error"))["message"])
        await friend.send_json({"type": "action", "action": "call", "turnId": "stale"})
        self.assertIn("已更新", (await receive(friend, "error"))["message"])
        await friend.close()
        await receive(host, predicate=lambda m: not m["table"]["players"][1]["connected"])
        resumed, welcome = await self.connect("Ignored", identity["token"])
        self.assertEqual(welcome["playerId"], identity["playerId"])
        self.assertEqual(welcome["profile"]["name"], "Friend")
        restored = await receive(resumed)
        self.assertEqual(restored["room"]["code"], code)
        self.assertTrue(restored["table"]["players"][1]["connected"])
        await resumed.send_json({"type": "chat", "text": "新消息"})
        chat = await receive(host, predicate=lambda m: bool(m["room"]["messages"]))
        self.assertEqual(chat["room"]["messages"][0]["text"], "新消息")
        self.assertEqual(chat["actionDeadline"], playing["actionDeadline"])
        await extra.send_json({"type": "create", "practice": True})
        practice = await receive(extra)
        self.assertEqual(practice["room"]["botLevel"], "medium")
        self.assertEqual(len(practice["table"]["players"]), 5)
        self.assertNotEqual(practice["room"]["code"], code)

    async def test_ten_humans_only_see_their_cards(self):
        host, identity = await self.connect("Human 0")
        clients = {identity["playerId"]: host}
        await host.send_json({"type": "create"})
        code = (await receive(host))["room"]["code"]
        for i in range(1, 10):
            ws, identity = await self.connect(f"Human {i}")
            clients[identity["playerId"]] = ws
            await ws.send_json({"type": "join", "code": code})
            await receive(ws)
        await host.send_json({"type": "start"})
        cards = []
        for pid, ws in clients.items():
            state = await receive(ws, predicate=lambda m: m["table"]["handNo"] == 1)
            self.assertEqual(len(state["table"]["players"]), 10)
            for p in state["table"]["players"]:
                self.assertFalse(p["isBot"])
                if p["id"] == pid:
                    cards.extend(p["cards"])
                else:
                    self.assertEqual(p["cards"], [None, None])
        self.assertTrue(all(isinstance(c, int) for c in cards))
        self.assertEqual(len(set(cards)), 20)
        for _ in range(9):
            turn = state["table"]["turnId"]
            actor = clients[state["table"]["toAct"]]
            await actor.send_json({"type": "action", "action": "fold", "turnId": turn})
            state = await receive(host, predicate=lambda m: m["table"]["turnId"] != turn)
        self.assertEqual(state["table"]["phase"], "showdown")
        self.assertEqual(len(state["table"]["result"]["winners"]), 1)
        self.assertEqual(sum(p["chips"] for p in state["table"]["players"]), 10_000)

    async def test_new_connection_replaces_old_tab(self):
        first, identity = await self.connect("Player")
        second, _ = await self.connect("Player", identity["token"])
        message = await first.receive(timeout=2)
        self.assertEqual((message.type, message.data), (WSMsgType.CLOSE, 4001))
        await second.send_json({"type": "create"})
        self.assertEqual((await receive(second))["playerId"], identity["playerId"])

    async def test_host_handoff_and_broadcasts_follow_the_current_room(self):
        host, original = await self.connect("Host")
        guest, other = await self.connect("Guest")
        await host.send_json({"type": "create"})
        code = (await receive(host))["room"]["code"]
        await guest.send_json({"type": "join", "code": code})
        await receive(guest)
        await host.close()
        promoted = await receive(guest)
        self.assertEqual(promoted["room"]["hostId"], other["playerId"])

        host, _ = await self.connect("Host", original["token"])
        self.assertEqual((await receive(host))["room"]["hostId"], other["playerId"])
        await receive(guest)
        await guest.send_json({"type": "create"})
        new_code = (await receive(guest))["room"]["code"]
        self.assertNotEqual(new_code, code)
        self.assertEqual((await receive(host))["room"]["hostId"], original["playerId"])

        # Each send is a barrier: a stale subscription would surface before the second reply.
        await host.send_json({"type": "chat", "text": "first room"})
        await receive(host)
        await guest.send_json({"type": "chat", "text": "second room"})
        messages = (await receive(guest))["room"]["messages"]
        self.assertEqual([m["text"] for m in messages], ["second room"])
