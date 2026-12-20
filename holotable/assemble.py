"""Assemble the holotable payload from already-fetched inputs. Pure: the
cockpit's I/O layer fetches Marlin rows and reads files, then calls this.
"""
from datetime import date, datetime

from .config import DEFAULTS
from .contacts import classify
from .forecast import forecast
from .projects import project_rows
from .routes import parse_route, parse_scan_open, parse_unknowns

# Mothballed = indefinitely parked, no intention to resume (marlin-adr-061).
OFF_MAP_STATUSES = {"mothballed", "done", "cancelled"}
LAYER_ORDER = {"hostile": 0, "due": 1, "locked": 2, "move": 3, "blip": 4, "body": 5, "unplotted": 6, "derelict": 7}


def _sort_key(c):
    return (LAYER_ORDER[c["layer"]], c["date"] is None, c["date"] or "", c["id"])


def build_holotable(tasks: list[dict], projects: list[dict], bodies: dict[str, str | None],
                    inbox_text: str | None, today: date, operator: str,
                    cfg: dict | None = None, hour: int | None = None) -> dict:
    cfg = dict(DEFAULTS, **(cfg or {}))
    # Marlin's project list is checked to be a list upstream, not its elements:
    # drop non-dict elements once, at the boundary, for every consumer below.
    projects = [p for p in projects if isinstance(p, dict)]
    contacts = []
    for task in tasks:
        if task.get("status") in OFF_MAP_STATUSES:
            continue
        ext = task.get("external_id") or f"Tasks/{task.get('slug', '')}.md"
        body = bodies.get(ext[:-3] if ext.endswith(".md") else ext)
        text = body or ""
        try:
            contact = classify(task, parse_route(text), parse_unknowns(text), projects, today, cfg,
                               scan_open=parse_scan_open(text), hour=hour)
        except Exception as exc:  # one malformed row must never blank the map
            key = ext[:-3] if ext.endswith(".md") else ext
            contact = {"id": key, "kind": "task", "layer": "unplotted",
                       "label": str(task.get("title") or key), "date": None,
                       "trajectory": None, "route": [], "unknowns": [], "project": None,
                       "move": None,
                       "why": [{"measure": "error", "value": type(exc).__name__,
                                "source": "malformed task row"}]}
        if body is None:
            contact["why"].append({"measure": "body", "value": "body unreadable",
                                   "source": ext})
        contacts.append(contact)
    contacts.sort(key=_sort_key)

    inbox_lines = None
    if inbox_text is not None:
        inbox_lines = sum(1 for line in inbox_text.splitlines() if line.strip())

    return {
        "operator": operator,
        "generated": datetime.now().isoformat(timespec="seconds"),
        "contacts": contacts,
        "forecast": forecast(contacts, cfg),
        "projects": project_rows(projects),
        "flotsam": {"inbox_lines": inbox_lines,
                    "derelicts": sum(1 for c in contacts if c["layer"] == "derelict")},
        "config": cfg,
        "stale": False,
        "stale_reason": "",
    }
