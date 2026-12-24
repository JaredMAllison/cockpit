"""Contact classification: one task becomes one contact on the holotable.

Pure. `layer` is a function of measured facts only, and every fact that
decided it is recorded in `why` as {measure, value, source}, so the screen
can always answer "why is this red?" with a number.

Layer rule, first match wins:
  derelict   overdue by more than derelict_days: a stale date, not a live
             fire. Quiet, counted in flotsam, still selectable.
  hostile    overdue; a hold silent past its chase days; a waiting task
             silent past chase days; a dated step past its date, or dated
             today once the red hour passes; or a scanned
             target in the ring whose undated move-steps left don't fit the
             days left at the assumed pace (today counts for later targets;
             a target due today with any move-step left is hostile)
  locked     would be hostile, but can't be acted on right now (operator,
             2026-12-20: "red means behind and actionable now"): not
             available yet, its business hours are closed, or its next step
             is a hold still inside its chase days. Only a forecast is ever
             locked: a miss (overdue, a dated step past its date, a hold or
             waiting task silent too long) stays hostile, and so does a target
             that only opens after it is due (re-dating it is the action).
  due        a step dated today, before the red hour: today's commitment, amber
  move       scanned, has a next move-step, and in the ring or a P1 project
  blip       unscanned and in the ring
  body       has a valid goal_date, or recurs
  unplotted  everything else
"""
import math
import re
from datetime import date, datetime, timedelta
from .projects import normalize_priority


def _why(measure, value, source):
    return {"measure": measure, "value": value, "source": source}


def _iso(raw):
    if raw in (None, ""):
        return None, False
    try:
        return date.fromisoformat(str(raw)), False
    except ValueError:
        return None, True


def _business_open(day: date, hour: int | None) -> datetime | None:
    """The next moment business hours are open, at or after `day` `hour`.

    None means open now. Mon-Fri 09:00-17:00, no holiday list (operator,
    2026-12-20). With no hour given only the weekday counts.
    """
    open_h, close_h = BUSINESS_HOURS
    if day.weekday() < 5:
        if hour is None or open_h <= hour < close_h:
            return None
        if hour < open_h:
            return datetime(day.year, day.month, day.day, open_h)
    d = day + timedelta(days=1)
    while d.weekday() >= 5:
        d += timedelta(days=1)
    return datetime(d.year, d.month, d.day, open_h)


BUSINESS_HOURS = (9, 17)


def _contexts(raw) -> set[str]:
    if isinstance(raw, str):
        return {raw.strip().lower()}
    if isinstance(raw, list):
        return {str(x).strip().lower() for x in raw}
    return set()


def _lock(task: dict, steps: list[dict], today: date, hour: int | None, cfg: dict, why: list):
    """Why this target can't be acted on right now: (opens, waiting), or None.

    `opens` is a date or datetime when time is the lock; `waiting` is the text
    of what it waits on when someone else is the lock.
    """
    opens = None
    avail, bad = _iso(task.get("available_from"))
    if avail and avail > today:
        opens = avail
    if "business-hours" in _contexts(task.get("context")):
        if opens is not None:
            at = _business_open(opens, 0)
            opens = at or opens
        else:
            opens = _business_open(today, hour)

    waiting = None
    nxt = next((s for s in steps if not s["done"]), None)
    if nxt and nxt["type"] == "hold" and nxt["since"]:
        chase = nxt["chase_days"] or cfg["chase_days"]
        if (today - nxt["since"]).days <= chase:
            waiting = nxt["text"]
    if waiting is None and task.get("status") == "waiting":
        since, _ = _iso(task.get("waiting_since"))
        if since and (today - since).days <= cfg["chase_days"]:
            waiting = f"waiting since {since.isoformat()}"

    if opens is None and waiting is None:
        return None
    return opens, waiting


def _stamp(opens) -> str:
    return opens.strftime("%Y-%m-%d %H:%M") if isinstance(opens, datetime) else opens.isoformat()


def _clock(raw):
    """A task's start_time as 'HH:MM', or None. YAML reads an unquoted 14:00
    as the base-60 number 840, so a bare number is minutes past midnight."""
    m = re.fullmatch(r"(\d{1,2}):(\d{2})(?::\d{2})?", str(raw if raw is not None else "").strip())
    if m:
        hh, mm = int(m[1]), int(m[2])
    elif str(raw).strip().isdigit():
        hh, mm = divmod(int(str(raw).strip()), 60)
    else:
        return None
    return f"{hh:02d}:{mm:02d}" if hh < 24 and mm < 60 else None


def _priority(project_name: str, projects: list[dict]):
    key = (project_name or "").strip().lower()
    if not key:
        return None
    for p in projects:
        if str(p.get("slug", "")).lower() == key or str(p.get("title", "")).lower() == key:
            return normalize_priority(p.get("priority"))
    return None


def classify(task: dict, steps: list[dict], unknowns: list[str], projects: list[dict],
             today: date, cfg: dict, scan_open=None, hour: int | None = None) -> dict:
    why = []
    goal, bad_goal = _iso(task.get("goal_date"))
    if bad_goal:
        why.append(_why("invalid_goal_date", task.get("goal_date"), "frontmatter goal_date"))

    trajectory = None
    if goal:
        days_out = (goal - today).days
        trajectory = {"days_out": days_out, "in_ring": days_out <= cfg["ring_days"]}
    in_ring = bool(trajectory and trajectory["in_ring"])
    # A route mid-scan is not yet agreed: it counts as unscanned (uncertain,
    # never on track) until the scan clears its mark. Its steps still show.
    scanned = bool(steps) and scan_open is None
    if scan_open is not None:
        why.append(_why("scan_open", scan_open, "scan mark in body"))
    undone_moves = [s for s in steps if s["type"] == "move" and not s["done"]]
    move = undone_moves[0]["text"] if undone_moves else None

    hostile = False
    missed = False  # a date already passed: never locked, because re-dating is always possible
    due_today = False
    avail_raw = task.get("available_from")
    if _iso(avail_raw)[1]:
        why.append(_why("invalid_available_from", avail_raw, "frontmatter available_from"))
    if goal and goal < today:
        hostile = missed = True
        why.append(_why("overdue_days", (today - goal).days, "goal_date"))

    # Dated steps, `(by YYYY-MM-DD)`, are scheduled: the operator has committed
    # to their day, so they leave the pace count. They turn hostile only when
    # their date passes undone. Undated steps are paced. A bad date is named
    # and the step falls back to being paced.
    dated, undated = [], []
    for s in undone_moves:
        if s.get("by"):
            dated.append(s)
        else:
            if s.get("by_raw"):
                why.append(_why("invalid_by", s["by_raw"], f"step: {s['text']}"))
            undated.append(s)
    if dated:
        nxt = min(s["by"] for s in dated)
        why.append(_why("dated_steps", len(dated), "route checklist"))
        why.append(_why("next_dated", nxt.isoformat(), "step anchor"))
        if nxt < today:
            hostile = missed = True
            why.append(_why("dated_step_overdue_days", (today - nxt).days, "step anchor"))
        elif nxt == today:
            # Due today (operator, 2026-12-10, option 2): amber through the day,
            # hostile from the red hour; checking the step off clears it. With
            # no hour given, never red early.
            todays = [s for s in dated if s["by"] == today]
            red_hour = cfg.get("dated_red_hour", 18)
            if hour is not None and hour >= red_hour:
                hostile = True
                why.append(_why("dated_step_late_today", red_hour, f"step anchor: {todays[0]['text']}"))
            else:
                due_today = True
                why.append(_why("dated_step_due_today", len(todays), f"step anchor: {todays[0]['text']}"))

    hold_days_left = 0  # spec: open holds count as their remaining allowance, not as work
    for s in steps:
        if s["type"] != "hold" or s["done"]:
            continue
        if not s["since"]:
            if s.get("since_raw"):
                why.append(_why("invalid_since", s["since_raw"], f"hold: {s['text']}"))
            else:
                why.append(_why("no_since", s["text"], "hold has no (since YYYY-MM-DD)"))
            continue
        silent = (today - s["since"]).days
        chase = s["chase_days"] or cfg["chase_days"]
        if silent > chase:
            hostile = missed = True
            why.append(_why("hold_silent_days", silent, f"hold: {s['text']}"))
        else:
            hold_days_left += chase - silent

    if task.get("status") == "waiting":
        since, bad_since = _iso(task.get("waiting_since"))
        if bad_since:
            why.append(_why("invalid_waiting_since", task.get("waiting_since"), "frontmatter waiting_since"))
        elif not since:
            why.append(_why("no_since", "waiting", "status waiting with no waiting_since"))
        elif since and (today - since).days > cfg["chase_days"]:
            hostile = missed = True
            why.append(_why("waiting_days", (today - since).days, "waiting_since"))

    if scanned and in_ring and goal and goal >= today:
        if trajectory["days_out"] == 0:
            # Due today with any move-step left, dated or not, is red
            # (operator, 2026-11-28: "Yes it does count as red"; kept 2026-12-10).
            days_left, counted, source = 0, undone_moves, "route checklist"
            need = len(counted) + hold_days_left
        else:
            # Later targets: today counts as a working day (operator, 2026-12-10).
            days_left, counted, source = trajectory["days_out"] + 1, undated, "route checklist (undated)"
            need = math.ceil(len(counted) / cfg["pace"]) + hold_days_left
        if need > days_left:
            hostile = True
            why.append(_why("steps_left", len(counted), source))
            if hold_days_left:
                why.append(_why("hold_days_left", hold_days_left, "open holds' remaining allowance"))
            why.append(_why("days_left", days_left, "goal_date" if days_left == 0 else "goal_date, today included"))

    locked = False
    if hostile and not missed:
        lock = _lock(task, steps, today, hour, cfg, why)
        if lock:
            opens, waiting = lock
            opens_day = opens.date() if isinstance(opens, datetime) else opens
            if opens is not None and goal and opens_day > goal:
                why.append(_why("opens_after_due", _stamp(opens), "available_from / business hours"))
            else:
                locked = True
                if opens is not None:
                    why.append(_why("locked_until", _stamp(opens), "available_from / business hours"))
                if waiting is not None:
                    why.append(_why("locked_waiting", waiting, "next step is a hold"))

    priority = _priority(task.get("project"), projects)
    if goal and (today - goal).days > cfg["derelict_days"]:
        layer = "derelict"
    elif locked:
        layer = "locked"
    elif hostile:
        layer = "hostile"
    elif due_today:
        layer = "due"
        if move:
            why.append(_why("next_move", move, "route checklist"))
    elif scanned and move and (in_ring or priority == 1):
        layer = "move"
        why.append(_why("next_move", move, "route checklist"))
    elif not scanned and in_ring:
        layer = "blip"
        if scan_open is None:
            why.append(_why("unscanned", True, "no checklist in body"))
    elif goal or task.get("recurrence"):
        layer = "body"
    else:
        layer = "unplotted"

    ext = task.get("external_id") or f"Tasks/{task.get('slug', '')}.md"
    return {
        "id": ext[:-3] if ext.endswith(".md") else ext,
        "kind": "route" if scanned else "task",
        "layer": layer,
        "label": task.get("title") or task.get("slug"),
        "date": goal.isoformat() if goal else None,
        "start_time": _clock(task.get("start_time")),
        "trajectory": trajectory,
        "route": [dict(s, since=s["since"].isoformat() if s["since"] else None,
                       by=s["by"].isoformat() if s.get("by") else None) for s in steps],
        "unknowns": unknowns,
        "project": task.get("project") or None,
        "move": move,
        "why": why,
    }
