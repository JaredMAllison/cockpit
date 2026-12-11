"""The cockpit passes the photo board's routes through. Invented data only."""
import json
import threading
import urllib.error
import urllib.request
from http.server import HTTPServer, ThreadingHTTPServer

import pytest

import cockpit
from photo_board.board import Drafts, make_handler


@pytest.fixture
def cockpit_url(tmp_path, monkeypatch):
    root = tmp_path / "drive"
    root.mkdir()
    (root / "a.png").write_bytes(b"\x89PNG")
    board = ThreadingHTTPServer(("127.0.0.1", 0), make_handler(root.resolve(), Drafts(tmp_path / "d.json"),
                                                               {"mount": str(root), "serial": "S", "label": None, "source": None}))
    threading.Thread(target=board.serve_forever, daemon=True).start()
    vault = tmp_path / "vault"
    vault.mkdir()
    monkeypatch.setattr(cockpit, "VAULT", vault)
    monkeypatch.setattr(cockpit, "PHOTO_BOARD_URL", f"http://127.0.0.1:{board.server_port}")
    srv = HTTPServer(("127.0.0.1", 0), cockpit.CockpitHandler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{srv.server_port}"
    srv.shutdown()
    board.shutdown()


def test_list_file_and_draft_pass_through(cockpit_url):
    with urllib.request.urlopen(cockpit_url + "/api/photos") as r:
        assert [i["id"] for i in json.loads(r.read())["items"]] == ["a.png"]
    with urllib.request.urlopen(cockpit_url + "/api/photos/file?id=a.png") as r:
        assert r.headers["Content-Type"] == "image/png" and r.read() == b"\x89PNG"
    req = urllib.request.Request(cockpit_url + "/api/photos/draft", data=b'{"id": "a.png", "action": "keep"}',
                                 headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req) as r:
        assert json.loads(r.read())["draft"] == {"action": "keep"}


def test_not_running_is_503(cockpit_url, monkeypatch):
    monkeypatch.setattr(cockpit, "PHOTO_BOARD_URL", "http://127.0.0.1:1")
    with pytest.raises(urllib.error.HTTPError) as e:
        urllib.request.urlopen(cockpit_url + "/api/photos")
    assert e.value.code == 503
    monkeypatch.setattr(cockpit, "PHOTO_BOARD_URL", "")
    with pytest.raises(urllib.error.HTTPError) as e:
        urllib.request.urlopen(cockpit_url + "/api/photos")
    assert e.value.code == 503


def test_draft_post_needs_json_and_a_small_body(cockpit_url):
    req = urllib.request.Request(cockpit_url + "/api/photos/draft", data=b"x" * 9000, headers={"Content-Type": "application/json"})
    with pytest.raises(urllib.error.HTTPError) as e:
        urllib.request.urlopen(req)
    assert e.value.code == 413
    req = urllib.request.Request(cockpit_url + "/api/photos/draft", data=b"{}", headers={"Content-Type": "text/plain"})
    with pytest.raises(urllib.error.HTTPError) as e:
        urllib.request.urlopen(req)
    assert e.value.code == 415


def test_a_slow_board_is_504_not_not_running(tmp_path, monkeypatch, cockpit_url):
    monkeypatch.setattr(cockpit.urllib.request, "urlopen", lambda *a, **k: (_ for _ in ()).throw(TimeoutError()))
    code, _, body = cockpit._photo_proxy("/api/photos")
    assert code == 504 and b"too slow" in body
