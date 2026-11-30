"""Holotable search, phase 1: grep over map contacts (invented data only)."""
from holotable.search import search

CONTACTS = [
    {"id": "Tasks/a", "label": "Book the fitting", "project": "garden"},
    {"id": "Tasks/b", "label": "Call the clinic", "project": "paperwork"},
    {"id": "Tasks/c", "label": "Water plants", "project": "garden"},
    {"id": "Tasks/d", "label": "Fix a+b [x] parser", "project": None},
]
BODIES = {
    "Tasks/a": "---\ntitle: Book the fitting\nstatus: queued\n---\n- [ ] ask about the fitting date\n",
    "Tasks/b": "---\ntitle: Call the clinic\nstatus: queued\n---\nAsk whether the referral arrived.\n",
    "Tasks/c": None,
    "Tasks/d": "---\nstatus: queued\n---\nplain text\n",
}


def ids(results):
    return [r["id"] for r in results]


def test_title_matches_come_before_body_matches():
    r = search(CONTACTS, BODIES, "fitting")
    assert ids(r) == ["Tasks/a"]
    assert r[0]["where"] == "title"


def test_body_match_carries_the_matching_line():
    r = search(CONTACTS, BODIES, "referral")
    assert ids(r) == ["Tasks/b"]
    assert r[0]["where"] == "body"
    assert r[0]["line"] == "Ask whether the referral arrived."


def test_project_match():
    r = search(CONTACTS, BODIES, "paperwork")
    assert ids(r) == ["Tasks/b"]
    assert r[0]["where"] == "project"


def test_frontmatter_alone_never_matches():
    assert search(CONTACTS, BODIES, "status") == []
    assert search(CONTACTS, BODIES, "queued") == []


def test_case_insensitive():
    assert ids(search(CONTACTS, BODIES, "CLINIC")) == ["Tasks/b"]


def test_query_is_literal_text_not_a_pattern():
    assert ids(search(CONTACTS, BODIES, "a+b")) == ["Tasks/d"]
    assert ids(search(CONTACTS, BODIES, "[x]")) == ["Tasks/d"]
    assert search(CONTACTS, BODIES, ".*") == []


def test_empty_or_oversized_query_returns_nothing():
    assert search(CONTACTS, BODIES, "   ") == []
    assert search(CONTACTS, BODIES, "x" * 201) == []


def test_title_and_body_ranks_title_first_and_keeps_contact_order_within_a_rank():
    many = [{"id": f"Tasks/t{i}", "label": f"plan {i}", "project": None} for i in range(30)]
    r = search(many, {}, "plan")
    assert len(r) == 20
    assert ids(r) == [f"Tasks/t{i}" for i in range(20)]


def test_contact_without_a_body_still_matches_by_title():
    assert ids(search(CONTACTS, BODIES, "water")) == ["Tasks/c"]
