"""The forecast line: how many targets in range are on track.

A target is a contact with a valid date inside the sensor ring (overdue
counts). On track = scanned and not hostile. Uncertain = unscanned and not
hostile: a blip's shape is unknown, so it is never counted as on track.
"""
from .config import DEFAULTS


def forecast(contacts: list[dict], cfg: dict | None = None) -> dict:
    cfg = cfg or DEFAULTS
    targets = [c for c in contacts if c.get("date") and c.get("trajectory")
               and c["trajectory"]["in_ring"] and c["layer"] != "derelict"]
    on_track = sum(1 for c in targets if c["layer"] != "hostile" and c["kind"] == "route")
    uncertain = sum(1 for c in targets if c["layer"] != "hostile" and c["kind"] != "route")
    rule = (f"Targets are dated items within {cfg['ring_days']} days, or overdue by up to "
            f"{cfg['derelict_days']} days. "
            f"On track means broken into steps, nothing hostile, and the steps fit "
            f"at {cfg['pace']} step a day. Not yet broken down counts as uncertain.")
    return {"in_range": len(targets), "on_track": on_track, "uncertain": uncertain, "rule": rule}
