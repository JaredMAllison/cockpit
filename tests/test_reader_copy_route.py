"""POST /api/reader/copy: the route delegates to holotable.reader_copy and
keeps the cockpit's POST guards (JSON only, same origin, size cap)."""
import json
import threading
import urllib.error
import urllib.request
from http.server import HTTPServer

import pytest

import cockpit

MAP = "---\nstatus: open\n---\n\n## Open\n- one\n\n## Parked\n"


@pytest.fixture
def server(tmp_path, monkeypatch):
    monkeypatch.setattr(cockpit, "VAULT", tmp_path)
    (tmp_path / "Tasks").mkdir()
    (tmp_path / "Tasks" / "x.md").write_text("---\nt: 1\n---\nbody\n")
    maps = tmp_path / "System" / "SessionMaps"
    maps.mkdir(parents=True)
    (maps / "2026-12-15-01.md").write_text(MAP)
    srv = HTTPServer(("127.0.0.1", 0), cockpit.CockpitHandler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{srv.server_port}", tmp_path
    srv.shutdown()


def post(url, payload, ctype="application/json", origin=None, raw=None):
    headers = {"Content-Type": ctype}
    if origin:
        headers["Origin"] = origin
    req = urllib.request.Request(f"{url}/api/reader/copy",
                                 data=raw if raw is not None else json.dumps(payload).encode(),
                                 headers=headers)
    try:
        with urllib.request.urlopen(req) as r:
            return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e:
        body = e.read()
        try:
            return e.code, json.loads(body)
        except ValueError:
            return e.code, body


def test_each_destination(server):
    url, vault = server
    status, body = post(url, {"to": "outbox", "note": "Tasks/x", "destination": "Workbench"})
    assert status == 200 and body["ok"] and (vault / body["written"]).read_text().endswith("body\n")
    status, body = post(url, {"to": "inbox", "note": "Tasks/x", "entry": "later"})
    assert status == 200 and (vault / "Inbox.md").read_text().endswith("later ([[Tasks/x]])\n")
    status, body = post(url, {"to": "map", "note": "Tasks/x", "entry": "look", "map": "2026-12-15-01"})
    assert status == 200 and body["map"] == "2026-12-15-01"
    assert "- one\n- look [[Tasks/x]]\n" in (vault / "System/SessionMaps/2026-12-15-01.md").read_text()


def test_refusals_carry_status_and_message(server):
    url, _ = server
    status, body = post(url, {"to": "map", "note": "Tasks/x", "map": "2026-12-01-01"})
    assert status == 404 and body == {"ok": False, "error": "map not found"}
    status, body = post(url, {"to": "inbox", "note": "../../etc/passwd"})
    assert status == 403 and not body["ok"]


def test_post_guards(server):
    url, vault = server
    assert post(url, {"to": "inbox", "note": "Tasks/x"}, ctype="text/plain")[0] == 415
    assert post(url, {"to": "inbox", "note": "Tasks/x"}, origin="https://evil.example")[0] == 403
    assert post(url, None, raw=b"x" * (cockpit.COPY_MAX_BYTES + 1))[0] == 413
    assert not (vault / "Inbox.md").exists()
