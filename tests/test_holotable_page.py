"""The holotable page and its scripts are served by a real cockpit server (static route)."""
import threading
import urllib.request
from http.server import HTTPServer

import pytest

import cockpit


@pytest.fixture
def base():
    srv = HTTPServer(("127.0.0.1", 0), cockpit.CockpitHandler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{srv.server_address[1]}"
    srv.shutdown()


def _get(url):
    with urllib.request.urlopen(url) as r:
        return r.status, r.headers.get("Content-Type", ""), r.read().decode()


def test_page_pins_three_and_loads_the_shell(base):
    status, _, body = _get(f"{base}/holotable.html")
    assert status == 200
    assert "three@0.170.0" in body
    assert "holotable-ui/Holotable.jsx" in body


@pytest.mark.parametrize("path", ["model.js", "windows.js", "intel.js", "filters.js", "scene.js", "Holotable.jsx"])
def test_holotable_scripts_are_served_as_javascript(base, path):
    status, ctype, _ = _get(f"{base}/holotable-ui/{path}")
    assert status == 200
    assert "javascript" in ctype


def test_page_loads_filters_after_model_and_before_the_shell(base):
    _, _, body = _get(f"{base}/holotable.html")
    assert body.index("holotable-ui/model.js") < body.index("holotable-ui/filters.js") < body.index("holotable-ui/Holotable.jsx")


@pytest.mark.parametrize("name", ["Holotable.jsx", "filters.js"])
def test_page_never_uses_raw_html_injection(name):
    """Note text and project names are untrusted: render as text, never as markup."""
    src = (cockpit.STATIC / "holotable-ui" / name).read_text()
    assert "dangerouslySetInnerHTML" not in src
    assert "innerHTML" not in src
