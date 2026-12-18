from dataclasses import dataclass, field
from secrets import randbelow

from .catalog import CATALOG, SKILLS, SUITS, GameError, face, now_ms
from .poker import evaluate_hand
from .table import Player, PokerTable


@dataclass(eq=False)
class PartyPlayer(Player):
    energy: int = CATALOG["ENERGY"]
    used: list[str] = field(default_factory=list)
    notes: list[str] = field(default_factory=list)
    exposed: int | None = None
    wanted: str | None = None
    effect: dict | None = None
    warned: bool = False

    def reset_hand(self, playing):
        super().reset_hand(playing)
        self.energy = CATALOG["ENERGY"]
        self.used = []
        self.notes = []
        self.exposed = self.wanted = self.effect = None
        self.warned = False


class PartyTable(PokerTable):
    player_class = PartyPlayer

    def __init__(self, **kwargs):
        super().__init__(**kwargs)
        self.events = []
        self.clear_street()

    def clear_street(self):
        self.tax = self.secret = None
        self.predicted = False

    def start_hand(self, deck=None):
        if self.active:
            raise GameError("这一手还没有结束。")
        self.clear_street()
        self.events = []
        super().start_hand(deck)

    def deal_street(self):
        self.clear_street()
        super().deal_street()

    def legal_actions(self, pid):
        legal = super().legal_actions(pid)
        if legal and ((self.secret and self.secret["owner"] != pid) or (self.tax and self.tax != pid)):
            legal["canRaise"] = False
        return legal

    def options(self, p):
        legal = self.legal_actions(p.id)
        choices, reasons = {}, {}
        for key, skill in SKILLS.items():
            if key in p.used:
                reasons[key] = "本手已用过"
            elif not legal:
                reasons[key] = "轮到你时可以发动"
            elif self.phase not in skill["phases"]:
                reasons[key] = "当前轮次不可用"
            elif p.energy < skill["cost"]:
                reasons[key] = "剩余能量不足"
            elif key == "tax" and self.tax:
                reasons[key] = "本街已封注"
            elif key == "magic":
                maximum = min(self.pot, legal["maxRaiseTo"] - 1)
                if not legal["canRaise"] or legal["minRaiseTo"] > maximum:
                    reasons[key] = "没有可用的暗加注额度"
                else:
                    choices[key] = {"min": legal["minRaiseTo"], "max": maximum}
            elif key == "insurance":
                actions = ["raise"] if legal["canRaise"] else []
                if legal["canCall"] and (legal["callAmount"] == p.chips or any(
                        q.live and q.all_in and q.bet == self.current_bet for q in self.players)):
                    actions.append("call")
                if self.secret or not actions:
                    reasons[key] = "需能全下或跟注全下"
                else:
                    choices[key] = {"actions": actions}
            elif skill.get("input") == "target":
                choices[key] = {"targets": [q.id for q in self.players if q is not p and q.live]}
            else:
                choices[key] = {}
        return choices, reasons

    def announce(self, p, key, extra=""):
        label = CATALOG["EFFECTS"].get(key) or SKILLS[key]["name"]
        p.effect = {"text": label, "until": now_ms() + 4500}
        message = f"{p.name} · {label}{extra}"
        self.record(message, "skill")
        self.events.append(message)

    def use_skill(self, pid, data):
        p = self.player(pid)
        skill = data.get("skill")
        if not p or not isinstance(skill, str) or skill not in (options := self.options(p)[0]):
            raise GameError("当前不能发动这个技能。")
        option = options[skill]
        rule = SKILLS[skill]
        card, amount = data.get("card"), data.get("amount")
        action, effect = data.get("action"), data.get("effect")
        other = self.player(data.get("target"))
        if "targets" in option and (not other or other.id not in option["targets"]):
            raise GameError("请选择一名未弃牌对手。")
        if rule.get("input") == "card" and (type(card) is not int or card not in (0, 1)):
            raise GameError("请选择一张自己的底牌。")
        if skill == "actor" and (not isinstance(effect, str) or effect not in CATALOG["EFFECTS"]):
            raise GameError("请选择要模仿的特效。")
        if skill == "magic" and (type(amount) is not int or not option["min"] <= amount <= option["max"]):
            raise GameError(f"暗加注总额需在 {option['min']}–{option['max']} 之间。")
        if skill == "insurance" and action not in option["actions"]:
            raise GameError("必须全下或跟注全下才能投保。")

        p.energy -= rule["cost"]
        p.used.append(skill)
        if skill == "detect":
            self.announce(p, skill)
            p.notes.append(f"{other.name} 的花色：" + " ".join(SUITS[c // 13] for c in other.cards))
            other.warned = True
        elif skill == "seer":
            self.announce(p, skill)
            self.predicted = True
            p.notes.append(f"{'转牌' if self.phase == 'flop' else '河牌'}：{face(self.deck[-2])}")
        elif skill == "lie":
            self.announce(p, skill)
            strong = evaluate_hand(other.cards + self.board).score[0] >= 2
            p.notes.append(f"{other.name} 此刻两对及以上：{'是' if strong else '否'}")
        elif skill == "magic":
            self.announce(p, skill, " · 暗加注")
            self.secret = {"owner": pid, "pot": self.pot, "amount": amount, "seen": {pid},
                           "start": self.log_sequence, "before": {q.id: q.balances() for q in self.players}}
            self.act(pid, "raise", amount)
        elif skill == "bluff":
            p.exposed = card
            self.announce(p, skill, f" · 亮出 {face(p.cards[card])}")
        elif skill == "actor":
            self.announce(p, effect)
            p.notes.append("表演成功：" + CATALOG["EFFECTS"][effect])
        elif skill == "tax":
            self.tax = pid
            self.announce(p, skill, " · 行动后本街封注")
        elif skill == "insurance":
            self.announce(p, skill, " · 已投保")
            self.act(pid, action, p.chips + p.bet)
        elif skill == "bounty":
            p.wanted = other.id
            self.announce(p, skill, f" · 通缉 {other.name}")
        elif skill == "swap":
            a, b = randbelow(2), randbelow(2)
            p.cards[a], other.cards[b] = other.cards[b], p.cards[a]
            self.announce(p, skill, f" · 与 {other.name} 随机换牌")
            p.notes.append(f"换入 {face(p.cards[a])}")
            other.notes.append(f"与 {p.name} 换牌，换入 {face(other.cards[b])}")
        elif skill == "redraw":
            self.announce(p, skill, f" · 明弃 {face(p.cards[card])}")
            p.cards[card] = self.deck.pop()
            if self.predicted:
                self.deck[-1], self.deck[-2] = self.deck[-2], self.deck[-1]
            p.notes.append(f"摸到 {face(p.cards[card])}")
        elif skill == "wild":
            self.announce(p, skill, " · 全员额外投入 2BB")
            for q in self.players:
                if q.live:
                    q.pay(self.big_blind * 2, live=False)
            self.progress(p.seat, pid)

    def act(self, pid, action, amount=None):
        if self.secret and action == "call" and (legal := self.legal_actions(pid)) and legal["canCall"]:
            self.secret["seen"].add(pid)
            self.player(pid).notes.append(f"暗加注至 {self.secret['amount']}，已跟 {legal['callAmount']}")
        super().act(pid, action, amount)

    def settle_skills(self, payouts, fold_winner, pot, pots):
        self.clear_street()

        def reward(p, amount, reason):
            p.chips += amount
            message = f"{p.name} · {reason} +{amount}"
            self.events.append(message)
            self.record(message, "skill")

        for p in self.players:
            if p is fold_winner and "bluff" in p.used:
                reward(p, pot // 4, "诈唬奖励")
            if not fold_winner and not p.folded and not payouts.get(p.id) and "insurance" in p.used:
                reward(p, p.total_bet * 35 // 100, "保险赔付")
        for p in self.players:
            if payouts.get(p.id) and p.wanted:
                target = self.player(p.wanted)
                if target and target.total_bet:
                    amount = min(self.big_blind * 2, target.chips)
                    target.chips -= amount
                    reward(p, amount, f"赏金（{target.name} −{amount}）")

    def view_for(self, pid):
        view = super().view_for(pid)
        me = self.player(pid)
        hidden = self.secret is not None and pid not in self.secret["seen"]
        options, reasons = self.options(me)
        view["party"] = {
            "energy": me.energy, "used": me.used.copy(), "options": options, "reasons": reasons,
            "notes": me.notes.copy(), "warned": me.warned, "tax": self.tax,
            "events": self.events.copy(), "blind": hidden,
        }
        for item, p in zip(view["players"], self.players):
            item["effect"] = p.effect
            item["wanted"] = any(q.wanted == p.id for q in self.players)
            if p.exposed is not None:
                item["cards"][p.exposed] = p.cards[p.exposed]
            if hidden and p.id in self.secret["seen"]:
                item.update(self.secret["before"][p.id])
                item["lastAction"] = {"type": "magic" if p.id == self.secret["owner"] else "blindCall"}
        if hidden:
            view["pot"] = self.secret["pot"]
            view["currentBet"] = None
            view["log"] = [e for e in view["log"] if e["id"] <= self.secret["start"] or e["kind"] != "action"]
            if view["legal"]:
                view["legal"] = {"canCall": True, "canFold": True, "canRaise": False,
                                 "canCheck": False, "callAmount": None}
                view["party"]["risk"] = min(me.chips, self.secret["pot"] - me.bet)
        return view
