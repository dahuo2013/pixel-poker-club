"""Private six-seat table: capture valid decisions and publish only completed reviews."""

from secrets import randbelow

from .bots import basic_bot_action
from .catalog import GameError
from .coach_advice import decision_hint, preflop_plan, review_action
from .poker import draw_hint, evaluate_hand
from .seats import POSITIONS, hand_positions, order_after
from .table import PokerTable


class CoachTable(PokerTable):
    seats = len(POSITIONS)

    def __init__(self, student, position="UTG"):
        super().__init__()
        if position not in POSITIONS:
            raise GameError("请选择有效的六人桌位置。")
        self.student = student
        self.first_position = position
        self.history = []
        self.positions = {}

    def start_hand(self, deck=None):
        if self.active:
            raise GameError("请先完成当前练习。")
        humans = [p.id for p in self.players if not p.is_bot]
        if len(self.players) != self.seats or humans != [self.student] or not all(p.connected for p in self.players):
            raise GameError("教学桌需要一名学员和五名机器人。")
        for p in self.players:
            p.chips = self.starting_stack
        # PokerTable advances the button before dealing. Seats need not be consecutive.
        if not self.hand_no:
            ordered = sorted(self.players, key=lambda p: p.seat)
            index = ordered.index(self.player(self.student)) - POSITIONS.index(self.first_position)
            self.dealer_seat = ordered[(index - 1) % self.seats].seat
        super().start_hand(deck)
        self.positions = hand_positions(self.players, self.dealer_seat)
        self.decisions = []

    def snapshot(self, p, legal):
        """Freeze public action history and this seat's cards before act() advances the board."""
        opponents = [q for q in self.players if q is not p and q.live]
        line = [(self.positions[pid], action, chips) for street, pid, action, chips in self.hand_actions
                if street == self.phase]
        preflop = [self.positions[pid] for street, pid, action, _ in self.hand_actions
                   if street == "preflop" and action == "raise"]
        raises = [i for i, (_, action, _) in enumerate(line) if action == "raise"]
        last = raises[-1] if raises else -1
        behind = [q for q in opponents if q.id in self.pending]

        order = order_after(self.dealer_seat)

        return {
            "street": self.phase, "hole": p.cards.copy(), "board": self.board.copy(),
            "position": self.positions[p.id], "opponents": len(opponents), "behind": len(behind),
            "activePositions": [self.positions[q.id] for q in sorted(opponents, key=order)],
            "inPosition": all(order(q) < order(p) for q in opponents if not q.all_in),
            "allInOpponents": sum(q.all_in for q in opponents),
            "raises": len(raises), "raiser": line[last][0] if raises else None,
            "callers": sum(a == "call" for _, a, _ in line[last + 1:]),
            "preflopRaiser": preflop[-1] if preflop else None, "line": line,
            "pot": self.pot, "call": legal["callAmount"], "stack": p.chips, "bet": p.bet, "bb": self.big_blind,
            "effective": min(p.chips, max(q.chips + q.bet for q in opponents) - p.bet),
            "minRaiseTo": legal["minRaiseTo"] if legal["canRaise"] else None,
            "maxRaiseTo": legal["maxRaiseTo"] if legal["canRaise"] else None,
        }

    def bot_action(self):
        p = self.player(self.to_act)
        legal = self.legal_actions(p.id)
        spot = self.snapshot(p, legal)
        if self.phase == "preflop":
            actions, size, _ = preflop_plan(spot)
            if len(actions) > 1 and randbelow(4) == 0:
                action = actions[1]
            else:
                action = actions[0]
            if action == "raise":
                if legal["canRaise"]:
                    return "raise", max(legal["minRaiseTo"], min(size, legal["maxRaiseTo"]))
                action = "call" if legal["canCall"] else "check"
            # Avoid a walk when the student is in the big blind.
            if (action == "fold" and spot["position"] == "SB" and self.positions[self.student] == "BB"
                    and not spot["raises"] and not spot["callers"]):
                action = "call"
            return action, None
        action, amount = basic_bot_action(self)
        if spot["opponents"] >= 2:
            category = evaluate_hand(p.cards + self.board).score[0]
            if category < 2 and not draw_hint(p.cards, self.board):
                if legal["callAmount"] > self.pot * 0.25 and (not category or randbelow(2)):
                    return "fold", None
                if action == "raise":
                    return ("check" if legal["canCheck"] else "call"), None
        return action, amount

    def act(self, pid, action, amount=None):
        legal = self.legal_actions(pid)
        spot = self.snapshot(self.player(pid), legal) if pid == self.student and legal else None
        super().act(pid, action, amount)
        if spot:
            spot.update(action=action, amount=amount if action == "raise" else None)
            self.decisions.append(review_action(spot))
        if self.result:
            student = self.player(self.student)
            self.history = [{
                "hand": self.hand_no, "net": student.chips - self.starting_stack,
                "position": self.positions[student.id], "hole": student.cards.copy(),
                "decisions": self.decisions, "reason": self.result["reason"],
            }, *self.history[:9]]

    def view_for(self, pid):
        view = super().view_for(pid)
        if pid != self.student:
            return view
        for item in view["players"]:
            item["position"] = self.positions[item["id"]]
        hint = None
        if view["legal"]:
            hint = decision_hint(self.snapshot(self.player(pid), view["legal"]))
        view["coach"] = {
            "position": self.positions[pid], "remaining": sum(p.live for p in self.players),
            "hint": hint, "reviews": self.history,
        }
        return view
