"""Files beside the vault: only allowed folders and types, never a way out."""
import json
import threading
import urllib.error
import urllib.request
from http.server import HTTPServer

import pytest

import cockpit
from holotable import files


@pytest.fixture
def base(tmp_path):
    for d in ("images/sub", "emails", "packets/one", "voice/transcripts"):
        (tmp_path / d).mkdir(parents=True)
    (tmp_path / "images/a b.pdf").write_bytes(b"%PDF-1.4 x")
    (tmp_path / "images/sub/p.PNG").write_bytes(b"\x89PNG")
    (tmp_path / "images/page.html").write_text("<script>1</script>")
    (tmp_path / "images/pic.svg").write_text("<svg/>")
    (tmp_path / "images/.hidden.txt").write_text("no")
    (tmp_path / "emails/e.txt").write_text("héllo")
    (tmp_path / "packets/one/p.pdf").write_bytes(b"%PDF")
    (tmp_path / "voice/transcripts/v.txt").write_text("private")
    (tmp_path / "secret.txt").write_text("no")
    (tmp_path / "images/leak.txt").symlink_to(tmp_path / "voice/transcripts/v.txt")
    return tmp_path


@pytest.fixture
def server(base, monkeypatch):
    monkeypatch.setattr(cockpit, "FILES", base)
    srv = HTTPServer(("127.0.0.1", 0), cockpit.CockpitHandler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{srv.server_port}"
    srv.shutdown()


def get(url):
    try:
        with urllib.request.urlopen(url) as r:
            return r.status, r.headers, r.read()
    except urllib.error.HTTPError as e:
        return e.code, e.headers, e.read()


@pytest.mark.parametrize("file_id,ctype,body", [
    ("images/a%20b.pdf", "application/pdf", b"%PDF-1.4 x"),
    ("images/sub/p.PNG", "image/png", b"\x89PNG"),
    ("emails/e.txt", "text/plain; charset=utf-8", "héllo".encode()),
])
def test_serves_the_file_with_its_type(server, file_id, ctype, body):
    status, headers, got = get(f"{server}/api/files/{file_id}")
    assert (status, headers["Content-Type"], got) == (200, ctype, body)
    assert headers["X-Content-Type-Options"] == "nosniff"


@pytest.mark.parametrize("file_id", [
    "voice/transcripts/v.txt", "secret.txt", "images", "images/", "images/none.pdf", "images/.hidden.txt",
    "images/leak.txt", "images/../voice/transcripts/v.txt", "images/%2e%2e/voice/transcripts/v.txt",
    "images/..%2fsecret.txt", "/etc/passwd", "images//a.pdf", "images/%00.pdf", "images/" + "a" * 500 + ".pdf",
])
def test_everything_else_is_not_found(server, file_id):
    status, _, body = get(f"{server}/api/files/{file_id}")
    assert status == 404 and b"private" not in body


@pytest.mark.parametrize("name", ["page.html", "pic.svg"])
def test_types_that_can_carry_script_are_refused(server, name):
    assert get(f"{server}/api/files/images/{name}")[0] == 415


def test_too_large(base, monkeypatch):
    monkeypatch.setattr(files, "MAX_BYTES", 3)
    with pytest.raises(files.FileError) as e:
        files.find_file(base, "images/a b.pdf")
    assert e.value.status == 413


def test_list_holds_only_what_can_be_opened(server):
    status, _, body = get(f"{server}/api/files")
    ids = [f["id"] for d in json.loads(body)["folders"] for f in d["files"]]
    assert status == 200
    assert sorted(ids) == ["emails/e.txt", "images/a b.pdf", "images/sub/p.PNG", "packets/one/p.pdf"]


def test_no_files_folder_is_an_empty_list(tmp_path):
    assert files.list_files(tmp_path / "nope") == {"folders": []}
