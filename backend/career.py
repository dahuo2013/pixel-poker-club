"""Career match lifecycle. Events and skills pause the same poker engine via Question."""

from collections.abc import Callable
from dataclasses import dataclass, field
from secrets import choice, randbelow

from . import career_events
from .career_skills import activate, career_options
from .catalog import CATALOG, EVENTS, ROLES, GameError, career_role, face, faces, now_ms
from .poker import hand_score, low_rank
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
    prize_left: int = 0
    prize_won: int = 0
    notes: list[str] = field(default_factory=list)
    # Visibility follows the physical card, not its slot after a redraw or third-card choice.
    shown_cards: set[int] = field(default_factory=set)
    extras: list[int] = field(default_factory=list)
    display: str | None = None
    effect: dict | None = None
    cast: bool = False
    locked: bool = False
    fake: bool | None = None
    bluff_field: int = 0
    waiting_mirror: tuple | None = None
    guess: tuple | None = None
    hit: str | None = None
    small_cards: list[int] | None = None

    def prepare(self):
        self.notes = []
        self.shown_cards.clear()
        self.extras = []
        self.display = self.effect = self.waiting_mirror = self.guess = self.small_cards = None
        self.fake = self.hit = None
        self.prize_won = self.bluff_field = 0
        self.cast = self.locked = False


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


def share_chips(players, total, *, prize=False):
    amount, remainder = divmod(total, len(players))
    for i, p in enumerate(players):
        share = amount + (i < remainder)
        p.chips += share
        if prize:
            p.prize_won += share


class CareerTable(PokerTable):
    player_class = CareerPlayer
    options = career_options

    def __init__(self, preview=None, **kwargs):
        super().__init__(**kwargs)
        self.preview = preview
        self.heat = self.sequence = self.bank = 0
        self.history = []
        self.notices = []
        self.event = self.hidden_river = None
        self.last_on = {}
        self.arena = self.feast = self.after_check = self.insured = None
        self.flash = self.predicted = self.runout = self.river_raise = False
        self.opened = False

    @property
    def fork(self):
        return self.insured is not None

    def add_player(self, pid, name="", avatar=None, *, is_bot=False, seat=None, role=None):
        if self.hand_no or self.question:
            raise GameError("本场职业已锁定，请等下一场。")
        if is_bot:
            index = sum(p.is_bot for p in self.players)
            name = f"牌客{index + 1:02d}"
            avatar = {"character": 1 + index % (CATALOG["AVATAR_LIMITS"]["character"] - 1)}
        p = super().add_player(pid, name, avatar, is_bot=is_bot, seat=seat)
        role = career_role(role)
        if role:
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

    def announce(self, text, *, actor=None):
        if actor is not None:
            text = f"{actor.name} · {text}"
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
            # Reserve skill prizes at roster lock. Events, rebuys and other seats cannot spend them.
            for p in self.players:
                if "prizes" in ROLES[p.role]:
                    p.prize_left = CATALOG["SKILL_BUDGET_BB"] * self.big_blind
        if self.hand_no == 4:
            def evolve(answers):
                for p in seated:
                    p.energy = 4
                    p.path = answers[p.id]
                    p.discount = p.path == 1 if p.role == "mirror" else (
                        p.role not in CATALOG["EVOLUTIONS"] and p.path == 0)
                self.plan(seated, deck)

            self.ask("第二幕 · 职业进化", "选好进化后灵感回满。已用的大招不会重置。", seated,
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
        self.after_check = None
        if player.fake and not player.bluff_field:
            player.bluff_field = sum(p.live for p in self.players)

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
        self.announce(name, actor=p)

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
            for i, card in enumerate(p.cards):
                if card in p.shown_cards:
                    item["cards"][i] = card
        skills = []
        for ultimate in (False, True):
            option = self.options(me, ultimate)
            skills.append({**option, "choices": [label for label, _ in option["choices"]]})
        ranking = [{"name": p.name, "score": p.chips - p.buy_in} for p in self.players]
        view["career"] = {
            "cast": me.cast, "locked": self.active and me.locked, "ultimateUsed": me.ultimate,
            "recover": int(self.active and me.in_hand and not me.cast and me.energy < 4),
            "energy": me.energy, "path": me.path, "role": me.role, "heat": self.heat, "bank": self.bank,
            "prizeLeft": me.prize_left if "prizes" in ROLES[me.role] else None, "prizeWon": me.prize_won,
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
        self.low = self.flash = self.predicted = self.opened = self.runout = False
        self.second = self.arena = self.feast = self.hidden_river = self.insured = None
        self.last_on.clear()
        self.after_check = None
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
            # A first-hand vote can precede the deal. Until now even the ranking must hide roles.
            if self.hand_no == 1:
                for p in self.players:
                    if p.is_bot:
                        p.name = ROLES[p.role]["characterName"]
            career_events.opening_cards(self, [p for p in self.players if p.live])
        if (self.after_check and not self.pending and not self.current_bet
                and self.after_check.live and not self.after_check.all_in):
            # Reopen the bet as well as the turn; a previous check otherwise blocks raising.
            self.after_check.last_acted_bet = None
            self.pending.add(self.after_check.id)
            self.announce(f"{self.after_check.name} · 全桌过牌，可以补下注")
            self.after_check = None
        super().progress(after, preferred)
        if self.question and sum(p.live and not p.all_in for p in self.players) <= 1:
            self.runout = True
        last = self.last_on.get(self.phase)
        if last and self.to_act == last.id and last.last_acted_bet is None:
            rest = [p for p in self.players if p.id in self.pending and p is not last and p.last_acted_bet is None]
            if rest:
                self.to_act = self.next_seat(last.seat, rest).id

    def deal_street(self):
        self.after_check = None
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
                tier, matches = p.guess
                revealed = self.board[4:] if tier == "flash" else [self.board[3 if street == "turn" else 4]]
                if any(matches(card) for card in revealed):
                    # Earn now, pay after the hand: a prize must not change an all-in stack.
                    p.hit = tier
                    self.announce(f"{p.name} · 命中！结算时领 {self.prize(p, tier)}")
                else:
                    p.notes.append("本次预测未命中")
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
                    p.shown_cards.add(cards[index])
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

    def prize(self, owner, tier):
        return min(owner.prize_left, ROLES[owner.role]["prizes"][tier] * self.big_blind)

    def pay_prize(self, owner, tier, reason, *, winners=None, loss=None):
        total = self.prize(owner, tier)
        if loss is not None:
            total = min(total, loss)
        if total <= 0:
            return
        owner.prize_left -= total
        recipients = winners or [owner]
        share_chips(recipients, total, prize=True)
        self.announce(f"{reason} · {'、'.join(p.name for p in recipients)} 共 +{total}")

    def settle_arena(self):
        group, stake, tier = self.arena
        fighters = [p for p in group if p.live]
        total = len(group) * stake
        if not fighters:
            share_chips(group, total)
            return
        if len(fighters) > 1:
            scores = {p: hand_score(p.cards + self.board) for p in fighters}
            best = max(scores.values())
            fighters = [p for p in fighters if scores[p] == best]
        share_chips(fighters, total)
        self.announce(f"擂台胜者 {'、'.join(p.name for p in fighters)} · {total}")
        self.pay_prize(group[0], tier, "擂台赞助", winners=fighters)

    def settle_prize(self, p, won, fold_winner, survivors):
        showdown = p.live and not fold_winner
        if p.fake:
            if p is fold_winner:
                self.pay_prize(p, "fake", "假牌偷池")
            elif showdown and p.bluff_field > survivors:
                self.pay_prize(p, "pressure", "假牌施压")
        elif p.fake is False and showdown and won:
            self.pay_prize(p, "real", "真牌诱敌")
        elif p.small_cards == p.cards:
            if won:
                both_low = all(low_rank(card) <= 8 for card in p.cards)
                self.pay_prize(p, "both" if both_low else "single", "小牌求生")
            elif showdown:
                self.pay_prize(p, "consolation", "小牌保底", loss=p.total_bet)
        elif p is self.insured and showdown:
            self.pay_prize(p, "cover", "分叉保险", loss=p.total_bet - won)
        elif p.hit:
            self.pay_prize(p, p.hit, "闪电命中" if p.hit == "flash" else "追雷命中")

    def settle_skills(self, payouts, fold_winner, pot, pots):
        played = [p for p in self.players if p.in_hand]
        survivors = [p for p in played if p.live]
        main = [p for p in survivors if p.id in pots[0]["winners"]]
        career_events.settle_event(self, played, survivors, main, fold_winner)
        if self.arena:
            self.settle_arena()
        for p in played:
            self.settle_prize(p, payouts.get(p.id, 0), fold_winner, len(survivors))
            if not fold_winner and p.live and p.display:
                shown = "真牌 " + faces(p.cards) if p.fake is None else "展示的是假牌" if p.fake else "展示的是真牌"
                self.announce(f"{p.name} · {shown}")
            if not p.cast:
                p.energy = min(4, p.energy + 1)
        self.heat = min(4, self.heat + 1 + (any(p.all_in for p in played) or len(survivors) >= 3 or self.river_raise))
        self.river_raise = False
        self.complete = self.hand_no >= CATALOG["MATCH_LENGTH"]
