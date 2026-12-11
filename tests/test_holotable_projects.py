"""Project rows for the holotable index: priority normalized, P1 marked. Invented data."""
from holotable.projects import normalize_priority, project_rows


def test_normalize_priority_accepts_schema_and_p_prefixed_forms():
    assert [normalize_priority(v) for v in (1, "1", "P1", "p1", " P2 ", 3, "R", "r", None, "high", 7)] \
        == [1, 1, 1, 1, 2, 3, "R", "R", None, None, None]


def test_project_rows_mark_active_and_evergreen_p1():
    rows = project_rows([
        {"slug": "garden", "title": "Garden", "priority": 1, "status": "active"},
        {"slug": "pond", "title": "Pond", "priority": "P1", "status": "evergreen"},
        {"slug": "shed", "title": "Shed", "priority": 1, "status": "complete"},
        {"slug": "fence", "title": "Fence", "priority": 2, "status": "active"},
    ])
    assert [(r["name"], r["p1"]) for r in rows] == [("garden", True), ("pond", True), ("shed", False), ("fence", False)]
    assert rows[1]["priority"] == 1


def test_project_rows_skip_rows_without_slug():
    assert project_rows([{"title": "Nameless", "priority": 1, "status": "active"}]) == []


def test_a_malformed_project_element_is_skipped_not_fatal():
    rows = project_rows(["junk", None, 7, {"slug": "garden", "title": "Garden", "priority": 1, "status": "active"}])
    assert [r["name"] for r in rows] == ["garden"]


def test_project_rows_carry_a_known_sector_only():
    # marlin-adr-085: work | build | self | home | play; anything else is no sector
    rows = project_rows([
        {"slug": "a", "title": "A", "priority": 1, "status": "active", "sector": "Play"},
        {"slug": "b", "title": "B", "priority": 2, "status": "active", "sector": "chores"},
        {"slug": "c", "title": "C", "priority": 2, "status": "active"},
    ])
    assert [r["sector"] for r in rows] == ["play", None, None]
