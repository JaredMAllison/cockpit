"""The look-only phone page: served at /phone, reads only, text never markup."""
import re
import threading
import urllib.request
from datetime import date
from http.server import HTTPServer

import pytest

import cockpit
from holotable.config import DEFAULTS
from holotable.contacts import classify
from holotable.session_maps import read_map


def test_phone_is_served_and_every_local_file_exists():
    srv = HTTPServer(("127.0.0.1", 0), cockpit.CockpitHandler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{srv.server_address[1]}/phone") as r:
            assert r.headers["Content-Type"].startswith("text/html")
            html = r.read().decode()
    finally:
        srv.shutdown()
    local = [s for s in re.findall(r'(?:src|href)="([^"]+)"', html) if not s.startswith("http")]
    assert "holotable-ui/phone-page.js" in local
    for s in local:
        assert (cockpit.STATIC / s).is_file(), s


@pytest.mark.parametrize("name", ["phone.js", "phone-page.js"])
def test_phone_never_injects_html_and_never_writes(name):
    src = (cockpit.STATIC / "holotable-ui" / name).read_text()
    assert "dangerouslySetInnerHTML" not in src and "innerHTML" not in src
    assert not re.search(r"method\s*:|\bPOST\b|sendBeacon", src)


@pytest.mark.parametrize("raw,want", [("14:00", "14:00"), ("9:30", "09:30"), ("840", "14:00"), (645, "10:45"),
                                      (None, None), ("", None), ("soon", None), ("25:00", None), ("9999", None)])
def test_a_contact_carries_its_start_time(raw, want):
    """YAML reads an unquoted 14:00 as 840."""
    c = classify({"slug": "x", "status": "queued", "start_time": raw}, [], [], [], date(2026, 12, 24), DEFAULTS)
    assert c["start_time"] == want


def test_a_map_keeps_headings_outside_the_four():
    text = "---\nstatus: open\n---\n## Now\n- a\n\n## Waiting for a yes\n- b [[t]]\n\n## Empty one\n\n## Open\n- c\n"
    m = read_map("2026-12-24-01", text, lambda t: f"Tasks/{t}", lambda i: None)
    assert [x["text"] for x in m["sections"]["Now"]] == ["a"] and [x["text"] for x in m["sections"]["Open"]] == ["c"]
    assert [(x["heading"], [l["text"] for l in x["lines"]]) for x in m["extra"]] == [("Waiting for a yes", ["b [[t]]"])]
    assert m["extra"][0]["lines"][0]["links"][0]["id"] == "Tasks/t"
