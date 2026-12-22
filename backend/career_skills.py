from secrets import choice, randbelow

from .catalog import CATALOG, ROLES, RANKS, SUITS, face
from .poker import evaluate_hand
from .seats import order_after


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
    pre, flop, turn = (table.phase == phase for phase in ("preflop", "flop", "turn"))
    available = not (table.low or table.flash or table.fork or table.event in ("ghost", "double"))
    facing = legal["canCall"] and table.aggressor and not table.aggressor.folded
    opponents = [q for q in table.players if q is not p and q.live]
    choices = []

    def add(label, value=None):
        choices.append((label, value))

    def cards(label):
        for i, c in enumerate(p.cards):
            add(f"{label} {face(c)}", i)

    match p.role:
        case "mirror" if flop and (not ultimate or first):
            if ultimate:
                cards("锁定")
            else:
                add("抽道具牌")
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
            if ultimate and turn:
                for q in opponents:
                    if p.path == 0:
                        for i, side in enumerate("左右"):
                            add(f"{q.name} · {side}", (q, i))
                    else:
                        add(q.name, (q, None))
            elif not ultimate and facing:
                for i, rank in enumerate(RANKS):
                    if p.path != 1 or any(c % 13 == i for c in p.cards):
                        add(f"有 {rank}？", i)
        case "oracle":
            if (flop and table.event != "wheel") or (turn and table.event != "ghost"):
                if ultimate and not legal["canCheck"]:
                    return unavailable("仅限无人下注时发动")
                add("预知并过牌" if ultimate else "看转牌预兆" if flop else "看河牌预兆")
        case "judge":
            if ultimate and facing and table.phase in ("turn", "river"):
                add(f"要求亮牌 · {table.aggressor.name}", table.aggressor)
            elif not ultimate and (flop or turn):
                for other in opponents:
                    if other.last_acted_bet is not None:
                        add(f"验词 · {other.name}", other)
                if not choices:
                    return unavailable("需有本街已行动的对手")
        case "director" if (flop if ultimate else pre):
            actors = [q for q in table.players if q.live and not q.all_in]
            if max(actors, key=order_after(table.dealer_seat)) is p:
                return unavailable("你已经是末位")
            if ("turn" if ultimate else "flop") in table.directors:
                return unavailable("该街末位已被占用")
            add("锁定末位")
        case "time" if not table.current_bet:
            if ultimate and turn and available:
                add("分两条河")
            elif not ultimate and (flop or turn) and not table.after_check and first and len(table.pending) > 1:
                add("过牌并保留行动")
        case "boxer" if pre and first and not table.arena and table.current_bet == table.big_blind:
            stake = (2 if ultimate else 1) * table.big_blind
            if p.chips <= stake + legal["callAmount"]:
                return unavailable("需留足跟注和擂台筹码")
            fighters = [q for q in opponents if q.chips > stake + table.current_bet - q.bet]
            if ultimate and fighters:
                add("全桌开擂", fighters)
            elif not ultimate:
                for q in fighters:
                    for i, c in enumerate(p.cards):
                        add(f"{q.name} · 亮 {face(c)}", (q, i))
        case "low" if pre:
            ranks = {(c % 13 + 1) % 13 + 1 for c in p.cards}
            if ultimate:
                if len(ranks) != 2 or max(ranks) > 8:
                    return unavailable("需要两张不同的 A–8 低牌")
                if first and not table.event and not table.low:
                    add("开启高低分池")
            elif table.bank and len(ranks) == 2:
                for i, card in enumerate(p.cards):
                    if card % 13 <= 4 or max(ranks) <= 8:
                        add(f"亮出 {face(card)} · 挑战 {2 if max(ranks) <= 8 else 1}BB", i)
        case "storm":
            if ultimate and turn and not table.current_bet and available:
                add("加发第六张")
            if not ultimate and table.bank and ((flop and table.event != "wheel") or (turn and table.event != "ghost")):
                if p.path == 0:
                    for i, color in enumerate("红黑"):
                        add(color, (i, None))
                else:
                    for i, suit in enumerate(SUITS):
                        if p.path == 1:
                            add(f"{suit} 8–A", (i, True))
                            add(f"{suit} 2–7", (i, False))
                        else:
                            add(suit, (i, None))
    if not choices:
        return unavailable("时机、目标或本手规则不符合")
    return {"choices": choices, "cost": cost}


def activate(table, p, ultimate, value, refund):
    def say(message):
        table.announce(f"{p.name} · {message}")

    def draw():
        return table.deck.pop(-3 if table.predicted else -1)

    def choose(title, description, options, callback, cards):
        table.ask(title, description, [p], options, lambda answers: callback(answers[p.id]),
                  seconds=10, preview_cards=cards)

    match p.role:
        case "mirror":
            extra = draw()
            if not ultimate:
                cards = p.cards + [extra]

                def display(i):
                    p.fake = i == 2
                    p.display = "亮牌 " + face(cards[i])
                    say(p.display)

                choose("以假乱真", "向全桌展示一张，其他人不知道真假。",
                       [f"{'假' if i == 2 else '真'} · {face(c)}" for i, c in enumerate(cards)], display, cards)
            else:
                p.locked = True
                slot = 1 - value
                p.exposed.discard(slot)
                cards = [p.cards[slot], extra]
                if randbelow(2):
                    cards.reverse()
                p.display = "镜 " + " / ".join(map(face, cards))
                say(p.display)
                if p.path == 0:
                    p.waiting_mirror = slot, cards
                else:
                    def keep(i):
                        p.cards[slot] = cards[i]
                        p.notes.append("镜中真牌 " + face(cards[i]))

                    choose("镜中双生", f"已锁定 {face(p.cards[value])}。秘密留一张，另一张作废。",
                           ["保留 " + face(c) for c in cards], keep, cards)
        case "dealer":
            p.locked = True
            if ultimate:
                p.extras = [draw()]
            else:
                p.exposed.discard(value)
                if p.path != 1:
                    say("弃掉 " + face(p.cards[value]))
                if p.path == 0:
                    cards = [draw(), draw()]

                    def replace(i):
                        p.cards[value] = cards[i]
                        p.exposed.add(value)
                        say("换入 " + face(cards[i]))

                    choose("精挑细选", "选中的牌将公开。", list(map(face, cards)), replace, cards)
                else:
                    p.cards[value] = draw()
        case "twin":
            p.locked = True
            if ultimate:
                p.extras = [draw(), draw()]
            else:
                p.cards = [draw(), draw()]
                p.exposed.clear()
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
            say(f"{face(p.cards[slot])} → {face(card)}")
            p.cards[slot] = card
            p.exposed.add(slot)
        case "reader":
            if ultimate:
                other, i = value
                card = choice(other.cards) if i is None else other.cards[i]
                p.notes.append(f"{other.name} 持有 {face(card)}")
                color = "红" if choice(p.cards) // 13 in (1, 2) else "黑"
                other.notes.append(f"{p.name} 看了你一张牌，对方随机一张底牌为{color}色")
            else:
                other = table.aggressor
                answer = "是" if any(c % 13 == value for c in other.cards) else "否"
                p.notes.append(f"{other.name} 有 {RANKS[value]}？{answer}")
                if p.path != 1:
                    other.notes.append("你被查牌了")
        case "oracle":
            card = table.deck[-2]
            table.predicted = True
            p.locked = True
            color = "红" if card // 13 in (1, 2) else "黑"
            hint = face(card) if ultimate else f"{color} · {'J 或更高' if card % 13 >= 9 else '10 或更低'}"
            p.notes.append(f"{'河牌' if table.phase == 'turn' else '转牌'}：{hint}")
            if ultimate:
                table.act(p.id, "check")
        case "judge":
            other = value
            if ultimate:
                p.locked = True

                def expose(answers):
                    i = answers[other.id]
                    other.exposed.add(i)
                    table.announce(f"{other.name} 亮出 {face(other.cards[i])}")

                table.ask("当庭对质", f"{p.name} 要求你公开一张底牌。", [other], list(map(face, other.cards)), expose)
            else:
                score = evaluate_hand(other.cards + table.visible_board).score[0]
                p.notes.append(other.name + "：" + ("两对或以上" if score >= 2 else "不足两对"))
                other.notes.append("审判官刚刚查验了你的牌型档位")
        case "director":
            for street in (("turn", "river") if ultimate else ("flop",)):
                table.directors[street] = p
        case "time":
            if ultimate:
                table.fork = True
            else:
                table.after_check = p
                table.act(p.id, "check")
        case "boxer":
            stake = (2 if ultimate else 1) * table.big_blind
            if not ultimate:
                p.exposed.add(value[1])

            def fight(answers):
                group = [p] + [q for q in table.players if answers.get(q.id)]
                if len(group) < 2:
                    refund("无人接战")
                    say("无人接战 · 不扣筹码")
                    return
                for q in group:
                    q.debit(stake)
                table.arena = group, stake, ultimate
                say("擂台 " + "、".join(q.name for q in group))

            table.ask("酒馆擂台", f"{p.name} 邀你另押 {stake}，弃牌退出擂台。",
                      value if ultimate else [value[0]], ["谢绝", f"接受 −{stake}"], fight)
        case "low":
            if ultimate:
                table.low = p.locked = True
            else:
                p.exposed.add(value)
                p.small_cards = p.cards.copy()
        case "storm":
            if ultimate:
                table.flash = True
            else:
                suit, high = value
                if p.path == 0:
                    p.guess = 1, lambda c: (c // 13 in (1, 2)) == (suit == 0)
                    say("押 " + "红黑"[suit])
                else:
                    p.guess = (4 if p.path == 1 else 2), lambda c: c // 13 == suit and (
                        high is None or high == (c % 13 >= 6))
                    say("押 " + SUITS[suit] + ("" if high is None else "大" if high else "小"))
