"""The forecast line: how many targets in range are on track, and which.

A target is a contact with a valid date inside the sensor ring (overdue
counts). On track = scanned and not hostile. Uncertain = unscanned and not
hostile: a blip's shape is unknown, so it is never counted as on track.

The counts and the named `targets` list come from one classification pass,
so the list the screen shows can never disagree with the count above it.
"""
from .config import DEFAULTS

# Display order: what needs you first.
_STATUS_RANK = {"off": 0, "uncertain": 1, "on": 2}


def _status(contact: dict) -> str:
    if contact["layer"] == "hostile":
        return "off"
    return "on" if contact["kind"] == "route" else "uncertain"


def forecast(contacts: list[dict], cfg: dict | None = None) -> dict:
    cfg = cfg or DEFAULTS
    targets = [c for c in contacts if c.get("date") and c.get("trajectory")
               and c["trajectory"]["in_ring"] and c["layer"] != "derelict"]
    named = sorted(({"id": c["id"], "status": _status(c), "_days": c["trajectory"]["days_out"]}
                    for c in targets),
                   key=lambda t: (_STATUS_RANK[t["status"]], t["_days"]))
    on_track = sum(1 for t in named if t["status"] == "on")
    uncertain = sum(1 for t in named if t["status"] == "uncertain")
    rule = (f"Targets are dated items within {cfg['ring_days']} days, or overdue by up to "
            f"{cfg['derelict_days']} days. "
            f"On track means broken into steps, nothing hostile, and the undated steps fit "
            f"at {cfg['pace']} step a day (today counts; due today with a step left is hostile). Dated steps keep to their own date "
            f"and turn hostile when it passes; on the day itself they show as due, then hostile from "
            f"{cfg.get('dated_red_hour', 18)}:00. Not yet broken down counts as uncertain.")
    return {"in_range": len(targets), "on_track": on_track, "uncertain": uncertain, "rule": rule,
            "targets": [{"id": t["id"], "status": t["status"]} for t in named]}
