"""Copy to (spec LMF 006): pure builders, then `copy` against a real tmp vault."""
from datetime import datetime

import pytest

from inbox_capture import append_capture
from holotable import reader_copy as rc
from holotable.reader_copy import CopyError

NOW = datetime(2026, 12, 15, 22, 40)
MAP = """---
map: 2026-12-15-01
status: open
---

## Done
- a thing

## Now
- now

## Open
- first open
- second open

## Parked
"""


# --- strip_frontmatter -------------------------------------------------------

def test_strip_frontmatter():
    assert rc.strip_frontmatter("---\na: 1\n---\n\nbody\n") == "body\n"
    assert rc.strip_frontmatter("no front\n---\nx") == "no front\n---\nx"
    assert rc.strip_frontmatter("---\nnever closed\n") == "---\nnever closed\n"


# --- builders ----------------------------------------------------------------

def test_inbox_text_forms():
    assert rc.inbox_text("look at this", "Tasks/x") == "look at this ([[Tasks/x]])"
    assert rc.inbox_text("", "Tasks/x") == "[[Tasks/x]]"
    t = rc.inbox_text("why?", "Tasks/x", "line one\n\nline three")
    assert t == "why?\n\nFrom [[Tasks/x]]:\n\n> line one\n>\n> line three"
    assert t.splitlines()[0] == "why?"          # the operator's words come first
    assert rc.inbox_text("", "Tasks/x", "q").startswith("From [[Tasks/x]]:")


def test_map_line():
    assert rc.map_line("check this", "Hardware/workbench") == "- check this [[Hardware/workbench]]"
    assert rc.map_line("", "Hardware/workbench") == "- [[Hardware/workbench]]"


def test_append_to_open_changes_only_one_line():
    out = rc.append_to_open(MAP, "- NEW")
    before, after = MAP.split("\n"), out.split("\n")
    assert len(after) == len(before) + 1
    i = after.index("- NEW")
    assert after[i - 1] == "- second open"
    assert after[:i] + after[i + 1:] == before


def test_append_to_open_empty_section_and_last_section():
    empty = "## Open\n\n## Parked\n"
    assert rc.append_to_open(empty, "- X") == "## Open\n- X\n\n## Parked\n"
    last = "## Open\n- a\n"
    assert rc.append_to_open(last, "- X") == "## Open\n- a\n- X\n"


def test_append_to_open_refuses_without_open():
    with pytest.raises(CopyError) as e:
        rc.append_to_open("## Done\n- x\n", "- X")
    assert e.value.status == 409


def test_outbox_note():
    stem, text = rc.outbox_note("Outbox/workbench: key", "body text\n", "Workbench: PowerShell", "alex", NOW)
    assert stem == "workbench-key-2026-12-15"
    assert 'destination: "Workbench: PowerShell"' in text and "type: outbox" in text
    assert "status: pending" in text and "Copied from [[Outbox/workbench: key]]" in text
    assert text.endswith("body text\n")


# --- copy (I/O) --------------------------------------------------------------

@pytest.fixture
def vault(tmp_path):
    (tmp_path / "Tasks").mkdir()
    (tmp_path / "Tasks" / "x.md").write_text("---\ntitle: x\n---\n\n# X\nbody\n")
    maps = tmp_path / "System" / "SessionMaps"
    maps.mkdir(parents=True)
    (maps / "2026-12-15-01.md").write_text(MAP)
    (maps / "2026-12-14-01.md").write_text(MAP.replace("status: open", "status: closed"))
    return tmp_path


def do(vault, **req):
    return rc.copy(vault, vault / "System" / "SessionMaps", req, "alex", append_capture, now=NOW)


def test_outbox_whole_note_and_never_overwrites(vault):
    r1 = do(vault, to="outbox", note="Tasks/x", destination="Workbench")
    r2 = do(vault, to="outbox", note="Tasks/x", destination="Workbench")
    assert r1["written"] == "Outbox/x-2026-12-15.md" and r2["written"] == "Outbox/x-2026-12-15-2.md"
    text = (vault / r1["written"]).read_text()
    assert 'author: "Alex"' in text                 # vault convention: the operator's name
    assert text.endswith("# X\nbody\n") and "title: x" not in text.split("---")[2]


def test_outbox_selection_and_destination_required(vault):
    r = do(vault, to="outbox", note="Tasks/x", destination="d", selection="just this")
    assert (vault / r["written"]).read_text().endswith("just this\n")
    with pytest.raises(CopyError):
        do(vault, to="outbox", note="Tasks/x", destination="  ")
    with pytest.raises(CopyError):
        do(vault, to="outbox", note="Tasks/x", destination="two\nlines")


def test_inbox_one_line_and_payload(vault):
    r = do(vault, to="inbox", note="Tasks/x", entry="later")
    assert r["payload"] is None
    assert (vault / "Inbox.md").read_text().endswith("] later ([[Tasks/x]])\n")
    r = do(vault, to="inbox", note="Tasks/x", entry="hm", selection="a quote")
    payload = (vault / "Inbox" / r["payload"]).read_text()
    assert payload.split("---\n\n", 1)[1] == "hm\n\nFrom [[Tasks/x]]:\n\n> a quote"


def test_map_appends_one_line(vault):
    path = vault / "System" / "SessionMaps" / "2026-12-15-01.md"
    path.chmod(0o644)
    r = do(vault, to="map", note="Tasks/x", entry="look", map="2026-12-15-01", selection="ignored")
    assert r["map"] == "2026-12-15-01"
    assert path.read_text() == rc.append_to_open(MAP, "- look [[Tasks/x]]")
    assert path.stat().st_mode & 0o777 == 0o644


def test_map_refusals(vault):
    for req, status in [
        (dict(map="2026-12-14-01"), 409),          # closed
        (dict(map="2026-12-13-01"), 404),          # missing
        (dict(map="../../etc"), 400),              # not a map id
        (dict(map="2026-12-15-01", entry="a\nb"), 400),
    ]:
        with pytest.raises(CopyError) as e:
            do(vault, to="map", note="Tasks/x", **req)
        assert e.value.status == status
    assert (vault / "System" / "SessionMaps" / "2026-12-15-01.md").read_text() == MAP


@pytest.mark.parametrize("note,status", [
    ("../outside", 403), (".git/config", 403), ("/etc/passwd", 403),
    ("Tasks/missing", 404), ("", 400), (None, 400),
])
def test_note_guards(vault, note, status):
    with pytest.raises(CopyError) as e:
        do(vault, to="inbox", note=note)
    assert e.value.status == status


def test_unknown_destination(vault):
    with pytest.raises(CopyError):
        do(vault, to="email", note="Tasks/x")


def test_map_keeps_crlf(vault):
    path = vault / "System" / "SessionMaps" / "2026-12-15-01.md"
    crlf = MAP.replace("\n", "\r\n").encode()
    path.write_bytes(crlf)
    do(vault, to="map", note="Tasks/x", entry="look", map="2026-12-15-01")
    out = path.read_bytes()
    assert out == crlf.replace(b"- second open\r\n", b"- second open\r\n- look [[Tasks/x]]\r\n")


def test_inbox_entry_verbatim_and_multiline(vault):
    r = do(vault, to="inbox", note="Tasks/x", entry="  line one\nline two  ")
    payload = (vault / "Inbox" / r["payload"]).read_text()
    assert payload.split("---\n\n", 1)[1] == "  line one\nline two   ([[Tasks/x]])"


def test_map_entry_still_one_line(vault):
    with pytest.raises(CopyError):
        do(vault, to="map", note="Tasks/x", entry="a\nb", map="2026-12-15-01")


def test_outbox_keeps_unicode(vault):
    r = do(vault, to="outbox", note="Tasks/x", destination="Workbench \u2014 PowerShell")
    assert 'destination: "Workbench \u2014 PowerShell"' in (vault / r["written"]).read_text()


def test_non_utf8_note_refused(vault):
    (vault / "Tasks" / "bin.md").write_bytes(b"\xff\xfe bad")
    with pytest.raises(CopyError) as e:
        do(vault, to="outbox", note="Tasks/bin", destination="d")
    assert e.value.status == 422
