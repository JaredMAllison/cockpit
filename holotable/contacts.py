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
  due        a step dated today, before the red hour: today's commitment, amber
  move       scanned, has a next move-step, and in the ring or a P1 project
  blip       unscanned and in the ring
  body       has a valid goal_date, or recurs
  unplotted  everything else
"""
import math
from datetime import date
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
    due_today = False
    if goal and goal < today:
        hostile = True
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
            hostile = True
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
            hostile = True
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
            hostile = True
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

    priority = _priority(task.get("project"), projects)
    if goal and (today - goal).days > cfg["derelict_days"]:
        layer = "derelict"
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
        "trajectory": trajectory,
        "route": [dict(s, since=s["since"].isoformat() if s["since"] else None,
                       by=s["by"].isoformat() if s.get("by") else None) for s in steps],
        "unknowns": unknowns,
        "project": task.get("project") or None,
        "move": move,
        "why": why,
    }
