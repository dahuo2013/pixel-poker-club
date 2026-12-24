from dataclasses import dataclass, field

from .catalog import GameError, now_ms, profile
from .poker import distribute_pots, draw_hint, hand_name, hand_score, shuffled_deck
from .seats import SEAT_ORDER, order_after

STREETS = {3: ("flop", "翻牌"), 4: ("turn", "转牌"), 5: ("river", "河牌")}


@dataclass(eq=False)
class Player:
    id: str
    name: str
    avatar: dict
    seat: int
    chips: int
    is_bot: bool = False
    connected: bool = True
    departed: bool = False
    in_hand: bool = False
    folded: bool = False
    all_in: bool = False
    bet: int = 0
    total_bet: int = 0
    pot_fee: int = 0
    settled_bet: int | None = None
    cards: list[int] = field(default_factory=list)
    payments: list[dict] = field(default_factory=list)
    last_acted_bet: int | None = None
    last_action: dict | None = None
    reaction: dict | None = None
    last_emote: int = 0
    last_chat: int = 0

    @property
    def live(self):
        return self.in_hand and not self.folded

    @property
    def eligible(self):
        return not self.departed and self.chips > 0 and (self.connected or self.is_bot)

    def reset_hand(self, playing):
        self.in_hand = playing
        self.folded = self.all_in = False
        self.bet = self.total_bet = self.pot_fee = 0
        self.settled_bet = self.last_action = self.last_acted_bet = None
        self.cards = []
        self.payments = []

    def debit(self, amount):
        paid = min(amount, self.chips)
        self.chips -= paid
        if paid:
            self.payments = self.payments[-3:] + [{"amount": paid, "at": now_ms()}]
        return paid

    def pay(self, amount):
        paid = self.debit(amount)
        self.bet += paid
        self.total_bet += paid
        self.all_in = self.chips == 0
        return paid

    def balances(self):
        total = self.total_bet + self.pot_fee if self.settled_bet is None else self.settled_bet
        return {"chips": self.chips, "allIn": self.all_in, "bet": self.bet,
                "totalBet": total, "payments": self.payments}

    def view(self, viewer, reveal):
        show = self.id == viewer or (reveal and not self.folded)
        return {
            "id": self.id, "name": self.name, "avatar": self.avatar, "seat": self.seat,
            **self.balances(), "connected": self.connected, "departed": self.departed,
            "isBot": self.is_bot, "inHand": self.in_hand, "folded": self.folded,
            "lastAction": self.last_action, "reaction": self.reaction,
            "cards": self.cards.copy() if show else [None] * len(self.cards),
        }


class PokerTable:
    """Authoritative betting state. Only view_for() projects it to a particular seat."""

    player_class = Player
    question = None
    complete = False
    second = None
    low = False
    bonus = 0
    preview = None

    def __init__(self, starting_stack=1000, small_blind=10, big_blind=20):
        self.starting_stack = starting_stack
        self.small_blind, self.big_blind = small_blind, big_blind
        self.players: list[Player] = []
        self.phase = "lobby"
        self.hand_no = self.action_no = self.current_bet = self.log_sequence = 0
        self.min_raise = big_blind
        self.dealer_seat = -1
        self.board = []
        self.deck = []
        self.pending = set()
        self.to_act = self.result = None
        self.log = []

    @property
    def active(self):
        return self.phase in ("preflop", "flop", "turn", "river")

    @property
    def pot(self):
        if self.phase == "showdown":
            return self.result["pot"]
        return sum(p.total_bet for p in self.players) + self.bonus

    @property
    def visible_board(self):
        return self.board

    @property
    def turn_id(self):
        return f"{self.hand_no}:{self.phase}:{self.action_no}:{self.to_act or '-'}"

    def record(self, text, kind="action"):
        self.log_sequence += 1
        self.log = self.log[-29:] + [{"id": self.log_sequence, "text": text, "kind": kind}]

    def player(self, pid):
        return next((p for p in self.players if p.id == pid), None)

    def add_player(self, pid, name="", avatar=None, *, is_bot=False, seat=None, role=None):
        if self.player(pid):
            raise GameError("你已经在这张牌桌上了。")
        taken = {p.seat for p in self.players}
        if seat not in SEAT_ORDER or seat in taken:
            seat = next((i for i in SEAT_ORDER if i not in taken), None)
        if seat is None:
            raise GameError("房间已满，最多可以坐 10 人。")
        p = self.player_class(pid, **profile({"name": name, "avatar": avatar}),
                              seat=seat, chips=self.starting_stack, is_bot=is_bot)
        self.players.append(p)
        self.record(f"{p.name} 来到了俱乐部", "join")
        return p

    @staticmethod
    def next_seat(after, players):
        return min(players, key=order_after(after))

    def start_hand(self, deck=None):
        self._deal_hand([p for p in self.players if p.eligible], deck)

    def _deal_hand(self, eligible, deck):
        """Deal to the participants chosen for this hand, independently of connection state."""
        if self.active:
            raise GameError("这一手还没有结束。")
        if len(eligible) < 2:
            raise GameError("至少需要两位有筹码的玩家，添加机器人也可以。")
        if deck is not None and (len(deck) != 52 or set(deck) != set(range(52))):
            raise GameError("无效的牌堆。")
        self.hand_no += 1
        self.action_no = 0
        self.hand_actions = []
        self.phase = "preflop"
        self.board = []
        self.deck = list(deck) if deck is not None else shuffled_deck()
        self.result = None
        self.current_bet = self.min_raise = self.big_blind
        dealer = self.next_seat(self.dealer_seat, eligible)
        self.dealer_seat = dealer.seat
        for p in self.players:
            p.reset_hand(p in eligible)
        order = sorted(eligible, key=order_after(dealer.seat))
        for p in order * 2:
            p.cards.append(self.deck.pop())
        small = dealer if len(eligible) == 2 else order[0]
        big = self.next_seat(small.seat, eligible)
        small.last_action = {"type": "smallBlind", "amount": small.pay(self.small_blind)}
        big.last_action = {"type": "bigBlind", "amount": big.pay(self.big_blind)}
        self.pending = {p.id for p in eligible if not p.all_in}
        self.record(f"第 {self.hand_no} 手开始 · 盲注 {self.small_blind}/{self.big_blind}", "deal")
        self.progress(big.seat)

    def legal_actions(self, pid):
        """Call is an incremental payment. Raise bounds are totals for this street."""
        p = self.player(pid)
        if not self.active or self.question or self.to_act != pid or not p or not p.live or p.all_in:
            return None
        owed = max(0, self.current_bet - p.bet)
        maximum = p.bet + p.chips
        minimum = self.big_blind if self.current_bet < self.big_blind else self.current_bet + self.min_raise
        reopened = p.last_acted_bet is None or self.current_bet - p.last_acted_bet >= self.min_raise
        opponents = any(q is not p and q.live and q.chips > 0 for q in self.players)
        return {
            "canFold": True, "canCheck": not owed, "canCall": owed > 0, "callAmount": min(owed, p.chips),
            "canRaise": reopened and opponents and maximum > self.current_bet,
            "minRaiseTo": min(minimum, maximum), "maxRaiseTo": maximum,
        }

    def act(self, pid, action, amount=None):
        legal = self.legal_actions(pid)
        if not legal:
            raise GameError("还没有轮到你行动。")
        p = self.player(pid)
        paid = 0
        if action == "fold":
            if not legal["canFold"]:
                raise GameError("当前不能弃牌。")
            p.folded = True
            self.record(f"{p.name} 弃牌")
        elif action == "check":
            if not legal["canCheck"]:
                raise GameError("需要跟注，当前不能过牌。")
            self.record(f"{p.name} 过牌")
        elif action == "call":
            if not legal["canCall"]:
                raise GameError("无需跟注，请选择过牌。")
            paid = p.pay(legal["callAmount"])
            self.record(f"{p.name} {'全下' if p.all_in else '跟注'} {paid}")
        elif action == "raise":
            if not legal["canRaise"]:
                raise GameError("当前不能加注。")
            if type(amount) is not int or not legal["minRaiseTo"] <= amount <= legal["maxRaiseTo"]:
                raise GameError(f"本轮加注总额需在 {legal['minRaiseTo']}–{legal['maxRaiseTo']} 之间。")
            old = self.current_bet
            self.on_raise(p)
            paid = p.pay(amount - p.bet)
            self.current_bet = amount
            if old < self.big_blind and amount >= self.big_blind:
                self.min_raise = amount
            elif amount - old >= self.min_raise:
                self.min_raise = amount - old
            self.pending.update(q.id for q in self.players if q.live and not q.all_in and q.bet < amount)
            self.record(f"{p.name} {'全下至' if p.all_in else '加注至' if old else '下注'} {amount}")
        else:
            raise GameError("无法识别这个操作。")
        p.last_action = {"type": "allIn" if p.all_in else action, "amount": amount if action == "raise" else paid}
        self.hand_actions.append((self.phase, pid, action, p.last_action["amount"]))
        p.last_acted_bet = self.current_bet
        self.pending.discard(pid)
        self.action_no += 1
        self.progress(p.seat)

    def on_raise(self, player):
        pass

    def progress(self, after, preferred=None):
        """Finish, run out, deal another street or select one pending actor, in that order."""
        live = [p for p in self.players if p.live]
        if len(live) == 1:
            self.finish(live[0])
            return
        actors = [p for p in live if not p.all_in]
        self.pending.intersection_update(p.id for p in actors)
        if len(actors) <= 1:
            opposing = max((p.bet for p in live if p.all_in), default=0)
            if actors and actors[0].bet < opposing:
                self.current_bet = opposing
                self.to_act = actors[0].id
                self.pending = {self.to_act}
            else:
                while len(self.board) < 5:
                    if self.question:
                        return
                    self.deal_street()
                if not self.question:
                    self.finish()
            return
        if not self.pending:
            if self.phase == "river":
                self.finish()
                return
            self.deal_street()
            self.current_bet = 0
            self.min_raise = self.big_blind
            for p in self.players:
                p.bet = 0
                p.last_acted_bet = None
                if p.live and not p.all_in:
                    p.last_action = None
            self.pending = {p.id for p in actors}
            after = self.dealer_seat
        candidates = [p for p in actors if p.id in self.pending]
        self.to_act = preferred if preferred in self.pending else self.next_seat(after, candidates).id

    def deal_street(self):
        self.deck.pop()
        self.board.extend(self.deck.pop() for _ in range(1 if self.board else 3))
        self.phase, label = STREETS[len(self.board)]
        self.record(label, "street")

    def finish(self, fold_winner=None):
        leader, runner_up = sorted(self.players, key=lambda p: p.total_bet, reverse=True)[:2]
        refund = leader.total_bet - runner_up.total_bet
        if refund:
            leader.chips += refund
            leader.total_bet -= refund
            leader.bet = max(0, leader.bet - refund)
            self.record(f"{leader.name} 收回未被跟注的 {refund}", "refund")
        pot = self.pot
        if fold_winner:
            payouts = {fold_winner.id: pot}
            pots = [{"amount": pot, "winners": [fold_winner.id]}]
            winning = {}
        else:
            payouts, pots, winning = distribute_pots(self.players, self.board, self.dealer_seat,
                                                     second=self.second, low=self.low, bonus=self.bonus)
        winners = []
        for p in self.players:
            amount = payouts.get(p.id, 0)
            if not amount:
                continue
            p.chips += amount
            hands = winning.get(p.id, [])
            winner = {"id": p.id, "name": p.name, "amount": amount,
                      "handName": "其他玩家弃牌" if fold_winner else " / ".join(h["name"] for h in hands),
                      "cards": hands[0]["cards"] if hands else []}
            if self.second or self.low:
                winner["hands"] = hands
            winners.append(winner)
        self.settle_skills(payouts, fold_winner, pot, pots)
        for p in self.players:
            p.settled_bet = p.total_bet + p.pot_fee
            p.bet = p.total_bet = 0
        self.result = {"pot": pot, "winners": winners, "pots": pots, "reason": "fold" if fold_winner else "showdown"}
        self.phase = "showdown"
        self.to_act = None
        self.pending.clear()
        self.record(" · ".join(f"{w['name']} 赢得 {w['amount']}" for w in winners), "win")
        # A leaver's chips count through settlement. Waiting until the next deal to free
        # their seat can strand the last player at a nominally full table.
        self.players = [p for p in self.players if not p.departed]

    def settle_skills(self, payouts, fold_winner, pot, pots):
        pass

    def leave(self, pid):
        p = self.player(pid)
        if not p:
            return
        if self.active and p.in_hand:
            p.departed = p.folded = True
            p.connected = False
            p.last_action = {"type": "fold", "amount": 0}
            self.pending.discard(pid)
            self.action_no += 1
            self.record(f"{p.name} 离席并弃牌", "join")
            self.progress(p.seat, self.to_act)
        else:
            self.players.remove(p)
            self.record(f"{p.name} 离开了牌桌", "join")

    def rebuy(self, pid):
        if self.active or self.question or self.complete:
            raise GameError("请在这一手结束后补充筹码。")
        p = self.player(pid)
        if not p or p.chips:
            raise GameError("筹码用完后可以免费补满。")
        p.chips = self.starting_stack
        self.record(f"{p.name} 补充了 {self.starting_stack} 虚拟筹码", "join")

    def view_for(self, pid):
        me = self.player(pid)
        board = self.visible_board
        live = me and me.live
        reveal = self.phase == "showdown" and self.result["reason"] == "showdown"
        return {
            "phase": self.phase, "handNo": self.hand_no, "dealerSeat": self.dealer_seat,
            "board": board.copy(), "pot": self.pot, "currentBet": self.current_bet,
            "canStart": not (self.active or self.question or self.complete) and sum(p.eligible for p in self.players) >= 2,
            "smallBlind": self.small_blind, "bigBlind": self.big_blind, "startingStack": self.starting_stack,
            "toAct": self.to_act, "turnId": self.turn_id, "result": self.result,
            "legal": self.legal_actions(pid), "log": self.log,
            "myHandName": hand_name(hand_score(me.cards + board)) if live and len(board) >= 3 else None,
            "myDrawHint": draw_hint(me.cards, board) if live else "",
            "players": [p.view(pid, reveal) for p in self.players],
        }
