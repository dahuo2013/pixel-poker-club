from collections import Counter
from collections.abc import Callable
from dataclasses import dataclass, field
from random import SystemRandom
from secrets import choice, randbelow

from .career_skills import activate, career_options
from .catalog import CATALOG, EVENTS, RANKS, ROLES, GameError, face, faces, now_ms
from .poker import evaluate_hand
from .table import Player, PokerTable


@dataclass(eq=False)
class CareerPlayer(Player):
    role: str = "mirror"
    energy: int = 2
    buy_in: int = 0
    played: int = 0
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
    sailed: bool = False
    fake: bool = False
    waiting_mirror: tuple | None = None
    guess: tuple | None = None
    small_cards: str | None = None

    def prepare(self):
        self.notes = []
        self.exposed = set()
        self.extras = []
        self.display = self.effect = self.waiting_mirror = self.guess = self.small_cards = None
        self.cast = self.locked = self.sailed = self.fake = False


@dataclass
class Question:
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


def pair_choices(p):
    return [f"{i + 1} · {face(c)}" for i, c in enumerate(p.cards)]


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
        self.event = self.hidden_river = self.aggressor = self.director = None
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

    def spend(self, p, ultimate):
        name = ROLES[p.role]["ultimate" if ultimate else "basic"]
        p.energy -= 4 if ultimate else 1 if p.discount else 2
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
        self.spend(p, ultimate)
        activate(self, p, ultimate, option["choices"][index][1])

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
            "energy": me.energy, "path": me.path, "role": me.role, "heat": self.heat, "bank": self.bank,
            "bonus": self.bonus, "event": self.event, "notices": self.notices[-5:], "notes": me.notes.copy(),
            "extras": me.extras.copy(), "second": self.second, "low": self.low, "fork": self.fork, "flash": self.flash,
            "complete": self.complete, "ranking": sorted(ranking, key=lambda row: -row["score"]), "skills": skills,
            "question": self.question.view_for(pid) if self.question else None,
        }
        return view

    def plan(self, seated, deck):
        if not self.hand_no and self.preview in EVENTS:
            return self.prepare(self.preview, seated, deck)
        if len(self.history) >= 3 or self.event or (self.heat < 4 and self.hand_no != 10):
            return self.prepare(None, seated, deck)
        pool = [key for key in EVENTS if key not in self.history
                and (key != "ferry" or self.hand_no == 11) and (key != "feast" or len(seated) > 2)
                and (self.bank or key not in ("hunt", "feast", "bounty"))]
        first, second = SystemRandom().sample(pool, 2)

        def vote(answers):
            diff = 0
            for p in seated:
                diff += (1 if answers[p.id] else -1) * (2 if p.double_vote else 1)
                p.double_vote = False
            event = choice((first, second)) if not diff else second if diff > 0 else first
            self.prepare(event, seated, deck)

        self.ask("霓虹钟响 · 选择下一手", "匿名投票，平票随机。发牌前公布规则。", seated,
                 [EVENTS[first][0], EVENTS[second][0]], vote)

    def prepare(self, event, seated, deck):
        self.notices = []
        self.event = event
        self.bonus = 0
        self.low = self.fork = self.flash = self.predicted = self.opened = self.runout = False
        self.second = self.arena = self.director = self.feast = self.hidden_river = None
        self.after_check = self.aggressor = None
        for p in self.players:
            p.prepare()
        if event:
            self.heat = 0
            self.history.append(event)
            self.announce(EVENTS[event][0])

        def deal():
            if sum(not p.sailed and p.connected for p in seated) < 2:
                if event == "ferry":
                    last = [p for p in seated if not p.sailed]
                    if len(last) == 1:
                        self.reward(last, self.big_blind, "末班渡轮")
                    self.complete = True
                return
            sailing = [p for p in seated if p.sailed]
            for p in sailing:
                p.connected = False
            try:
                super(CareerTable, self).start_hand(deck)
            finally:
                for p in sailing:
                    p.connected = True

        lows = [p for p in seated if p.role == "low" and p.energy >= 4 and not p.ultimate
                and not (self.preview and not self.hand_no and p.is_bot)]
        if lows and not event:
            def split(answers):
                caller = next((p for p in lows if answers[p.id]), None)
                if caller:
                    self.low = True
                    self.spend(caller, True)
                deal()

            return self.ask("逆命师 · 低牌称王", "在看底牌前决定是否花 4 灵感拆为高低两池。", lows,
                            ["保留", "高低分池"], split)
        if event == "feast":
            def feast(answers):
                self.feast = [p for p in seated if answers[p.id]]
                deal()

            return self.ask(*EVENTS[event], seated, ["合作", "独吞"], feast)
        if event == "ferry":
            def sail(answers):
                for p in seated:
                    p.sailed = not answers[p.id]
                deal()

            return self.ask(*EVENTS[event], seated, ["上船保分", "留店决战"], sail)
        if event == "hunt":
            self.hunted = max(seated, key=lambda p: p.chips - p.buy_in)
            self.announce("悬赏 " + self.hunted.name)
        if event == "bounty":
            self.rank = randbelow(13)
            self.announce("通缉点数 " + RANKS[self.rank])
        deal()

    def progress(self, after, preferred=None):
        if not self.opened and self.phase == "preflop":
            self.opened = True
            players = [p for p in self.players if p.live]
            if self.event == "third":
                for p in players:
                    p.extras = [self.deck.pop()]
            if self.event == "trade":
                def trade(answers):
                    traders = [p for p in players if answers.get(p.id)]
                    if len(traders) < 2:
                        self.announce("换牌人数不足 · 原牌保留")
                        return
                    SystemRandom().shuffle(traders)
                    incoming = [p.cards[answers[p.id] - 1] for p in traders]
                    for i, p in enumerate(traders):
                        card = incoming[(i + 1) % len(traders)]
                        p.cards[answers[p.id] - 1] = card
                        p.notes.append("换入 " + face(card))
                    self.announce("交换完成 · " + "、".join(p.name for p in traders))

                self.ask(*EVENTS["trade"], [p for p in players if not p.all_in],
                         lambda p: ["不换", *pair_choices(p)], trade)
        if (self.after_check and not self.pending and not self.current_bet
                and self.after_check.live and not self.after_check.all_in):
            self.pending.add(self.after_check.id)
            self.after_check = None
        super().progress(after, preferred)
        if self.question and sum(p.live and not p.all_in for p in self.players) <= 1:
            self.runout = True
        if self.director:
            director, streets = self.director
            if self.phase in streets and self.to_act == director.id and director.last_acted_bet is None:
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
            cards = [self.board.pop(), self.deck.pop(), self.deck.pop()]

            def wheel(answers):
                votes = [list(answers.values()).count(i) for i in range(3)]
                card = choice([c for c, count in zip(cards, votes) if count == min(votes)])
                self.board.append(card)
                self.announce(f"轮盘 {' / '.join(map(str, votes))} 票 · {face(card)} 当选")
                self.choose_cards(players, street)

            self.ask(*EVENTS["wheel"], players, list(map(face, cards)), wheel, cards=cards)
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
                self.auction(players)

        self.ask("命运选择", "选择要保留的手牌，其他人的选择保密。", choosing, options, keep, seconds=10)

    def auction(self, players):
        card = self.deck.pop()

        def offers(p):
            maximum = min(5, (p.chips - 1) // self.big_blind)
            return ["放弃"] + [f"{i}BB" for i in range(1, maximum + 1)]

        def bid(answers):
            counts = Counter(answers.values())
            price = max((n for n in counts if counts[n] == 1), default=0)
            if not price:
                self.announce(f"{face(card)} 流拍")
                return
            p = next(p for p in players if answers.get(p.id) == price)
            fee = p.debit(price * self.big_blind)
            p.pot_fee += fee
            self.bonus += fee
            self.announce(f"{p.name} 以 {price}BB 拍下 {face(card)}")

            def replace(answer):
                slot = answer[p.id]
                self.announce(f"{p.name} 明弃 {face(p.cards[slot])} · 换入 {face(card)}")
                p.cards[slot] = card
                p.exposed.add(slot)

            self.ask("拍卖成交", f"选择一张公开弃掉，换入 {face(card)}", [p], pair_choices, replace, cards=[card])

        self.ask(*EVENTS["auction"], [p for p in players if p.chips > self.big_blind], offers, bid,
                 cards=[card], seconds=9)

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
        if self.feast is not None:
            self.announce("独吞者：" + "、".join(p.name for p in self.feast) if self.feast else "全员合作")
            if len(self.feast) <= 1:
                self.reward(self.feast or played, 6 * self.big_blind, "晚宴")
        if self.event == "hunt" and not fold_winner and self.hunted in survivors:
            self.reward(main, 5 * self.big_blind, "悬赏")
        if self.event == "bounty" and not fold_winner:
            for p in main:
                hits = sum(c % 13 == self.rank for c in p.cards)
                if hits:
                    self.reward([p], (8 if hits == 2 else 3) * self.big_blind, "通缉")
        if self.event == "ferry":
            self.reward(main, self.bank, "末班渡轮")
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
                    self.reward(fighters, 4 * self.big_blind, "擂台赞助")
        for p in played:
            if p.small_cards == faces(p.cards) and not fold_winner and payouts.get(p.id):
                self.reward([p], 3 * self.big_blind, "小牌求生")
            if not fold_winner and p.live and p.display:
                shown = "真牌 " + faces(p.cards) if "镜" in p.display else "展示的是假牌" if p.fake else "展示的是真牌"
                self.announce(f"{p.name} · {shown}")
            p.played += 1
            if p.played % 2 == 0:
                p.energy = min(4, p.energy + 1)
        self.heat = min(4, self.heat + 1 + (any(p.all_in for p in played) or len(survivors) >= 3 or self.river_raise))
        self.river_raise = False
        self.complete = self.hand_no >= CATALOG["MATCH_LENGTH"]
