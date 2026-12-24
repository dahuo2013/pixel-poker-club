from collections import Counter, defaultdict
from dataclasses import dataclass
from itertools import combinations
from operator import itemgetter
from random import SystemRandom

from .seats import order_after

HAND_NAMES = ("高牌", "一对", "两对", "三条", "顺子", "同花", "葫芦", "四条", "同花顺")
ROYAL_FLUSH = (8, 14)


@dataclass(frozen=True)
class Hand:
    score: tuple[int, ...]
    cards: tuple[int, ...]
    name: str


def shuffled_deck():
    deck = list(range(52))
    SystemRandom().shuffle(deck)
    return deck


def _straight(ranks):
    if 14 in ranks:
        ranks = [*ranks, 1]
    for i in range(len(ranks) - 4):
        if ranks[i] - ranks[i + 4] == 4:
            return ranks[i]


def hand_score(cards):
    """Score five to eight dealt cards without selecting the physical winning five."""
    counts = Counter(c % 13 + 2 for c in cards)
    ranks = sorted(counts, reverse=True)
    suits = [c // 13 for c in cards]
    flush = None
    for suit in range(4):
        if suits.count(suit) >= 5:
            flush = sorted((c % 13 + 2 for c in cards if c // 13 == suit), reverse=True)
            if high := _straight(flush):
                return 8, high
            break

    # With a sixth community card a flush can coexist with quads or a full house.
    groups = sorted(ranks, key=counts.get, reverse=True)
    first, second = groups[0], groups[1]
    if counts[first] == 4:
        return 7, first, max(r for r in ranks if r != first)
    if counts[first] == 3 and counts[second] >= 2:
        # Two triples plus a higher pair are possible with eight cards.
        return 6, first, max(r for r in groups[1:] if counts[r] >= 2)
    if flush:
        return 5, *flush[:5]
    if high := _straight(ranks):
        return 4, high
    if counts[first] == 3:
        return 3, *groups[:3]
    if counts[second] == 2:
        return 2, first, second, max(groups[2:])
    if counts[first] == 2:
        return 1, *groups[:4]
    return 0, *ranks[:5]


def hand_name(score):
    return "皇家同花顺" if score == ROYAL_FLUSH else HAND_NAMES[score[0]]


def evaluate_hand(cards):
    if not 5 <= len(cards) <= 8 or len(set(cards)) != len(cards):
        raise ValueError("A hand must contain five to eight unique cards.")
    # Preserve the first matching combination in deal order for card highlighting.
    score, best = max(((hand_score(c), c) for c in combinations(cards, 5)), key=itemgetter(0))
    return Hand(score, best, hand_name(score))


def low_rank(card):
    return (card + 1) % 13 + 1


def low_hand(cards):
    by_rank = {}
    for card in cards:
        rank = low_rank(card)
        if rank <= 8:
            by_rank.setdefault(rank, card)
    if len(by_rank) < 5:
        return None
    ranks = sorted(by_rank)[:5][::-1]
    return Hand(tuple(-r for r in ranks), tuple(by_rank[r] for r in ranks), "低牌 " + "-".join(map(str, ranks)))


def distribute_pots(players, board, dealer_seat, *, second=None, low=False, bonus=0):
    payouts = {p.id: 0 for p in players}
    hands = {p.id: evaluate_hand(p.cards + board) for p in players if p.live}
    alternate = {}
    if second or low:
        for p in players:
            if p.live:
                hand = low_hand(p.cards + board) if low else evaluate_hand(p.cards + second)
                if hand:
                    alternate[p.id] = hand
    pots = []
    winning = defaultdict(dict)

    def award(eligible, amount, ranking, label, board_id):
        if not amount:
            return
        if not eligible:
            raise RuntimeError("A pot has no eligible winner.")
        best = max(ranking[p.id].score for p in eligible)
        winners = [p for p in eligible if ranking[p.id].score == best]
        winners.sort(key=order_after(dealer_seat))
        share, remainder = divmod(amount, len(winners))
        for i, p in enumerate(winners):
            paid = share + (i < remainder)
            payouts[p.id] += paid
            if paid:
                hand = ranking[p.id]
                winning[p.id][label] = {"board": board_id, "name": label + hand.name, "cards": list(hand.cards)}
        pot = {"amount": amount, "winners": [p.id for p in winners]}
        if label:
            pot["label"] = label
        pots.append(pot)

    previous = 0
    for level in sorted({p.total_bet for p in players if p.total_bet}):
        contributors = [p for p in players if p.total_bet >= level]
        amount = (level - previous) * len(contributors) + (0 if previous else bonus)
        eligible = [p for p in contributors if p.id in hands]
        others = [p for p in eligible if p.id in alternate]
        half = amount // 2 if others else 0
        award(eligible, amount - half, hands, "甲·" if second else "高·" if low else "", "main")
        award(others, half, alternate, "" if low else "乙·", "main" if low else "second")
        previous = level
    return payouts, pots, {key: list(value.values()) for key, value in winning.items()}


def draw_hint(cards, board):
    if len(cards) != 2 or None in cards or not 3 <= len(board) <= 4:
        return ""
    all_cards = cards + board
    hints = []
    if 4 in Counter(c // 13 for c in all_cards).values():
        hints.append("同花听牌")
    ranks = {c % 13 + 2 for c in all_cards}
    if 14 in ranks:
        ranks.add(1)
    open_ended = inside = False
    for low in range(1, 11):
        missing = set(range(low, low + 5)) - ranks
        if not missing:
            break
        if len(missing) == 1:
            if (low in missing and low < 10) or (low + 4 in missing and low >= 2):
                open_ended = True
            else:
                inside = True
    else:
        if open_ended or inside:
            hints.append("两头顺听牌" if open_ended else "卡顺听牌")
    return " · ".join(hints)
