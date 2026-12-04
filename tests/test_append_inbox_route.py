"""The HTTP endpoint delegates to inbox_capture and fails loudly."""
import json
import threading
import urllib.error
import urllib.request
from http.server import HTTPServer

import pytest

import cockpit


@pytest.fixture
def server(tmp_path, monkeypatch):
    monkeypatch.setattr(cockpit, "VAULT", tmp_path)
    srv = HTTPServer(("127.0.0.1", 0), cockpit.CockpitHandler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{srv.server_port}", tmp_path
    srv.shutdown()


def post(url, text):
    req = urllib.request.Request(f"{url}/api/vault/append-inbox",
                                 data=json.dumps({"text": text}).encode(),
                                 headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req) as r:
            return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read())


def test_single_line_capture(server):
    url, vault = server
    status, body = post(url, "hello")
    assert status == 200 and body == {"appended": True, "payload": None}
    assert (vault / "Inbox.md").read_text().endswith("] hello\n")


def test_multiline_capture_writes_payload(server):
    url, vault = server
    status, body = post(url, "one\ntwo")
    assert status == 200 and body["payload"].endswith(".md")
    assert (vault / "Inbox" / body["payload"]).read_text().endswith("one\ntwo")


def test_write_failure_is_reported_not_swallowed(server):
    url, vault = server
    (vault / "Inbox.md").mkdir()  # appending to a directory raises OSError
    status, body = post(url, "lost?")
    assert status == 500 and body["appended"] is False
