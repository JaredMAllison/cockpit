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
    assert set(c) == {"id", "kind", "layer", "label", "date", "start_time", "trajectory", "route",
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
    # due in 2 days: today, tomorrow and the due day give 3 days; 4 steps don't fit
    c = run(task(goal_date="2026-12-03"), "- [ ] a\n- [ ] b\n- [ ] c\n- [ ] d")
    m = measures(c)
    assert c["layer"] == "hostile" and m["steps_left"] == 4 and m["days_left"] == 3


def test_today_counts_as_a_day_for_later_targets():
    # three steps due in 2 days fit: today, tomorrow, the due day
    assert run(task(goal_date="2026-12-03"), "- [ ] a\n- [ ] b\n- [ ] c")["layer"] != "hostile"
    # two steps due tomorrow fit: today and tomorrow
    assert run(task(goal_date="2026-12-02"), "- [ ] a\n- [ ] b")["layer"] != "hostile"


def test_due_today_with_dated_steps_left_is_still_red():
    # operator, 2026-12-10: keep the 11-28 rule; dated steps don't exempt today
    c = run(task(goal_date="2026-12-01"), "- [ ] a (by 2026-12-01)")
    assert c["layer"] == "hostile" and measures(c)["days_left"] == 0


def test_dated_steps_are_scheduled_not_paced():
    # 3 dated steps + 1 undated, due tomorrow: only the undated step is paced
    body = ("- [ ] a (by 2026-12-02)\n- [ ] b (by 2026-12-02)\n"
            "- [ ] c (by 2026-12-02)\n- [ ] d")
    c = run(task(goal_date="2026-12-02"), body)
    assert c["layer"] != "hostile"


def test_dated_steps_reported_in_why():
    body = "- [ ] a (by 2026-12-03)\n- [ ] b (by 2026-12-02)\n- [ ] c"
    m = measures(run(task(goal_date="2026-12-03"), body))
    assert m["dated_steps"] == 2 and m["next_dated"] == "2026-12-02"


def test_dated_step_past_its_date_is_hostile():
    c = run(task(goal_date="2026-12-10"), "- [x] a (by 2026-11-20)\n- [ ] b (by 2026-11-29)\n- [ ] c")
    m = measures(c)
    assert c["layer"] == "hostile" and m["dated_step_overdue_days"] == 2


def test_done_dated_step_past_its_date_is_fine():
    c = run(task(goal_date="2026-12-10"), "- [x] a (by 2026-11-20)\n- [ ] c")
    assert c["layer"] != "hostile"


def test_undated_steps_still_squeeze_alongside_dated_ones():
    body = "- [ ] a (by 2026-12-02)\n- [ ] b\n- [ ] c\n- [ ] d"
    c = run(task(goal_date="2026-12-02"), body)   # due tomorrow: 2 days, 3 undated steps
    m = measures(c)
    assert c["layer"] == "hostile" and m["steps_left"] == 3 and m["days_left"] == 2


def test_bad_by_date_is_named_and_the_step_is_paced():
    c = run(task(goal_date="2026-12-02"), "- [ ] a (by 12/02)\n- [ ] b\n- [ ] c")
    m = measures(c)
    assert m["invalid_by"] == "12/02" and c["layer"] == "hostile" and m["steps_left"] == 3


def test_open_hold_counts_its_remaining_allowance_not_as_a_step():
    # spec: holds count as their days-silent allowance, not as work.
    # 1 move + a hold silent 1 day of 7 (6 left) cannot fit in 4 days (today included).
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


# A step dated today (operator, 2026-12-10, option 2): amber ("due") through
# the day, hostile from dated_red_hour (default 18:00). Checking it off clears it.
def at(hour, t, body):
    return classify(t, parse_route(body), [], PROJECTS, TODAY, dict(DEFAULTS), hour=hour)


def test_step_dated_today_is_due_not_hostile_in_the_day():
    c = at(9, task(goal_date="2026-12-05"), "- [ ] buy check (by 2026-12-01)\n- [ ] sign")
    assert c["layer"] == "due"
    assert measures(c)["dated_step_due_today"] == 1


def test_step_dated_today_turns_hostile_at_the_red_hour():
    c = at(18, task(goal_date="2026-12-05"), "- [ ] buy check (by 2026-12-01)")
    assert c["layer"] == "hostile" and measures(c)["dated_step_late_today"] == 18
    assert at(17, task(goal_date="2026-12-05"), "- [ ] buy check (by 2026-12-01)")["layer"] == "due"


def test_checking_the_step_off_clears_it():
    c = at(20, task(goal_date="2026-12-05"), "- [x] buy check (by 2026-12-01)\n- [ ] sign")
    assert c["layer"] == "move"
    assert "dated_step_due_today" not in measures(c) and "dated_step_late_today" not in measures(c)


def test_red_hour_is_a_setting():
    cfg = dict(DEFAULTS, dated_red_hour=12)
    c = classify(task(goal_date="2026-12-05"), parse_route("- [ ] x (by 2026-12-01)"), [], PROJECTS, TODAY, cfg, hour=13)
    assert c["layer"] == "hostile"


def test_no_hour_given_means_due_not_red():
    # callers that don't know the time never paint red early
    assert run(task(goal_date="2026-12-05"), "- [ ] x (by 2026-12-01)")["layer"] == "due"


def test_task_due_today_keeps_the_11_28_rule():
    # goal today with a step left is red at any hour, dated today or not
    assert at(9, task(goal_date="2026-12-01"), "- [ ] x (by 2026-12-01)")["layer"] == "hostile"
