from secrets import choice, randbelow

from .catalog import CATALOG, ROLES, SUITS, face, faces
from .poker import hand_name, hand_score, low_rank


def career_options(table, p, ultimate):
    cost = CATALOG["ULTIMATE_COST"] if ultimate else ROLES[p.role]["cost"] - int(p.discount)

    def unavailable(reason):
        return {"cost": cost, "choices": [], "reason": reason}

    if ultimate and p.ultimate:
        return unavailable("本场已发动大招")
    if not ultimate and p.cooldown and p.cooldown >= table.hand_no:
        return unavailable(f"冷却至第 {p.cooldown + 1} 手")
    if p.cast:
        return unavailable("本手已出招")
    if p.energy < cost:
        return unavailable(f"还差 {cost - p.energy} 点灵感")
    legal = table.legal_actions(p.id)
    if not legal:
        return unavailable("等待轮到你行动")

    first = p.last_acted_bet is None
    pre, flop, turn, river = (table.phase == phase for phase in ("preflop", "flop", "turn", "river"))
    available = not (table.low or table.flash or table.fork or table.event in ("ghost", "double"))
    predictable = (flop and table.event != "wheel") or (turn and table.event != "ghost")
    opponents = [q for q in table.players if q is not p and q.live]
    choices = []

    def add(label, value=None):
        choices.append((label, value))

    def cards(label):
        for i, c in enumerate(p.cards):
            add(f"{label} {face(c)}", i)

    match p.role:
        case "mirror":
            if ultimate and flop and first:
                cards("锁定")
            elif not ultimate and not pre:
                add("抽道具牌" if p.prize_left else "仅亮牌 · 奖金已领完")
        case "dealer":
            if ultimate and pre and first and table.event != "third":
                add("抽第三张")
            elif not ultimate and flop and first:
                cards("弃掉")
        case "twin" if pre and first and table.event != "third":
            add("再拿一副" if ultimate else "全部重抽")
        case "alchemy" if flop or turn:
            for i, c in enumerate(p.cards):
                if not ultimate and c % 13 <= 7:
                    add(f"转化 {face(c)}", (i, None))
                if ultimate:
                    for j, suit in enumerate(SUITS):
                        if c // 13 != j:
                            add(f"{face(c)} → {suit}", (i, j))
        case "reader":
            if ultimate and (turn or river):
                for other in opponents:
                    if not other.shown_cards.issuperset(other.cards):
                        add(f"看两张 · {other.name}", other)
            elif not ultimate and (flop or turn or (river and p.path == 1)):
                for other in opponents:
                    add(f"验牌 · {other.name}", other)
        case "oracle":
            if predictable:
                if ultimate:
                    add("预知并过牌" if legal["canCheck"] else "看清下一张 · 仅可跟或弃")
                else:
                    add("看转牌预兆" if flop else "看河牌预兆")
        case "time":
            if ultimate and turn and available:
                add(f"分两条河 · 最高补回 {table.prize(p, 'cover')}")
            elif not ultimate and (flop or turn) and first and not table.current_bet:
                if table.after_check or len(table.pending) < 2:
                    return unavailable("需身后还有玩家且本街无人留后手")
                add("过牌留后手 · 下街压轴")
        case "boxer" if pre and first and not table.arena and table.current_bet == table.big_blind:
            stake = (2 if ultimate else 1) * table.big_blind
            if p.chips <= stake + legal["callAmount"]:
                return unavailable("需留足跟注和擂台筹码")
            fighters = [q for q in opponents if q.chips > stake + table.current_bet - q.bet]
            if ultimate and fighters:
                add(f"全桌开擂 · 赞助 {table.prize(p, 'arena')}", fighters)
            elif not ultimate:
                for q in fighters:
                    for i, c in enumerate(p.cards):
                        add(f"邀 {q.name} · 应战亮 {face(c)}", (q, i))
        case "low":
            ranks = {low_rank(c) for c in p.cards}
            if ultimate:
                if len(ranks) != 2 or max(ranks) > 8:
                    return unavailable("需要两张不同的 A–8 低牌")
                if (pre or flop) and first and not table.event and not table.low:
                    add("开启高低分池")
            elif not p.prize_left:
                return unavailable("本场职业奖金已领完")
            elif pre and len(ranks) == 2:
                prize = table.prize(p, "both" if max(ranks) <= 8 else "single")
                for i, card in enumerate(p.cards):
                    if card % 13 <= 4 or max(ranks) <= 8:
                        add(f"亮出 {face(card)} · 赢池另奖 {prize}", i)
        case "storm":
            if ultimate and turn and available:
                if p.prize_left:
                    for i, suit in enumerate(SUITS):
                        add(f"双雷 {suit} · 命中 +{table.prize(p, 'flash')}", (i, None))
                else:
                    add("仅加发第六张 · 奖金已领完", (None, None))
            elif not ultimate and not p.prize_left:
                return unavailable("本场职业奖金已领完")
            elif not ultimate and predictable:
                if p.path == 0:
                    for i, color in enumerate("红黑"):
                        add(f"{color} · +{table.prize(p, 'color')}", (i, None))
                else:
                    for i, suit in enumerate(SUITS):
                        if p.path == 1:
                            add(f"{suit} 8–A · +{table.prize(p, 'exact')}", (i, True))
                            add(f"{suit} 2–7 · +{table.prize(p, 'exact')}", (i, False))
                        else:
                            add(f"{suit} · +{table.prize(p, 'suit')}", (i, None))
    if not choices:
        return unavailable("时机、目标或本手规则不符合")
    return {"choices": choices, "cost": cost}


def _draw(table):
    # Reserve the burn and the promised board card after an Oracle prediction.
    return table.deck.pop(-3 if table.predicted else -1)


def _choose_card(table, p, title, description, cards, labels, callback):
    table.ask(title, description, [p], labels, lambda answers: callback(answers[p.id]),
              seconds=10, preview_cards=cards)


def _mirror(table, p, ultimate, locked_slot):
    extra = _draw(table)
    if not ultimate:
        cards = p.cards + [extra]

        def display(i):
            p.fake = i == 2
            p.display = "亮牌 " + face(cards[i])
            p.notes.append("道具牌 · 下注后逼退对手" if p.fake else "真牌 · 争取摊牌赢池")
            table.announce(p.display, actor=p)

        description = (f"真牌摊牌赢池 +{table.prize(p, 'real')}。假牌逼退全桌 +{table.prize(p, 'fake')}，"
                       f"下注后有人弃牌、自己留到摊牌 +{table.prize(p, 'pressure')}。仅你知道真假。")
        labels = [f"{'假' if i == 2 else '真'} · {face(c)}" for i, c in enumerate(cards)]
        return _choose_card(table, p, "以假乱真", description, cards, labels, display)

    p.locked = True
    slot = 1 - locked_slot
    p.shown_cards.discard(p.cards[slot])
    cards = [p.cards[slot], extra]
    if randbelow(2):
        cards.reverse()
    p.display = "镜 " + " / ".join(map(face, cards))
    table.announce(p.display, actor=p)
    if p.path == 0:
        p.waiting_mirror = slot, cards
        return

    def keep(i):
        p.cards[slot] = cards[i]
        p.notes.append("镜中真牌 " + face(cards[i]))

    _choose_card(table, p, "镜中双生", f"已锁定 {face(p.cards[locked_slot])}。秘密留一张，另一张作废。",
                 cards, ["保留 " + face(c) for c in cards], keep)


def _dealer(table, p, ultimate, slot):
    p.locked = True
    if ultimate:
        p.extras = [_draw(table)]
        return
    p.shown_cards.discard(p.cards[slot])
    if p.path != 1:
        table.announce("弃掉 " + face(p.cards[slot]), actor=p)
    if p.path != 0:
        p.cards[slot] = _draw(table)
        return
    cards = [_draw(table), _draw(table)]

    def replace(i):
        p.cards[slot] = cards[i]
        p.shown_cards.add(cards[i])
        table.announce("换入 " + face(cards[i]), actor=p)

    _choose_card(table, p, "精挑细选", "选中的牌将公开。", cards, list(map(face, cards)), replace)


def _arena(table, p, ultimate, value, refund):
    stake = (2 if ultimate else 1) * table.big_blind
    tier = "arena" if ultimate else "duel"

    def fight(answers):
        group = [p] + [q for q in table.players if answers.get(q.id)]
        if len(group) < 2:
            refund("无人接战")
            table.announce("无人接战 · 不扣筹码", actor=p)
            return
        if not ultimate:
            p.shown_cards.add(p.cards[value[1]])
        for q in group:
            q.debit(stake)
        table.arena = group, stake, tier
        table.announce("擂台 " + "、".join(q.name for q in group), actor=p)

    table.ask("酒馆擂台", f"{p.name} 邀你另押 {stake}，胜方另分 {table.prize(p, tier)} 赞助。弃牌退出擂台。",
              value if ultimate else [value[0]], ["谢绝", f"接受 −{stake}"], fight)


def activate(table, p, ultimate, value, refund):
    match p.role:
        case "mirror":
            _mirror(table, p, ultimate, value)
        case "dealer":
            _dealer(table, p, ultimate, value)
        case "twin":
            p.locked = True
            pair = [_draw(table), _draw(table)]
            if ultimate:
                p.extras = pair
            else:
                p.cards = pair
        case "alchemy":
            slot, suit = value
            deck = table.deck[:-2] if table.predicted else table.deck
            possible = [c for c in deck if c % 13 == p.cards[slot] % 13 and (not ultimate or c // 13 == suit)]
            if not possible:
                refund("无可用牌")
                return
            p.locked = ultimate
            card = choice(possible)
            table.deck.remove(card)
            table.announce(f"{face(p.cards[slot])} → {face(card)}", actor=p)
            p.cards[slot] = card
            p.shown_cards.add(card)
        case "reader":
            other = value
            if ultimate:
                p.locked = True
                p.notes.append(f"{other.name} 此刻持有 {faces(other.cards)}")
                other.notes.append(f"{p.name} 看了你的两张底牌")
            else:
                board = table.visible_board
                score = hand_score(other.cards + board)
                note = f"{other.name} 当前牌型：{hand_name(score)}"
                if p.path == 0:
                    mine = hand_score(p.cards + board)
                    note += " · " + ("你领先" if mine > score else "你落后" if mine < score else "暂时平手")
                p.notes.append(note)
                if p.path != 1:
                    other.notes.append(f"{p.name} 查了你的当前牌型")
        case "oracle":
            card = table.deck[-2]
            table.predicted = True
            p.locked = True
            hint = face(card) if ultimate else f"{SUITS[card // 13]} · {'J 或更高' if card % 13 >= 9 else '10 或更低'}"
            p.notes.append(f"{'河牌' if table.phase == 'turn' else '转牌'}：{hint}")
            if ultimate and table.legal_actions(p.id)["canCheck"]:
                table.act(p.id, "check")
        case "time":
            if ultimate:
                table.insured = p
                p.notes.append(f"双河摊牌保险 · 最高补回 {table.prize(p, 'cover')}")
            else:
                table.last_on["turn" if table.phase == "flop" else "river"] = p
                table.after_check = p
                table.act(p.id, "check")
        case "boxer":
            _arena(table, p, ultimate, value, refund)
        case "low":
            if ultimate:
                table.low = p.locked = True
            else:
                p.shown_cards.add(p.cards[value])
                p.small_cards = p.cards.copy()
        case "storm":
            suit, high = value
            if ultimate:
                table.flash = True
                if suit is not None:
                    p.guess = "flash", lambda c: c // 13 == suit
                    table.announce(f"双雷 {SUITS[suit]} · 两张中一张即奖", actor=p)
            elif p.path == 0:
                p.guess = "color", lambda c: (c // 13 in (1, 2)) == (suit == 0)
                table.announce("押 " + "红黑"[suit], actor=p)
            else:
                p.guess = ("exact" if high is not None else "suit"), lambda c: c // 13 == suit and (
                    high is None or high == (c % 13 >= 6))
                table.announce("押 " + SUITS[suit] + ("" if high is None else "大" if high else "小"), actor=p)
