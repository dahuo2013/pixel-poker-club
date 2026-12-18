import unittest

from backend.catalog import GameError, SUITS, face
from backend.party import PartyTable


def game(count=2, stacks=()):
    t = PartyTable()
    for i in range(count):
        p = t.add_player(str(i), f"玩家{i}", seat=i)
        if i < len(stacks):
            p.chips = stacks[i]
    t.start_hand(range(52))
    return t


def advance(t, phase):
    while t.active and t.phase != phase:
        t.act(t.to_act, "check" if t.legal_actions(t.to_act)["canCheck"] else "call")
    assert t.phase == phase


class PartyTests(unittest.TestCase):
    def test_detect_actor_and_reset(self):
        t = game()
        detect = {"skill": "detect", "target": "0"}
        with self.assertRaises(GameError):
            t.use_skill("0", detect)
        advance(t, "flop")
        for pid, target in [("0", "1"), ("1", "1")]:
            with self.assertRaises(GameError):
                t.use_skill(pid, {"skill": "detect", "target": target})
        t.use_skill("1", detect)
        suits = " ".join(SUITS[c // 13] for c in t.players[0].cards)
        self.assertEqual(t.view_for("1")["party"]["notes"], [f"玩家0 的花色：{suits}"])
        self.assertEqual(t.view_for("1")["players"][0]["cards"], [None, None])
        self.assertTrue(t.view_for("0")["party"]["warned"])
        self.assertFalse(t.view_for("0")["party"]["notes"])
        for data in [{"skill": "seer"}, {"skill": "actor", "effect": "wild"}]:
            with self.assertRaises(GameError):
                t.use_skill("1", data)
        before = t.deck.copy()
        t.use_skill("1", {"skill": "actor", "effect": "seer"})
        self.assertEqual(t.deck, before)
        self.assertEqual(t.view_for("0")["players"][1]["effect"]["text"], "占卜师窥探了未来")
        self.assertEqual(t.players[1].energy, 0)
        advance(t, "showdown")
        t.start_hand()
        self.assertEqual(t.players[1].energy, 3)
        self.assertFalse(t.view_for("0")["party"]["warned"])
        self.assertFalse(t.view_for("1")["party"]["notes"])

    def test_prediction_survives_redraws(self):
        t = game(3)
        advance(t, "flop")
        future = t.deck[-2]
        t.use_skill("1", {"skill": "seer"})
        self.assertEqual(t.view_for("1")["party"]["notes"], ["转牌：" + face(future)])
        self.assertFalse(t.view_for("2")["party"]["notes"])
        t.act("1", "check")
        for i in (2, 0):
            top = t.deck[-1]
            discard = t.players[i].cards[0]
            t.use_skill(str(i), {"skill": "redraw", "card": 0})
            self.assertEqual(t.players[i].cards[0], top)
            self.assertTrue(t.events[-1].endswith("明弃 " + face(discard)))
            self.assertEqual(t.view_for("1")["players"][i]["cards"], [None, None])
            t.act(str(i), "check")
        self.assertEqual(t.board[3], future)

    def test_lie_detector(self):
        for cards, answer in [([12, 23], "否"), ([12, 1], "是")]:
            t = game()
            advance(t, "turn")
            t.board = [25, 14, 29, 37]
            t.players[0].cards = cards
            t.use_skill("1", {"skill": "lie", "target": "0"})
            self.assertEqual(t.players[1].notes[-1], f"玩家0 此刻两对及以上：{answer}")
            self.assertFalse(t.players[0].notes)

    def test_secret_amounts_and_debits_are_private_until_call(self):
        t = game(4)
        advance(t, "turn")
        before = t.view_for("2")["players"]
        for amount in (81, 19):
            with self.assertRaises(GameError):
                t.use_skill("1", {"skill": "magic", "amount": amount})
        t.use_skill("1", {"skill": "magic", "amount": 47})
        hidden = t.view_for("2")
        self.assertEqual(hidden["pot"], 80)
        self.assertIsNone(hidden["currentBet"])
        self.assertIsNone(hidden["legal"]["callAmount"])
        self.assertEqual(hidden["party"]["risk"], 80)
        self.assertFalse(any("47" in entry["text"] for entry in hidden["log"]))
        with self.assertRaises(GameError):
            t.act("2", "raise", 94)
        t.act("2", "call")
        self.assertEqual(t.view_for("2")["currentBet"], 47)
        for i in (1, 2):
            seen = t.view_for("2")["players"][i]
            masked = t.view_for("3")["players"][i]
            self.assertEqual((seen["chips"], seen["totalBet"], seen["payments"][-1]["amount"]), (933, 67, 47))
            for key in ("chips", "bet", "totalBet", "payments", "allIn"):
                self.assertEqual(masked[key], before[i][key])
            self.assertEqual(masked["lastAction"]["type"], "magic" if i == 1 else "blindCall")
        t.act("3", "fold")
        t.act("0", "call")
        self.assertEqual(t.pot, 221)
        self.assertFalse(t.view_for("0")["party"]["blind"])
        self.assertIn("已跟 47", t.players[0].notes[-1])
        short = game(2, [1000, 50])
        advance(short, "turn")
        with self.assertRaises(GameError):
            short.use_skill("1", {"skill": "magic", "amount": 30})

    def test_bluff_and_tax(self):
        for fold in [True, False]:
            t = game()
            advance(t, "flop")
            with self.assertRaises(GameError):
                t.use_skill("1", {"skill": "bluff", "card": 2})
            t.use_skill("1", {"skill": "bluff", "card": 1})
            self.assertEqual(t.view_for("0")["players"][1]["cards"], [None, t.players[1].cards[1]])
            t.act("1", "raise", 70)
            if fold:
                t.act("0", "fold")
                self.assertEqual(t.players[1].chips, 1030)
            else:
                advance(t, "showdown")
            self.assertEqual(sum(p.chips for p in t.players), 2010 if fold else 2000)
        t = game()
        advance(t, "flop")
        t.use_skill("1", {"skill": "tax"})
        t.act("1", "raise", 20)
        self.assertFalse(t.legal_actions("0")["canRaise"])
        with self.assertRaises(GameError):
            t.act("0", "raise", 40)
        t.act("0", "call")
        self.assertTrue(t.legal_actions("1")["canRaise"])

    def test_insurance_and_bounty(self):
        t = game(2, [200, 100])
        with self.assertRaises(GameError):
            t.use_skill("0", {"skill": "insurance", "action": "call"})
        t.players[0].cards, t.players[1].cards = [0, 14], [12, 25]
        t.deck = [34, 8, 20, 4, 5, 29, 9, 41]
        t.use_skill("0", {"skill": "insurance", "action": "raise"})
        t.use_skill("1", {"skill": "insurance", "action": "call"})
        self.assertEqual((t.pot, t.players[0].chips, t.players[1].chips), (200, 135, 200))
        t = game()
        t.use_skill("0", {"skill": "bounty", "target": "1"})
        self.assertTrue(t.view_for("1")["players"][1]["wanted"])
        t.act("0", "raise", 60)
        t.act("1", "fold")
        self.assertEqual([p.chips for p in t.players], [1060, 940])
        t = game(4)
        t.use_skill("3", {"skill": "bounty", "target": "0"})
        t.act("3", "raise", 60)
        while t.active:
            t.act(t.to_act, "fold")
        self.assertEqual(t.players[0].chips, 1000)

    def test_swap_and_forced_contributions(self):
        t = game(3)
        before = [p.cards.copy() for p in t.players]
        t.use_skill("0", {"skill": "swap", "target": "2"})
        for i in (0, 2):
            self.assertEqual(len(set(before[i]) & set(t.players[i].cards)), 1)
            self.assertEqual(t.view_for("1")["players"][i]["cards"], [None, None])
        self.assertCountEqual(sum(before, []), [c for p in t.players for c in p.cards])
        t = game(4, [1000, 22, 1000, 1000])
        t.act("3", "fold")
        t.use_skill("0", {"skill": "wild"})
        self.assertEqual(t.pot, 122)
        self.assertEqual(t.legal_actions("0")["callAmount"], 20)
        self.assertTrue(t.players[1].all_in)
        self.assertEqual([p["totalBet"] for p in t.view_for("0")["players"]], [40, 22, 60, 0])
        self.assertEqual([x["amount"] for x in t.players[1].payments], [10, 12])
        advance(t, "showdown")
        self.assertEqual(len(t.result["pots"]), 2)
        self.assertEqual(sum(p.chips for p in t.players), 3022)
