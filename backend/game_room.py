"""One room: its connected seats, mode restrictions, player commands and per-seat snapshots."""

import asyncio
from collections.abc import Callable
from dataclasses import dataclass, field
from secrets import token_urlsafe
from uuid import uuid4

from .bots import bot_profile
from .career import CareerTable
from .catalog import GameError, career_role, now_ms, text
from .coach import CoachTable
from .seats import CAPACITY
from .table import PokerTable

EMOTES = ("👏", "😮", "😎", "❤️", "🤔", "☕")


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
    bot_level: str | None = None
    clients: dict[str, Session] = field(default_factory=dict)
    messages: list[dict] = field(default_factory=list)
    last_activity: int = field(default_factory=now_ms)
    timer: asyncio.TimerHandle | None = None
    timer_key: str | None = None
    deadline: int | None = None
    next_at: int | None = None

    def attach(self, session):
        """The table retains disconnected seats; only live connections receive snapshots."""
        session.code = self.code
        self.clients[session.id] = session
        self.table.player(session.id).connected = True

    def detach(self, session):
        self.clients.pop(session.id, None)
        if player := self.table.player(session.id):
            player.connected = False

    @property
    def invite_error(self):
        if isinstance(self.table, CoachTable):
            return "教学桌仅供单人练习，不能邀请或加入。"
        if isinstance(self.table, CareerTable) and (self.table.hand_no or self.table.question):
            return "职业局已锁定座位，请下一场再加入。"
        if len(self.table.players) >= CAPACITY:
            return "这张牌桌已经坐满 10 人了。"
        return None

    def cancel_timer(self):
        if self.timer:
            self.timer.cancel()
        self.timer = self.timer_key = self.deadline = self.next_at = None

    def add_bots(self, count):
        if count < 1 or len(self.table.players) + count > CAPACITY:
            raise GameError("最多可以坐 10 人。")
        for i in range(count):
            profile = {} if isinstance(self.table, CareerTable) else bot_profile(self.table.players, i)
            self.table.add_player(f"bot-{uuid4()}", **profile, is_bot=True)

    def start_next(self):
        table = self.table
        if table.question or table.complete or table.active:
            raise GameError("本手尚未结束或本场已结算。")
        for p in table.players:
            if p.is_bot and not p.chips and not isinstance(table, CoachTable):
                table.rebuy(p.id)
        table.start_hand()

    def send_state(self, session):
        if session.deliver:
            session.send({
                "type": "state", "playerId": session.id,
                "room": {"code": self.code, "hostId": self.host, "practice": self.practice, "botLevel": self.bot_level,
                         "messages": self.messages, "actionMs": self.action_ms, "inviteError": self.invite_error},
                "table": self.table.view_for(session.id), "actionDeadline": self.deadline,
                "nextHandAt": self.next_at, "serverTime": now_ms(),
            })

    def apply_command(self, pid, message) -> bool:
        """Apply one seated player's command. Return whether the room needs a new snapshot."""
        kind = message["type"]
        p = self.table.player(pid)
        if not p or p.departed:
            raise GameError("你已经不在这个房间里了。")
        table = self.table
        if kind in ("start", "addBots") and self.host != pid:
            raise GameError("只有房主可以执行这个操作。")
        if isinstance(table, CoachTable) and kind in ("addBots", "rebuy"):
            raise GameError("教学桌固定为六人，每手自动重置筹码。")
        if kind == "start":
            self.start_next()
        elif kind == "addBots":
            self.add_bots(CAPACITY - len(table.players) if message.get("count") == "fill" else 1)
        elif kind == "career":
            role = career_role(message.get("role"))
            if not isinstance(table, CareerTable) or table.hand_no or table.question or not role:
                raise GameError("当前不能更换职业。")
            p.role = role
        elif kind == "choice":
            if not isinstance(table, CareerTable):
                raise GameError("不是职业局。")
            table.answer(p.id, message.get("key"), message.get("index"))
        elif kind == "skill":
            if not isinstance(table, CareerTable):
                raise GameError("普通桌和教学桌不能使用技能。")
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
                return False
            p.last_chat = now_ms()
            self.messages = self.messages[-29:] + [{
                "id": str(uuid4()), "playerId": p.id, "name": p.name, "text": content, "at": p.last_chat,
            }]
        else:
            raise GameError("无法识别这个请求。")
        return True
