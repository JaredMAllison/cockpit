"""Route reader: a task body's top-level checklist becomes ordered steps.

Pure text in, data out. No I/O. The format is documented in the vault's
System/Vault/schemas.md ("Routes"): a step starting with the hourglass is a
hold (waiting on someone else); every other step is a move (the operator's).
"""
import re
from datetime import date

HOLD_MARK = "⏳"
_STEP = re.compile(r"^[-*] \[( |x|X)\] (.*)$")
_SINCE = re.compile(r"\(since ([^)]*)\)")
_CHASE = re.compile(r"\(chase (\d+)d\)")
# Anchor: a date the step is committed to. Kept in the text (the Reader shows it).
_BY = re.compile(r"\(by ([^)]*)\)")
_FENCE = "```"


def _unfenced_lines(body: str):
    """Yield lines that sit outside fenced code blocks."""
    fenced = False
    for line in body.splitlines():
        if line.lstrip().startswith(_FENCE):
            fenced = not fenced
            continue
        if not fenced:
            yield line


def _parse_date(raw: str):
    try:
        return date.fromisoformat(raw.strip())
    except ValueError:
        return None


def parse_route(body: str) -> list[dict]:
    """Ordered steps from the body's top-level checklist. [] means unscanned."""
    steps = []
    for line in _unfenced_lines(body):
        m = _STEP.match(line)  # column 0 only: indented items are notes
        if not m:
            continue
        text = m.group(2).strip()
        is_hold = text.startswith(HOLD_MARK)
        if is_hold:
            text = text[len(HOLD_MARK):].strip()

        by_m = _BY.search(text)
        since_m = _SINCE.search(text)
        chase_m = _CHASE.search(text)
        text = _CHASE.sub("", _SINCE.sub("", text)).strip()

        steps.append({
            "text": text,
            "type": "hold" if is_hold else "move",
            "done": m.group(1) in ("x", "X"),
            "since": _parse_date(since_m.group(1)) if since_m else None,
            "since_raw": since_m.group(1).strip() if since_m else None,
            "chase_days": int(chase_m.group(1)) if chase_m else None,
            "by": _parse_date(by_m.group(1)) if by_m else None,
            "by_raw": by_m.group(1).strip() if by_m else None,
        })
    return steps


_SCAN_OPEN = re.compile(r"^scan open:(.*)$", re.IGNORECASE)


def parse_scan_open(body: str):
    """The scan mark's text ("Scan open: YYYY-MM-DD"), or None.

    A scan writes the mark at its start and removes it at its end, so a task
    still carrying it was walked away from mid-scan. Column 0 and outside
    fences only, like steps, so a note that documents the format does not
    mark itself. The date is returned raw: a typo must still mark the task.
    """
    for line in _unfenced_lines(body):
        m = _SCAN_OPEN.match(line)
        if m:
            return m.group(1).strip()
    return None


def parse_unknowns(body: str) -> list[str]:
    """Bullets under a '## Unknowns' heading, up to the next heading."""
    unknowns, inside = [], False
    for line in _unfenced_lines(body):
        if line.startswith("#"):
            inside = line.strip().lower() == "## unknowns"
            continue
        if inside and re.match(r"^[-*] ", line):
            unknowns.append(line[2:].strip())
    return unknowns
