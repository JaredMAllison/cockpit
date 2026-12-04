"""Inbox contract conformance cases 1-11, against inbox_capture.append_capture.
Real files in tmp_path; nothing mocked except the clock (passed in)."""
import re
from datetime import datetime

import pytest

import inbox_capture as inbox

NOW = datetime(2026, 12, 3, 16, 20)
LINE = re.compile(r"^- \[\d{4}-\d{2}-\d{2} \d{2}:\d{2}\] ")


@pytest.fixture
def box(tmp_path):
    return tmp_path / "Inbox.md"


def cap(box, text, **kw):
    return inbox.append_capture(box, text, author="Operator", now=NOW, **kw)


def test_1_terminated_file_gets_no_blank_line(box):
    box.write_text("# Inbox\n- [2026-12-03 09:00] earlier\n")
    cap(box, "next")
    assert box.read_text() == "# Inbox\n- [2026-12-03 09:00] earlier\n- [2026-12-03 16:20] next\n"


def test_2_unterminated_file_is_repaired_not_concatenated(box):
    box.write_text("- [2026-12-03 09:00] earlier")
    cap(box, "next")
    assert box.read_text().splitlines() == ["- [2026-12-03 09:00] earlier",
                                            "- [2026-12-03 16:20] next"]


def test_3_empty_file_gets_no_leading_newline(box):
    box.write_text("")
    cap(box, "first")
    assert box.read_text() == "- [2026-12-03 16:20] first\n"


def test_4_missing_file_is_created(box):
    cap(box, "first")
    assert box.read_text() == "- [2026-12-03 16:20] first\n"


def test_5_repeated_appends_one_per_line_and_terminated(box):
    for word in ("a", "b", "c"):
        cap(box, word)
    text = box.read_text()
    assert text.endswith("\n") and "\n\n" not in text
    assert len(text.splitlines()) == 3


def test_6_multiline_goes_to_inbox_dir_with_one_line_stub(box):
    payload = cap(box, "line one\nline two", label="[Sam (SMS)] ")
    assert payload == box.parent / "Inbox" / "2026-12-03-1620.md"
    assert box.read_text() == "- [2026-12-03 16:20] [Sam (SMS)] [[Inbox/2026-12-03-1620]] — line one\n"


def test_7_payload_body_is_byte_verbatim(box):
    text = "  indented\n- looks like an entry\n\n\ttab — dash: colon\n"
    payload = cap(box, text)
    assert payload.read_text().split("---\n\n", 1)[1] == text


def test_8_timestamp_is_local_clock_not_utc(box):
    """Without `now`, the stamp is the local wall clock (datetime.now())."""
    before = datetime.now().strftime("%Y-%m-%d %H:%M")
    inbox.append_capture(box, "x", author="Operator")
    after = datetime.now().strftime("%Y-%m-%d %H:%M")
    assert box.read_text()[3:19] in (before, after)


def test_9_line_shape_is_exact(box):
    cap(box, "hello")
    cap(box, "a\nb")
    assert all(LINE.match(l) for l in box.read_text().splitlines())


def test_10_same_minute_collision_is_suffixed(box):
    p1, p2, p3 = (cap(box, f"{i}\nmore") for i in range(3))
    assert [p.name for p in (p1, p2, p3)] == ["2026-12-03-1620.md", "2026-12-03-1620-2.md",
                                              "2026-12-03-1620-3.md"]
    assert box.read_text().count("[[Inbox/2026-12-03-1620-2]]") == 1


def test_11_payload_write_failure_writes_no_stub(box, monkeypatch):
    box.write_text("")
    def fail(*a, **k):
        raise OSError("disk full")
    monkeypatch.setattr(inbox.Path, "write_text", fail)
    with pytest.raises(OSError):
        cap(box, "a\nb")
    assert box.read_bytes() == b""


# ── beyond the numbered cases ─────────────────────────────────────────────

def test_preview_is_first_line_cut_at_80_with_ellipsis(box):
    cap(box, "x" * 100 + "\nsecond")
    assert box.read_text().rstrip("\n").endswith("— " + "x" * 80 + "…")


def test_trailing_newline_alone_is_not_multiline(box):
    """A text ending in a newline is still one line of content."""
    assert cap(box, "just this\n") is None
    assert box.read_text() == "- [2026-12-03 16:20] just this\n"


def test_author_with_quotes_cannot_break_frontmatter(box):
    payload = inbox.append_capture(box, "a\nb", author='Op "x"\nstatus: done', now=NOW)
    fm = payload.read_text().split("---\n")[1]
    assert "\nstatus:" not in fm.replace("\\n", "")
