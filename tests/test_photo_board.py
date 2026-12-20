"""Photo board: scan, path safety, drafts, and the HTTP routes. Invented data only."""
import json
import threading
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer

import pytest

from photo_board.board import Drafts, make_handler, resolve, scan


@pytest.fixture
def drive(tmp_path):
    root = tmp_path / "drive"
    (root / "Pictures" / "2020").mkdir(parents=True)
    (root / "SteamLibrary" / "steamapps").mkdir(parents=True)
    (root / "$RECYCLE.BIN").mkdir()
    (root / "Pictures" / "2020" / "beach.JPG").write_bytes(b"\xff\xd8jpeg")
    (root / "Pictures" / "cat.heic").write_bytes(b"heic")
    (root / "Pictures" / "notes.txt").write_text("not a photo")
    (root / "SteamLibrary" / "steamapps" / "icon.png").write_bytes(b"png")
    (root / "$RECYCLE.BIN" / "old.jpg").write_bytes(b"x")
    (tmp_path / "outside.jpg").write_bytes(b"secret")
    (root / "link.jpg").symlink_to(tmp_path / "outside.jpg")
    return root


def test_scan_finds_photos_and_skips_game_and_system_folders(drive):
    items = scan(drive)
    assert [i["id"] for i in items] == ["Pictures/2020/beach.JPG", "Pictures/cat.heic"]
    beach, cat = items
    assert beach["viewable"] is True and cat["viewable"] is False
    assert beach["folder"] == "Pictures/2020" and beach["path"].endswith("Pictures/2020/beach.JPG")


@pytest.mark.parametrize("bad", ["../outside.jpg", "Pictures/../../outside.jpg", "link.jpg",
                                 "Pictures/notes.txt", "Pictures/missing.jpg", "", "a\x00b.jpg"])
def test_resolve_refuses_anything_outside_or_not_a_photo(drive, bad):
    assert resolve(drive, bad) is None


def test_resolve_accepts_a_photo(drive):
    assert resolve(drive, "Pictures/2020/beach.JPG") == (drive / "Pictures/2020/beach.JPG").resolve()


def test_drafts_set_exact_state_and_persist(tmp_path):
    p = tmp_path / "d" / "SER1.json"
    d = Drafts(p)
    assert d.set("a.jpg", action="keep") == {"action": "keep"}
    assert d.set("a.jpg", action="keep") == {"action": "keep"}  # never a toggle
    assert d.set("a.jpg", note="Mum's birthday") == {"action": "keep", "note": "Mum's birthday"}
    assert d.set("a.jpg", action=None) == {"note": "Mum's birthday"}
    assert d.set("a.jpg", note="  ") == {}
    assert "a.jpg" not in Drafts(p).data
    d.set("b.jpg", action="partner")
    assert Drafts(p).data == {"b.jpg": {"action": "partner"}}
    with pytest.raises(ValueError):
        d.set("b.jpg", action="burn")
    with pytest.raises(ValueError):
        d.set("b.jpg", note="x" * 3000)


def test_a_failed_write_changes_nothing(tmp_path, monkeypatch):
    p = tmp_path / "d" / "SER1.json"
    d = Drafts(p)
    d.set("a.jpg", action="keep")

    def boom(*a, **k):
        raise OSError(28, "No space left on device")
    monkeypatch.setattr("photo_board.board.os.replace", boom)
    with pytest.raises(OSError):
        d.set("a.jpg", action="delete")
    assert d.data == {"a.jpg": {"action": "keep"}}
    assert [x.name for x in p.parent.iterdir()] == ["SER1.json"]  # no temp file left


def test_drafts_key_never_shared_between_unknown_drives(tmp_path):
    from photo_board.board import drafts_key
    assert drafts_key({"serial": "AB 12"}, tmp_path, True) == "AB_12"
    assert drafts_key({"serial": None, "uuid": "1234-ABCD"}, tmp_path, True) == "fs-1234-ABCD"
    assert drafts_key({"serial": None, "uuid": None}, tmp_path, True) is None
    assert drafts_key({"serial": "S"}, tmp_path / "Pics", False) == "S-Pics"


def test_non_utf8_names_get_a_safe_id_that_resolves(tmp_path):
    import os
    root = tmp_path / "drive"
    root.mkdir()
    raw = os.fsencode(str(root)) + b"/caf\xe9.jpg"
    with open(raw, "wb") as f:
        f.write(b"jpeg")
    (item,) = scan(root)
    assert item["id"].startswith("b64:")
    item["id"].encode("utf-8")           # safe for a URL
    assert "\\xe9" in item["path"]     # shown, not a lone surrogate
    assert resolve(root, item["id"]) is not None
    assert resolve(root, "b64:!!notbase64") is None


@pytest.fixture
def server(drive, tmp_path):
    drafts = Drafts(tmp_path / "drafts" / "SER1.json")
    ident = {"mount": str(drive), "serial": "SER1", "label": "test", "source": None}
    srv = ThreadingHTTPServer(("127.0.0.1", 0), make_handler(drive.resolve(), drafts, ident))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{srv.server_port}", drafts
    srv.shutdown()


def _get(url):
    with urllib.request.urlopen(url) as r:
        return r.status, r.headers.get("Content-Type"), r.read()


def _post(url, obj):
    req = urllib.request.Request(url, data=json.dumps(obj).encode(), headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req) as r:
            return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read())


def test_routes(server):
    url, drafts = server
    _, _, body = _get(url + "/api/photos")
    d = json.loads(body)
    assert d["drive"]["serial"] == "SER1" and len(d["items"]) == 2 and d["drafts"] == {}
    code, ctype, img = _get(url + "/api/photos/file?id=Pictures/2020/beach.JPG")
    assert code == 200 and ctype == "image/jpeg" and img == b"\xff\xd8jpeg"
    assert _post(url + "/api/photos/draft", {"id": "Pictures/cat.heic", "action": "marlin", "note": "scan"}) == (
        200, {"id": "Pictures/cat.heic", "draft": {"action": "marlin", "note": "scan"}})
    assert _post(url + "/api/photos/draft", {"id": "Pictures/cat.heic", "action": None}) == (
        200, {"id": "Pictures/cat.heic", "draft": {"note": "scan"}})
    assert "action" not in drafts.data["Pictures/cat.heic"]
    assert d["scanning"] is False


@pytest.mark.parametrize("bad", ["/api/photos/file?id=../outside.jpg", "/api/photos/file?id=link.jpg", "/nope"])
def test_routes_refuse_outside_paths(server, bad):
    url, _ = server
    with pytest.raises(urllib.error.HTTPError) as e:
        _get(url + bad)
    assert e.value.code == 404


def test_draft_refuses_unknown_photos_and_actions(server):
    url, drafts = server
    assert _post(url + "/api/photos/draft", {"id": "../outside.jpg", "action": "keep"})[0] == 400
    assert _post(url + "/api/photos/draft", {"id": "Pictures/cat.heic", "action": "burn"})[0] == 400
    assert drafts.data == {}
