"""Session maps in the Reader. Invented data only."""
from holotable.session_maps import current, list_maps, next_step, read_map

OPEN_MAP = """---
map: 2026-01-05-01
type: session-map
status: open
started: "2026-01-05 08:00"
updated: "2026-01-05 09:30"
---

## Done
- Watered the ferns: [[water-ferns]]

## Now
- Writing the letter to [[Ann]]

## Open
- Check the gutter: [[clean-gutter]]
- A loose thought with no task
- A link that goes nowhere: [[no-such-note]]

## Parked:
- Parked idea, no task

## Notes
- not a section the map knows
"""

NOTES = {"water-ferns": "Tasks/water-ferns", "clean-gutter": "Tasks/clean-gutter", "Ann": "People/Ann"}
ROUTES = {"Tasks/clean-gutter": "- [x] Buy a scoop\n- [ ] ⏳ Ladder from Ben (since 2026-01-01)\n- [ ] Clean it\n",
          "Tasks/water-ferns": "- [x] Water them\n"}


def resolve(target):
    return NOTES.get(target)


def route_of(note_id):
    return next_step(ROUTES.get(note_id, ""))


def test_sections_parse_and_unknown_heading_ends_a_section():
    m = read_map("2026-01-05-01", OPEN_MAP, resolve, route_of)
    assert m["status"] == "open" and m["updated"] == "2026-01-05 09:30"
    assert [l["text"] for l in m["sections"]["Open"]] == [
        "Check the gutter: [[clean-gutter]]", "A loose thought with no task", "A link that goes nowhere: [[no-such-note]]"]
    assert [l["text"] for l in m["sections"]["Parked"]] == ["Parked idea, no task"]  # trailing colon; "## Notes" ends it


def test_links_resolve_and_tasks_show_their_next_step():
    m = read_map("2026-01-05-01", OPEN_MAP, resolve, route_of)
    gutter = m["sections"]["Open"][0]["links"][0]
    assert gutter["id"] == "Tasks/clean-gutter"
    assert gutter["next_step"] == {"text": "Ladder from Ben", "type": "hold"}
    ann = m["sections"]["Now"][0]["links"][0]
    assert ann["id"] == "People/Ann" and ann["next_step"] is None  # not a task
    ferns = m["sections"]["Done"][0]["links"][0]
    assert ferns["id"] == "Tasks/water-ferns" and ferns["next_step"] is None  # route all done


def test_loose_marks_unlinked_open_and_parked_lines_on_an_open_map():
    m = read_map("2026-01-05-01", OPEN_MAP, resolve, route_of)
    assert [l["loose"] for l in m["sections"]["Open"]] == [False, True, True]  # unresolved link is still loose
    assert [l["loose"] for l in m["sections"]["Parked"]] == [True]
    assert not any(l["loose"] for s in ("Done", "Now") for l in m["sections"][s])


def test_a_closed_map_has_no_loose_lines():
    closed = OPEN_MAP.replace("status: open", "status: closed")
    m = read_map("2026-01-05-01", closed, resolve, route_of)
    assert m["status"] == "closed"
    assert not any(l["loose"] for s in m["sections"].values() for l in s)


def test_status_reads_as_the_sweep_reads_it():
    # session_map.py list_open: a missing status is open; anything but "closed" is open.
    m = read_map("2026-01-05-02", "just text\n## Open\n- x\n", resolve, route_of)
    assert m["status"] == "open" and m["sections"]["Open"][0]["loose"] is True
    m = read_map("2026-01-05-02", OPEN_MAP.replace("status: open", "status: open  # still going"), resolve, route_of)
    assert m["status"] == "open"
    m = read_map("2026-01-05-02", OPEN_MAP.replace("status: open", "status: 'closed'"), resolve, route_of)
    assert m["status"] == "closed"


def test_embeds_are_not_links():
    m = read_map("2026-01-05-01", OPEN_MAP.replace("[[clean-gutter]]", "![[clean-gutter]]"), resolve, route_of)
    assert m["sections"]["Open"][0]["links"] == [] and m["sections"]["Open"][0]["loose"] is True


def test_list_maps_newest_first_ignores_other_files_and_current_prefers_open(tmp_path):
    (tmp_path / "2026-01-04-01.md").write_text(OPEN_MAP.replace("status: open", "status: closed"))
    (tmp_path / "2026-01-05-01.md").write_text(OPEN_MAP.replace("status: open", "status: closed"))
    (tmp_path / "2026-01-03-01.md").write_text(OPEN_MAP)
    (tmp_path / "README.md").write_text("# not a map")
    maps = list_maps(tmp_path)
    assert [m["id"] for m in maps] == ["2026-01-05-01", "2026-01-04-01", "2026-01-03-01"]
    assert current(maps) == "2026-01-03-01"  # the open one, though older
    for m in maps:
        m["status"] = "closed"
    assert current(maps) == "2026-01-05-01"
    assert current([]) is None
    assert list_maps(tmp_path / "missing") == []


# --- Endpoints ---------------------------------------------------------------

import json
import threading
import urllib.error
import urllib.request
from http.server import HTTPServer

import pytest

import cockpit


@pytest.fixture
def server(tmp_path, monkeypatch):
    v = tmp_path / "vault"
    (v / "System" / "SessionMaps").mkdir(parents=True)
    (v / "Tasks").mkdir()
    (v / "People").mkdir()
    (v / "System" / "SessionMaps" / "2026-01-05-01.md").write_text(OPEN_MAP)
    (v / "System" / "SessionMaps" / "README.md").write_text("# maps")
    (v / "Tasks" / "clean-gutter.md").write_text("---\ntitle: x\n---\n" + ROUTES["Tasks/clean-gutter"])
    (v / "Tasks" / "water-ferns.md").write_text(ROUTES["Tasks/water-ferns"])
    (v / "People" / "Ann.md").write_text("Ann")
    monkeypatch.setattr(cockpit, "VAULT", v)
    srv = HTTPServer(("127.0.0.1", 0), cockpit.CockpitHandler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{srv.server_port}"
    srv.shutdown()


def _get(url):
    with urllib.request.urlopen(url) as r:
        return json.loads(r.read())


def test_list_and_read_routes(server):
    d = _get(server + "/api/sessionmaps")
    assert d["current"] == "2026-01-05-01" and [m["id"] for m in d["maps"]] == ["2026-01-05-01"]
    m = _get(server + "/api/sessionmaps/2026-01-05-01")
    gutter = m["sections"]["Open"][0]["links"][0]
    assert gutter["id"] == "Tasks/clean-gutter" and gutter["next_step"]["type"] == "hold"
    assert m["sections"]["Open"][1]["loose"] is True


@pytest.mark.parametrize("bad", ["README", "2026-01-06-01", "..%2F..%2Fetc%2Fpasswd", "2026-01-05-01.md"])
def test_bad_or_missing_ids_are_404(server, bad):
    with pytest.raises(urllib.error.HTTPError) as e:
        _get(server + "/api/sessionmaps/" + bad)
    assert e.value.code == 404
