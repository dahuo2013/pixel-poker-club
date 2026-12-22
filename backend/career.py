"""Career match lifecycle. Events and skills pause the same poker engine via Question."""

from collections.abc import Callable
from dataclasses import dataclass, field
from secrets import choice, randbelow

from . import career_events
from .career_skills import activate, career_options
from .catalog import CATALOG, EVENTS, ROLES, GameError, face, faces, now_ms
from .poker import evaluate_hand
from .table import Player, PokerTable


@dataclass(eq=False)
class CareerPlayer(Player):
    role: str = "mirror"
    energy: int = 2
    buy_in: int = 0
    cooldown: int = 0
    path: int | None = None
    discount: bool = False
    double_vote: bool = False
    ultimate: bool = False
    leaving: bool = False
    notes: list[str] = field(default_factory=list)
    exposed: set[int] = field(default_factory=set)
    extras: list[int] = field(default_factory=list)
    display: str | None = None
    effect: dict | None = None
    cast: bool = False
    locked: bool = False
    fake: bool = False
    waiting_mirror: tuple | None = None
    guess: tuple | None = None
    small_cards: list[int] | None = None

    def prepare(self):
        self.notes = []
        self.exposed = set()
        self.extras = []
        self.display = self.effect = self.waiting_mirror = self.guess = self.small_cards = None
        self.cast = self.locked = self.fake = False


@dataclass
class Question:
    """A single pending choice. Only the addressed seats receive their menus and previews."""

    key: int
    title: str
    description: str
    menus: dict[str, list[str]]
    resolve: Callable
    seconds: int
    cards: list[int]
    preview_cards: list[int] | None
    answers: dict[str, int] = field(default_factory=dict)

    def view_for(self, pid):
        data = {"key": self.key, "title": self.title, "seconds": self.seconds, "cards": self.cards,
                "description": "其他玩家正在选择，牌局计时暂停。"}
        if pid in self.menus:
            data["description"] = self.description
            data["choices"] = None if pid in self.answers else self.menus[pid]
            if self.preview_cards:
                data["previewCards"] = self.preview_cards
        return data


def share_chips(players, total):
    amount, remainder = divmod(total, len(players))
    for i, p in enumerate(players):
        p.chips += amount + (i < remainder)


class CareerTable(PokerTable):
    player_class = CareerPlayer
    options = career_options

    def __init__(self, preview=None, **kwargs):
        super().__init__(**kwargs)
        self.preview = preview
        self.heat = self.sequence = self.bank = 0
        self.history = []
        self.notices = []
        self.event = self.hidden_river = self.aggressor = None
        self.directors = {}
        self.arena = self.feast = self.after_check = None
        self.fork = self.flash = self.predicted = self.runout = self.river_raise = False
        self.opened = False

    def add_player(self, *args, role=None, **kwargs):
        if self.hand_no or self.question:
            raise GameError("本场职业已锁定，请等下一场。")
        p = super().add_player(*args, **kwargs)
        if isinstance(role, str) and role in ROLES:
            p.role = role
        elif p.is_bot:
            taken = {q.role for q in self.players if q is not p}
            p.role = choice([key for key in ROLES if key not in taken] or list(ROLES))
        p.energy = 4 if self.preview else 2
        p.buy_in = p.chips
        return p

    def rebuy(self, pid):
        super().rebuy(pid)
        self.player(pid).buy_in += self.starting_stack

    def announce(self, text):
        self.record(text, "skill")
        self.notices.append(text)

    def ask(self, title, description, players, choices, resolve, *, cards=None, seconds=6, preview_cards=None):
        menus = {p.id: choices(p) if callable(choices) else choices for p in players}
        if not menus:
            resolve({})
            return
        self.sequence += 1
        self.question = Question(self.sequence, title, description, menus, resolve, seconds, cards or [], preview_cards)

    def answer(self, pid, key, index):
        q = self.question
        if (not q or type(key) is not int or q.key != key or type(index) is not int
                or not 0 <= index < len(q.menus.get(pid, [])) or pid in q.answers):
            raise GameError("选择已结束或不属于你。")
        q.answers[pid] = index
        if len(q.answers) == len(q.menus):
            self.resolve_question()

    def resolve_question(self):
        # Clear first: the continuation can open another question before betting resumes.
        q = self.question
        self.question = None
        for pid in q.menus:
            q.answers.setdefault(pid, 0)
        q.resolve(q.answers)
        if not self.question and self.runout:
            self.runout = False
            self.progress(self.dealer_seat)
        for p in self.players.copy():
            if p.leaving and not self.question:
                p.leaving = False
                super().leave(p.id)

    def answer_bots(self):
        while self.question:
            q = self.question
            for p in self.players:
                if p.is_bot and p.id in q.menus and p.id not in q.answers:
                    q.answers[p.id] = randbelow(len(q.menus[p.id]))
            if len(q.answers) != len(q.menus):
                return
            self.resolve_question()

    def leave(self, pid):
        if not self.question:
            super().leave(pid)
        elif p := self.player(pid):
            p.connected = False
            p.leaving = True

    def start_hand(self, deck=None):
        if self.question or self.active or self.complete:
            raise GameError("现在不能再发牌。")
        seated = [p for p in self.players if p.eligible]
        if len(seated) < 2:
            raise GameError("至少需要两位有筹码的玩家。")
        if not self.hand_no:
            self.bank = len(seated) * 3 * self.big_blind
        if self.hand_no == 4:
            def evolve(answers):
                for p in seated:
                    p.path = answers[p.id]
                    p.discount = p.path == 1 if p.role == "mirror" else (
                        p.role not in CATALOG["EVOLUTIONS"] and p.path == 0)
                self.plan(seated, deck)

            self.ask("第二幕 · 职业进化", "选择本场余下八手的打法。", seated,
                     lambda p: CATALOG["EVOLUTIONS"].get(p.role, CATALOG["PATHS"]), evolve, seconds=15)
        elif self.hand_no == 8:
            boons = {p.id: [i for i, valid in enumerate((p.energy < 4, p.cooldown > self.hand_no, True))
                            if valid] for p in seated}

            def boost(answers):
                for p in seated:
                    match boons[p.id][answers[p.id]]:
                        case 0:
                            p.energy += 1
                        case 1:
                            p.cooldown = 0
                        case 2:
                            p.double_vote = True
                self.plan(seated, deck)

            self.ask("第三幕 · 最后点单", "选一项立即生效的加成。", seated,
                     lambda p: [CATALOG["BOONS"][i] for i in boons[p.id]], boost, seconds=12)
        else:
            self.plan(seated, deck)

    @property
    def turn_id(self):
        return f"{super().turn_id}:{self.sequence}"

    @property
    def visible_board(self):
        return self.board[:4] if self.active and self.hidden_river is not None else self.board

    def legal_actions(self, pid):
        legal = super().legal_actions(pid)
        if legal and self.player(pid).locked:
            legal["canRaise"] = False
        return legal

    def on_raise(self, player):
        if self.phase == "river" and self.current_bet:
            self.river_raise = True
        self.aggressor = player

    def spend(self, p, ultimate, cost):
        name = ROLES[p.role]["ultimate" if ultimate else "basic"]
        p.energy -= cost
        p.cast = True
        if ultimate:
            p.ultimate = True
            if p.path == 1 and p.role not in CATALOG["EVOLUTIONS"]:
                p.energy += 1
        else:
            p.discount = False
            p.cooldown = self.hand_no + 1
        p.effect = {"text": name, "until": now_ms() + 4500}
        self.announce(f"{p.name} · {name}")

    def use_skill(self, pid, data):
        p = self.player(pid)
        ultimate, index = data.get("ultimate"), data.get("index")
        if not p or type(ultimate) is not bool or type(index) is not int:
            raise GameError("无效的技能选择。")
        option = self.options(p, ultimate)
        if not 0 <= index < len(option["choices"]):
            raise GameError(option.get("reason", "当前不能发动。"))
        before = p.energy, p.discount, p.ultimate, p.cooldown

        def refund(reason):
            # Refund the resource and cooldown, but not the right to cast again this hand.
            p.energy, p.discount, p.ultimate, p.cooldown = before
            p.notes.append(f"{reason} · 已退还消耗，本手不可再试")

        self.spend(p, ultimate, option["cost"])
        activate(self, p, ultimate, option["choices"][index][1], refund)

    def view_for(self, pid):
        me = self.player(pid)
        view = super().view_for(pid)
        view["hiddenRiver"] = len(self.visible_board) < len(self.board)
        for item, p in zip(view["players"], self.players):
            item.update(role=p.role if self.hand_no or pid == p.id else None, effect=p.effect, display=p.display)
            for i in p.exposed:
                item["cards"][i] = p.cards[i]
        skills = []
        for ultimate in (False, True):
            option = self.options(me, ultimate)
            skills.append({**option, "choices": [label for label, _ in option["choices"]]})
        ranking = [{"name": p.name, "score": p.chips - p.buy_in} for p in self.players]
        view["career"] = {
            "cast": me.cast, "locked": self.active and me.locked, "ultimateUsed": me.ultimate,
            "recover": int(self.active and me.in_hand and not me.cast and me.energy < 4),
            "energy": me.energy, "path": me.path, "role": me.role, "heat": self.heat, "bank": self.bank,
            "bonus": self.bonus, "event": self.event, "notices": self.notices[-5:], "notes": me.notes.copy(),
            "extras": me.extras.copy(), "second": self.second, "low": self.low, "fork": self.fork, "flash": self.flash,
            "complete": self.complete, "ranking": sorted(ranking, key=lambda row: -row["score"]), "skills": skills,
            "question": self.question.view_for(pid) if self.question else None,
        }
        return view

    def plan(self, seated, deck):
        career_events.select_event(self, seated, lambda event: self.prepare(event, seated, deck))

    def prepare(self, event, seated, deck):
        self.notices = []
        self.event = event
        self.bonus = 0
        self.low = self.fork = self.flash = self.predicted = self.opened = self.runout = False
        self.second = self.arena = self.feast = self.hidden_river = None
        self.directors.clear()
        self.after_check = self.aggressor = None
        for p in self.players:
            p.prepare()
        if event:
            self.heat = 0
            self.history.append(event)
            self.announce(EVENTS[event][0])

        def deal(participants):
            # Players may have disconnected while answering the pre-deal question.
            eligible = [p for p in participants if p.eligible]
            if len(eligible) >= 2:
                self._deal_hand(eligible, deck)

        career_events.before_deal(self, seated, deal)

    def progress(self, after, preferred=None):
        if not self.opened and self.phase == "preflop":
            self.opened = True
            career_events.opening_cards(self, [p for p in self.players if p.live])
        if (self.after_check and not self.pending and not self.current_bet
                and self.after_check.live and not self.after_check.all_in):
            self.pending.add(self.after_check.id)
            self.after_check = None
        super().progress(after, preferred)
        if self.question and sum(p.live and not p.all_in for p in self.players) <= 1:
            self.runout = True
        director = self.directors.get(self.phase)
        if director and self.to_act == director.id and director.last_acted_bet is None:
            rest = [p for p in self.players if p.id in self.pending and p is not director and p.last_acted_bet is None]
            if rest:
                self.to_act = self.next_seat(director.seat, rest).id

    def deal_street(self):
        self.aggressor = self.after_check = None
        self.predicted = False
        for p in self.players:
            p.locked = False
        if self.fork and len(self.board) == 4:
            self.second = self.board.copy()
        super().deal_street()
        players = [p for p in self.players if p.live]
        street = self.phase
        if self.event == "double" or (self.fork and street == "river"):
            if self.second is None:
                self.second = []
            self.deck.pop()
            while len(self.second) < len(self.board):
                self.second.append(self.deck.pop())
        if street == "river" and self.flash:
            self.board.append(self.deck.pop())
        if street == "river" and self.event == "ghost":
            self.hidden_river = self.board[4]
        for p in players:
            if p.guess:
                bb, matches = p.guess
                if matches(self.board[3 if street == "turn" else 4]):
                    self.reward([p], bb * self.big_blind, "追雷命中")
                p.guess = None
        if street == "turn" and self.event == "wheel":
            career_events.choose_turn(self, players)
        else:
            self.choose_cards(players, street)

    def choose_cards(self, players, street):
        choosing = [p for p in players if p.extras or (street == "turn" and p.waiting_mirror)]

        def options(p):
            if p.waiting_mirror:
                return ["公开保留 " + face(c) for c in p.waiting_mirror[1]]
            if len(p.extras) == 2:
                return [faces(p.cards), faces(p.extras)]
            return [faces(p.cards), *(faces([c, p.extras[0]]) for c in p.cards)]

        def keep(answers):
            for p in choosing:
                index = answers[p.id]
                if p.cast and (p.waiting_mirror or p.role in ("dealer", "twin")):
                    p.locked = True
                if p.waiting_mirror:
                    slot, cards = p.waiting_mirror
                    p.cards[slot] = cards[index]
                    p.exposed.add(slot)
                    p.waiting_mirror = None
                    self.announce(f"{p.name} 留下 {face(p.cards[slot])}")
                else:
                    if index:
                        p.cards = p.extras if len(p.extras) == 2 else [p.cards[index - 1], p.extras[0]]
                    p.extras = []
            if street == "flop" and self.event == "auction":
                career_events.auction(self, players)

        self.ask("命运选择", "选择要保留的手牌，其他人的选择保密。", choosing, options, keep, seconds=10)

    def reward(self, players, request, reason):
        if not players or not self.bank:
            return
        total = min(request, self.bank)
        self.bank -= total
        share_chips(players, total)
        self.announce(f"{reason} · {'、'.join(p.name for p in players)} 共 +{total}")

    def settle_skills(self, payouts, fold_winner, pot, pots):
        played = [p for p in self.players if p.in_hand]
        survivors = [p for p in played if p.live]
        main = [p for p in survivors if p.id in pots[0]["winners"]]
        career_events.settle_event(self, played, survivors, main, fold_winner)
        if self.arena:
            group, stake, extra = self.arena
            fighters = [p for p in group if p.live]
            if not fighters:
                share_chips(group, len(group) * stake)
            else:
                if len(fighters) > 1:
                    scores = {p: evaluate_hand(p.cards + self.board).score for p in fighters}
                    fighters = [p for p in fighters if scores[p] == max(scores.values())]
                total = len(group) * stake
                share_chips(fighters, total)
                self.announce(f"擂台胜者 {'、'.join(p.name for p in fighters)} · {total}")
                if extra:
                    self.reward(fighters, 2 * self.big_blind, "擂台赞助")
        for p in played:
            if p is fold_winner and p.fake:
                self.reward([p], self.big_blind, "以假乱真")
            if p.small_cards == p.cards and not fold_winner and payouts.get(p.id):
                both_low = all((card % 13 + 1) % 13 + 1 <= 8 for card in p.cards)
                self.reward([p], (2 if both_low else 1) * self.big_blind, "小牌求生")
            if not fold_winner and p.live and p.display:
                shown = "真牌 " + faces(p.cards) if "镜" in p.display else "展示的是假牌" if p.fake else "展示的是真牌"
                self.announce(f"{p.name} · {shown}")
            if not p.cast:
                p.energy = min(4, p.energy + 1)
        self.heat = min(4, self.heat + 1 + (any(p.all_in for p in played) or len(survivors) >= 3 or self.river_raise))
        self.river_raise = False
        self.complete = self.hand_no >= CATALOG["MATCH_LENGTH"]
