import json
import re
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CATALOG = json.loads((ROOT / "shared" / "catalog.json").read_text(encoding="utf-8"))
ROLES = {role["id"]: role for role in CATALOG["CAREERS"]}
EVENTS = CATALOG["EVENTS"]
SUITS = CATALOG["SUITS"]
RANKS = [str(i) for i in range(2, 11)] + ["J", "Q", "K", "A"]


def career_role(value):
    """Tabs opened before the roster merge may still send the two former IDs."""
    if not isinstance(value, str):
        return None
    role = {"judge": "reader", "director": "time"}.get(value, value)
    return role if role in ROLES else None


class GameError(ValueError):
    """An invalid player request with a message safe to send to the client."""


def now_ms():
    return time.time_ns() // 1_000_000


def text(value, limit):
    if not isinstance(value, str):
        return ""
    return re.sub(r"[\x00-\x1f\x7f\ud800-\udfff]", "", value).strip()[:limit]


def profile(data):
    avatar = data.get("avatar")
    clean = CATALOG["DEFAULT_AVATAR"].copy()
    if isinstance(avatar, dict):
        for key, count in CATALOG["AVATAR_LIMITS"].items():
            value = avatar.get(key)
            if type(value) is int and 0 <= value < count:
                clean[key] = value
    return {"name": text(data.get("name"), 16) or "像素旅人", "avatar": clean}


def face(card):
    return RANKS[card % 13] + SUITS[card // 13]


def faces(cards):
    return " ".join(map(face, cards))
