from math import floor
from secrets import choice, randbelow

from .catalog import CATALOG
from .poker import evaluate_hand

STYLES = (("小雨", 1), ("老海", 3), ("玛格丽特", 6), ("阿哲", 2), ("老K", 7),
          ("林夏", 4), ("奥蒂斯", 5), ("普丽娅", 8), ("老海的徒弟", 3))


def bot_profile(players, index):
    used = {p.name for p in players}
    name, character = next((item for item in STYLES if item[0] not in used), STYLES[index % len(STYLES)])
    return {"name": name, "avatar": {"character": character}}


def try_party_skill(table, player):
    if randbelow(100) >= 20:
        return
    options, _ = table.options(player)
    skills = [key for key in options if key != "insurance"]
    if not skills:
        return
    skill = choice(skills)
    option = options[skill]
    table.use_skill(player.id, {
        "skill": skill, "target": choice(option["targets"]) if option.get("targets") else None,
        "card": randbelow(2), "effect": choice(list(CATALOG["EFFECTS"])), "amount": option.get("min"),
    })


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


def choose_bot_action(table):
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
        category = evaluate_hand(player.cards + board).score[0]
        strength = min(0.96, 0.2 + category * 0.18 + high / 150)
    roll = randbelow(100) / 100
    if table.secret:
        return ("call" if roll < strength + 0.18 else "fold"), None
    price = legal["callAmount"] / max(1, table.pot + legal["callAmount"])
    if legal["canCall"] and price > strength * 0.65 and roll > strength * 0.8:
        return "fold", None
    if legal["canRaise"] and strength > 0.53 and roll < 0.19:
        target = table.current_bet + max(table.big_blind, floor(table.pot * 0.45))
        return "raise", min(legal["maxRaiseTo"], max(legal["minRaiseTo"], target))
    return normal, None
