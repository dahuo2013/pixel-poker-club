from math import floor
from secrets import randbelow

from .catalog import CATALOG
from .poker import ROYAL_FLUSH, draw_hint, hand_score
from .seats import SEAT_ORDER, hand_positions
from .strategy import BTN, CO, HJ, OPEN, PREMIUM, RERAISE_LATE, UTG, betting_line, equity_vs_ranges, hand_code

# Fill in physical seat order so a full practice table reads A1–A9 clockwise.
STYLES = tuple((CATALOG["CHARACTERS"][seat - 1]["name"], seat) for seat in SEAT_ORDER if seat)


def bot_profile(players, index):
    used = {p.avatar["character"] for p in players if p.is_bot}
    name, character = next((item for item in STYLES if item[1] not in used), STYLES[index % len(STYLES)])
    if any(p.name == name for p in players):
        name += " · AI"
    return {"name": name, "avatar": {"character": character}}


def try_career(table, player):
    if table.preview and table.hand_no == 1 and table.phase in ("preflop", "flop"):
        return
    if randbelow(100) > 32:
        return
    for ultimate in (True, False):
        choices = table.options(player, ultimate)["choices"]
        if not choices:
            continue
        if not ultimate and not player.ultimate and table.hand_no < 9 and randbelow(3):
            return
        a, b = (card % 13 for card in player.cards)
        if player.role == "twin" and not ultimate and (a == b or max(a, b) >= 9):
            return
        index = int(a < b) if player.role == "mirror" and ultimate else randbelow(len(choices))
        table.use_skill(player.id, {"ultimate": ultimate, "index": index})
        return


def basic_bot_action(table):
    player = table.player(table.to_act)
    legal = table.legal_actions(table.to_act)
    if not legal:
        raise RuntimeError("Bot has no legal action.")
    normal = "check" if legal["canCheck"] else "call"
    if table.preview and table.hand_no == 1 and table.phase == "preflop" and table.current_bet == table.big_blind:
        return normal, None
    high, low = sorted((c % 13 + 2 for c in player.cards), reverse=True)
    suited = player.cards[0] // 13 == player.cards[1] // 13
    board = table.visible_board
    if len(board) < 3:
        strength = 0.74 if high == low else (high + low) / 42 + (0.1 if suited else 0)
    else:
        category = hand_score(player.cards + board)[0]
        strength = min(0.96, 0.2 + category * 0.18 + high / 150)
    roll = randbelow(100) / 100
    price = legal["callAmount"] / max(1, table.pot + legal["callAmount"])
    if legal["canCall"] and price > strength * 0.65 and roll > strength * 0.8:
        return "fold", None
    if legal["canRaise"] and strength > 0.53 and roll < 0.19:
        target = table.current_bet + max(table.big_blind, floor(table.pot * 0.45))
        return "raise", min(legal["maxRaiseTo"], max(legal["minRaiseTo"], target))
    return normal, None


def _preflop(table, player, positions, price, hard):
    pos = positions[player.id]
    code = hand_code(player.cards)
    bb, target = table.big_blind, table.current_bet
    line = betting_line(table.hand_actions, "preflop", positions)
    callers = line["callers"]
    if not line["raises"]:
        opening = OPEN.get(pos, UTG)
        if callers:
            isolate = UTG
            if pos in ("BTN", "CO"):
                isolate = CO if hard and callers <= 2 else HJ
            if code in isolate:
                size = 3 + callers + int(pos in ("SB", "BB"))
                if hard and code in RERAISE_LATE:
                    size += 1
                return "raise", size * bb
            if code in CO and (len(code) == 2 or code.endswith("s")) and price <= 0.33:
                return "call", None
        elif code in opening:
            return "raise", round(bb * (3 if pos == "SB" else 2.5))
        return "fold", None

    raiser = line["raiser"]
    late = raiser in ("CO", "BTN", "SB")
    if line["raises"] >= 2 or target >= 8 * bb:
        if code in PREMIUM:
            if hard and target >= 24 * bb and code not in {"AA", "KK"}:
                return "call", None
            return "raise", min(player.chips + player.bet, max(3 * target, 20 * bb))
        if code in RERAISE_LATE and (target <= 11 * bb or price < 0.22):
            return "call", None
        if hard and price < 0.14 and code in CO:
            return "call", None
        return "fold", None

    if code in (RERAISE_LATE if hard and late else PREMIUM):
        out_of_position = pos in ("SB", "BB") and raiser != "SB"
        return "raise", target * ((4 if out_of_position else 3) + callers)
    if hard and late and not callers and code in {"A5s", "A4s"} and target <= 3 * bb and randbelow(100) < 28:
        return "raise", 4 * target
    if hard and pos == "BB" and target <= 2 * bb and late and price <= 0.25:
        if code.endswith("s") or code.startswith(("A", "K")):
            return "call", None
    if pos == "BB" and target <= 3 * bb:
        defend = BTN if late else CO
    elif pos == "SB" or target > 4 * bb:
        defend = RERAISE_LATE
    else:
        defend = HJ if late else UTG
    if code in defend and (price <= 0.45 or code in RERAISE_LATE):
        return "call", None
    return "fold", None


def _medium_postflop(table, player, opponents, price):
    board = table.visible_board
    score = hand_score(player.cards + board)
    draw = draw_hint(player.cards, board)
    pair = score[0] == 1 and any(c % 13 + 2 == score[1] for c in player.cards)
    top = pair and score[1] >= max(c % 13 + 2 for c in board)
    strong = score[0] >= 2 and (len(board) < 5 or score > hand_score(board))
    roll = randbelow(100)
    if price:
        if strong and roll < 35:
            return "raise", 0.6
        if strong or (top and price <= 0.36) or (pair and price < 0.2) or (draw and price <= 0.24):
            return "call", None
        return "fold", None
    if strong or (top and roll < 68) or (draw and len(opponents) == 1 and roll < 22):
        return "raise", 0.55
    return "check", None


def _opponent_ranges(table, positions, opponents):
    ranges = {}
    pressure = {}
    raises = 0
    for street, pid, action, _ in table.hand_actions:
        if street != "preflop":
            if action in ("raise", "call"):
                previous = pressure.get(pid, (0, 1))[1]
                weight = min(5, previous + 2) if action == "raise" else 2
                pressure[pid] = ({"flop": 3, "turn": 4, "river": 5}[street], weight)
            continue
        if action == "raise":
            raises += 1
            ranges[pid] = OPEN.get(positions[pid], UTG) if raises == 1 else RERAISE_LATE
        elif action == "call" and raises:
            ranges[pid] = UTG if raises > 1 else BTN if positions[pid] == "BB" else CO
    return [(ranges.get(p.id), *pressure.get(p.id, (0, 1))) for p in opponents]


def _hard_postflop(table, player, opponents, positions, price):
    board = table.visible_board
    ranges = _opponent_ranges(table, positions, opponents)
    equity = equity_vs_ranges(player.cards, board, ranges)
    raises = [(street, pid) for street, pid, action, _ in table.hand_actions if action == "raise"]
    bets = sum(street == table.phase for street, _ in raises)
    initiative = bool(raises and raises[-1][1] == player.id)
    last = not any(p.id in table.pending for p in opponents)
    multi = len(opponents) > 1
    draw = draw_hint(player.cards, board)
    roll = randbelow(100)
    if price:
        margin = (0.06 if multi else 0.02) + (0 if last else 0.04)
        if bets > 1 or price > 0.35:
            margin += 0.1
        if equity > (0.89 if bets > 1 else 0.77) and roll < 82:
            return "raise", 0.72
        if equity >= price + margin or (draw and equity >= price and price <= 0.25 and bets == 1):
            return "call", None
        return "fold", None

    if equity >= 0.6 or (last and not multi and equity > 0.56):
        return "raise", 0.9 if equity > 0.78 else 0.55
    if multi and equity >= 0.48 and hand_score(player.cards + board)[0] >= 2:
        return "raise", 0.5
    if not multi and not opponents[0].all_in:
        if draw and equity > 0.22 and roll < (48 if last else 24):
            return "raise", 0.6
        if initiative and table.phase == "flop" and roll < (64 if last else 40):
            return "raise", 0.33
        if last and equity < 0.18 and roll < 12:
            return "raise", 0.7
    return "check", None


def choose_bot_action(table, level="medium"):
    """Return an intent only. PokerTable.act validates and charges it like a human bet."""
    if level == "easy":
        return basic_bot_action(table)
    player = table.player(table.to_act)
    legal = table.legal_actions(player.id)
    opponents = [p for p in table.players if p.live and p is not player]
    cost = legal["callAmount"]
    # A short stack cannot win the part of a side pot above its own contribution.
    pot = sum(min(p.total_bet, player.total_bet + cost) for p in table.players) if cost else table.pot
    price = cost / (pot + cost)
    positions = hand_positions(table.players, table.dealer_seat)
    if table.phase == "preflop":
        action, target = _preflop(table, player, positions, price, level == "hard")
    else:
        if len(table.board) == 5 and hand_score(table.board) == ROYAL_FLUSH:
            return ("call" if cost else "check"), None
        if level == "hard":
            action, fraction = _hard_postflop(table, player, opponents, positions, price)
        else:
            action, fraction = _medium_postflop(table, player, opponents, price)
        if action == "raise":
            target = player.bet + cost + round((pot + cost) * fraction)
    if action == "raise" and legal["canRaise"]:
        return "raise", max(legal["minRaiseTo"], min(target, legal["maxRaiseTo"]))
    if legal["canCheck"]:
        return "check", None
    return ("fold" if action == "fold" else "call"), None
