"""Pure coaching rules: inputs are decision-time facts, never a live table or its deck."""

from collections import Counter

from .poker import ROYAL_FLUSH, draw_hint, hand_name, hand_score
from .strategy import BTN, CO, HJ, OPEN, PREMIUM, RERAISE_LATE, UTG, equity_vs_random, hand_code

OPEN_TIPS = {
    "UTG": "枪口位身后有五人，弱非同花大牌容易被更高踢脚压制，优先强对子和高张同花牌。",
    "HJ": "前面已弃牌，但身后还有 CO 和按钮位能用位置施压。比枪口位略放宽，仍要防再加注。",
    "CO": "关煞位只剩按钮和两盲未行动，可增加同花连张。按钮若跟注，翻牌后你会在他之前行动。",
    "BTN": "前面都已弃牌，只需通过两盲。按钮翻牌后最后行动，可以用更宽的范围争夺盲注。",
    "SB": "只剩大盲，但翻牌后你先行动。用略大的尺度开池，避免给大盲太便宜的价格。",
}


def texture(board):
    if not board:
        return "翻牌前"
    ranks = {c % 13 + 2 for c in board}
    tags = []
    if len(ranks) != len(board):
        tags.append("公对")
    if 14 in ranks:
        ranks.add(1)
    suits = max(Counter(c // 13 for c in board).values())
    if suits >= 3:
        tags.append("同花可能")
    elif suits == 2 and len(board) < 5:
        tags.append("两张同花色")
    if any(len(ranks.intersection(range(low, low + 5))) >= 3 for low in range(1, 11)):
        tags.append("顺子可能")
    return " · ".join(tags) or "干燥牌面"


def preflop_plan(spot):
    """Return preferred actions, raise-to size and reasoning for the current betting line."""
    pos, bb = spot["position"], spot["bb"]
    code = hand_code(spot["hole"])
    raises, callers = spot["raises"], spot["callers"]
    if not raises:
        if not callers and pos in OPEN:
            inside = code in OPEN[pos]
            size = round(bb * (3 if pos == "SB" else 2.5))
            tip = f"{code} {'在' if inside else '不在'} {pos} 的参考开池范围内。{OPEN_TIPS[pos]}"
            return (["raise"], size, tip) if inside else (["fold"], None, tip)
        if code in UTG:
            size = (3 + callers + int(pos in ("SB", "BB"))) * bb
            return ["raise"], size, f"前面有 {callers} 人只补齐大盲。用强牌加大隔离尺度，减少便宜看翻牌的人数。"
        if not spot["call"]:
            return ["check"], None, "大盲可以免费进翻牌。面对多人跛入，不必用边缘牌把底池做大。"
        if code in CO and (code.endswith("s") or len(code) == 2):
            return ["call", "fold"], None, "已有玩家跛入。小对子和同花连张可低成本看翻牌，但要考虑身后有人加注的风险。"
        return ["fold"], None, "有人跛入不代表可以跟任何牌。避免用容易被压制的弱牌进入多人底池。"

    raiser = spot["raiser"]
    late = raiser in ("CO", "BTN", "SB")
    target = spot["bet"] + spot["call"]
    if raises >= 2 or target >= 10 * bb:
        context = f"面对 {raiser} 的 {raises + 1}-bet" if raises >= 2 else f"面对 {raiser} 的大额开池"
        if code in PREMIUM:
            return ["raise", "call"], spot["stack"] + spot["bet"], f"{context}，范围应明显收紧。强对子和 AK 可考虑用剩余筹码施压。"
        if code in {"JJ", "TT", "AQs", "KQs"} and target <= 12 * bb:
            return ["call", "fold"], None, f"{context}，若能结束本轮行动可以考虑跟注，仍有人可能反加时更谨慎。"
        return ["fold"], None, f"{context}，对手的范围通常较强，不要把对随机牌的权益当成真实胜率。"
    if code in (RERAISE_LATE if late else PREMIUM):
        size = target * ((3 if pos not in ("SB", "BB") or raiser == "SB" else 4) + callers)
        tip = "已有跟注者，可用强牌挤压，避免多人廉价入池。" if callers else "对开池者再加注（3-bet）取价值；翻牌后先行动时通常需要更大的尺度。"
        return ["raise", "call"], size, f"面对 {raiser} 的开池。{tip}"
    if pos == "BB" and target <= 3 * bb:
        defend = BTN if late else CO
        tip = f"大盲已投入 1BB，面对 {raiser} 的小尺度开池，"
        tip += "还有跛入者可以反加。" if spot["behind"] else "跟注可结束本轮。"
        if callers:
            tip += "多人入池改善了价格，但弱踢脚更容易被压制。"
        else:
            tip += "后位开池通常较宽，可以扩大防守。" if late else "前位开池通常较紧，优先防守同花牌和对子。"
        if code in (CO if late else UTG):
            return ["call"], None, tip
        return (["call", "fold"] if code in defend else ["fold"]), None, tip
    playable = code in (HJ if late else UTG) and target <= 4 * bb
    if pos == "SB":
        tip = "小盲翻牌后最先行动，身后大盲还能挤压。优先用强牌再加注，减少边缘跟注。"
        if playable and code in {"JJ", "TT", "99", "AQs", "AJs", "KQs", "AQo", "A5s", "A4s"}:
            return ["raise", "fold"], target * (4 + callers), tip
        return ["fold"], None, tip
    tip = f"{raiser} 已开池。{'有跟注者时，更重视能做成强牌的组合。' if callers else '不要直接沿用无人入池时的开池范围。'}"
    if spot["behind"]:
        tip += f" 身后还有 {spot['behind']} 人能反加。"
    return (["call", "fold"] if playable else ["fold"]), None, tip


def postflop_plan(spot, equity, required, draw, surface):
    multi = spot["opponents"] > 1
    last = spot["inPosition"]
    cost, pot = spot["call"], spot["pot"]
    if len(spot["board"]) == 5 and hand_score(spot["board"]) == ROYAL_FLUSH:
        return ["call" if cost else "check"], None, "公共牌已是皇家同花顺，所有在局者平分底池。不要弃掉你的一份。"
    value = equity >= 0.75
    if cost:
        if equity + 0.055 < required:
            return ["fold"], None, "即使对随机牌，权益也明显低于跟注门槛。没有足够的后续补偿时优先弃牌。"
        if equity >= 0.85 and spot["maxRaiseTo"] is not None:
            size = spot["bet"] + cost + round((pot + cost) * 0.7)
            return ["raise", "call"], size, "有价值加注空间。先想哪些更弱的牌会跟注，若只能留下强牌，跟注也能保留对手的诈唬。"
        margin = 0.12 if multi or spot["behind"] else 0.07
        if equity < required + margin or (multi and not draw and equity < 0.38):
            return ["fold", "call"], None, "价格不是唯一依据。对手下注的范围通常比随机牌强，后面有人能反加时，边缘牌更难实现权益。"
        return ["call"], None, ("河牌已没有补牌机会。考虑下注者会用哪些更弱的牌下注，以及后面是否有人跟注。"
                                if len(spot["board"]) == 5 else "价格有一定余量。先计划面对下一街大注时，哪些牌面可以继续。")
    if value:
        size = round(pot * (0.67 if multi or surface != "干燥牌面" else 0.33))
        return ["raise", "check"], size, "先找出会付钱的较弱牌。多人或湿润牌面可加大尺度，干燥牌面可用小注。"
    if multi:
        if last and draw and spot["opponents"] == 2:
            return ["check", "raise"], round(pot / 2), f"两人都已过牌。你有{draw}，后位可免费看一张；若下注半诈唬，需要两家都弃牌才会直接赢池。"
        return ["check"], None, f"要直接赢池，得让 {spot['opponents']} 名对手都弃牌。多人底池优先控池，减少无听牌的持续下注。"
    if draw and equity < 0.55:
        return ["check", "raise"], round(pot / 2), f"{draw}。可以过牌控池，若能迫使更好的牌弃掉，也可考虑半诈唬。"
    if last and spot["preflopRaiser"] == spot["position"] and len(spot["board"]) == 3 and surface == "干燥牌面":
        return ["raise", "check"], round(pot / 3), "你是翻牌前的最后加注者，且在后位。干燥牌面可考虑小额持续下注，也要保留过牌范围。"
    if last and equity > 0.54:
        return ["check", "raise"], round(pot / 3), "后位有一定摊牌价值，可以过牌控池，也可小注向较弱成牌取价值。"
    return ["check"], None, "先过牌保留摊牌价值。不要因为前面没人下注，就用所有弱牌去诈唬。"


def review_action(spot):
    """Use only the cards and actions visible at the time the decision was made."""
    hole, board, cost, pot = (spot[k] for k in ("hole", "board", "call", "pot"))
    equity, samples = equity_vs_random(hole, board, spot["opponents"])
    required = cost / (pot + cost)
    surface, draw = texture(board), draw_hint(hole, board)
    action = spot["action"]
    opening = not board and not spot["raises"] and not spot["callers"] and spot["position"] in OPEN
    if not cost and action == "fold":
        actions, sizing, tip = ["check"], None, "过牌不花筹码，弃牌却放弃了全部底池权益。优先过牌。"
    elif not board:
        actions, sizing, tip = preflop_plan(spot)
    else:
        actions, sizing, tip = postflop_plan(spot, equity, required, draw, surface)
    if "raise" in actions and spot["maxRaiseTo"] is None:
        actions, sizing = [a for a in actions if a != "raise"], None
        tip = "面对全下，已不能再加注。考虑对手会用哪些牌推入全部筹码，再对照跟注门槛。"
    if sizing is not None:
        sizing = max(spot["minRaiseTo"], min(spot["maxRaiseTo"], sizing))
    oversized = action == "raise" and sizing and spot["amount"] > sizing * 1.8
    if oversized:
        tip += " 这次尺度偏大，试着用较小的投入实现同一目标。"
    status = "choice" if len(actions) > 1 else "match"
    if action not in actions or oversized:
        status = "review"
    if action == "raise" and not spot["allInOpponents"]:
        risk = spot["amount"] - spot["bet"]
        tip += f" 若被跟后必输，冒险 {risk} 争 {pot}，至少需所有对手同时弃牌 {risk / (risk + pot):.1%} 才保本。"
    elif action == "raise":
        tip += " 已有人全下，即使其余人都弃牌，也仍要摊牌争夺主池。"
    return {
        **spot, "texture": surface, "equity": round(equity * 100, 1), "samples": samples,
        "made": hand_name(hand_score(hole + board)) if board else hand_code(hole),
        "required": round(required * 100, 1) if cost else None, "draw": draw,
        "suggestions": actions, "sizing": sizing, "tip": tip, "status": status,
        "openingRange": sorted(OPEN[spot["position"]]) if opening else None,
    }


def decision_hint(spot):
    cost, pot = spot["call"], spot["pot"]
    if not spot["board"]:
        if not spot["raises"]:
            if not spot["callers"]:
                return OPEN_TIPS[spot["position"]]
            option = "免费过牌" if not cost else "低成本跟注"
            return f"{spot['callers']} 人跛入。比较{option}和加注隔离，考虑翻牌后谁先行动。"
        if spot["raises"] > 1:
            context = f"{spot['raiser']} 打出 {spot['raises'] + 1}-bet。重新评估对手的强牌范围。"
        elif spot["callers"]:
            context = f"{spot['raiser']} 开池，{spot['callers']} 人跟注。比较跟注进入多人池和再加注挤压的代价。"
        elif spot["position"] == "BB":
            context = f"面对 {spot['raiser']} 开池，防守大盲时只算需要再补的筹码。"
        else:
            context = f"{spot['raiser']} 已开池，考虑对方的位置和开池范围。"
    elif cost:
        context = f"{spot['raiser']} 下注，注意还有 {spot['behind']} 人待行动。" if spot["behind"] else "跟注即可结束本轮行动。"
    elif spot["opponents"] >= 2:
        return "多人底池不要自动持续下注。想想哪些更弱的牌会跟，哪些更强的牌会弃。"
    else:
        return "可以免费过牌。若选择下注，先想一手会跟注的更弱牌，或一手会被打跑的更强牌。"
    return f"{context} 补 {cost} 争 {pot}，若无人再投入，需 {cost / (pot + cost):.1%} 权益。"
