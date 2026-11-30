"""What the holotable reports as on screen, so Claude in Spellbook can see it.

Ids only (the Reader's note, the selected node, the focused project) plus
the hero window. Validated here because anything in the browser can post
it: a note id must stay inside the vault (no leading "/", no ".." segment)
and carry no control characters. The server keeps the result in memory
only; nothing here touches the vault.
"""

FIELDS = ("reader", "selected", "focus", "hero")
HEROES = {"spellbook", "engagement", "battle", "reader"}
MAX_ID = 300


def _clean_id(value):
    """(ok, value): None is fine; a string must be a safe vault-relative id."""
    if value is None:
        return True, None
    if not isinstance(value, str) or not value or len(value) > MAX_ID:
        return False, None
    if value.startswith("/") or any(ord(ch) < 32 or ord(ch) == 127 for ch in value):
        return False, None
    if ".." in value.split("/"):
        return False, None
    return True, value


def clean_view(data):
    """The four fields, validated; None if anything is malformed."""
    if not isinstance(data, dict):
        return None
    out = {}
    for field in ("reader", "selected", "focus"):
        ok, value = _clean_id(data.get(field))
        if not ok:
            return None
        out[field] = value
    hero = data.get("hero")
    if hero is not None and (not isinstance(hero, str) or hero not in HEROES):
        return None
    out["hero"] = hero
    return out
