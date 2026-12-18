import asyncio
import logging
from collections.abc import Callable
from dataclasses import dataclass, field
from secrets import choice, randbelow, token_urlsafe
from uuid import uuid4

from .bots import bot_profile, choose_bot_action, try_career, try_party_skill
from .career import CareerTable
from .catalog import EVENTS, ROLES, GameError, now_ms, profile, text
from .party import PartyTable
from .table import PokerTable

EMOTES = ("👏", "😮", "😎", "❤️", "🤔", "☕")
ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
logger = logging.getLogger(__name__)


@dataclass
class Session:
    profile: dict
    id: str = field(default_factory=lambda: str(uuid4()))
    token: str = field(default_factory=lambda: token_urlsafe(24))
    code: str | None = None
    last_seen: int = field(default_factory=now_ms)
    deliver: Callable | None = None

    def send(self, message):
        if self.deliver:
            self.deliver(message)


@dataclass
class Room:
    code: str
    table: PokerTable
    host: str
    practice: bool
    action_ms: int
    messages: list[dict] = field(default_factory=list)
    last_activity: int = field(default_factory=now_ms)
    timer: asyncio.TimerHandle | None = None
    timer_key: str | None = None
    deadline: int | None = None
    next_at: int | None = None

    @property
    def humans(self):
        return [p for p in self.table.players if not p.is_bot and p.connected and not p.departed]

    @property
    def invite_error(self):
        if isinstance(self.table, CareerTable) and (self.table.hand_no or self.table.question):
            return "职业局已锁定座位，请下一场再加入。"
        if len(self.table.players) >= 10:
            return "这张牌桌已经坐满 10 人了。"
        return None

    def cancel_timer(self):
        if self.timer:
            self.timer.cancel()
        self.timer = self.timer_key = self.deadline = self.next_at = None

    def add_bots(self, count):
        if count < 1 or len(self.table.players) + count > 10:
            raise GameError("最多可以坐 10 人。")
        for i in range(count):
            self.table.add_player(f"bot-{uuid4()}", **bot_profile(self.table.players, i), is_bot=True)

    def start_next(self):
        table = self.table
        if table.question or table.complete or table.active:
            raise GameError("本手尚未结束或本场已结算。")
        for p in table.players:
            if p.is_bot and not p.chips:
                table.rebuy(p.id)
        table.start_hand()

    def send_state(self, session):
        if session.deliver:
            session.send({
                "type": "state", "playerId": session.id,
                "room": {"code": self.code, "hostId": self.host, "practice": self.practice,
                         "messages": self.messages, "actionMs": self.action_ms, "inviteError": self.invite_error},
                "table": self.table.view_for(session.id), "actionDeadline": self.deadline,
                "nextHandAt": self.next_at, "serverTime": now_ms(),
            })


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
            player.connected = True
        session.send({"type": "welcome", "token": session.token, "playerId": session.id,
                      "partyEnabled": True, "careerEnabled": True, "profile": session.profile,
                      "roomCode": session.code})
        if room:
            self.broadcast(room)
        return session

    def disconnect(self, session):
        session.deliver = None
        session.last_seen = now_ms()
        room = self.rooms.get(session.code)
        if room and (p := room.table.player(session.id)):
            p.connected = False
            self.broadcast(room)

    def expire(self):
        now = now_ms()
        for code, room in list(self.rooms.items()):
            if not room.humans and now - room.last_activity > self.room_expiry_ms:
                room.cancel_timer()
                del self.rooms[code]
        for token, session in list(self.sessions.items()):
            if not session.deliver and now - session.last_seen > 86_400_000:
                del self.sessions[token]

    def close(self):
        for room in self.rooms.values():
            room.cancel_timer()

    def broadcast(self, room):
        room.last_activity = now_ms()
        humans = room.humans
        if humans and not any(p.id == room.host for p in humans):
            room.host = humans[0].id
        self.schedule(room)
        for session in self.sessions.values():
            if session.code == room.code:
                room.send_state(session)

    def schedule(self, room):
        table = room.table
        if isinstance(table, CareerTable):
            table.answer_bots()
        if table.complete:
            room.cancel_timer()
            return
        if table.question:
            key = f"choice:{table.question.key}"
            delay = table.question.seconds * 1000
        elif table.active and table.to_act:
            key = table.turn_id
            delay = room.action_ms
            if table.player(table.to_act).is_bot:
                delay = self.bot_delay_ms + randbelow(max(1, self.bot_delay_ms // 2))
        elif (table.phase == "showdown" and room.humans
              and sum(p.eligible or (p.is_bot and not p.departed) for p in table.players) >= 2):
            key = "next"
            delay = self.auto_next_ms
        else:
            room.cancel_timer()
            return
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
        table = room.table
        try:
            if key == "next":
                room.start_next()
            elif table.question:
                table.resolve_question()
            elif table.turn_id == key:
                player = table.player(table.to_act)
                if player.is_bot:
                    if isinstance(table, CareerTable):
                        try_career(table, player)
                    elif isinstance(table, PartyTable):
                        try_party_skill(table, player)
                    if table.turn_id == key:
                        table.act(player.id, *choose_bot_action(table))
                else:
                    table.record(f"{player.name} 行动超时", "timeout")
                    table.act(player.id, "check" if table.legal_actions(player.id)["canCheck"] else "fold")
            self.broadcast(room)
        except Exception:
            logger.exception("Turn processing failed in room %s", room.code)
            room.cancel_timer()
            for session in self.sessions.values():
                if session.code == room.code:
                    session.send({"type": "error", "message": "牌局处理遇到问题，请重新创建房间。"})

    def leave(self, session):
        room = self.rooms.get(session.code)
        session.code = None
        if room:
            room.table.leave(session.id)
            self.broadcast(room)

    def create(self, session, message):
        if len(self.rooms) >= 100:
            raise GameError("当前房间较多，请稍后再试。")
        if session.code:
            self.leave(session)
        while True:
            code = "".join(choice(ALPHABET) for _ in range(6))
            if code not in self.rooms:
                break
        practice = bool(message.get("practice"))
        mode = message.get("mode")
        if mode == "career":
            preview = message.get("preview")
            if not practice or not isinstance(preview, str) or (preview != "power" and preview not in EVENTS):
                preview = None
            table = CareerTable(preview)
        elif mode == "party":
            table = PartyTable()
        else:
            table = PokerTable()
        room = Room(code, table, session.id, practice, self.action_ms * (2 if mode in ("career", "party") else 1))
        table.add_player(session.id, **session.profile, role=message.get("role"))
        self.rooms[code] = room
        session.code = code
        if practice:
            room.add_bots(4)
            table.start_hand()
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
        session.code = room.code
        self.broadcast(room)

    def handle(self, session, message):
        session.last_seen = now_ms()
        kind = message["type"]
        room = self.rooms.get(session.code)
        p = room.table.player(session.id) if room else None
        if kind == "profile":
            session.profile = profile(message)
            if p:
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
        if not p or p.departed:
            raise GameError("你已经不在这个房间里了。")
        table = room.table
        if kind in ("start", "addBots") and room.host != session.id:
            raise GameError("只有房主可以执行这个操作。")
        if kind == "start":
            room.start_next()
        elif kind == "addBots":
            room.add_bots(10 - len(table.players) if message.get("count") == "fill" else 1)
        elif kind == "career":
            role = message.get("role")
            if (not isinstance(table, CareerTable) or table.hand_no or table.question
                    or not isinstance(role, str) or role not in ROLES):
                raise GameError("当前不能更换职业。")
            p.role = role
        elif kind == "choice":
            if not isinstance(table, CareerTable):
                raise GameError("不是职业局。")
            table.answer(p.id, message.get("key"), message.get("index"))
        elif kind == "skill":
            if not isinstance(table, (PartyTable, CareerTable)):
                raise GameError("普通桌不能使用技能。")
            if message.get("turnId") != table.turn_id:
                raise GameError("牌局已更新，请重新选择技能。")
            table.use_skill(p.id, message)
        elif kind == "action":
            if message.get("turnId") != table.turn_id:
                raise GameError("牌局已更新，请按当前提示操作。")
            table.act(p.id, message.get("action"), message.get("amount"))
        elif kind == "rebuy":
            table.rebuy(p.id)
        elif kind == "emote":
            if message.get("emoji") not in EMOTES:
                raise GameError("暂不支持这个表情。")
            if now_ms() - p.last_emote < 1500:
                raise GameError("让表情飞一会儿。")
            p.last_emote = now_ms()
            p.reaction = {"emoji": message["emoji"], "until": p.last_emote + 4000}
        elif kind == "chat":
            if now_ms() - p.last_chat < 700:
                raise GameError("慢一点说，大家都看得到。")
            content = text(message.get("text"), 100)
            if not content:
                return
            p.last_chat = now_ms()
            room.messages = room.messages[-29:] + [{
                "id": str(uuid4()), "playerId": p.id, "name": p.name, "text": content, "at": p.last_chat,
            }]
        else:
            raise GameError("无法识别这个请求。")
        self.broadcast(room)
