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
    def test_charge_or_cast_and_lock_redraws(self):
        t = game("twin", "judge", preview=None)
        t.use_skill("0", {"ultimate": False, "index": 0})
        self.assertFalse(t.legal_actions("0")["canRaise"])
        self.assertTrue(t.view_for("0")["career"]["locked"])
        with self.assertRaises(GameError):
            t.act("0", "raise", 60)
        advance(t, "flop")
        t.act("1", "check")
        self.assertTrue(t.legal_actions("0")["canRaise"])
        advance(t, "showdown")
        self.assertEqual([p.energy for p in t.players], [0, 3])
        t.start_hand()
        advance(t, "showdown")
        self.assertEqual([p.energy for p in t.players], [1, 4])

    def test_discount_refund_is_exact_and_cannot_be_farmed(self):
        t = game("judge", "alchemy", preview=None)
        advance(t, "flop")
        p = t.players[1]
        p.cards = [2, 3]
        p.discount = True
        t.deck = [c for c in t.deck if c % 13 != 2]
        self.assertEqual(t.options(p, False)["cost"], 1)
        t.use_skill(p.id, {"ultimate": False, "index": 0})
        self.assertEqual((p.energy, p.cooldown, p.discount), (2, 0, True))
        self.assertFalse(t.options(p, False)["choices"])
        self.assertFalse(t.view_for("0")["career"]["notes"])

    def test_boxer_refusal_and_small_stakes(self):
        for accept in (0, 1):
            t = game("boxer", "judge", preview=None)
            self.assertEqual(t.options(t.players[0], False)["cost"], 1)
            t.use_skill("0", {"ultimate": False, "index": 0})
            t.answer("1", t.question.key, accept)
            self.assertEqual(t.players[0].energy, 2 - accept)
            self.assertEqual(t.players[0].chips, 990 - 20 * accept)
            self.assertEqual(t.pot, 30)
            self.assertFalse(t.options(t.players[0], False)["choices"])
            advance(t, "showdown")
            self.assertEqual(sum(p.chips for p in t.players), 2000)

    def test_low_ultimate_uses_dealt_cards_and_excludes_special_events(self):
        for preview in ["power", "double"]:
            t = game("low", "reader", preview=preview)
            p = t.players[0]
            p.cards = [12, 25]
            self.assertFalse(t.options(p, True)["choices"])
            p.cards = [12, 19]
            if preview == "double":
                self.assertFalse(t.options(p, True)["choices"])
            else:
                t.use_skill(p.id, {"ultimate": True, "index": 0})
                self.assertTrue(t.low)
                self.assertFalse(t.legal_actions(p.id)["canRaise"])
                self.assertEqual(t.view_for("1")["players"][0]["cards"], [None, None])

    def test_small_card_challenge_pays_only_the_announced_tier_from_the_bank(self):
        for cards, reward in [([0, 11], 20), ([0, 12], 40)]:
            t = game("low", "judge")
            t.players[0].cards = cards
            t.players[1].cards = [27, 28]
            t.use_skill("0", {"ultimate": False, "index": 0})
            self.assertEqual(t.view_for("1")["players"][0]["cards"], [0, None])
            advance(t, "river")
            t.board = [13, 26, 39, 8, 23]
            advance(t, "showdown")
            self.assertEqual(t.bank, 120 - reward)
            self.assertEqual(t.players[0].chips, 1020 + reward)

    def test_oracle_cannot_raise_on_foreknowledge_or_predict_a_hidden_river(self):
        t = game("judge", "oracle")
        advance(t, "turn")
        t.use_skill("1", {"ultimate": True, "index": 0})
        self.assertEqual(t.to_act, "0")
        self.assertTrue(t.players[1].notes)
        self.assertFalse(t.view_for("0")["career"]["notes"])
        t.act("0", "raise", 40)
        self.assertFalse(t.legal_actions("1")["canRaise"])
        hidden = game("judge", "oracle", preview="ghost")
        advance(hidden, "turn")
        for ultimate in (True, False):
            self.assertFalse(hidden.options(hidden.players[1], ultimate)["choices"])

    def test_director_cannot_buy_a_position_already_held(self):
        t = game("director", "director")
        self.assertFalse(t.options(t.players[0], False)["choices"])
        t.act("0", "call")
        t.use_skill("1", {"ultimate": False, "index": 0})
        t.act("1", "check")
        self.assertEqual(t.to_act, "0")
        self.assertEqual(t.phase, "flop")

    def test_judge_can_check_an_earlier_actor_but_not_a_future_one(self):
        t = game("judge", "judge", "judge")
        advance(t, "flop")
        self.assertFalse(t.options(t.players[1], False)["choices"])
        t.act("1", "check")
        self.assertEqual(t.view_for("2")["career"]["skills"][0]["choices"], ["验词 · seat1"])
        t.use_skill("2", {"ultimate": False, "index": 0})
        self.assertIn("两对", t.players[2].notes[0])
        self.assertNotIn("两对", t.players[1].notes[0])
        self.assertFalse(t.players[0].notes)

    def test_boxer_cannot_open_an_arena_after_a_raise(self):
        t = game("judge", "boxer")
        t.act("0", "raise", 60)
        for ultimate in (True, False):
            self.assertFalse(t.options(t.players[1], ultimate)["choices"])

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

    def test_ferry_choice_does_not_change_connection_or_deal_to_bots_who_leave(self):
        t = CareerTable("ferry")
        for seat in range(4):
            t.add_player(str(seat), seat=seat, is_bot=seat == 2)
        t.start_hand(range(52))
        key = t.question.key
        t.answer("2", key, 0)
        t.player("3").connected = False
        for pid in ("0", "1"):
            t.answer(pid, key, 1)
        t.resolve_question()  # The disconnected player's default choice is to sail.

        self.assertEqual([p.id for p in t.players if p.in_hand], ["0", "1"])
        self.assertFalse(t.player("3").connected)
        self.assertTrue(t.player("2").connected)
        self.assertEqual(t.player("2").cards, [])
        self.assertEqual(t.pot, 30)
        advance(t, "showdown")
        self.assertEqual(sum(p.chips for p in t.players) + t.bank, 4240)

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
