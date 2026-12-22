"""Shared starting ranges and showdown estimates using only visible cards."""

from collections import Counter
from itertools import combinations
from random import Random


RANKS = "23456789TJQKA"

# Illustrative 50 BB first-in ranges, not solver outputs. Later seats add hands.
UTG = set("AA KK QQ JJ TT 99 88 77 66 55 44 AKs AQs AJs ATs A9s A8s A7s A6s A5s A4s A3s A2s "
          "KQs KJs KTs K9s QJs QTs JTs T9s 98s 87s AKo AQo AJo KQo".split())
HJ = UTG | set("33 Q9s J9s ATo KJo QJo".split())
CO = HJ | set("22 K8s K7s K6s K5s Q8s J8s T8s 97s 76s 65s 54s A9o A8o KTo QTo JTo".split())
LATE = CO | set("K4s K3s K2s Q7s Q6s Q5s J7s T7s 96s 86s 75s 64s A7o A6o A5o A4o K9o Q9o J9o T9o".split())
BTN = LATE | set("Q4s Q3s Q2s J6s J5s T6s 95s 85s 74s 53s 43s A3o A2o K8o K7o Q8o J8o T8o 98o 87o".split())
OPEN = {"UTG": UTG, "HJ": HJ, "CO": CO, "BTN": BTN, "SB": LATE}
PREMIUM = {"AA", "KK", "QQ", "AKs", "AKo"}
RERAISE_LATE = PREMIUM | {"JJ", "TT", "AQs", "AQo", "AJs", "KQs"}


def hand_code(cards):
    high, low = sorted((c % 13 for c in cards), reverse=True)
    suffix = "" if high == low else "s" if cards[0] // 13 == cards[1] // 13 else "o"
    return RANKS[high] + RANKS[low] + suffix


def _straight(ranks):
    if 14 in ranks:
        ranks = [*ranks, 1]
    for i in range(len(ranks) - 4):
        if ranks[i] - ranks[i + 4] == 4:
            return ranks[i]


def _simulation_score(cards):
    """Rank five to seven cards directly without enumerating five-card subsets."""
    counts = Counter(c % 13 + 2 for c in cards)
    ranks = sorted(counts, reverse=True)
    suits = [c // 13 for c in cards]
    for suit in range(4):
        if suits.count(suit) >= 5:
            flush = sorted((c % 13 + 2 for c in cards if c // 13 == suit), reverse=True)
            high = _straight(flush)
            # With seven cards a flush cannot coexist with quads or a full house.
            return (8, high) if high else (5, *flush[:5])
    groups = sorted(ranks, key=counts.get, reverse=True)
    first = groups[0]
    if counts[first] == 4:
        return 7, first, max(r for r in ranks if r != first)
    if counts[first] == 3 and counts[groups[1]] >= 2:
        return 6, first, groups[1]
    high = _straight(ranks)
    if high:
        return 4, high
    if counts[first] == 3:
        return 3, *groups[:3]
    if counts[groups[1]] == 2:
        return 2, first, groups[1], max(groups[2:])
    if counts[first] == 2:
        return 1, *groups[:4]
    return 0, *ranks[:5]


def _equity(hole, board, opponents, draws):
    fixed = _simulation_score(hole + board) if len(board) == 5 else None
    points = count = 0
    for draw in draws:
        count += 1
        runout = board + list(draw[opponents * 2:])
        hero = fixed or _simulation_score(hole + runout)
        tied = 1
        for i in range(0, opponents * 2, 2):
            score = _simulation_score([draw[i], draw[i + 1], *runout])
            if score > hero:
                break
            tied += score == hero
        else:
            points += 1 / tied
    return points / count, count


def equity_vs_random(hole, board, opponents):
    """Deal disjoint holdings on one common runout. Split ties among all winners."""
    unseen = [c for c in range(52) if c not in hole and c not in board]
    if len(board) == 5 and opponents == 1:
        draws = combinations(unseen, 2)
    else:
        rng = Random(bytes([opponents, *sorted(hole), *sorted(board)]))
        draws = (rng.sample(unseen, opponents * 2 + 5 - len(board)) for _ in range(320))
    return _equity(hole, board, opponents, draws)


def equity_vs_ranges(hole, board, ranges):
    """Weight a bettor toward stronger hands on the street where they bet."""
    unseen = [c for c in range(52) if c not in hole and c not in board]
    rng = Random(bytes([len(ranges), *sorted(hole), *sorted(board)]))
    hands = [(pair, hand_code(pair)) for pair in combinations(unseen, 2)]
    pools = [([pair for pair, code in hands if code in allowed] if allowed else [], board[:street], weight)
             for allowed, street, weight in ranges]

    def holding(pool, used):
        if pool:
            for _ in range(8):
                a, b = rng.choice(pool)
                if a not in used and b not in used:
                    return a, b
        return rng.sample([c for c in unseen if c not in used], 2)

    def draw():
        used = []
        for pool, seen, weight in pools:
            if rng.random() < 0.15:
                pair = holding(None, used)
            elif weight > 1:
                choices = (holding(pool, used) for _ in range(weight))
                pair = max(choices, key=lambda cards: _simulation_score([*cards, *seen]))
            else:
                pair = holding(pool, used)
            used.extend(pair)
        if len(board) < 5:
            used.extend(rng.sample([c for c in unseen if c not in used], 5 - len(board)))
        return used

    return _equity(hole, board, len(ranges), (draw() for _ in range(160)))[0]
