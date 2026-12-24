"""Session maps in the Reader: the current chat's map, and the ones before it.

A session map (LMF feature `session_map`) is one Markdown file per chat in the
vault's System/SessionMaps/, named YYYY-MM-DD-NN.md, with frontmatter and four
sections: Done, Now, Open, Parked. The assistant writes it; the cockpit only
reads it (spec docs/superpowers/specs/2026-12-11-session-map-reader-design.md).

A line that wikilinks a note links its task; a linked task shows its next
route step, read live from the task file, never copied into the map. On an
open map, an Open or Parked line with no resolved link is `loose`: the close
sweep (`session_map.py sweep`) will send it to the inbox.

`read_map` and `current` are pure. `list_maps` is the only I/O.
"""
import json
import re
from pathlib import Path

from .routes import parse_route

SECTIONS = ("Done", "Now", "Open", "Parked")
SWEPT = ("Open", "Parked")  # what session_map.py sweep sends to the inbox
MAP_ID = re.compile(r"^\d{4}-\d\d-\d\d-\d\d$")
_LINK = re.compile(r"(!?)\[\[([^\]]+)\]\]")


def _scalar(raw: str) -> str:
    raw = raw.strip()
    if len(raw) >= 2 and raw[0] == raw[-1] == '"':
        try:
            return json.loads(raw)
        except ValueError:
            return raw[1:-1]
    if len(raw) >= 2 and raw[0] == raw[-1] == "'":
        return raw[1:-1].replace("''", "'")
    return re.sub(r"\s+#.*$", "", raw)  # drop a trailing "# comment", as session_map.py does


def _status(meta: dict) -> str:
    """'open' or 'closed', read exactly as session_map.py's list_open reads it:
    a missing status is open, and anything but 'closed' is open. The sweep
    decides which maps it takes this way, so the Reader must agree with it."""
    return "closed" if meta.get("status", "open") == "closed" else "open"


def _split(text: str) -> tuple[dict, str]:
    """(frontmatter scalars, body). Tolerant: no frontmatter gives {}."""
    text = text.replace("\r\n", "\n")
    if not text.startswith("---\n"):
        return {}, text
    end = text.find("\n---", 4)
    if end == -1:
        return {}, text
    meta = {}
    for line in text[4:end].split("\n"):
        key, sep, value = line.partition(":")
        if sep and key.strip() and not key.startswith((" ", "#", "-")) and value.strip():
            meta[key.strip()] = _scalar(value)
    return meta, text[end + 4:]


def _section(heading: str):
    name = heading.strip().rstrip(":").strip().lower()
    return next((s for s in SECTIONS if s.lower() == name), None)


def list_maps(directory: Path) -> list[dict]:
    """Every map file, newest first. Anything not named YYYY-MM-DD-NN.md is ignored."""
    maps = []
    try:
        paths = list(directory.glob("*.md"))
    except OSError:
        return []
    for p in paths:
        if not MAP_ID.match(p.stem):
            continue
        try:
            meta, _ = _split(p.read_text(encoding="utf-8", errors="replace"))
        except OSError:
            continue
        maps.append({"id": p.stem, "status": _status(meta),
                     "started": meta.get("started"), "updated": meta.get("updated")})
    return sorted(maps, key=lambda m: m["id"], reverse=True)


def current(maps: list[dict]):
    """The newest open map; if none is open, the newest map; None if there are none."""
    for m in maps:
        if m["status"] == "open":
            return m["id"]
    return maps[0]["id"] if maps else None


def next_step(body: str):
    """The first undone step of a task's route, or None (no route, or all done)."""
    for s in parse_route(body):
        if not s["done"]:
            return {"text": s["text"], "type": s["type"]}
    return None


def _links(text: str, resolve, route_of) -> list[dict]:
    out, seen = [], set()
    for bang, inner in _LINK.findall(text):
        target = inner.split("|", 1)[0].split("#", 1)[0].strip()
        if bang or not target or target in seen:
            continue
        seen.add(target)
        note_id = resolve(target)
        step = route_of(note_id) if note_id and note_id.startswith("Tasks/") else None
        out.append({"target": target, "id": note_id, "next_step": step})
    return out


def read_map(map_id: str, text: str, resolve, route_of) -> dict:
    """One map, parsed. `resolve(target) -> note id | None`; `route_of(id) ->
    next step | None`. Never raises on hand-edited input."""
    meta, body = _split(text)
    status = _status(meta)
    sections = {s: [] for s in SECTIONS}
    extra, other = [], None  # headings outside the four, kept in order
    cur = None
    for line in body.split("\n"):
        if line.startswith("## "):
            cur = _section(line[3:])  # an unknown heading ends the section
            other = None
            if cur is None:
                other = {"heading": line[3:].strip(), "lines": []}
                extra.append(other)
            continue
        if (cur is None and other is None) or not line.strip():
            continue
        item = line[2:].strip() if line.startswith("- ") else line.strip()
        links = _links(item, resolve, route_of)
        if cur is None:
            other["lines"].append({"text": item, "links": links, "loose": False})
            continue
        loose = status == "open" and cur in SWEPT and not any(l["id"] for l in links)
        sections[cur].append({"text": item, "links": links, "loose": loose})
    return {"id": map_id, "status": status, "started": meta.get("started"),
            "updated": meta.get("updated"), "sections": sections,
            "extra": [x for x in extra if x["lines"]]}
