import random
import unittest
from unittest.mock import patch

from backend.bots import choose_bot_action
from backend.catalog import GameError
from backend.poker import distribute_pots, draw_hint, evaluate_hand, hand_score, shuffled_deck
from backend.seats import hand_positions
from backend.strategy import PREMIUM, equity_vs_ranges
from backend.table import Player, PokerTable


def cards(names):
    return ["cdhs".index(suit) * 13 + "23456789TJQKA".index(rank) for rank, suit in names.split()]


def game(count, stacks=None):
    table = PokerTable()
    for seat in range(count):
        p = table.add_player(str(seat), seat=seat)
        if stacks and seat in stacks:
            p.chips = stacks[seat]
    table.start_hand()
    return table


class PokerTests(unittest.TestCase):
    def test_ranks_and_draws(self):
        self.assertEqual(len(set(shuffled_deck())), 52)
        self.assertEqual(evaluate_hand(cards("As Ks Qs Js Ts 2h 3d")).name, "皇家同花顺")
        self.assertEqual(evaluate_hand(cards("As 2d 3h 4c 5s Kc Qd")).score, (4, 5))
        self.assertEqual(evaluate_hand(cards("As Ad Ah Ks Kd Kh 2c")).score, (6, 14, 13))
        self.assertGreater(evaluate_hand(cards("As Ad Kh Qc 9s 4c 2d")).score,
                           evaluate_hand(cards("Ac Ah Kd Jc 9h 4d 2s")).score)
        with self.assertRaises(ValueError):
            evaluate_hand(cards("As As Qs Js Ts"))
        for hole, board, hint in (
            ("Ah Kh", "2h 7h 9c", "同花听牌"), ("9s Tc", "Jd Qh 2c", "两头顺听牌"),
            ("9s Jc", "Td Kh 2c", "卡顺听牌"), ("Ah 2c", "3d 4h Kc", "卡顺听牌"),
            ("9s Tc", "Jd Qh Kc", ""), ("Ah Kh", "2h 7h 9c 3d 4s", ""),
        ):
            self.assertEqual(draw_hint(cards(hole), cards(board)), hint)
        self.assertEqual(draw_hint([None, None], cards("2h 7h 9c")), "")

    def test_sixth_community_card_can_make_competing_hands(self):
        for deal, expected in (
            ("Ac Ad Ah As 3s 5s 7s Ks", (7, 14, 13)),
            ("Qc Qd Qs Jd Js As 4s 7s", (6, 12, 11)),
            ("5s 5c 5h 5d As 2s 3s 4s", (8, 5)),
            ("3h 3d 8d Tc 8s 3s 8h Ts", (6, 8, 10)),
        ):
            self.assertEqual(hand_score(cards(deal)), expected)
            self.assertEqual(evaluate_hand(cards(deal)).score, expected)

    def test_main_side_and_odd_split_pots(self):
        players = [Player(str(i), "", {}, i, 0, in_hand=True, folded=i == 3, total_bet=bet, cards=cards(hand))
                   for i, (bet, hand) in enumerate([(50, "As Ad"), (100, "Ks Kd"), (150, "Qs Qd"), (150, "3s 5d")])]
        payouts, pots, winning = distribute_pots(players, cards("2c 4d 7h 9s Jc"), 0)
        self.assertEqual(list(payouts.values()), [200, 150, 100, 0])
        self.assertEqual([pot["amount"] for pot in pots], [200, 150, 100])
        for p in players[:3]:
            self.assertEqual(winning[p.id][0]["cards"], p.cards + cards("7h 9s Jc"))
        for p in players[:3]:
            p.total_bet = 1
        players[2].folded = True
        board = cards("Ac Kc Qc Jc Tc")
        payouts, _, winning = distribute_pots(players[:3], board, 0)
        self.assertEqual(list(payouts.values()), [1, 2, 0])
        self.assertEqual(winning["0"][0]["cards"], board)

    def test_blinds_legal_actions_and_streets(self):
        t = game(3)
        self.assertEqual((t.to_act, t.pot), ("0", 30))
        for args in [("1", "call"), ("0", "check"), ("0", "raise", 21), ("0", "raise", True)]:
            with self.assertRaises(GameError):
                t.act(*args)
        t.act("0", "call")
        t.act("1", "call")
        self.assertTrue(t.legal_actions("2")["canCheck"])
        t.act("2", "check")
        self.assertEqual((t.phase, t.to_act, len(t.board), t.pot, t.current_bet), ("flop", "1", 3, 60, 0))
        self.assertTrue(all(p.bet == 0 for p in t.players))

    def test_heads_up_totals_and_debits_survive_settlement(self):
        t = game(2)

        def balances():
            return [(p["bet"], p["totalBet"], [x["amount"] for x in p["payments"]])
                    for p in t.view_for("0")["players"]]

        self.assertEqual((t.dealer_seat, t.to_act), (0, "0"))
        self.assertEqual(balances(), [(10, 10, [10]), (20, 20, [20])])
        t.act("0", "raise", 60)
        t.act("1", "call")
        self.assertEqual(balances(), [(0, 60, [10, 50]), (0, 60, [20, 40])])
        t.act("1", "raise", 20)
        t.act("0", "call")
        while t.active:
            t.act(t.to_act, "check")
        self.assertEqual(balances(), [(0, 80, [10, 50, 20]), (0, 80, [20, 40, 20])])
        self.assertEqual(t.pot, 160)
        for winner in t.result["winners"]:
            self.assertEqual(winner["cards"], list(evaluate_hand(t.player(winner["id"]).cards + t.board).cards))
        t.start_hand()
        self.assertEqual((t.dealer_seat, t.to_act), (1, "1"))
        self.assertEqual(balances(), [(20, 20, [20]), (10, 10, [10])])

    def test_short_all_ins_and_cumulative_reopening(self):
        t = game(3, {1: 150})
        t.act("0", "raise", 100)
        t.act("1", "raise", 150)
        t.act("2", "call")
        self.assertFalse(t.legal_actions("0")["canRaise"])
        with self.assertRaises(GameError):
            t.act("0", "raise", 300)
        t.act("0", "call")
        self.assertEqual(t.phase, "flop")
        t = game(4, {0: 150, 1: 180})
        for pid, amount in [("3", 100), ("0", 150), ("1", 180)]:
            t.act(pid, "raise", amount)
        t.act("2", "call")
        self.assertTrue(t.legal_actions("3")["canRaise"])
        self.assertEqual(t.legal_actions("3")["minRaiseTo"], 260)
        t = game(2, {1: 5})
        self.assertEqual((t.phase, t.pot, sum(p.chips for p in t.players)), ("showdown", 10, 1005))

    def test_refund_and_uncontested_privacy(self):
        t = game(3)
        self.assertNotIn("deck", t.view_for("0"))
        self.assertEqual(t.view_for("0")["players"][1]["cards"], [None, None])
        t.act("0", "raise", 100)
        t.act("1", "fold")
        t.act("2", "fold")
        view = t.view_for("1")
        self.assertEqual((t.pot, t.players[0].chips), (50, 1030))
        self.assertEqual(view["players"][0]["cards"], [None, None])
        self.assertEqual([p["totalBet"] for p in view["players"]], [20, 10, 20])
        self.assertEqual(t.result["winners"][0]["cards"], [])

    def test_waiting_players_leave_and_seating(self):
        t = game(3)
        new = t.add_player("new")
        self.assertFalse(new.in_hand)
        t.leave("1")
        self.assertEqual(t.to_act, "0")
        t.act("0", "call")
        t.act("2", "check")
        self.assertEqual(t.to_act, "2")
        while t.active:
            t.act(t.to_act, "check")
        t.start_hand()
        self.assertIsNone(t.player("1"))
        self.assertTrue(new.in_hand)
        fresh = PokerTable()
        seats = [fresh.add_player(str(i)).seat for i in range(10)]
        self.assertEqual(seats[:3], [0, 4, 6])
        self.assertEqual(seats[-1], 5)
        with self.assertRaises(GameError):
            fresh.add_player("extra")

    def test_full_table_frees_departures_after_accounting_for_their_bets(self):
        t = game(10)
        t.act("3", "raise", 60)
        t.act("4", "call")
        for seat in (5, 6, 7, 8, 9, 0, 1, 2):
            t.leave(str(seat))
        self.assertEqual(t.pot, 150)
        self.assertEqual(len(t.players), 10)
        t.leave("4")
        self.assertEqual(t.result["pot"], 150)
        self.assertEqual(t.player("3").chips, 1090)
        self.assertEqual([p.id for p in t.players], ["3"])
        t.add_player("new")
        t.start_hand()
        self.assertTrue(t.player("new").in_hand)

    @patch("backend.bots.randbelow")
    def test_easy_retains_basic_decisions(self, roll):
        t = game(2)
        t.players[0].cards = cards("As Ac")
        roll.return_value = 5
        self.assertEqual(choose_bot_action(t, "easy"), ("raise", 40))
        roll.return_value = 80
        self.assertEqual(choose_bot_action(t, "easy"), ("call", None))
        self.assertEqual(choose_bot_action(t, "medium"), ("raise", 50))
        t.act("0", "raise", 500)
        t.players[1].cards = cards("2s 3c")
        self.assertEqual(choose_bot_action(t, "easy"), ("fold", None))

    def test_position_and_blind_defense_change_bot_play(self):
        t = game(6)
        t.player(t.to_act).cards = cards("As 9d")
        self.assertEqual(choose_bot_action(t), ("fold", None))
        for _ in range(3):
            t.act(t.to_act, "fold")
        t.player(t.to_act).cards = cards("As 9d")
        self.assertEqual(choose_bot_action(t), ("raise", 50))
        t.act(t.to_act, "raise", 50)
        t.act(t.to_act, "fold")
        t.player(t.to_act).cards = cards("Qs Qh")
        self.assertEqual(choose_bot_action(t, "hard"), ("raise", 200))
        t.player(t.to_act).cards = cards("Ac Kc")
        t.act(t.to_act, "call")
        t.board = cards("2s 5c 7d")
        t.player(t.to_act).cards = cards("9s 3c")
        self.assertEqual(choose_bot_action(t, "medium"), ("check", None))

    def test_positions_include_folds_not_mid_hand_arrivals(self):
        t = PokerTable()
        for seat in (8, 2, 5, 0):
            t.add_player(str(seat), seat=seat)
        t.dealer_seat = 5
        t.start_hand()
        t.act(t.to_act, "fold")
        t.add_player("waiting", seat=7)
        self.assertEqual(hand_positions(t.players, t.dealer_seat),
                         {"8": "BTN", "0": "SB", "2": "BB", "5": "CO"})

    def test_hard_squeezes_and_respects_short_stacks(self):
        t = game(5, {2: 120})
        t.act(t.to_act, "fold")
        t.act(t.to_act, "raise", 50)
        t.act(t.to_act, "call")
        t.act(t.to_act, "fold")
        t.player(t.to_act).cards = cards("As Qd")
        self.assertEqual(choose_bot_action(t, "medium"), ("call", None))
        self.assertEqual(choose_bot_action(t, "hard"), ("raise", 120))
        t.act(t.to_act, "raise", 120)
        t.player(t.to_act).cards = cards("Ad Ac")
        t.act(t.to_act, "fold")
        t.player(t.to_act).cards = cards("Ks Kd")
        self.assertEqual(choose_bot_action(t, "hard"), ("call", None))

    @patch("backend.bots.randbelow", return_value=50)
    def test_hard_uses_visible_actions_not_hidden_cards(self, _roll):
        t = game(3)
        t.act("0", "raise", 50)
        t.act("1", "call")
        t.act("2", "call")
        t.board = cards("2s 6s 9s")
        t.player("1").cards = cards("As Ks")
        decision = choose_bot_action(t, "hard")
        self.assertEqual(decision, ("raise", 135))
        t.player("0").cards = cards("9d 9h")
        t.player("2").cards = cards("3c 4c")
        t.deck.reverse()
        self.assertEqual(choose_bot_action(t, "hard"), decision)
        board = cards("Ts Js Qs Ks As")
        self.assertAlmostEqual(equity_vs_ranges(cards("3d 4d"), board, [(PREMIUM, 5, 3)] * 5), 1 / 6)

    def test_random_games_preserve_chips_and_cards(self):
        rng = random.Random(937)
        t = game(10)
        for _ in range(70):
            total = sum(p.chips + p.total_bet for p in t.players)
            for _ in range(500):
                if not t.active:
                    break
                legal = t.legal_actions(t.to_act)
                roll = rng.random()
                if legal["canRaise"] and roll > 0.83:
                    t.act(t.to_act, "raise", rng.randint(legal["minRaiseTo"], legal["maxRaiseTo"]))
                elif legal["canCall"] and roll < 0.15:
                    t.act(t.to_act, "fold")
                else:
                    t.act(t.to_act, "check" if legal["canCheck"] else "call")
                self.assertEqual(sum(p.chips + p.total_bet for p in t.players), total)
                visible = t.board + [c for p in t.players for c in p.cards]
                self.assertEqual(len(set(visible)), len(visible))
            self.assertEqual(sum(p.chips for p in t.players), total)
            for p in t.players:
                if not p.chips:
                    t.rebuy(p.id)
            t.start_hand()
