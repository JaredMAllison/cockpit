"""Inbox entry contract, the cockpit's implementation.

    - Every entry in Inbox.md is one line: "- [YYYY-MM-DD HH:MM] <text>".
    - Invariant: Inbox.md is always newline-terminated and has no blank
      lines between entries. Each append emits its own trailing newline and
      prepends one only if the file is not already terminated.
    - Multi-line text never enters Inbox.md. The payload is written
      byte-verbatim to Inbox/<YYYY-MM-DD-HHMM>.md FIRST, then a one-line stub
      links to it. If the payload write fails, no stub is written: an orphan
      file is recoverable, a stub pointing at nothing is a false record.
    - The stub preview is the first 80 characters of the first line, plus
      "…" if cut. Mechanical truncation, never a summary.

The contract is deliberately implemented per repo, not shared as a library:
a capture path must not depend on another service or package being present.
What is shared is the set of conformance cases (tests/test_inbox_capture.py).
"""

import json
from datetime import datetime
from pathlib import Path

PREVIEW_CHARS = 80


def _stamp(now: datetime) -> str:
    return now.strftime("%Y-%m-%d %H:%M")


def _append_line(inbox: Path, line: str) -> None:
    """Append one entry, preserving the newline invariant."""
    prefix = ""
    if inbox.exists() and inbox.stat().st_size:
        with inbox.open("rb") as f:
            f.seek(-1, 2)
            if f.read(1) != b"\n":
                prefix = "\n"
    with inbox.open("a", encoding="utf-8") as f:
        f.write(f"{prefix}{line}\n")


def _payload_path(inbox_dir: Path, now: datetime) -> Path:
    base = now.strftime("%Y-%m-%d-%H%M")
    path, n = inbox_dir / f"{base}.md", 2
    while path.exists():
        path, n = inbox_dir / f"{base}-{n}.md", n + 1
    return path


def preview(text: str) -> str:
    first = text.strip().splitlines()[0].strip() if text.strip() else ""
    return first if len(first) <= PREVIEW_CHARS else first[:PREVIEW_CHARS] + "…"


def is_multiline(text: str) -> bool:
    return "\n" in text.strip("\r\n")


def append_capture(inbox: Path, text: str, *, author: str, label: str = "",
                   now: datetime | None = None) -> Path | None:
    """Capture `text` per the contract. Returns the payload file, if any.

    `label` is an attribution prefix kept on the Inbox.md line, e.g.
    "[Sam (SMS)] ". `author` is whoever typed the text
    (authorship tracks the writer); it goes in the payload's frontmatter.
    """
    now = now or datetime.now()
    ts = _stamp(now)

    if not is_multiline(text):
        _append_line(inbox, f"- [{ts}] {label}{text.strip()}")
        return None

    payload = _payload_path(inbox.parent / "Inbox", now)
    payload.parent.mkdir(parents=True, exist_ok=True)
    payload.write_text(
        "---\n"
        "type: capture\n"
        f"created: {ts}\n"
        f"author: {json.dumps(author)}\n"
        "tags: [capture, inbox]\n"
        "---\n\n"
        f"{text}",
        encoding="utf-8",
    )
    link = f"Inbox/{payload.stem}"
    _append_line(inbox, f"- [{ts}] {label}[[{link}]] — {preview(text)}")
    return payload
