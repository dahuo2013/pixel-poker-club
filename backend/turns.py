"""Choose what a room waits for, and apply one due event. No sockets or event loop here."""

from secrets import randbelow

from .bots import basic_bot_action, choose_bot_action, try_career
from .career import CareerTable
from .coach import CoachTable


def next_timer(room, bot_delay_ms, auto_next_ms):
    """Return (identity, delay in ms) or None. Repeated snapshots share the same identity."""
    table = room.table
    if table.complete:
        return None
    coaching = isinstance(table, CoachTable)
    if coaching and (not room.clients or table.result or table.to_act == table.student):
        return None
    if table.question:
        return f"choice:{table.question.key}", table.question.seconds * 1000
    if table.active and table.to_act:
        if not table.player(table.to_act).is_bot:
            return table.turn_id, room.action_ms
        delay = bot_delay_ms + randbelow(max(1, bot_delay_ms // 2))
        if coaching:
            student = table.player(table.student)
            delay = min(delay, 45 if student.folded or student.all_in else 420)
        return table.turn_id, delay
    if table.phase == "showdown" and room.clients:
        # Busted bots rebuy at the beginning of the next hand.
        if sum(p.eligible or (p.is_bot and not p.departed) for p in table.players) >= 2:
            return "next", auto_next_ms
    return None


def advance(room, key):
    """Apply the scheduled transition only if it still belongs to the current turn."""
    table = room.table
    if key == "next":
        room.start_next()
    elif table.question:
        if key == f"choice:{table.question.key}":
            table.resolve_question()
    elif table.active and table.turn_id == key:
        player = table.player(table.to_act)
        if player.is_bot:
            play_bot(room, player, key)
        else:
            table.record(f"{player.name} 行动超时", "timeout")
            table.act(player.id, "check" if table.legal_actions(player.id)["canCheck"] else "fold")


def play_bot(room, player, key):
    table = room.table
    if isinstance(table, CareerTable):
        try_career(table, player)
        # A skill can consume the turn or open a choice. Never also bet on the old turn.
        if table.turn_id != key:
            return
        decision = basic_bot_action(table)
    elif isinstance(table, CoachTable):
        decision = table.bot_action()
    else:
        decision = choose_bot_action(table, room.bot_level)
    table.act(player.id, *decision)
