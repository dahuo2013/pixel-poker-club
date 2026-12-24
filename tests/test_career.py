import json
import unittest

from backend.bots import STYLES
from backend.career import CareerTable
from backend.catalog import EVENTS, ROLES, GameError, face, faces
from backend.game_room import Room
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
    def test_bot_names_follow_the_reveal_even_with_a_pre_deal_vote(self):
        table = CareerTable("feast")
        table.add_player("host", "Guest", role="reader")
        room = Room("TEST", table, "host", True, 2000)
        room.add_bots(9)
        aliases = {role["characterName"] for role in ROLES.values()}
        regulars = {name for name, _ in STYLES}
        room.start_next()
        table.answer_bots()
        waiting = table.view_for("host")
        self.assertTrue(all(not p["role"] for p in waiting["players"] if p["isBot"]))
        snapshot = json.dumps(waiting, ensure_ascii=False)
        for name in aliases | regulars:
            self.assertNotIn(name, snapshot)

        table.answer("host", table.question.key, 0)
        active = table.view_for("host")
        bots = [p for p in active["players"] if p["isBot"]]
        names = {p["name"] for p in bots}
        self.assertEqual(len(names), len(bots))
        for bot in bots:
            self.assertEqual(bot["name"], ROLES[bot["role"]]["characterName"])
            self.assertNotIn(bot["name"], regulars)
        self.assertEqual({row["name"] for row in active["career"]["ranking"]}, names | {"Guest"})

    def test_charge_or_cast_and_lock_redraws(self):
        t = game("twin", "reader", preview=None)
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
        t = game("reader", "alchemy", preview=None)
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
            t = game("boxer", "reader", preview=None)
            self.assertEqual(t.options(t.players[0], False)["cost"], 1)
            t.use_skill("0", {"ultimate": False, "index": 0})
            self.assertEqual(t.view_for("1")["players"][0]["cards"], [None, None])
            t.answer("1", t.question.key, accept)
            self.assertEqual(t.view_for("1")["players"][0]["cards"][0], t.players[0].cards[0] if accept else None)
            self.assertEqual(t.players[0].energy, 2 - accept)
            self.assertEqual(t.players[0].chips, 990 - 20 * accept)
            self.assertEqual(t.pot, 30)
            self.assertFalse(t.options(t.players[0], False)["choices"])
            advance(t, "showdown")
            self.assertEqual(sum(p.chips for p in t.players), 2000 + 60 * accept)
            self.assertEqual(sum(p.prize_won for p in t.players), 60 * accept)
            self.assertEqual(t.player("0").prize_left, 240 - 60 * accept)
            self.assertEqual(t.bank, 120)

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

    def test_low_can_wait_for_the_flop_to_split(self):
        t = game("reader", "low")
        t.player("1").cards = [12, 19]
        advance(t, "flop")
        t.use_skill("1", {"ultimate": True, "index": 0})
        self.assertTrue(t.low)
        self.assertFalse(t.legal_actions("1")["canRaise"])

    def test_small_card_challenge_uses_personal_money_not_event_money(self):
        for cards, reward in [([0, 11], 60), ([0, 12], 120)]:
            t = game("low", "reader")
            t.players[0].cards = cards
            t.players[1].cards = [27, 28]
            t.use_skill("0", {"ultimate": False, "index": 0})
            self.assertEqual(t.view_for("1")["players"][0]["cards"], [0, None])
            advance(t, "river")
            t.board = [13, 26, 39, 8, 23]
            advance(t, "showdown")
            self.assertEqual(t.bank, 120)
            self.assertEqual(t.players[0].prize_left, 240 - reward)
            self.assertEqual(t.players[0].chips, 1020 + reward)

    def test_fold_win_and_remaining_prize_cap_survive_hand_change(self):
        t = game("low", "low")
        t.bank = 0
        p = t.player("0")
        p.cards = [0, 12]
        p.prize_left = 40
        t.use_skill("0", {"ultimate": False, "index": 0})
        t.act("0", "raise", 80)
        t.act("1", "fold")
        self.assertEqual((p.prize_won, p.prize_left, p.chips), (40, 0, 1060))
        self.assertEqual(t.player("1").prize_left, 240)
        self.assertEqual(t.view_for("0")["career"]["prizeWon"], 40)
        t.start_hand()
        self.assertEqual((p.prize_won, p.prize_left), (0, 0))

    def test_low_showdown_protection_requires_original_cards_and_never_exceeds_loss(self):
        for change, fold, prize in [(False, False, 20), (True, False, 0), (False, True, 0)]:
            t = game("low", "reader")
            t.player("0").cards, t.player("1").cards = [0, 19], [12, 25]
            t.use_skill("0", {"ultimate": False, "index": 0})
            advance(t, "river")
            t.board = [3, 15, 30, 47, 48]
            if change:
                t.player("0").cards[1] = 6
            t.act("1", "check")
            t.act("0", "fold" if fold else "check")
            self.assertEqual(t.player("0").prize_won, prize)
            self.assertEqual(t.player("0").chips, 980 + prize)

    def test_third_card_does_not_expose_a_replacement_or_pay_the_original_hand_bonus(self):
        for choice, expected in [(1, [None, None]), (2, [1, None])]:
            t = game("low", "reader", preview="third")
            p = t.player("0")
            p.cards = [0, 1]
            t.use_skill("0", {"ultimate": False, "index": 1})
            advance(t, "flop")
            key = t.question.key
            t.answer("0", key, choice)
            t.answer("1", key, 0)
            self.assertEqual(t.view_for("1")["players"][0]["cards"], expected)
            t.act("1", "fold")
            self.assertEqual(p.prize_won, 0)

    def test_oracle_cannot_raise_on_foreknowledge_or_predict_a_hidden_river(self):
        t = game("reader", "oracle")
        advance(t, "turn")
        t.use_skill("1", {"ultimate": True, "index": 0})
        self.assertEqual(t.to_act, "0")
        self.assertTrue(t.players[1].notes)
        self.assertFalse(t.view_for("0")["career"]["notes"])
        t.act("0", "raise", 40)
        self.assertFalse(t.legal_actions("1")["canRaise"])
        hidden = game("reader", "oracle", preview="ghost")
        advance(hidden, "turn")
        for ultimate in (True, False):
            self.assertFalse(hidden.options(hidden.players[1], ultimate)["choices"])

    def test_oracle_can_see_a_card_before_deciding_on_a_call(self):
        t = game("oracle", "reader")
        advance(t, "turn")
        t.act("1", "raise", 100)
        expected = t.deck[-2]
        t.use_skill("0", {"ultimate": True, "index": 0})
        self.assertIn(face(expected), t.player("0").notes[-1])
        self.assertEqual(t.legal_actions("0")["callAmount"], 100)
        self.assertFalse(t.legal_actions("0")["canRaise"])
        t.act("0", "call")
        self.assertEqual(t.board[4], expected)

    def test_time_reopens_a_real_bet_then_moves_last_on_the_next_street(self):
        t = game("reader", "time", "dealer")
        advance(t, "flop")
        t.use_skill("1", {"ultimate": False, "index": 0})
        t.act("2", "check")
        t.act("0", "check")
        self.assertTrue(t.legal_actions("1")["canRaise"])
        t.act("1", "raise", 40)
        t.act("2", "call")
        t.act("0", "call")
        self.assertEqual((t.phase, t.to_act), ("turn", "2"))
        t.act("2", "check")
        t.act("0", "raise", 60)
        t.act("1", "call")
        self.assertEqual(t.to_act, "2")

    def test_time_insurance_covers_only_actual_showdown_loss_up_to_eight_blinds(self):
        for bet, second_river, cover in [(40, 33, 60), (400, 33, 160), (40, 37, 0)]:
            t = game("dealer", "time")
            advance(t, "turn")
            t.player("0").cards, t.player("1").cards = [12, 25], [11, 24]
            t.board = [0, 15, 31, 47]
            t.deck[-4:] = [second_river, 6, 1, 7]
            t.use_skill("1", {"ultimate": True, "index": 0})
            t.act("1", "raise", bet)
            t.act("0", "call")
            advance(t, "showdown")
            self.assertEqual(t.player("1").prize_won, cover)
            self.assertEqual(t.result["pot"], (bet + 20) * 2)
            self.assertEqual(sum(p.chips + p.prize_left for p in t.players), 2240)

    def test_special_runouts_cannot_stack_or_insure_a_fold(self):
        for role in ("time", "storm"):
            for event in ("ghost", "double"):
                t = game("reader", role, preview=event)
                advance(t, "turn")
                self.assertFalse(t.options(t.player("1"), True)["choices"])
        t = game("storm", "time")
        advance(t, "turn")
        t.use_skill("1", {"ultimate": True, "index": 0})
        t.act("1", "check")
        self.assertFalse(t.options(t.player("0"), True)["choices"])
        t.act("0", "raise", 100)
        t.act("1", "fold")
        self.assertEqual(t.player("1").prize_won, 0)

    def test_old_roles_merge_without_exposing_private_reads(self):
        t = game("judge", "director", "dealer")
        self.assertEqual([p.role for p in t.players], ["reader", "time", "dealer"])
        advance(t, "turn")
        t.act("1", "check")
        t.act("2", "raise", 80)
        t.use_skill("0", {"ultimate": True, "index": 1})
        seen = faces(t.player("2").cards)
        self.assertIn(seen, t.view_for("0")["career"]["notes"][0])
        self.assertNotIn(seen, json.dumps(t.view_for("1"), ensure_ascii=False))
        self.assertEqual(t.view_for("0")["players"][2]["cards"], [None, None])
        self.assertIn("看了", t.player("2").notes[-1])
        self.assertFalse(t.legal_actions("0")["canRaise"])

    def test_reader_checks_an_unacted_opponent_and_compares_visible_strength(self):
        t = game("dealer", "reader", "oracle")
        advance(t, "flop")
        t.board = [0, 14, 29]
        t.player("0").cards, t.player("1").cards = [7, 20], [11, 24]
        t.player("1").path = 0
        t.use_skill("1", {"ultimate": False, "index": 0})
        self.assertIn("一对", t.player("1").notes[-1])
        self.assertIn("你领先", t.player("1").notes[-1])
        self.assertFalse(t.player("2").notes)
        self.assertTrue(t.legal_actions("1")["canRaise"])

    def test_storm_second_card_counts_only_for_the_ultimate_and_pays_once(self):
        for first, second, normal in [(2, 26, 0), (27, 26, 120)]:
            t = game("storm", "storm")
            advance(t, "turn")
            t.deck[-3:] = [second, first, 4]
            t.use_skill("1", {"ultimate": True, "index": 2})
            t.act("1", "check")
            t.use_skill("0", {"ultimate": False, "index": 2})
            t.act("0", "check")
            self.assertEqual(t.board[4:], [first, second])
            self.assertEqual([p.chips for p in t.players], [980, 980])
            t.act("1", "fold")
            self.assertEqual([p.prize_won for p in t.players], [normal, 160])
            self.assertEqual(sum(p.chips + p.prize_left for p in t.players), 2480)

    def test_mirror_pays_for_the_chosen_line_only(self):
        for fake, steal, prize in [(False, False, 60), (False, True, 0), (True, False, 0), (True, True, 120)]:
            t = game("reader", "mirror")
            advance(t, "flop")
            t.player("0").cards, t.player("1").cards = [10, 23], [12, 25]
            t.use_skill("1", {"ultimate": False, "index": 0})
            t.answer("1", t.question.key, 2 if fake else 0)
            if steal:
                t.act("1", "raise", 60)
                t.act("0", "fold")
            else:
                advance(t, "river")
                t.board = [0, 14, 30, 45, 48]
                advance(t, "showdown")
            self.assertEqual(t.player("1").prize_won, prize)

    def test_mirror_pressure_only_counts_folds_after_the_bluff_bet(self):
        for early, prize in [(True, 0), (False, 60)]:
            t = game("reader", "mirror", "dealer")
            advance(t, "flop")
            if early:
                t.act("1", "check")
                t.act("2", "fold")
                t.act("0", "raise", 20)
            t.use_skill("1", {"ultimate": False, "index": 0})
            t.answer("1", t.question.key, 2)
            t.act("1", "raise", 60)
            if not early:
                t.act("2", "fold")
            advance(t, "showdown")
            self.assertEqual(t.player("1").prize_won, prize)

    def test_boxer_cannot_open_an_arena_after_a_raise(self):
        t = game("reader", "boxer")
        t.act("0", "raise", 60)
        for ultimate in (True, False):
            self.assertFalse(t.options(t.players[1], ultimate)["choices"])

    def test_mirror_choices_are_private(self):
        t = game("reader", "mirror")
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
        t = game("time", "reader", "dealer", preview="auction")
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

    def test_public_auction_slot_does_not_reveal_a_blind_redraw(self):
        for path in (0, 1):
            t = game("reader", "dealer", preview="auction")
            t.player("1").path = path
            advance(t, "flop")
            auction = t.question
            t.answer("0", auction.key, 0)
            t.answer("1", auction.key, 1)
            t.answer("1", t.question.key, 0)
            self.assertEqual(t.view_for("0")["players"][1]["cards"], [auction.cards[0], None])
            t.use_skill("1", {"ultimate": False, "index": 0})
            self.assertEqual(t.view_for("0")["players"][1]["cards"], [None, None])
            if path == 0:
                chosen = t.question.preview_cards[1]
                t.answer("1", t.question.key, 1)
                self.assertEqual(t.view_for("0")["players"][1]["cards"], [chosen, None])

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
        t = game("time", "reader")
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
        t = game("oracle", "reader", preview="ghost")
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
        t = game("twin", "reader", preview=None)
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
                evolving = t.question.title == "第二幕 · 职业进化"
                if evolving:
                    t.players[0].energy = 0
                    t.players[0].ultimate = True
                t.resolve_question()
                if evolving:
                    self.assertEqual(t.players[0].energy, 4)
                    self.assertTrue(t.players[0].ultimate)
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
