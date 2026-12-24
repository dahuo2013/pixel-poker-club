"""Career event hooks, in hand order. A question can defer the next step until a vote or timeout."""

from collections import Counter
from random import SystemRandom
from secrets import choice, randbelow

from .catalog import EVENTS, RANKS, face


def select_event(table, seated, begin):
    if not table.hand_no and table.preview in EVENTS:
        return begin(table.preview)
    if len(table.history) >= 3 or table.event or (table.heat < 4 and table.hand_no != 10):
        return begin(None)
    pool = [key for key in EVENTS if key not in table.history
            and (key != "ferry" or table.hand_no == 11) and (key != "feast" or len(seated) > 2)
            and (table.bank or key not in ("hunt", "feast", "bounty"))]
    first, second = SystemRandom().sample(pool, 2)

    def vote(answers):
        diff = 0
        for p in seated:
            diff += (1 if answers[p.id] else -1) * (2 if p.double_vote else 1)
            p.double_vote = False
        begin(choice((first, second)) if not diff else second if diff > 0 else first)

    table.ask("霓虹钟响 · 选择下一手", "匿名投票，平票随机。发牌前公布规则。", seated,
              [EVENTS[first][0], EVENTS[second][0]], vote)


def before_deal(table, seated, deal):
    """Select this hand's participants without ever changing connection state."""
    event = table.event
    if event == "feast":
        def feast(answers):
            table.feast = [p for p in seated if answers[p.id]]
            deal(seated)

        return table.ask(*EVENTS[event], seated, ["合作", "独吞"], feast)
    if event == "ferry":
        def sail(answers):
            staying = [p for p in seated if answers[p.id] and p.eligible]
            if len(staying) >= 2:
                deal(staying)
            else:
                if staying:
                    table.reward(staying, table.big_blind, "末班渡轮")
                table.complete = True

        return table.ask(*EVENTS[event], seated, ["上船保分", "留店决战"], sail)
    if event == "hunt":
        table.hunted = max(seated, key=lambda p: p.chips - p.buy_in)
        table.announce("悬赏 " + table.hunted.name)
    if event == "bounty":
        table.rank = randbelow(13)
        table.announce("通缉点数 " + RANKS[table.rank])
    deal(seated)


def pair_choices(p):
    return [f"{i + 1} · {face(c)}" for i, c in enumerate(p.cards)]


def opening_cards(table, players):
    if table.event == "third":
        for p in players:
            p.extras = [table.deck.pop()]
    if table.event != "trade":
        return

    def trade(answers):
        traders = [p for p in players if answers.get(p.id)]
        if len(traders) < 2:
            table.announce("换牌人数不足 · 原牌保留")
            return
        SystemRandom().shuffle(traders)
        incoming = [p.cards[answers[p.id] - 1] for p in traders]
        for i, p in enumerate(traders):
            card = incoming[(i + 1) % len(traders)]
            p.cards[answers[p.id] - 1] = card
            p.notes.append("换入 " + face(card))
        table.announce("交换完成 · " + "、".join(p.name for p in traders))

    table.ask(*EVENTS["trade"], [p for p in players if not p.all_in],
              lambda p: ["不换", *pair_choices(p)], trade)


def choose_turn(table, players):
    cards = [table.board.pop(), table.deck.pop(), table.deck.pop()]

    def wheel(answers):
        counts = Counter(answers.values())
        votes = [counts[i] for i in range(3)]
        card = choice([c for c, count in zip(cards, votes) if count == min(votes)])
        table.board.append(card)
        table.announce(f"轮盘 {' / '.join(map(str, votes))} 票 · {face(card)} 当选")
        table.choose_cards(players, "turn")

    table.ask(*EVENTS["wheel"], players, list(map(face, cards)), wheel, cards=cards)


def auction(table, players):
    card = table.deck.pop()

    def offers(p):
        maximum = min(5, (p.chips - 1) // table.big_blind)
        return ["放弃"] + [f"{i}BB" for i in range(1, maximum + 1)]

    def bid(answers):
        counts = Counter(answers.values())
        price = max((n for n in counts if counts[n] == 1), default=0)
        if not price:
            table.announce(f"{face(card)} 流拍")
            return
        p = next(p for p in players if answers.get(p.id) == price)
        # Dead money increases the main pot, not the amount opponents must call.
        fee = p.debit(price * table.big_blind)
        p.pot_fee += fee
        table.bonus += fee
        table.announce(f"{p.name} 以 {price}BB 拍下 {face(card)}")

        def replace(answer):
            slot = answer[p.id]
            table.announce(f"{p.name} 明弃 {face(p.cards[slot])} · 换入 {face(card)}")
            p.cards[slot] = card
            p.shown_cards.add(card)

        table.ask("拍卖成交", f"选择一张公开弃掉，换入 {face(card)}", [p], pair_choices, replace, cards=[card])

    table.ask(*EVENTS["auction"], [p for p in players if p.chips > table.big_blind], offers, bid,
              cards=[card], seconds=9)


def settle_event(table, played, survivors, main, fold_winner):
    if table.feast is not None:
        table.announce("独吞者：" + "、".join(p.name for p in table.feast) if table.feast else "全员合作")
        if len(table.feast) <= 1:
            table.reward(table.feast or played, 6 * table.big_blind, "晚宴")
    if table.event == "hunt" and not fold_winner and table.hunted in survivors:
        table.reward(main, 5 * table.big_blind, "悬赏")
    if table.event == "bounty" and not fold_winner:
        for p in main:
            hits = sum(c % 13 == table.rank for c in p.cards)
            if hits:
                table.reward([p], (8 if hits == 2 else 3) * table.big_blind, "通缉")
    if table.event == "ferry":
        table.reward(main, table.bank, "末班渡轮")
