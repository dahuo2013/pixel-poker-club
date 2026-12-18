import json
import unittest

from backend.career import CareerTable
from backend.catalog import EVENTS, ROLES, GameError
from backend.poker import distribute_pots
from backend.table import Player


def game(*roles, preview="power"):
    t = CareerTable(preview)
    for i, role in enumerate(roles):
        t.add_player(str(i), f"seat{i}", seat=i, role=role)
    t.start_hand(range(52))
    return t


def advance(t, phase):
    while t.active and t.phase != phase and not t.question:
        t.act(t.to_act, "check" if t.legal_actions(t.to_act)["canCheck"] else "call")
    assert t.phase == phase


class CareerTests(unittest.TestCase):
    def test_mirror_choices_are_private(self):
        t = game("judge", "mirror")
        with self.assertRaises(GameError):
            t.use_skill("0", {"ultimate": True, "index": 0})
        advance(t, "flop")
        locked = t.players[1].cards[0]
        t.use_skill("1", {"ultimate": True, "index": 0})
        private = t.view_for("1")["career"]["question"]
        public = t.view_for("0")["career"]["question"]
        self.assertIn("锁定", private["description"])
        self.assertNotIn("锁定", public["description"])
        self.assertNotIn("choices", public)
        self.assertNotIn("previewCards", public)
        with self.assertRaises(GameError):
            t.answer("0", private["key"], 1)
        self.assertIsNone(t.legal_actions("1"))
        t.answer("1", private["key"], 1)
        self.assertEqual(t.players[1].cards, [locked, private["previewCards"][1]])
        self.assertEqual(t.view_for("0")["players"][1]["cards"], [None, None])
        self.assertFalse(t.view_for("0")["career"]["notes"])
        self.assertEqual(t.view_for("1")["career"]["energy"], 0)
        with self.assertRaises(GameError):
            t.answer("1", private["key"], 0)
        advance(t, "showdown")
        self.assertEqual(t.view_for("0")["players"][1]["cards"], t.players[1].cards)

    def test_auction_is_dead_money(self):
        t = game("judge", "reader", "dealer", preview="auction")
        advance(t, "flop")
        q = t.question
        t.answer("0", q.key, 5)
        t.answer("1", q.key, 5)
        self.assertEqual(t.view_for("2")["pot"], 60)
        t.answer("2", q.key, 3)
        t.answer("2", t.question.key, 0)
        p = t.players[2]
        self.assertEqual(p.cards[0], q.cards[0])
        self.assertEqual((t.pot, t.current_bet, p.chips), (120, 0, 920))
        self.assertEqual(p.payments[-1]["amount"], 60)
        self.assertEqual(t.view_for("1")["players"][2]["totalBet"], 80)
        advance(t, "showdown")
        self.assertEqual(t.result["pot"], 120)
        self.assertEqual(t.view_for("1")["players"][2]["totalBet"], 80)
        self.assertEqual(sum(p.chips for p in t.players), 3000)

    def test_all_in_pauses_for_third_card(self):
        t = game("dealer", "reader")
        t.use_skill("0", {"ultimate": True, "index": 0})
        self.assertFalse(t.legal_actions("0")["canRaise"])
        t.act("0", "call")
        t.act("1", "raise", 1000)
        t.act("0", "call")
        self.assertEqual(t.phase, "flop")
        self.assertEqual(len(t.view_for("0")["career"]["question"]["choices"]), 3)
        t.answer("0", t.question.key, 2)
        self.assertEqual((t.phase, t.pot, len(t.board)), ("showdown", 2000, 5))

    def test_split_pots_award_actual_hands(self):
        players = [Player(str(i), "", {}, i, 0, cards=cards, in_hand=True, total_bet=60 if i else 25)
                   for i, cards in enumerate([[12, 25], [11, 24], [10, 23]])]
        payouts, pots, winning = distribute_pots(players, [38, 1, 16, 5, 32], 0, second=[37, 13, 2, 22, 30], bonus=20)
        self.assertEqual([p["amount"] for p in pots], [48, 47, 35, 35])
        self.assertEqual([p["winners"] for p in pots[:2]], [["0"], ["1"]])
        self.assertEqual([h["board"] for h in winning["1"]], ["second", "main"])
        self.assertIn(37, winning["1"][0]["cards"])
        self.assertNotIn(38, winning["1"][0]["cards"])
        self.assertEqual(sum(payouts.values()), 165)
        t = game("judge", "reader")
        advance(t, "river")
        t.low = True
        t.players[0].cards, t.players[1].cards = [12, 14], [11, 24]
        t.board = [0, 15, 32, 50, 37]
        advance(t, "showdown")
        low, high = t.view_for("1")["result"]["winners"]
        self.assertIn("低牌", low["handName"])
        self.assertCountEqual(low["cards"], [12, 14, 0, 15, 32])
        self.assertCountEqual(high["cards"], [11, 24, 32, 50, 37])

    def test_ghost_river(self):
        t = game("oracle", "judge", preview="ghost")
        advance(t, "river")
        self.assertEqual(len(t.view_for("0")["board"]), 4)
        advance(t, "showdown")
        self.assertEqual(len(t.view_for("0")["board"]), 5)

    def test_full_match(self):
        t = game("twin", "judge", preview=None)
        with self.assertRaises(GameError):
            t.add_player("late")
        t.use_skill("0", {"ultimate": False, "index": 0})
        self.assertEqual(t.players[0].energy, 0)
        advance(t, "showdown")
        t.start_hand()
        self.assertEqual(t.players[0].energy, 0)
        advance(t, "showdown")
        self.assertEqual(t.players[0].energy, 1)
        prompts = []
        for _ in range(300):
            if t.complete:
                break
            if t.question:
                prompts.append(t.question.title)
                t.resolve_question()
            elif not t.active:
                t.start_hand()
            else:
                t.act(t.to_act, "check" if t.legal_actions(t.to_act)["canCheck"] else "call")
        self.assertTrue(t.complete)
        self.assertEqual(t.hand_no, 12)
        self.assertIn("第二幕 · 职业进化", prompts)
        self.assertIn("第三幕 · 最后点单", prompts)
        self.assertEqual(len(set(t.history)), 3)
        with self.assertRaises(GameError):
            t.start_hand()
        self.assertEqual(sum(p.chips for p in t.players) + t.bank, 2120)

    def test_roles_and_event_prompts_never_export_private_objects(self):
        for role in ROLES:
            t = game(role, "reader")
            if t.question:
                t.resolve_question()
            opponent = t.view_for("1")["players"][0]
            self.assertEqual(opponent["role"], role)
            self.assertNotIn("energy", opponent)
            self.assertNotIn("extras", opponent)
            self.assertEqual(opponent["cards"], [None, None])
            advance(t, "showdown")
        for event in EVENTS:
            t = game("dealer", "reader", "oracle", preview=event)
            for _ in range(50):
                json.dumps(t.view_for("0"))
                if t.question:
                    if event == "ferry":
                        for p in t.players:
                            t.answer(p.id, t.question.key, 1)
                    else:
                        t.resolve_question()
                elif t.active:
                    t.act(t.to_act, "check" if t.legal_actions(t.to_act)["canCheck"] else "call")
                else:
                    break
            self.assertEqual(t.phase, "showdown", event)
