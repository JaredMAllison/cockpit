"""The holotable page and its scripts are served by a real cockpit server (static route)."""
import re
import threading
import urllib.error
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


@pytest.mark.parametrize("path", ["model.js", "windows.js", "intel.js", "filters.js", "adls.js", "labels.js", "search.js", "scene.js", "Holotable.jsx"])
def test_holotable_scripts_are_served_as_javascript(base, path):
    status, ctype, _ = _get(f"{base}/holotable-ui/{path}")
    assert status == 200
    assert "javascript" in ctype


def test_page_loads_adls_before_the_shell(base):
    _, _, body = _get(f"{base}/holotable.html")
    assert body.index("holotable-ui/adls.js") < body.index("holotable-ui/Holotable.jsx")


def test_page_loads_filters_after_model_and_before_the_shell(base):
    _, _, body = _get(f"{base}/holotable.html")
    assert body.index("holotable-ui/model.js") < body.index("holotable-ui/filters.js") < body.index("holotable-ui/Holotable.jsx")


@pytest.mark.parametrize("name", ["Holotable.jsx", "files.js", "filters.js", "adls.js", "labels.js", "search.js"])
def test_page_never_uses_raw_html_injection(name):
    """Note text and project names are untrusted: render as text, never as markup."""
    src = (cockpit.STATIC / "holotable-ui" / name).read_text()
    assert "dangerouslySetInnerHTML" not in src
    assert "innerHTML" not in src


@pytest.mark.parametrize("path", ["/", "/?t=1"])
def test_front_page_is_the_holotable(base, path):
    status, _, body = _get(f"{base}{path}")
    assert status == 200
    assert "holotable-ui/Holotable.jsx" in body
    assert 'window.COCKPIT_ENV="' in body


def test_old_panel_screen_is_gone(base):
    with pytest.raises(urllib.error.HTTPError) as e:
        _get(f"{base}/app.jsx")
    assert e.value.code == 404


def test_every_local_script_the_page_names_exists():
    html = (cockpit.STATIC / "holotable.html").read_text()
    srcs = re.findall(r'src="([^"]+)"', html)
    assert srcs
    for src in srcs:
        if not src.startswith("http"):
            assert (cockpit.STATIC / src).is_file(), src


@pytest.mark.parametrize("path", ["/.git/config", "/.gitignore", "/.superpowers/x", "/hooks/.hidden.js"])
def test_dot_paths_are_never_served(tmp_path, monkeypatch, path):
    """The image and dev tree hold .git (history, backup refs) and ledgers: never serve a dot segment."""
    for f in (".git/config", ".gitignore", ".superpowers/x", "hooks/.hidden.js", "hooks/ok.js"):
        (tmp_path / f).parent.mkdir(parents=True, exist_ok=True)
        (tmp_path / f).write_text("secret")
    monkeypatch.setattr(cockpit, "STATIC", tmp_path)
    srv = HTTPServer(("127.0.0.1", 0), cockpit.CockpitHandler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{srv.server_address[1]}"
    try:
        assert _get(f"{url}/hooks/ok.js")[0] == 200
        with pytest.raises(urllib.error.HTTPError) as e:
            _get(f"{url}{path}")
        assert e.value.code == 404
    finally:
        srv.shutdown()
