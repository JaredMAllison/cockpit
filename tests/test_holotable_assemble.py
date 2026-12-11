from datetime import date

from holotable.assemble import build_holotable
from holotable.forecast import forecast

TODAY = date(2026, 12, 1)


def row(slug, **kw):
    base = {"slug": slug, "title": slug.title(), "status": "queued", "project": "",
            "goal_date": None, "recurrence": None, "waiting_since": None,
            "external_id": f"Tasks/{slug}.md"}
    base.update(kw)
    return base


def build(tasks, bodies, inbox="", projects=None):
    return build_holotable(tasks, projects or [], bodies, inbox, TODAY, "tester")


def test_forecast_counts_on_track_and_uncertain():
    tasks = [row("late", goal_date="2026-11-30"),
             row("fine", goal_date="2026-12-05"),
             row("blip", goal_date="2026-12-04")]
    bodies = {"Tasks/late": "", "Tasks/fine": "- [ ] one", "Tasks/blip": "prose"}
    f = build(tasks, bodies)["forecast"]
    assert (f["in_range"], f["on_track"], f["uncertain"]) == (3, 1, 1)
    assert "1 step" in f["rule"]
    assert "today counts" in f["rule"] and "dated" in f["rule"]


def test_far_targets_are_not_counted():
    f = forecast([{"layer": "body", "kind": "task", "date": "2027-01-01",
                   "trajectory": {"days_out": 31, "in_ring": False}}])
    assert f["in_range"] == 0


def test_unreadable_body_is_blip_not_crash():
    c = build([row("gone", goal_date="2026-12-03")], {"Tasks/gone": None})["contacts"][0]
    assert c["layer"] == "blip"
    assert any(w["value"] == "body unreadable" for w in c["why"])


def test_payload_shape_and_order():
    tasks = [row("mv", goal_date="2026-12-05"), row("hot", goal_date="2026-11-25")]
    p = build(tasks, {"Tasks/mv": "- [ ] a", "Tasks/hot": ""})
    assert set(p) == {"operator", "generated", "contacts", "forecast", "flotsam",
                      "config", "stale", "stale_reason", "projects"}
    assert [c["layer"] for c in p["contacts"]] == ["hostile", "move"]
    assert p["stale"] is False


def test_inbox_line_count_ignores_blank_lines():
    assert build([], {}, "a\n\nb\n")["flotsam"]["inbox_lines"] == 2
    assert build([], {}, None)["flotsam"]["inbox_lines"] is None


def test_operator_is_echoed():
    assert build([], {})["operator"] == "tester"


def test_mothballed_tasks_are_left_off_the_map():
    p = build([row("parked", status="mothballed", goal_date="2026-08-01")], {"Tasks/parked": ""})
    assert p["contacts"] == []


def test_derelicts_are_counted_in_flotsam_and_not_targets():
    tasks = [row("old", goal_date="2026-08-01"), row("fine", goal_date="2026-12-05")]
    p = build(tasks, {"Tasks/old": "", "Tasks/fine": "- [ ] a"})
    assert p["flotsam"]["derelicts"] == 1
    assert p["forecast"]["in_range"] == 1 and p["forecast"]["on_track"] == 1
    assert p["contacts"][-1]["layer"] == "derelict"


def test_one_malformed_row_does_not_break_the_map():
    tasks = [row("odd", project=["not", "a", "string"], goal_date="2026-12-05"),
             row("ok", goal_date="2026-12-05")]
    p = build(tasks, {"Tasks/odd": "- [ ] a", "Tasks/ok": "- [ ] a"})
    odd = next(c for c in p["contacts"] if c["id"] == "Tasks/odd")
    assert odd["layer"] == "unplotted"
    assert any(w["measure"] == "error" for w in odd["why"])
    assert any(c["id"] == "Tasks/ok" and c["layer"] == "move" for c in p["contacts"])


def test_payload_lists_projects():
    p = build([], {}, projects=[{"slug": "garden", "title": "Garden", "priority": 1, "status": "active"}])
    assert p["projects"] == [{"name": "garden", "title": "Garden", "priority": 1, "status": "active", "p1": True, "sector": None}]


def test_a_malformed_project_element_never_blanks_the_map():
    tasks = [row("mv", goal_date="2026-12-05", project="garden")]
    p = build(tasks, {"Tasks/mv": "- [ ] a"}, projects=["junk", {"slug": "garden", "title": "Garden", "priority": 1, "status": "active"}])
    assert [c["layer"] for c in p["contacts"]] == ["move"]
    assert [r["name"] for r in p["projects"]] == ["garden"]


def test_a_body_with_the_scan_mark_reads_as_unscanned():
    tasks = [row("mid", goal_date="2026-12-04")]
    c = build(tasks, {"Tasks/mid": "Scan open: 2026-11-29\n- [ ] one"})["contacts"][0]
    assert c["kind"] == "task"
    assert any(w["measure"] == "scan_open" for w in c["why"])


def _t(id, layer, kind, days_out):
    return {"id": id, "layer": layer, "kind": kind, "date": "2026-12-01",
            "trajectory": {"days_out": days_out, "in_ring": days_out <= 7}}


def test_forecast_names_targets_in_status_then_urgency_order():
    f = forecast([_t("on-late", "move", "route", 5), _t("unc", "blip", "task", 3),
                  _t("off-b", "hostile", "route", 0), _t("on-early", "move", "route", 1),
                  _t("off-a", "hostile", "route", -10)])
    assert f["targets"] == [
        {"id": "off-a", "status": "off"}, {"id": "off-b", "status": "off"},
        {"id": "unc", "status": "uncertain"},
        {"id": "on-early", "status": "on"}, {"id": "on-late", "status": "on"}]


def test_forecast_targets_agree_with_counts_and_exclude_non_targets():
    f = forecast([_t("a", "hostile", "route", -1), _t("b", "move", "route", 2),
                  _t("c", "body", "task", 4), _t("dead", "derelict", "task", -20),
                  _t("far", "body", "task", 31)])
    statuses = [t["status"] for t in f["targets"]]
    assert len(f["targets"]) == f["in_range"] == 3
    assert statuses.count("on") == f["on_track"]
    assert statuses.count("uncertain") == f["uncertain"]
    assert {t["id"] for t in f["targets"]} == {"a", "b", "c"}


def test_payload_with_dated_steps_serializes_to_json():
    # A dated step must reach the screen as text, like a hold's since date.
    import json
    tasks = [row("dated", goal_date="2026-12-05")]
    bodies = {"Tasks/dated": "- [ ] a (by 2026-12-03)\n- [ ] ⏳ w (since 2026-12-01)"}
    payload = build(tasks, bodies)
    json.dumps(payload)   # raises if any date object is left in
    (contact,) = [c for c in payload["contacts"] if c["id"] == "Tasks/dated"]
    assert contact["route"][0]["by"] == "2026-12-03"
