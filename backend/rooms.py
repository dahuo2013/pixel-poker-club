"""In-memory session registry. All room mutations run synchronously on one asyncio loop."""

import asyncio
import logging
from secrets import choice

from . import turns
from .career import CareerTable
from .catalog import CATALOG, EVENTS, GameError, now_ms, profile
from .coach import CoachTable
from .game_room import Room, Session
from .table import PokerTable

ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
logger = logging.getLogger(__name__)


class Rooms:
    def __init__(self, action_ms=20_000, bot_delay_ms=850, auto_next_ms=10_000, room_expiry_ms=1_800_000):
        self.action_ms = action_ms
        self.bot_delay_ms = bot_delay_ms
        self.auto_next_ms = auto_next_ms
        self.room_expiry_ms = room_expiry_ms
        self.sessions: dict[str, Session] = {}
        self.rooms: dict[str, Room] = {}

    def connect(self, message, deliver):
        token = message.get("token")
        session = self.sessions.get(token) if isinstance(token, str) else None
        if not session:
            session = Session(profile(message))
            self.sessions[session.token] = session
        session.deliver = deliver
        session.last_seen = now_ms()
        room = self.rooms.get(session.code)
        player = room.table.player(session.id) if room else None
        if not player or player.departed:
            session.code = None
            room = None
        else:
            room.attach(session)
        session.send({"type": "welcome", "token": session.token, "playerId": session.id,
                      "coachEnabled": True, "careerEnabled": True, "profile": session.profile,
                      "roomCode": session.code})
        if room:
            self.broadcast(room)
        return session

    def disconnect(self, session):
        session.deliver = None
        session.last_seen = now_ms()
        room = self.rooms.get(session.code)
        if room:
            room.detach(session)
            self.broadcast(room)

    def expire(self):
        now = now_ms()
        for room in list(self.rooms.values()):
            if not room.clients and now - room.last_activity > self.room_expiry_ms:
                self._discard(room)
        for token, session in list(self.sessions.items()):
            if not session.deliver and now - session.last_seen > 86_400_000:
                if session.code:
                    self.leave(session)
                del self.sessions[token]

    def _discard(self, room):
        room.cancel_timer()
        del self.rooms[room.code]

    def close(self):
        for room in list(self.rooms.values()):
            self._discard(room)

    def broadcast(self, room):
        """Resolve automatic choices and set the deadline before projecting each seat's view."""
        room.last_activity = now_ms()
        if isinstance(room.table, CareerTable):
            room.table.answer_bots()
        if room.clients and room.host not in room.clients:
            room.host = next(p.id for p in room.table.players if p.id in room.clients)
        self.schedule(room)
        for session in room.clients.values():
            room.send_state(session)

    def schedule(self, room):
        event = turns.next_timer(room, self.bot_delay_ms, self.auto_next_ms)
        if event is None:
            room.cancel_timer()
            return
        key, delay = event
        # Chat, reconnects and skills that do not end a turn must not reset its clock.
        if key == room.timer_key:
            return
        room.cancel_timer()
        room.timer_key = key
        if key == "next":
            room.next_at = now_ms() + delay
        else:
            room.deadline = now_ms() + delay
        room.timer = asyncio.get_running_loop().call_later(delay / 1000, self.timeout, room, key)

    def timeout(self, room, key):
        if room.timer_key != key:
            return
        room.cancel_timer()
        try:
            turns.advance(room, key)
            self.broadcast(room)
        except Exception:
            logger.exception("Turn processing failed in room %s", room.code)
            room.cancel_timer()
            for session in room.clients.values():
                session.send({"type": "error", "message": "牌局处理遇到问题，请重新创建房间。"})

    def leave(self, session):
        room = self.rooms.get(session.code)
        session.code = None
        if not room or not room.table.player(session.id):
            return
        room.detach(session)
        # Offline humans can return; bots, folded leavers and pending career exits cannot.
        if not room.clients and all(p.id == session.id or p.is_bot or p.departed or getattr(p, "leaving", False)
                                    for p in room.table.players):
            self._discard(room)
            return
        room.table.leave(session.id)
        self.broadcast(room)

    def create(self, session, message):
        if len(self.rooms) >= 100:
            raise GameError("当前房间较多，请稍后再试。")
        while True:
            code = "".join(choice(ALPHABET) for _ in range(6))
            if code not in self.rooms:
                break
        practice = bool(message.get("practice"))
        mode = message.get("mode", "classic")
        level = None
        if mode == "career":
            preview = message.get("preview")
            if not practice or not isinstance(preview, str) or (preview != "power" and preview not in EVENTS):
                preview = None
            table = CareerTable(preview)
        elif mode == "gto":
            practice = True
            if message.get("lesson", "full") != "full":
                raise GameError("教学已改为六人桌，请刷新后重新入座。")
            table = CoachTable(session.id, message.get("position", "UTG"))
        elif mode == "classic":
            level = message.get("botLevel", "medium")
            if not isinstance(level, str) or level not in CATALOG["BOT_LEVELS"]:
                raise GameError("请选择简单、中等或困难的机器人难度。")
            table = PokerTable()
        else:
            raise GameError("该模式已下线，请刷新页面后重新选择。")
        room = Room(code, table, session.id, practice, self.action_ms * (2 if mode == "career" else 1), bot_level=level)
        table.add_player(session.id, **session.profile, role=message.get("role"))
        if practice:
            room.add_bots(table.seats - 1 if isinstance(table, CoachTable) else 4)
            table.start_hand()
        # Validate and prepare the destination before giving up the current seat.
        if session.code:
            self.leave(session)
        self.rooms[code] = room
        room.attach(session)
        self.broadcast(room)

    def join(self, session, code):
        room = self.rooms.get(code.strip().upper()) if isinstance(code, str) else None
        if not room:
            raise GameError("没有找到这个房间，请检查房间码。")
        if session.code == room.code:
            room.send_state(session)
            return
        table = room.table
        if room.invite_error:
            raise GameError(room.invite_error)
        existing = table.player(session.id)
        if existing and existing.departed and table.active:
            raise GameError("你刚刚离席，请等这一手结束后再加入。")
        if session.code:
            self.leave(session)
        if existing:
            table.players.remove(existing)
        table.add_player(session.id, **session.profile)
        room.attach(session)
        self.broadcast(room)

    def handle(self, session, message):
        session.last_seen = now_ms()
        kind = message["type"]
        room = self.rooms.get(session.code)
        if kind == "profile":
            session.profile = profile(message)
            if room and (p := room.table.player(session.id)):
                p.name, p.avatar = session.profile["name"], session.profile["avatar"]
                self.broadcast(room)
            session.send({"type": "profile", "profile": session.profile})
            return
        if kind == "create":
            return self.create(session, message)
        if kind == "join":
            return self.join(session, message.get("code"))
        if kind == "leave":
            self.leave(session)
            session.send({"type": "left"})
            return
        if not room:
            raise GameError("请先创建或加入一个房间。")
        if room.apply_command(session.id, message):
            self.broadcast(room)
