"""/api/holotable through a real cockpit server; only Marlin's HTTP fetches are stood in for."""
import json
import threading
import urllib.error
import urllib.request
from datetime import date, timedelta
from http.server import HTTPServer

import pytest

import cockpit


def _vault(tmp_path):
    (tmp_path / "Tasks").mkdir()
    (tmp_path / "Projects").mkdir()
    (tmp_path / "Tasks" / "a.md").write_text("---\ntitle: A\n---\n- [ ] first [[b]]\nnotes: a+b & c\n")
    (tmp_path / "Projects" / "b.md").write_text("Project B\n")
    (tmp_path / "Inbox.md").write_text("one\n\ntwo\n")
    (tmp_path / "Tasks" / "a b — c.md").write_text("[[a]]")
    (tmp_path / "notes.txt").write_text("not markdown")
    return tmp_path


def _serve(monkeypatch, tmp_path, upstream):
    monkeypatch.setattr(cockpit, "VAULT", _vault(tmp_path))
    monkeypatch.setattr(cockpit, "_fetch_json", lambda url, token=None: upstream.get(url))
    cockpit._holotable_cache.clear()
    srv = HTTPServer(("127.0.0.1", 0), cockpit.CockpitHandler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, f"http://127.0.0.1:{srv.server_address[1]}"


@pytest.fixture
def server(tmp_path, monkeypatch):
    soon = (date.today() + timedelta(days=3)).isoformat()
    upstream = {
        cockpit.MARLIN_TASKS_URL: {"tasks": [{"slug": "a", "title": "A", "status": "queued",
                                              "goal_date": soon, "project": "",
                                              "external_id": "Tasks/a.md"}]},
        cockpit.MARLIN_PROJECTS_URL: [{"slug": "b", "title": "B", "priority": 2}],
    }
    srv, url = _serve(monkeypatch, tmp_path, upstream)
    yield url
    srv.shutdown()
    srv.server_close()


@pytest.fixture
def dead_marlin(tmp_path, monkeypatch):
    srv, url = _serve(monkeypatch, tmp_path, {})
    yield url
    srv.shutdown()
    srv.server_close()


def get(url):
    with urllib.request.urlopen(url) as r:
        return json.loads(r.read())


def status_of(url):
    try:
        with urllib.request.urlopen(url) as r:
            return r.status
    except urllib.error.HTTPError as e:
        return e.code


def test_holotable_endpoint_returns_payload(server):
    p = get(server + "/api/holotable")
    assert {"contacts", "forecast", "flotsam", "stale", "operator"} <= set(p)
    (c,) = p["contacts"]
    assert c["layer"] == "move" and c["move"] == "first [[b]]"
    assert p["flotsam"]["inbox_lines"] == 2
    assert p["stale"] is False


def test_holotable_marks_stale_when_marlin_unreachable(dead_marlin):
    p = get(dead_marlin + "/api/holotable")
    assert p["stale"] is True
    assert "tasks" in p["stale_reason"]


def test_intel_returns_neighbors(server):
    i = get(server + "/api/holotable/intel/Tasks/a")
    assert i["id"] == "Tasks/a"
    assert i["out"] == ["Projects/b"]
    assert i["brief"]["links"] == ["Projects/b"]
    assert i["brief"]["layer"] == "move"
    b = get(server + "/api/holotable/intel/Projects/b")
    assert b["in"] == ["Tasks/a"]


def test_intel_rejects_traversal(server):
    assert status_of(server + "/api/holotable/intel/../../etc/passwd") == 403
    assert status_of(server + "/api/holotable/intel//etc/passwd") == 403


def test_intel_missing_note_is_404(server):
    assert status_of(server + "/api/holotable/intel/Tasks/nope") == 404


def test_intel_decodes_spaces_and_unicode(server):
    i = get(server + "/api/holotable/intel/Tasks/a%20b%20%E2%80%94%20c")
    assert i["id"] == "Tasks/a b — c" and i["out"] == ["Tasks/a"]


def test_intel_rejects_encoded_traversal_and_null(server):
    assert status_of(server + "/api/holotable/intel/%2e%2e/%2e%2e/etc/passwd") == 403
    assert status_of(server + "/api/holotable/intel/Tasks/a%00") == 404


def test_intel_non_markdown_is_404(server):
    assert status_of(server + "/api/holotable/intel/notes.txt") == 404


def test_holotable_survives_non_dict_tasks_payload(tmp_path, monkeypatch):
    srv, url = _serve(monkeypatch, tmp_path, {cockpit.MARLIN_TASKS_URL: ["unexpected"],
                                              cockpit.MARLIN_PROJECTS_URL: []})
    try:
        p = get(url + "/api/holotable")
        assert p["stale"] is True and p["contacts"] == []
    finally:
        srv.shutdown(); srv.server_close()


def test_vault_read_decodes_spaces_and_em_dashes(server):
    """The Reader asks for /api/vault/read/<per-segment-encoded id>.md; real ids have spaces and em dashes."""
    url = f"{server}/api/vault/read/Tasks/a%20b%20%E2%80%94%20c.md"
    with urllib.request.urlopen(url) as r:
        assert r.status == 200
        assert r.read().decode() == "[[a]]"


def test_vault_read_still_refuses_encoded_traversal(server):
    url = f"{server}/api/vault/read/..%2F..%2Fetc%2Fpasswd.md"
    with pytest.raises(urllib.error.HTTPError) as e:
        urllib.request.urlopen(url)
    assert e.value.code in (403, 404)
