from datetime import date

from holotable.routes import parse_route, parse_scan_open, parse_unknowns


def test_plain_checklist_is_all_moves():
    steps = parse_route("- [ ] book\n- [x] call")
    assert [s["type"] for s in steps] == ["move", "move"]
    assert [s["done"] for s in steps] == [False, True]
    assert [s["text"] for s in steps] == ["book", "call"]


def test_hourglass_marks_a_hold_with_since_and_chase():
    (step,) = parse_route("- [ ] ⏳ referral (since 2026-11-20) (chase 5d)")
    assert step == {"text": "referral", "type": "hold", "done": False,
                    "since": date(2026, 11, 20), "since_raw": "2026-11-20", "chase_days": 5,
                    "by": None, "by_raw": None}


def test_capital_x_and_star_bullets():
    (step,) = parse_route("* [X] done one")
    assert step["done"] is True and step["type"] == "move" and step["text"] == "done one"


def test_indented_items_are_notes_not_steps():
    assert len(parse_route("- [ ] a\n    - [ ] sub")) == 1


def test_checklist_in_code_fence_is_ignored():
    assert parse_route("```\n- [ ] x\n```") == []


def test_bad_since_date_is_dropped():
    (step,) = parse_route("- [ ] ⏳ wait (since soon)")
    assert step["type"] == "hold" and step["since"] is None and step["since_raw"] == "soon"


def test_impossible_since_date_is_dropped():
    (step,) = parse_route("- [ ] ⏳ wait (since 2026-13-40)")
    assert step["since"] is None


def test_no_checklist_is_unscanned():
    assert parse_route("Just prose.") == []


def test_unknowns_section():
    body = "## Unknowns\n- fasting?\n- covered?\n## Notes\n- x"
    assert parse_unknowns(body) == ["fasting?", "covered?"]


def test_no_unknowns_section_is_empty():
    assert parse_unknowns("- [ ] a") == []


# The scan mark: a scan writes it at the start and clears it at the end, so a
# scan the operator walked away from stays visibly unfinished.
def test_scan_open_mark_is_read():
    assert parse_scan_open("Scan open: 2026-11-29\n- [ ] a") == "2026-11-29"


def test_scan_open_bad_date_still_marks():
    # a typo in the date must not make an unfinished scan read as finished
    assert parse_scan_open("Scan open: soon") == "soon"


def test_scan_open_ignored_in_fence_indent_or_midline():
    # a note that documents the format must not mark itself
    assert parse_scan_open("```\nScan open: 2026-11-29\n```") is None
    assert parse_scan_open("  Scan open: 2026-11-29") is None
    assert parse_scan_open("Notes. Scan open: 2026-11-29") is None
    assert parse_scan_open("") is None


# The anchor: a step with a date it is committed to. The text keeps it, so the
# Reader still shows the date; the parsed date feeds the forecast.
def test_by_anchor_is_parsed_and_text_kept():
    s = parse_route("- [ ] Book the fitting (by 2026-12-03)")[0]
    assert s["by"] == date(2026, 12, 3) and s["by_raw"] == "2026-12-03"
    assert s["text"] == "Book the fitting (by 2026-12-03)"


def test_step_without_anchor_has_no_by():
    s = parse_route("- [ ] Arrange a ride")[0]
    assert s["by"] is None and s["by_raw"] is None


def test_bad_by_anchor_keeps_raw():
    s = parse_route("- [ ] x (by soon)")[0]
    assert s["by"] is None and s["by_raw"] == "soon"
