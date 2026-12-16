"""Copy to: the Reader sends a note to the Outbox, the Inbox or a session map
(spec: LMF specs/006-reader-copy-to). The clipboard is browser-only.

What each destination carries (operator decisions, 2026-12-15):
    Outbox  the note body (frontmatter dropped) or the selection, plus a
            destination; always a new file, never an overwrite.
    Inbox   the operator's words, the link, and the selection as a quote,
            through the inbox entry contract (inbox_capture.append_capture).
    Map     the operator's words and the link, as ONE new line at the end of
            the Open section of an open map. Selection is ignored. No other
            byte of the map changes: the assistant owns the map, the cockpit
            only appends (amends the 2026-12-11 session-map Reader design).

The text builders are pure; `copy` is the only I/O.
"""
import json
import os
import re
import tempfile
from datetime import datetime
from pathlib import Path

from .session_maps import MAP_ID, _section, _split, _status

DESTINATIONS = ("outbox", "inbox", "map")
MAX_FIELD = 500          # entry and destination: one thought, not a document
_UNSAFE = re.compile(r"[^A-Za-z0-9._-]+")


class CopyError(Exception):
    """A refused copy. `status` is the HTTP status the route answers with."""

    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status


def strip_frontmatter(text: str) -> str:
    """The note without its YAML frontmatter. Same rule as markdownBlocks in
    holotable-ui/intel.js: line one is '---', up to the next '---' line."""
    lines = text.split("\n")
    if lines and lines[0].rstrip("\r") == "---":
        for i in range(1, len(lines)):
            if lines[i].rstrip("\r") == "---":
                return "\n".join(lines[i + 1:]).lstrip("\r\n")
    return text


def _one_line(value, name: str, required: bool) -> str:
    value = value if isinstance(value, str) else ""
    value = value.strip()
    if "\n" in value or "\r" in value:
        raise CopyError(400, f"{name} must be one line")
    if len(value) > MAX_FIELD:
        raise CopyError(400, f"{name} is too long")
    if required and not value:
        raise CopyError(400, f"{name} is required")
    return value


def outbox_note(note: str, content: str, destination: str, operator: str,
                now: datetime) -> tuple[str, str]:
    """(file stem, text) of a new Outbox note. The caller picks a free name."""
    stem = _UNSAFE.sub("-", Path(note).name).strip("-") or "note"
    text = (
        "---\n"
        f"title: {json.dumps('Copy of ' + Path(note).name, ensure_ascii=False)}\n"
        "type: outbox\n"
        f"destination: {json.dumps(destination, ensure_ascii=False)}\n"
        f"created: {now.strftime('%Y-%m-%d')}\n"
        "status: pending\n"
        f"author: {json.dumps(operator, ensure_ascii=False)}\n"
        "---\n\n"
        f"Copied from [[{note}]] on {now.strftime('%Y-%m-%d %H:%M')}.\n\n"
        f"{content.rstrip()}\n"
    )
    return f"{stem}-{now.strftime('%Y-%m-%d')}", text


def inbox_text(entry: str, note: str, selection: str = "") -> str:
    """The capture text: the operator's words first, then what the system adds."""
    link = f"[[{note}]]"
    if not selection.strip():
        return f"{entry} ({link})" if entry else link
    quote = "\n".join("> " + line if line else ">" for line in selection.strip("\n").split("\n"))
    head = f"{entry}\n\n" if entry else ""
    return f"{head}From {link}:\n\n{quote}"


def map_line(entry: str, note: str) -> str:
    return f"- {entry} [[{note}]]" if entry else f"- [[{note}]]"


def append_to_open(text: str, line: str) -> str:
    """`text` with `line` added after the last non-blank line of the Open
    section. Every other byte is kept. No Open section: CopyError."""
    lines = text.split("\n")
    start = next((i for i, l in enumerate(lines)
                  if l.startswith("## ") and _section(l[3:]) == "Open"), None)
    if start is None:
        raise CopyError(409, "this map has no Open section")
    end = next((i for i in range(start + 1, len(lines)) if lines[i].startswith("## ")), len(lines))
    at = start
    for i in range(start + 1, end):
        if lines[i].strip():
            at = i
    return "\n".join(lines[:at + 1] + [line] + lines[at + 1:])


def _note_file(vault: Path, note) -> Path:
    """The note's file, under the same guards as /api/vault/read, plus no dot segments."""
    if not isinstance(note, str) or not note.strip() or len(note) > 300:
        raise CopyError(400, "bad note")
    if any(part.startswith(".") for part in note.split("/")) or note.startswith("/"):
        raise CopyError(403, "Forbidden")
    try:
        target = (vault / f"{note}.md").resolve()
    except (ValueError, OSError):
        raise CopyError(404, "note not found")
    if not target.is_relative_to(vault.resolve()):
        raise CopyError(403, "Forbidden")
    if not target.is_file():
        raise CopyError(404, "note not found")
    return target


def _write_atomic(path: Path, text: str) -> None:
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=".tmp-")
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="") as f:
            f.write(text)
        os.chmod(tmp, path.stat().st_mode & 0o777)   # mkstemp makes 0600; keep the map's mode
        os.replace(tmp, path)
    except BaseException:
        if os.path.exists(tmp):
            os.unlink(tmp)
        raise


def copy(vault: Path, maps_dir: Path, req, operator: str, capture,
         now: datetime | None = None) -> dict:
    """Do one copy. `capture` is inbox_capture.append_capture (passed in so this
    package does not import the top-level module). Returns what was written."""
    now = now or datetime.now()
    if not isinstance(req, dict) or req.get("to") not in DESTINATIONS:
        raise CopyError(400, "unknown destination")
    to, note = req["to"], req.get("note")
    source = _note_file(vault, note)
    selection = req.get("selection") if isinstance(req.get("selection"), str) else ""

    if to == "outbox":
        destination = _one_line(req.get("destination"), "destination", required=True)
        try:
            content = selection if selection.strip() else strip_frontmatter(source.read_text(encoding="utf-8"))
        except UnicodeDecodeError:
            raise CopyError(422, "that note is not UTF-8 text")
        stem, text = outbox_note(note, content, destination, operator.title(), now)
        out = vault / "Outbox"
        out.mkdir(parents=True, exist_ok=True)
        path, n = out / f"{stem}.md", 2
        while path.exists():
            path, n = out / f"{stem}-{n}.md", n + 1
        with path.open("x", encoding="utf-8") as f:     # never overwrite, even in a race
            f.write(text)
        return {"to": "outbox", "written": f"Outbox/{path.name}"}

    if to == "inbox":
        # Verbatim (decision 5): no strip, line breaks allowed; the contract
        # sends multi-line text to an Inbox/ payload.
        entry = req.get("entry") if isinstance(req.get("entry"), str) else ""
        if len(entry) > MAX_FIELD * 20:
            raise CopyError(400, "entry is too long")
        entry = "" if not entry.strip() else entry
        payload = capture(vault / "Inbox.md", inbox_text(entry, note, selection), author=operator.title())
        return {"to": "inbox", "written": "Inbox.md", "payload": payload.name if payload else None}

    entry = _one_line(req.get("entry"), "entry", required=False)
    map_id = req.get("map")
    if not isinstance(map_id, str) or not MAP_ID.match(map_id):
        raise CopyError(400, "bad map id")
    path = maps_dir / f"{map_id}.md"
    if not path.is_file():
        raise CopyError(404, "map not found")
    before = path.stat()
    with path.open(encoding="utf-8", newline="") as f:   # keep CRLF as CRLF: no other byte may change
        text = f.read()
    meta, _ = _split(text)
    if _status(meta) != "open":
        raise CopyError(409, "that map is closed")
    line = map_line(entry, note) + ("\r" if "\r\n" in text else "")
    new = append_to_open(text, line)
    now_stat = path.stat()
    if (now_stat.st_mtime_ns, now_stat.st_size) != (before.st_mtime_ns, before.st_size):
        raise CopyError(409, "the map changed while sending; try again")   # never clobber the assistant's edit
    _write_atomic(path, new)
    return {"to": "map", "written": f"System/SessionMaps/{path.name}", "map": map_id}
