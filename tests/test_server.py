import asyncio
import unittest
from unittest.mock import patch

from aiohttp import WSMsgType
from aiohttp.test_utils import TestClient, TestServer

from backend.server import create_app, lan_addresses


async def receive(ws, kind="state", predicate=lambda m: True):
    async with asyncio.timeout(5):
        while True:
            data = await ws.receive_json()
            if data["type"] == kind and predicate(data):
                return data
            if data["type"] == "error":
                raise AssertionError(data["message"])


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
