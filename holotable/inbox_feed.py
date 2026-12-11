"""The inbox as a notification feed: new arrivals stand out until looked at.

Inbox.md lines follow marlin-adr-056: `- [YYYY-MM-DD HH:MM] [who] text`.
The seen mark is one timestamp, "seen through", shared by every screen the
operator uses (operator, 2026-12-10). It is tool state, not vault content:
it lives under the vault's git-ignored `.lmf/`, which the server never serves.
Looking never changes the inbox; only enrichment empties it.
"""
import json
import os
import re
from pathlib import Path

LINE = re.compile(r"^- \[(\d{4}-\d\d-\d\d \d\d:\d\d)\]\s*(?:\[([^\]]*)\]\s*)?(.*)$")
WIKILINK = re.compile(r"\[\[([^\]|#]+)")
STAMP = re.compile(r"^\d{4}-\d\d-\d\d \d\d:\d\d$")


def parse_inbox(text: str) -> list[dict]:
    """Every entry line, oldest first. A line without a timestamp is kept
    (with ts None) so nothing captured is hidden, but it is never 'new'."""
    items = []
    for line in text.splitlines():
        if not line.startswith("- "):
            continue
        m = LINE.match(line)
        if m:
            ts, who, body = m.group(1), m.group(2), m.group(3)
        else:
            ts, who, body = None, None, line[2:]
        items.append({"ts": ts, "who": who, "text": body.strip(),
                      "links": [l.strip() for l in WIKILINK.findall(body)]})
    return items


def read_seen(seen_path: Path) -> str | None:
    try:
        through = json.loads(seen_path.read_text()).get("through")
    except (OSError, ValueError, AttributeError):
        return None
    return through if isinstance(through, str) and STAMP.match(through) else None


def mark_seen(seen_path: Path, through: str) -> str | None:
    """Advance the mark to `through`; it never moves backwards. Returns the mark."""
    if not isinstance(through, str) or not STAMP.match(through):
        raise ValueError("through must be 'YYYY-MM-DD HH:MM'")
    current = read_seen(seen_path)
    if current and current >= through:
        return current
    seen_path.parent.mkdir(parents=True, exist_ok=True)
    tmp = seen_path.with_suffix(".tmp")
    tmp.write_text(json.dumps({"through": through}))
    os.replace(tmp, seen_path)
    return through


def build_feed(inbox_path: Path, seen_path: Path, resolve=None) -> dict:
    """Newest first. `new` counts entries stamped after the seen mark.
    `resolve(raw) -> note id | None` turns wikilinks into Reader ids."""
    try:
        text = inbox_path.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return {"items": [], "new": 0, "seen_through": read_seen(seen_path), "newest": None, "error": "inbox unreadable"}
    seen = read_seen(seen_path)
    items = parse_inbox(text)
    for it in items:
        it["new"] = bool(it["ts"]) and (seen is None or it["ts"] > seen)
        ids = [resolve(l) if resolve else l for l in it.pop("links")]
        it["open"] = next((i for i in ids if i), None)
    stamps = [it["ts"] for it in items if it["ts"]]
    return {"items": list(reversed(items)), "new": sum(it["new"] for it in items),
            "seen_through": seen, "newest": max(stamps) if stamps else None}
