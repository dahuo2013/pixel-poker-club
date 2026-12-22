"""Physical seats are sparse. Deal clockwise, not in join order or by player count."""

SEAT_ORDER = (0, 4, 6, 2, 8, 3, 7, 1, 9, 5)
CAPACITY = len(SEAT_ORDER)
POSITIONS = ("BTN", "SB", "BB", "UTG", "HJ", "CO")


def order_after(seat):
    """Sort key starting immediately left of `seat`, with that seat last."""
    return lambda player: (player.seat - seat - 1) % CAPACITY


def hand_positions(players, dealer_seat):
    """Folded seats keep their role for the hand; new arrivals wait for the next one."""
    seated = sorted((p for p in players if p.in_hand), key=order_after(dealer_seat - 1))
    if len(seated) == 2:
        names = ("BTN", "BB")
    else:
        # At bigger tables all early seats use the same UTG reference range.
        names = POSITIONS[:3] + ("UTG",) * max(0, len(seated) - 5)
        if len(seated) >= 5:
            names += ("HJ",)
        if len(seated) >= 4:
            names += ("CO",)
    return {p.id: name for p, name in zip(seated, names, strict=True)}
