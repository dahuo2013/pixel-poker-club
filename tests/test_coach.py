import unittest
from random import Random

from backend.catalog import GameError
from backend.coach import CoachTable
from backend.coach_advice import preflop_plan
from backend.poker import evaluate_hand
from backend.seats import POSITIONS
from backend.strategy import _simulation_score, equity_vs_random


def game(position="UTG", deck=None):
    t = CoachTable("hero", position)
    t.add_player("hero")
    for i in range(5):
        t.add_player(f"bot{i}", is_bot=True)
    t.start_hand(deck)
    return t


def act(t, action, amount=None):
    t.act(t.to_act, action, amount)


def fold_to_hero(t):
    while t.active and t.to_act != t.student:
        act(t, "fold")


class CoachTests(unittest.TestCase):
    def test_training_requires_six_and_only_one_student(self):
        t = CoachTable("hero")
        t.add_player("hero")
        t.add_player("bot", is_bot=True)
        with self.assertRaises(GameError):
            t.start_hand()
        for i in range(4):
            t.add_player(f"other{i}")
        with self.assertRaises(GameError):
            t.start_hand()

    def test_positions_follow_actual_seats_not_join_order(self):
        t = game()
        for position in ("UTG", "BB", "SB", "BTN", "CO", "HJ"):
            self.assertEqual(t.positions["hero"], position)
            self.assertEqual(t.positions[t.to_act], "UTG")
            self.assertEqual(t.pot, 30)
            view = t.view_for("hero")
            self.assertCountEqual([p["position"] for p in view["players"]], POSITIONS)
            for p in view["players"]:
                self.assertEqual(p["bet"], {"SB": 10, "BB": 20}.get(p["position"], 0))
                if p["id"] != "hero":
                    self.assertEqual(p["cards"], [None, None])
            while t.active:
                act(t, "fold")
            self.assertEqual(sum(p.chips for p in t.players), 6000)
            t.start_hand()
        self.assertEqual(t.positions["hero"], "UTG")

    def test_unopened_ranges_depend_on_position_even_after_folds(self):
        for position, action, behind in [("UTG", "fold", 5), ("BTN", "raise", 2)]:
            t = game(position)
            fold_to_hero(t)
            t.player("hero").cards = [12, 20]  # A9o
            spot = t.snapshot(t.player("hero"), t.legal_actions("hero"))
            self.assertEqual(preflop_plan(spot)[0], [action])
            self.assertEqual(spot["behind"], behind)
            self.assertEqual(spot["opponents"], behind)
            self.assertEqual(spot["inPosition"], position == "BTN")
            self.assertEqual(t.view_for("hero")["coach"]["position"], position)
            self.assertNotIn("coach", t.view_for("bot0"))

    def test_late_open_squeeze_and_big_blind_defense(self):
        t = game("BB")
        for _ in range(2):
            act(t, "fold")
        act(t, "raise", 50)
        act(t, "call")
        act(t, "fold")
        p = t.player("hero")
        p.cards = [12, 25]
        spot = t.snapshot(p, t.legal_actions(p.id))
        self.assertEqual((spot["raiser"], spot["callers"], spot["behind"]), ("CO", 1, 0))
        self.assertIn("挤压", t.view_for("hero")["coach"]["hint"])
        self.assertEqual(preflop_plan(spot)[:2], (["raise", "call"], 250))
        p.cards = [8, 7]
        self.assertIn("call", preflop_plan(t.snapshot(p, t.legal_actions(p.id)))[0])

    def test_limp_then_three_bet_and_all_in_preserve_action_context(self):
        t = game("CO")
        act(t, "call")
        act(t, "fold")
        self.assertIn("跛入", t.view_for("hero")["coach"]["hint"])
        act(t, "raise", 80)
        act(t, "raise", 1000)
        act(t, "fold")
        act(t, "call")
        act(t, "fold")
        self.assertIn("3-bet", t.view_for("hero")["coach"]["hint"])
        act(t, "call")
        first, last = t.history[0]["decisions"]
        self.assertEqual((first["callers"], first["behind"]), (1, 3))
        self.assertEqual((last["opponents"], last["allInOpponents"], last["behind"]), (2, 2, 0))
        self.assertEqual(last["activePositions"], ["BB", "BTN"])
        self.assertNotIn("raise", last["suggestions"])
        self.assertEqual(last["board"], [])
        self.assertEqual(len(t.board), 5)
        t.start_hand()
        self.assertTrue(all(p.chips + p.bet == 1000 for p in t.players))

    def test_six_way_to_three_way_decisions_are_frozen_before_actions(self):
        t = game(deck=range(52))
        with self.assertRaises(GameError):
            t.act("hero", "check")
        t.act("hero", "raise", 50)
        for move in ("call", "fold", "fold", "fold", "call"):
            act(t, move)
        self.assertEqual(t.positions[t.to_act], "BB")
        self.assertEqual(t.view_for("hero")["coach"]["reviews"], [])
        act(t, "raise", 80)
        t.act("hero", "call")
        act(t, "fold")
        act(t, "raise", 100)
        t.act("hero", "fold")
        report = t.history[0]
        self.assertEqual(report["net"], -130)
        first, second, third = report["decisions"]
        self.assertEqual((first["position"], first["pot"], first["call"], first["required"]), ("UTG", 30, 20, 40))
        self.assertEqual([s["opponents"] for s in report["decisions"]], [5, 2, 1])
        self.assertEqual([len(s["board"]) for s in report["decisions"]], [0, 3, 4])
        self.assertEqual(second["line"], [("BB", "raise", 80)])
        self.assertEqual(second["behind"], 1)
        self.assertEqual(second["preflopRaiser"], "UTG")
        self.assertEqual(second["required"], round(80 / (160 + 80 + 80) * 100, 1))
        self.assertTrue(third["inPosition"])
        self.assertFalse(second["inPosition"])
        self.assertIsNone(second["openingRange"])
        self.assertEqual(t.view_for("hero")["coach"]["reviews"], [report])

    def test_no_hindsight_and_history_limit(self):
        t = game()
        t.player("hero").cards = [12, 25]
        t.act("hero", "raise", 500)
        while t.active:
            act(t, "fold")
        first = t.history[0]["decisions"][0]
        other = game(deck=range(52))
        other.player("hero").cards = [12, 25]
        other.act("hero", "raise", 500)
        act(other, "raise", 1000)
        fold_to_hero(other)
        other.act("hero", "fold")
        self.assertEqual(first, other.history[0]["decisions"][0])
        self.assertEqual(first["status"], "review")
        self.assertEqual(first["sizing"], 50)
        self.assertEqual(other.history[0]["decisions"][1]["suggestions"], ["call"])
        for _ in range(10):
            t.start_hand()
            while t.active:
                act(t, "fold")
        self.assertEqual([h["hand"] for h in t.history], list(range(11, 1, -1)))

    def test_equity_is_a_share_against_all_active_opponents(self):
        board = [47, 48, 49, 50, 51]
        self.assertEqual(equity_vs_random([0, 1], board, 1), (0.5, 990))
        self.assertAlmostEqual(equity_vs_random([0, 1], board, 5)[0], 1 / 6)
        self.assertEqual(equity_vs_random([50, 51], [47, 48, 49, 0, 1], 5)[0], 1)
        self.assertLess(equity_vs_random([12, 25], [], 5)[0], equity_vs_random([12, 25], [], 1)[0])

    def test_simulation_scores_match_game_at_showdown(self):
        rng = Random(913)
        hands = [
            [12, 0, 1, 2, 3, 16, 29],     # wheel straight flush
            [3, 16, 29, 6, 19, 32, 12],   # two sets
            [2, 15, 28, 41, 5, 18, 12],   # quads with a higher singleton kicker
            [3, 16, 4, 17, 5, 18, 12],    # three pairs
        ]
        for cards in hands + [rng.sample(range(52), size) for size in (6, 7, 8) for _ in range(100)]:
            self.assertEqual(_simulation_score(cards), evaluate_hand(cards).score, cards)

    def test_bot_uses_position_and_avoids_a_walk_for_student(self):
        t = game("BB")
        t.player(t.to_act).cards = [12, 20]
        self.assertEqual(t.bot_action(), ("fold", None))
        for _ in range(3):
            act(t, "fold")
        t.player(t.to_act).cards = [12, 20]
        self.assertEqual(t.bot_action(), ("raise", 50))
        act(t, "fold")
        t.player(t.to_act).cards = [0, 18]
        act(t, *t.bot_action())
        self.assertTrue(t.legal_actions("hero")["canCheck"])
