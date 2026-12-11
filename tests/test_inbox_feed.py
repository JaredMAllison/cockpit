"""Inbox notification feed and the vault tree. Invented data only."""
import json
import threading
import urllib.error
import urllib.request
from http.server import HTTPServer

import pytest

import cockpit
from holotable.inbox_feed import build_feed, mark_seen, parse_inbox, read_seen
from holotable.vault_tree import build_tree, resolver

INBOX = """# Inbox
*Capture buffer.*
- [2026-01-02 09:00] [Ann (SMS)] water the ferns
- [2026-01-03 10:30] [Email] (no subject) → [[Emails/no-subject-2026-01-03]]
- loose line with no stamp
"""


def test_parse_keeps_every_entry_and_reads_who():
    items = parse_inbox(INBOX)
    assert [i["ts"] for i in items] == ["2026-01-02 09:00", "2026-01-03 10:30", None]
    assert items[0]["who"] == "Ann (SMS)" and items[0]["text"] == "water the ferns"
    assert items[1]["links"] == ["Emails/no-subject-2026-01-03"]


def test_everything_stamped_is_new_until_seen(tmp_path):
    (tmp_path / "Inbox.md").write_text(INBOX)
    f = build_feed(tmp_path / "Inbox.md", tmp_path / "seen.json")
    assert f["new"] == 2 and f["seen_through"] is None and f["newest"] == "2026-01-03 10:30"
    assert f["items"][0]["ts"] is None          # newest first: file order reversed
    assert f["items"][0]["new"] is False        # unstamped is never new


def test_seen_mark_quiets_older_and_only_moves_forward(tmp_path):
    (tmp_path / "Inbox.md").write_text(INBOX)
    seen = tmp_path / ".lmf" / "cockpit" / "seen.json"
    assert mark_seen(seen, "2026-01-02 09:00") == "2026-01-02 09:00"
    assert build_feed(tmp_path / "Inbox.md", seen)["new"] == 1
    assert mark_seen(seen, "2025-12-31 00:00") == "2026-01-02 09:00"   # never backwards
    assert read_seen(seen) == "2026-01-02 09:00"
    with pytest.raises(ValueError):
        mark_seen(seen, "yesterday")


def test_corrupt_seen_file_counts_as_unseen(tmp_path):
    (tmp_path / "Inbox.md").write_text(INBOX)
    (tmp_path / "seen.json").write_text("{not json")
    assert build_feed(tmp_path / "Inbox.md", tmp_path / "seen.json")["new"] == 2


def test_missing_inbox_is_reported_not_raised(tmp_path):
    f = build_feed(tmp_path / "Inbox.md", tmp_path / "seen.json")
    assert f["items"] == [] and f["error"]


def _vault(tmp_path):
    for rel in ["Tasks/a.md", "Tasks/b.md", "Emails/no-subject-2026-01-03.md", "Home.md",
                "Private/secret.md", ".git/x.md", "_backup/old.md", ".lmf/cockpit/n.md", "Images/pic.png"]:
        p = tmp_path / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text("x")
    return tmp_path


def test_tree_hides_private_dot_and_backup_folders(tmp_path):
    t = build_tree(_vault(tmp_path))
    names = [f["path"] for f in t["folders"]]
    assert names == ["", "Emails", "Tasks"]       # root first, then by name
    ids = [n["id"] for f in t["folders"] for n in f["notes"]]
    assert "Private/secret" not in ids and not any(i.startswith((".", "_backup")) for i in ids)
    assert "Images/pic" not in ids                 # markdown only


def test_resolver_by_path_or_unique_name_never_hidden(tmp_path):
    r = resolver(_vault(tmp_path))
    assert r("Emails/no-subject-2026-01-03") == "Emails/no-subject-2026-01-03"
    assert r("no-subject-2026-01-03") == "Emails/no-subject-2026-01-03"
    assert r("secret") is None and r("nope") is None


@pytest.fixture
def server(tmp_path, monkeypatch):
    v = _vault(tmp_path)
    (v / "Inbox.md").write_text(INBOX)
    monkeypatch.setattr(cockpit, "VAULT", v)
    srv = HTTPServer(("127.0.0.1", 0), cockpit.CockpitHandler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{srv.server_port}", v
    srv.shutdown()


def get(url):
    with urllib.request.urlopen(url) as r:
        return json.loads(r.read())


def post(url, data):
    req = urllib.request.Request(url, data=json.dumps(data).encode(), headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req) as r:
            return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read())


def test_inbox_route_resolves_links_and_seen_route_quiets(server):
    url, v = server
    f = get(f"{url}/api/inbox")
    assert f["new"] == 2
    assert f["items"][1]["open"] == "Emails/no-subject-2026-01-03"
    assert post(f"{url}/api/inbox/seen", {"through": f["newest"]}) == (200, {"seen_through": "2026-01-03 10:30"})
    assert get(f"{url}/api/inbox")["new"] == 0
    assert (v / ".lmf" / "cockpit").is_dir()
    assert post(f"{url}/api/inbox/seen", {"through": "soon"})[0] == 400


def test_tree_route(server):
    url, _ = server
    t = get(f"{url}/api/vault/tree")
    assert [f["path"] for f in t["folders"]] == ["", "Emails", "Tasks"]
