from datetime import date

from holotable.config import DEFAULTS
from holotable.contacts import classify
from holotable.routes import parse_route

TODAY = date(2026, 12, 1)
PROJECTS = [{"slug": "garden", "title": "Garden", "priority": 1},
            {"slug": "shed", "title": "Shed", "priority": 3}]


def task(**kw):
    base = {"slug": "t", "title": "T", "status": "queued", "project": "", "goal_date": None,
            "recurrence": None, "waiting_since": None, "external_id": "Tasks/t.md"}
    base.update(kw)
    return base


def run(t, body="", cfg=None):
    return classify(t, parse_route(body), [], PROJECTS, TODAY, cfg or dict(DEFAULTS))


def measures(c):
    return {w["measure"]: w["value"] for w in c["why"]}


def test_contact_has_exact_keys():
    c = run(task())
    assert set(c) == {"id", "kind", "layer", "label", "date", "trajectory", "route",
                      "unknowns", "project", "move", "why"}
    assert c["id"] == "Tasks/t"


def test_overdue_is_hostile():
    c = run(task(goal_date="2026-11-30"))
    assert c["layer"] == "hostile" and measures(c)["overdue_days"] == 1


def test_silent_hold_is_hostile():
    c = run(task(goal_date="2026-12-20"), "- [ ] ⏳ referral (since 2026-11-20)")
    assert c["layer"] == "hostile" and measures(c)["hold_silent_days"] == 11


def test_hold_chase_override():
    hot = run(task(goal_date="2026-12-20"), "- [ ] ⏳ r (since 2026-11-28) (chase 2d)")
    cool = run(task(goal_date="2026-12-20"), "- [ ] ⏳ r (since 2026-11-28) (chase 5d)")
    assert hot["layer"] == "hostile"
    assert cool["layer"] != "hostile"


def test_waiting_task_past_threshold_is_hostile():
    c = run(task(status="waiting", waiting_since="2026-11-20"))
    assert c["layer"] == "hostile" and measures(c)["waiting_days"] == 11


def test_squeezed_target_is_hostile():
    c = run(task(goal_date="2026-12-03"), "- [ ] a\n- [ ] b\n- [ ] c")
    m = measures(c)
    assert c["layer"] == "hostile" and m["steps_left"] == 3 and m["days_left"] == 2


def test_open_hold_counts_its_remaining_allowance_not_as_a_step():
    # spec: holds count as their days-silent allowance, not as work.
    # 1 move + a hold silent 1 day of 7 (6 left) cannot fit in 3 days.
    c = run(task(goal_date="2026-12-04"), "- [ ] a\n- [ ] ⏳ wait (since 2026-11-30)")
    m = measures(c)
    assert c["layer"] == "hostile" and m["steps_left"] == 1 and m["hold_days_left"] == 6


def test_hold_with_unparseable_since_is_named_in_why():
    c = run(task(goal_date="2026-12-20"), "- [ ] ⏳ referral (since 11/20)")
    assert measures(c)["invalid_since"] == "11/20"


def test_hold_without_since_is_named_in_why():
    c = run(task(goal_date="2026-12-20"), "- [ ] ⏳ referral")
    assert measures(c)["no_since"] == "referral"


def test_waiting_task_without_waiting_since_is_named_in_why():
    c = run(task(status="waiting"))
    assert "no_since" in measures(c)


def test_in_ring_scanned_is_move_with_next_step():
    c = run(task(goal_date="2026-12-06"), "- [x] a\n- [ ] b")
    assert c["layer"] == "move" and c["move"] == "b" and c["kind"] == "route"


def test_p1_project_route_out_of_ring_is_move():
    c = run(task(goal_date="2026-12-31", project="Garden"), "- [ ] a")
    assert c["layer"] == "move"


def test_low_priority_route_out_of_ring_is_body():
    c = run(task(goal_date="2026-12-31", project="shed"), "- [ ] a")
    assert c["layer"] == "body"


def test_unscanned_in_ring_is_blip():
    c = run(task(goal_date="2026-12-04"))
    assert c["layer"] == "blip" and c["kind"] == "task"


def test_far_dated_is_body():
    c = run(task(goal_date="2027-02-01"))
    assert c["layer"] == "body" and c["trajectory"] == {"days_out": 62, "in_ring": False}


def test_recurring_undated_is_body():
    assert run(task(recurrence="weekly"))["layer"] == "body"


def test_undated_is_unplotted():
    c = run(task())
    assert c["layer"] == "unplotted" and c["trajectory"] is None


def test_bad_goal_date_is_unplotted_with_why():
    c = run(task(goal_date="TBD"))
    assert c["layer"] == "unplotted" and c["date"] is None
    assert measures(c)["invalid_goal_date"] == "TBD"


def test_bad_waiting_since_is_ignored():
    c = run(task(status="waiting", waiting_since="2026-13-40"))
    assert c["layer"] != "hostile" and measures(c)["invalid_waiting_since"] == "2026-13-40"


def test_long_overdue_is_derelict_not_hostile():
    c = run(task(goal_date="2026-11-01"))  # 30 days overdue, past derelict_days (14)
    assert c["layer"] == "derelict" and measures(c)["overdue_days"] == 30


def test_recently_overdue_stays_hostile():
    c = run(task(goal_date="2026-11-17"))  # 14 days: not yet derelict
    assert c["layer"] == "hostile"


def test_due_today_with_a_step_left_is_red():
    # operator, 2026-11-28: "Yes it does count as red."
    c = run(task(goal_date="2026-12-01"), "- [ ] still to do")
    assert c["layer"] == "hostile"


def test_p_prefixed_priority_counts_as_p1_for_moves():
    projects = [{"slug": "garden", "title": "Garden", "priority": "P1"}]
    t = task(goal_date="2026-12-31", project="Garden")
    c = classify(t, parse_route("- [ ] a"), [], projects, TODAY, dict(DEFAULTS))
    assert c["layer"] == "move"


def test_scan_open_task_counts_as_unscanned_but_keeps_its_steps():
    # in the ring with an undone move: without the mark this is a 'route' move
    t = task(goal_date="2026-12-04")
    assert run(t, "- [ ] call")["kind"] == "route"
    c = classify(t, parse_route("- [ ] call"), [], PROJECTS, TODAY, dict(DEFAULTS), scan_open="2026-11-29")
    assert c["kind"] == "task"
    assert c["layer"] == "blip"
    assert c["route"][0]["text"] == "call"
    assert {"measure": "scan_open", "value": "2026-11-29", "source": "scan mark in body"} in c["why"]
    assert "unscanned" not in measures(c)
