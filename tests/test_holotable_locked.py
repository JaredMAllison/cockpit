"""The locked state (operator, 2026-12-20): red means behind AND actionable now.

A target that would be hostile but can't be acted on right now is "locked":
shown, with when it opens, but not as an alarm. Can't act now means:
  (a) available_from is in the future
  (c) its context includes business-hours and it's outside Mon-Fri 09:00-17:00
  (d) its next step is a hold still inside its chase days (or the task is
      waiting, inside its chase days)
A lock only ever hides a forecast about work that can't start yet. A miss
(overdue, a dated step past its date, a hold silent too long) stays red,
and so does a target whose lock opens only after it is due: re-dating it is
the action.
"""
from datetime import date

from holotable.config import DEFAULTS
from holotable.contacts import classify
from holotable.forecast import forecast
from holotable.routes import parse_route

PROJECTS = []
TUE = date(2026, 12, 1)   # a Tuesday
SAT = date(2026, 12, 5)
SUN = date(2026, 12, 6)


def task(**kw):
    base = {"slug": "t", "title": "T", "status": "queued", "project": "", "goal_date": None,
            "recurrence": None, "waiting_since": None, "external_id": "Tasks/t.md"}
    base.update(kw)
    return base


def run(t, body, today=TUE, hour=None):
    return classify(t, parse_route(body), [], PROJECTS, today, dict(DEFAULTS), hour=hour)


def measures(c):
    return {w["measure"]: w["value"] for w in c["why"]}


THREE = "- [ ] a\n- [ ] b\n- [ ] c"   # 3 undated steps: off pace for anything due within 2 days


# (a) not available yet -------------------------------------------------------

def test_not_available_yet_and_off_pace_is_locked():
    c = run(task(goal_date="2026-12-02", available_from="2026-12-02"), THREE)
    assert c["layer"] == "locked"
    assert measures(c)["locked_until"] == "2026-12-02"
    assert measures(c)["steps_left"] == 3          # the forecast's reason is kept


def test_a_lock_never_changes_a_target_that_is_on_track():
    c = run(task(goal_date="2026-12-05", available_from="2026-12-03"), "- [ ] a")
    assert c["layer"] == "move"
    assert "locked_until" not in measures(c)


def test_available_today_is_not_locked():
    c = run(task(goal_date="2026-12-02", available_from="2026-12-01"), THREE)
    assert c["layer"] == "hostile"


def test_opens_after_it_is_due_stays_red():
    c = run(task(goal_date="2026-12-02", available_from="2026-12-04"), THREE)
    assert c["layer"] == "hostile"
    assert measures(c)["opens_after_due"] == "2026-12-04"


def test_a_bad_available_from_is_named_and_does_not_lock():
    c = run(task(goal_date="2026-12-02", available_from="soon"), THREE)
    assert c["layer"] == "hostile"
    assert measures(c)["invalid_available_from"] == "soon"


# (c) business hours ---------------------------------------------------------

def test_business_hours_on_a_weekend_is_locked_until_monday_nine():
    c = run(task(goal_date="2026-12-08", context=["phone-call", "business-hours"]),
            "- [ ] a\n- [ ] b\n- [ ] c\n- [ ] d\n- [ ] e", today=SAT, hour=10)
    assert c["layer"] == "locked"
    assert measures(c)["locked_until"] == "2026-12-07 09:00"


def test_business_hours_before_nine_on_a_weekday_opens_at_nine():
    c = run(task(goal_date="2026-12-02", context=["business-hours"]), THREE, hour=8)
    assert c["layer"] == "locked"
    assert measures(c)["locked_until"] == "2026-12-01 09:00"


def test_business_hours_inside_the_hours_is_red():
    c = run(task(goal_date="2026-12-02", context=["business-hours"]), THREE, hour=9)
    assert c["layer"] == "hostile"
    c = run(task(goal_date="2026-12-02", context=["business-hours"]), THREE, hour=16)
    assert c["layer"] == "hostile"


def test_business_hours_after_five_is_locked_until_the_next_weekday():
    c = run(task(goal_date="2026-12-03", context=["business-hours"]), "- [ ] a\n- [ ] b\n- [ ] c\n- [ ] d", hour=17)
    assert c["layer"] == "locked"
    assert measures(c)["locked_until"] == "2026-12-02 09:00"


def test_friday_evening_opens_monday():
    c = run(task(goal_date="2026-12-08", context=["business-hours"]),
            "- [ ] a\n- [ ] b\n- [ ] c\n- [ ] d\n- [ ] e\n- [ ] f", today=date(2026, 12, 4), hour=18)
    assert measures(c)["locked_until"] == "2026-12-07 09:00"


def test_due_today_but_hours_never_open_today_is_red_redate():
    # a business-hours call due on a Sunday: re-dating it is the action
    c = run(task(goal_date="2026-12-06", context=["business-hours"]), "- [ ] call", today=SUN, hour=10)
    assert c["layer"] == "hostile"
    assert measures(c)["opens_after_due"] == "2026-12-07 09:00"


def test_due_today_after_five_is_red_redate():
    c = run(task(goal_date="2026-12-01", context=["business-hours"]), "- [ ] call", hour=17)
    assert c["layer"] == "hostile"
    assert "opens_after_due" in measures(c)


def test_due_today_before_nine_is_locked_until_nine():
    c = run(task(goal_date="2026-12-01", context=["business-hours"]), "- [ ] call", hour=8)
    assert c["layer"] == "locked"
    assert measures(c)["locked_until"] == "2026-12-01 09:00"


def test_no_hour_given_only_the_weekday_counts():
    assert run(task(goal_date="2026-12-02", context=["business-hours"]), THREE)["layer"] == "hostile"
    assert run(task(goal_date="2026-12-08", context=["business-hours"]),
               "- [ ] a\n- [ ] b\n- [ ] c\n- [ ] d\n- [ ] e", today=SAT)["layer"] == "locked"


def test_context_as_a_plain_string_works():
    c = run(task(goal_date="2026-12-08", context="business-hours"),
            "- [ ] a\n- [ ] b\n- [ ] c\n- [ ] d\n- [ ] e", today=SAT, hour=10)
    assert c["layer"] == "locked"


def test_other_contexts_never_lock():
    c = run(task(goal_date="2026-12-02", context=["phone", "computer"]), THREE, today=TUE, hour=23)
    assert c["layer"] == "hostile"


# (d) waiting on someone -----------------------------------------------------

def test_next_step_a_hold_inside_its_chase_days_is_locked():
    body = "- [ ] ⏳ their reply (since 2026-11-30)\n- [ ] a\n- [ ] b"
    c = run(task(goal_date="2026-12-03"), body)
    assert c["layer"] == "locked"
    assert measures(c)["locked_waiting"] == "their reply"


def test_a_hold_past_its_chase_days_stays_red():
    body = "- [ ] ⏳ their reply (since 2026-11-01)\n- [ ] a"
    c = run(task(goal_date="2026-12-03"), body)
    assert c["layer"] == "hostile"
    assert "locked_waiting" not in measures(c)


def test_a_hold_later_in_the_route_does_not_lock():
    body = "- [ ] a\n- [ ] ⏳ their reply (since 2026-11-30)\n- [ ] b"
    assert run(task(goal_date="2026-12-02"), body)["layer"] == "hostile"


def test_a_waiting_task_inside_its_chase_days_is_locked():
    c = run(task(goal_date="2026-12-02", status="waiting", waiting_since="2026-11-30"), THREE)
    assert c["layer"] == "locked"
    assert "locked_waiting" in measures(c)


# misses are never locked ----------------------------------------------------

def test_overdue_is_never_locked():
    c = run(task(goal_date="2026-11-30", available_from="2026-12-03"), "- [ ] a")
    assert c["layer"] == "hostile"


def test_a_dated_step_past_its_date_is_never_locked():
    c = run(task(goal_date="2026-12-05", available_from="2026-12-03"), "- [ ] a (by 2026-11-30)")
    assert c["layer"] == "hostile"


def test_due_today_with_a_step_left_is_still_red_all_day_when_actionable():
    # operator 2026-12-20: due today stays red all day (keeps 2026-11-28)
    assert run(task(goal_date="2026-12-01"), "- [ ] a", hour=7)["layer"] == "hostile"


# forecast -------------------------------------------------------------------

def test_forecast_counts_locked_apart_from_off():
    contacts = [
        run(task(slug="l", external_id="Tasks/l.md", goal_date="2026-12-02", available_from="2026-12-02"), THREE),
        run(task(slug="o", external_id="Tasks/o.md", goal_date="2026-12-02"), THREE),
        run(task(slug="n", external_id="Tasks/n.md", goal_date="2026-12-05"), "- [ ] a"),
    ]
    f = forecast(contacts, dict(DEFAULTS))
    assert (f["in_range"], f["on_track"], f["uncertain"], f["locked"]) == (3, 1, 0, 1)
    assert [t["status"] for t in f["targets"]] == ["off", "locked", "on"]
    assert "locked" in f["rule"].lower()
