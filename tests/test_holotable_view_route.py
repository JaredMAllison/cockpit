"""/api/holotable/view through a real cockpit server."""
import json
import threading
import urllib.error
import urllib.request
from http.server import HTTPServer

import pytest

import cockpit


@pytest.fixture
def base():
    cockpit._view_state.clear()
    srv = HTTPServer(("127.0.0.1", 0), cockpit.CockpitHandler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{srv.server_address[1]}"
    srv.shutdown()
    srv.server_close()


def post(url, payload):
    data = payload if isinstance(payload, bytes) else json.dumps(payload).encode()
    req = urllib.request.Request(url, data=data, headers={"Content-Type": "application/json"}, method="POST")
    try:
        with urllib.request.urlopen(req) as r:
            return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e:
        return e.code, None


def get(url):
    with urllib.request.urlopen(url) as r:
        return json.loads(r.read())


def test_nothing_reported_yet(base):
    v = get(base + "/api/holotable/view")
    assert v["reader"] is None and v["updated"] is None


def test_a_posted_view_is_what_get_returns(base):
    assert post(base + "/api/holotable/view", {"reader": "Tasks/a", "hero": "reader"})[0] == 200
    v = get(base + "/api/holotable/view")
    assert v["reader"] == "Tasks/a" and v["hero"] == "reader" and v["selected"] is None
    assert v["updated"]


def test_a_bad_id_is_refused_and_the_old_view_kept(base):
    post(base + "/api/holotable/view", {"reader": "Tasks/a"})
    assert post(base + "/api/holotable/view", {"reader": "../../etc/passwd"})[0] == 400
    assert get(base + "/api/holotable/view")["reader"] == "Tasks/a"


def test_an_oversized_body_is_refused(base):
    assert post(base + "/api/holotable/view", b'{"reader": "' + b"x" * 5000 + b'"}')[0] == 413


def raw_post(base, path, body=b"{}", headers=None):
    """POST with exact headers (urllib would fix Content-Length for us)."""
    import http.client
    host, port = base.replace("http://", "").split(":")
    conn = http.client.HTTPConnection(host, int(port), timeout=5)
    conn.putrequest("POST", path, skip_host="Host" in (headers or {}))
    if "Host" not in (headers or {}):
        conn.putheader("Host", f"{host}:{port}")
    for k, v in (headers or {}).items():
        conn.putheader(k, v)
    conn.endheaders()
    if body:
        conn.send(body)
    try:
        return conn.getresponse().status
    finally:
        conn.close()


def test_a_negative_or_non_numeric_length_is_refused(base):
    for length in ("-1", "abc"):
        st = raw_post(base, "/api/holotable/view", b'{"hero": "battle"}',
                      {"Content-Type": "application/json", "Content-Length": length})
        assert st == 400, length


def test_a_post_that_is_not_json_is_refused(base):
    # text/plain needs no CORS preflight: any web page could send it.
    body = b'{"reader": "Tasks/a"}'
    st = raw_post(base, "/api/holotable/view", body, {"Content-Type": "text/plain", "Content-Length": str(len(body))})
    assert st == 415
    assert get(base + "/api/holotable/view")["reader"] is None


def test_a_post_from_another_site_is_refused(base):
    body = b'{"reader": "Tasks/a"}'
    st = raw_post(base, "/api/holotable/view", body, {"Content-Type": "application/json", "Content-Length": str(len(body)),
                                                       "Origin": "https://evil.example"})
    assert st == 403


def test_an_unhashable_hero_is_a_400_not_a_dropped_connection(base):
    assert post(base + "/api/holotable/view", {"hero": ["battle"]})[0] == 400


def test_the_view_only_listener_serves_the_view_and_nothing_else():
    cockpit._view_state.clear()
    cockpit._view_state.update({"reader": "Tasks/a", "updated": "t"})
    srv = HTTPServer(("127.0.0.1", 0), cockpit.ViewOnlyHandler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{srv.server_address[1]}"
    try:
        assert get(url + "/api/holotable/view")["reader"] == "Tasks/a"
        for path in ("/api/operator", "/api/vault/read/Tasks/a.md", "/", "/api/holotable"):
            with pytest.raises(urllib.error.HTTPError) as e:
                get(url + path)
            assert e.value.code == 404, path
        assert post(url + "/api/vault/write", {"path": "x.md", "content": "x"})[0] == 405
    finally:
        srv.shutdown()
        srv.server_close()


def test_a_same_host_post_through_the_proxy_is_allowed(base):
    # nginx forwards Host without the port ($host); the browser's Origin has it.
    body = b'{"reader": "Tasks/a"}'
    st = raw_post(base, "/api/holotable/view", body, {"Content-Type": "application/json", "Content-Length": str(len(body)),
                                                       "Origin": "http://localhost:9100", "Host": "localhost"})
    assert st == 200
