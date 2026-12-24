#!/usr/bin/env python3
"""Cockpit server — static files + vault write API for InkBlotter panel."""
import json
import mimetypes
import os
import re
import sys
import threading
import time
import urllib.request
import urllib.error
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from datetime import date, datetime

from inbox_capture import append_capture

from statemap.assemble import assemble
from statemap.work import attach_overdue
from statemap.machine import SNAPSHOT_STALE_AFTER, machine_cells, snapshot_age
from statemap.map_assemble import build_map
from statemap.map_config import read_sections
from statemap.map_sections import Context
from holotable.assemble import build_holotable
from holotable.links import build_link_index, load_notes
from holotable.search import search as holotable_search
from holotable.files import FileError, find_file, list_files
from holotable.view import clean_view
from holotable.inbox_feed import build_feed, mark_seen
from holotable.vault_tree import build_tree, resolver as vault_resolver
from holotable.reader_copy import CopyError, copy as reader_copy
from holotable.session_maps import MAP_ID, current as current_map, list_maps, next_step, read_map
from urllib.parse import parse_qs, unquote

mimetypes.add_type("text/javascript", ".jsx")

PORT = int(os.environ.get("COCKPIT_PORT", "9100"))
COCKPIT_ENV = os.environ.get("COCKPIT_ENV", "prod")
STATIC = Path(__file__).resolve().parent
VAULT = Path(os.environ.get("VAULT_PATH", Path.home() / "Documents/Obsidian/Marlin"))

# Files the vault's notes point at (PDFs, images), kept outside it (marlin-adr-010).
# Only the folders and types holotable/files.py allows are ever read from here.
FILES = Path(os.environ.get("FILES_PATH", Path.home() / "Documents/vault"))

_VAULT_WARNING = False

# LMF service health targets — override via env var JSON array
SERVICES = os.environ.get("LMF_SERVICES", json.dumps([
    {"name": "marlin", "url": "http://marlin:7832"},
    {"name": "time-factory", "url": "http://timefactory:3000"},
    {"name": "ollama", "url": "http://ollama:11434"},
    {"name": "knowledge-loom", "url": "http://knowledge-loom:8888"},
    {"name": "ollama-orchestrator", "url": "http://ollama-orchestrator:8002"},
    {"name": "cockpit", "url": "http://localhost:8080"},
]))
SERVICES = json.loads(SERVICES) if isinstance(SERVICES, str) else SERVICES

# --- Operator context (T001) ---
OPERATOR_NAME = os.environ.get("MARLIN_OPERATOR", "jared")
if not re.fullmatch(r"[a-z0-9_-]+", OPERATOR_NAME):
    print(f"[cockpit] FATAL: OPERATOR name invalid (must be [a-z0-9_-]+): {OPERATOR_NAME!r}", file=sys.stderr)
    sys.exit(1)
_operator_agent_path = (VAULT / "System" / "Users" / OPERATOR_NAME / "AGENT.md").resolve()
if not _operator_agent_path.is_relative_to(VAULT / "System" / "Users"):
    print(f"[cockpit] FATAL: OPERATOR path escapes System/Users/: {_operator_agent_path}", file=sys.stderr)
    sys.exit(1)
OPERATOR_AGENT = _operator_agent_path.read_text(encoding="utf-8") if _operator_agent_path.is_file() else None

TTYD_PORTS = {"jared": 7682, "tori": 7683}
# No fallback: an unmapped operator gets None, and the client keeps the terminal
# shut. Defaulting here would hand a new operator someone else's shell.
TTYD_PORT = TTYD_PORTS.get(OPERATOR_NAME)
if TTYD_PORT is None:
    print(f"[cockpit] WARN: no ttyd port mapped for operator {OPERATOR_NAME!r}; terminal disabled", file=sys.stderr)

# Where the browser loads Spellbook when a front proxies it (e.g. "/spellbook/" behind
# floor_setup's nginx: TLS + basic auth, ttyd on a UNIX socket with no TCP port). Unset
# means ttyd is on this machine's loopback at TTYD_PORT, reachable only from its own browser.
# Only a same-origin path is accepted: a full URL here would send the shell elsewhere.
_sb = os.environ.get("SPELLBOOK_PATH", "").strip()
SPELLBOOK_PATH = _sb if _sb.startswith("/") and not _sb.startswith("//") else None
if _sb and SPELLBOOK_PATH is None:
    print(f"[cockpit] WARN: SPELLBOOK_PATH {_sb!r} is not a same-origin path; ignored", file=sys.stderr)


def check_service(name, url, timeout=5):
    """Probe a service health endpoint. Returns (status, latency_ms)."""
    start = time.time()
    try:
        resp = urllib.request.urlopen(url, timeout=timeout)
        elapsed = int((time.time() - start) * 1000)
        status = "ok" if 200 <= resp.status < 400 else "degraded"
        return status, f"{elapsed}ms"
    except (urllib.error.URLError, urllib.error.HTTPError, OSError):
        elapsed = int((time.time() - start) * 1000)
        return "error", f"{elapsed}ms"


# Two Marlin services, two ports: the dashboard serves projects on 7833,
# the webhook serves tasks on 7832. They are not interchangeable.
MARLIN_PROJECTS_URL = os.environ.get("MARLIN_PROJECTS_URL", "http://marlin:7833/api/projects")
MARLIN_TASKS_URL = os.environ.get("MARLIN_TASKS_URL", "http://marlin:7832/api/tasks")
STATEMAP_SNAPSHOT = VAULT / "System" / "StateMap" / "machine.json"
STATEMAP_CACHE_TTL = 30  # seconds; a tuning knob, not a design decision
_statemap_cache = {"at": 0.0, "payload": None}


def _state_map_payload():
    """Assemble the State Map payload, cached briefly so the panel stays
    responsive. Never raises: an unreachable Marlin or a missing snapshot
    degrades to an empty half with `stale` set, because a map that goes
    blank on one failed fetch is worse than one that says it is stale."""
    now_mono = time.time()
    if _statemap_cache["payload"] and (now_mono - _statemap_cache["at"]) < STATEMAP_CACHE_TTL:
        return _statemap_cache["payload"]

    # None means the fetch failed; [] / {} are legitimate empty responses.
    # A healthy Marlin that legitimately has zero active projects must not
    # be indistinguishable from an unreachable one -- collapsing both to
    # "falsy" made `stale` assert a falsehood about a live, current map.
    projects_raw = _fetch_json(MARLIN_PROJECTS_URL)
    tasks_raw = _fetch_json(MARLIN_TASKS_URL)

    unreachable = []
    if projects_raw is None:
        unreachable.append("Marlin projects unreachable")
    if tasks_raw is None:
        # A failed tasks fetch must not silently read as "no overdue tasks
        # anywhere" -- attach_overdue can't tell the difference on its own,
        # so the gap has to be named here, at the point where we still know.
        unreachable.append("Marlin tasks unreachable")

    tasks = (tasks_raw or {}).get("tasks", [])
    projects = attach_overdue(projects_raw or [], tasks, date.today())

    try:
        snapshot = json.loads(STATEMAP_SNAPSHOT.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        snapshot = {}

    # Times here are naive local time, and so is machine.json's generated_at
    # (statemap/collect.py). That holds only while the cockpit runs in the
    # operator's zone: dev :9110 is a host process, and both compose services
    # set TZ=America/Los_Angeles. A container without TZ would run UTC and
    # skew staleness (and /api/map's "today") by the UTC offset.
    payload = assemble(projects, snapshot, datetime.now())
    if unreachable:
        payload["stale"] = True
        reason = "; ".join(unreachable)
        payload["stale_reason"] = f"{payload['stale_reason']}; {reason}" if payload["stale_reason"] else reason

    _statemap_cache.update(at=now_mono, payload=payload)
    return payload


# --- Holotable: one screen, mission state (spec 2026-11-28-holotable-design.md) ---
HOLOTABLE_CACHE_TTL = 30  # seconds, as for /api/state-map
_holotable_cache: dict = {}


def _read_or_none(path: Path):
    try:
        return path.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return None


def _session_maps_dir() -> Path:
    return VAULT / "System" / "SessionMaps"  # read at call time, like VAULT


def _session_map(map_id: str, path: Path) -> dict:
    """One session map with its task links resolved and each linked task's
    next route step read live from the task file."""
    resolve = vault_resolver(VAULT)

    def route_of(note_id):
        text = _read_or_none(VAULT / f"{note_id}.md")
        return next_step(text) if text else None

    return read_map(map_id, path.read_text(encoding="utf-8", errors="replace"), resolve, route_of)


def _holotable_payload() -> dict:
    """Derived live from Marlin and the vault. Never raises: an unreachable
    Marlin gives `stale: true` with the reason, never a blank map that would
    read as "nothing needs you"."""
    hit = _holotable_cache.get("payload")
    if hit and time.time() - hit[0] < HOLOTABLE_CACHE_TTL:
        return hit[1]

    tasks_raw = _fetch_json(MARLIN_TASKS_URL)
    projects_raw = _fetch_json(MARLIN_PROJECTS_URL)
    unreachable = []
    if tasks_raw is None:
        unreachable.append("Marlin tasks unreachable")
    if projects_raw is None:
        unreachable.append("Marlin projects unreachable")

    if tasks_raw is not None and not isinstance(tasks_raw, dict):
        unreachable.append("Marlin tasks malformed")
        tasks_raw = None
    if projects_raw is not None and not isinstance(projects_raw, list):
        unreachable.append("Marlin projects malformed")
        projects_raw = None
    tasks = [r for r in (tasks_raw or {}).get("tasks", []) if isinstance(r, dict)]
    bodies = {}
    for row in tasks:
        ext = row.get("external_id") or f"Tasks/{row.get('slug', '')}.md"
        target = (VAULT / ext).resolve()
        key = ext[:-3] if ext.endswith(".md") else ext
        bodies[key] = _read_or_none(target) if target.is_relative_to(VAULT) else None

    payload = build_holotable(tasks, projects_raw or [], bodies,
                              _read_or_none(VAULT / "Inbox.md"), date.today(), OPERATOR_NAME,
                              hour=datetime.now().hour)
    if unreachable:
        payload["stale"] = True
        payload["stale_reason"] = "; ".join(unreachable)
    _holotable_cache["payload"] = (time.time(), payload)
    _holotable_cache["bodies"] = bodies   # search greps the same text the payload was built from
    return payload


# What the holotable shows right now (view sync design 2026-11-29): posted by
# the browser, read by Claude in Spellbook. Memory only; never the vault.
_view_state: dict = {}
VIEW_MAX_BYTES = 4096
COPY_MAX_BYTES = 256 * 1024  # Reader copy: a selection or a note's worth of text

# The photo board (photo_board/board.py) runs on the host only while the
# operator sorts a drive. The cockpit passes its three routes through, so the
# board is reached only behind the cockpit's front (spec 2026-12-11-photo-board-design.md).
PHOTO_BOARD_URL = os.environ.get("PHOTO_BOARD_URL", "").rstrip("/")
PHOTO_DRAFT_MAX = 8192
PHOTO_FILE_MAX = 50 * 1024 * 1024   # the cockpit serves one request at a time: keep transfers short


def _photo_proxy(path_qs: str, body: bytes | None = None):
    """(status, content type, bytes) from the photo board, or a 503 saying it isn't running."""
    if not PHOTO_BOARD_URL:
        return 503, "application/json", b'{"error": "photo board not configured"}'
    req = urllib.request.Request(PHOTO_BOARD_URL + path_qs, data=body,
                                 headers={"Content-Type": "application/json"} if body is not None else {})
    try:
        with urllib.request.urlopen(req, timeout=15) as r:
            return r.status, r.headers.get("Content-Type", "application/octet-stream"), r.read(PHOTO_FILE_MAX + 1)
    except urllib.error.HTTPError as e:
        return e.code, e.headers.get("Content-Type", "text/plain"), e.read(65536)
    except TimeoutError:
        return 504, "application/json", b'{"error": "photo board too slow to answer"}'
    except urllib.error.URLError as e:
        if isinstance(e.reason, TimeoutError):
            return 504, "application/json", b'{"error": "photo board too slow to answer"}'
        return 503, "application/json", b'{"error": "photo board not running"}'
    except (OSError, ValueError):
        return 503, "application/json", b'{"error": "photo board not running"}'


def _holotable_view() -> dict:
    return {"reader": None, "selected": None, "focus": None, "hero": None, "updated": None, **_view_state}


def _holotable_search(query: str) -> dict:
    """Grep the map's contacts (title, project, body). Read-only."""
    payload = _holotable_payload()
    bodies = _holotable_cache.get("bodies") or {}
    return {"query": query, "results": holotable_search(payload.get("contacts", []), bodies, query)}


def _link_index() -> dict:
    hit = _holotable_cache.get("links")
    if hit and time.time() - hit[0] < HOLOTABLE_CACHE_TTL:
        return hit[1]
    index = build_link_index(load_notes(VAULT))
    _holotable_cache["links"] = (time.time(), index)
    return index


def _holotable_intel(note_id: str) -> tuple:
    """(status, body) for one note's intel: its link neighborhood, brief first."""
    vault = VAULT.resolve()
    note_id = unquote(note_id)  # browsers send spaces and em dashes percent-encoded
    try:
        target = (vault / f"{note_id}.md").resolve()
    except (ValueError, OSError):  # e.g. a decoded %00
        return 404, {"error": "no such note"}
    if not target.is_relative_to(vault):
        return 403, {"error": "outside the vault"}
    try:
        is_file = target.is_file()
    except (ValueError, OSError):
        is_file = False
    if not is_file:
        return 404, {"error": "no such note"}
    note = target.relative_to(vault).with_suffix("").as_posix()
    links = _link_index().get(note, {"out": [], "in": []})
    contact = next((c for c in _holotable_payload()["contacts"] if c["id"] == note), None)
    title = contact["label"] if contact else target.stem
    return 200, {
        "id": note,
        "title": title,
        "brief": {
            "layer": contact["layer"] if contact else None,
            "move": contact["move"] if contact else None,
            "unknowns": contact["unknowns"] if contact else [],
            "links": [l for l in links["out"] if not l.startswith("?")][:3],
        },
        "out": links["out"],
        "in": links["in"],
    }


# --- Map: the State Map's content, spoken first (spec 2026-10-01-voice-map-design.md) ---
MAP_SECTIONS_FILE = VAULT / "System" / "StateMap" / "map-sections.yaml"
MARLIN_STATE_URL = os.environ.get("MARLIN_STATE_URL", "http://marlin:7832/api/state")
# The voice base is optional: unset means the map doesn't report on it.
VOICE_BASE_URL = os.environ.get("VOICE_BASE_URL", "").rstrip("/")
VOICE_BASE_TOKEN_FILE = os.environ.get("VOICE_BASE_TOKEN_FILE", "")
MAP_CACHE_TTL = 30  # seconds, as for /api/state-map
_map_cache: dict = {}


def _voice_status():
    """{"up", "lapsed", "worker_error"} from the voice base, or None when it isn't configured."""
    if not VOICE_BASE_URL:
        return None
    health = _dict_or_none(_fetch_json(f"{VOICE_BASE_URL}/health"))
    if not health or health.get("status") != "ok":
        return {"up": False}
    try:
        token = Path(VOICE_BASE_TOKEN_FILE).read_text(encoding="utf-8").strip()
    except (OSError, ValueError):  # missing, a directory, or not UTF-8
        token = ""
    if not token:
        return {"up": True, "error": "the cockpit can't read its token"}
    since = int(time.time() * 1000) - 15 * 60 * 1000
    gaps = _dict_or_none(_fetch_json(f"{VOICE_BASE_URL}/liveness/gaps?since_ms={since}&threshold_ms=300000", token))
    status = _dict_or_none(_fetch_json(f"{VOICE_BASE_URL}/status", token))
    if gaps is None or status is None:
        # Up, but refusing or failing the token-gated checks (e.g. a rotated token):
        # the checks can't run, so the map must not report the base as fine.
        return {"up": True, "error": "it isn't answering the cockpit's checks"}
    worker = _dict_or_none(status.get("worker")) or {}
    return {"up": True, "lapsed": bool(gaps.get("lapsed")), "worker_error": worker.get("last_error")}


def _dict_or_none(value):
    """Upstream JSON that isn't an object is treated as the upstream failing."""
    return value if isinstance(value, dict) else None


def _map_sources(now: datetime) -> tuple:
    """Fetch every source once: (names, Context). Each failure becomes a None its section speaks."""
    cfg = read_sections(MAP_SECTIONS_FILE)
    tasks_raw = _dict_or_none(_fetch_json(MARLIN_TASKS_URL))
    tasks = tasks_raw.get("tasks") if tasks_raw else None
    try:
        snapshot = _dict_or_none(json.loads(STATEMAP_SNAPSHOT.read_text(encoding="utf-8")))
    except (OSError, ValueError):
        snapshot = None
    machine, stale = None, ""
    if snapshot is not None:
        try:
            machine = machine_cells(snapshot, now)
            age = snapshot_age(snapshot, now)
        except Exception:  # a malformed snapshot is "no snapshot", not a dead map
            machine, age = None, None
        if age is not None and age > SNAPSHOT_STALE_AFTER.total_seconds():
            stale = f"{int(age // 60)} minutes old"
    ctx = Context(today=now.date(), now=now, tasks=tasks if isinstance(tasks, list) else None,
                  state=_dict_or_none(_fetch_json(MARLIN_STATE_URL)), machine=machine, machine_stale=stale,
                  voice=_voice_status(), cap=cfg.brief_cap, verbose_cap=cfg.verbose_cap,
                  expected_off=cfg.expected_off, problems=cfg.problems)
    return cfg.names, ctx


def _map_payload(detail: str) -> dict:
    """The map. Never raises. Brief and verbose are built from one fetch and cached
    together, so "elaborate" narrates the same data as the brief it follows."""
    cached = _map_cache.get("both")
    if cached and time.time() - cached[0] < MAP_CACHE_TTL:
        return cached[1][detail]
    now = datetime.now()
    generated_at = now.astimezone().isoformat(timespec="seconds")
    try:
        names, ctx = _map_sources(now)
        both = {d: build_map(names, ctx, d, generated_at) for d in ("brief", "verbose")}
    except Exception as e:  # last resort: still say something, and don't cache it
        text = f"The map couldn't be built ({type(e).__name__})."
        return {"generated_at": generated_at, "detail": detail, "sections": [], "text": text}
    _map_cache["both"] = (time.time(), both)
    return both[detail]


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None  # urllib then raises HTTPError, which _fetch_json turns into None


def _fetch_json(url, token=None):
    """GET JSON, or None on any failure. Never raises: one unreachable
    upstream must degrade a half of the map, not blank the whole panel.
    None means failure; a genuine empty response ([] or {}) is success and
    must stay distinguishable from the upstream being down. `token`, when
    given, is sent as a bearer token (the voice base needs one)."""
    headers = {"Authorization": f"Bearer {token}"} if token else {}
    # With a token, redirects are refused: urllib would carry the Authorization header to the new host.
    opener = urllib.request.build_opener(_NoRedirect) if token else urllib.request.build_opener()
    try:
        with opener.open(urllib.request.Request(url, headers=headers), timeout=5) as resp:
            return json.loads(resp.read())
    except (urllib.error.URLError, OSError, ValueError):
        return None


def vault_context():
    """Return a snapshot of the vault for AI context."""
    ctx = {"vault_root": str(VAULT), "notes": [], "tasks": [], "inbox_items": []}

    # Recent inbox items
    inbox = VAULT / "Inbox.md"
    if inbox.is_file():
        lines = inbox.read_text().splitlines()
        ctx["inbox_items"] = [l.strip() for l in lines if l.strip().startswith("-")][-10:]

    # Active tasks (files with status: queued or active)
    tasks_dir = VAULT / "Tasks"
    if tasks_dir.is_dir():
        for f in sorted(tasks_dir.glob("*.md"))[:15]:
            try:
                text = f.read_text()
                if "status: done" not in text and "status: cancelled" not in text:
                    ctx["tasks"].append(f.stem)
            except OSError:
                pass

    # Note tree (top 2 levels)
    def scan_dir(path, depth=0):
        if depth > 2:
            return []
        entries = []
        try:
            for child in sorted(path.iterdir()):
                if child.name.startswith(".") or child.name == "_backups":
                    continue
                if child.is_dir():
                    entries.append({"name": child.name + "/", "type": "dir"})
                    entries.extend(scan_dir(child, depth + 1))
                elif child.suffix == ".md":
                    entries.append({"name": child.name, "type": "note"})
        except OSError:
            pass
        return entries

    ctx["vault_tree"] = scan_dir(VAULT)[:40]
    return ctx


def _json(resp, code=200):
    body = json.dumps(resp).encode()
    return code, "application/json", body


def _text(body, code=200):
    body = body.encode() if isinstance(body, str) else body
    return code, "text/plain", body


def _check_vault():
    """Warn once if the vault path is not writable, then rely on OS-level errors."""
    global _VAULT_WARNING
    if not VAULT.is_dir() and not _VAULT_WARNING:
        print(f"[cockpit] WARNING: VAULT_PATH does not exist: {VAULT}", file=sys.stderr)
        _VAULT_WARNING = True


class CockpitHandler(BaseHTTPRequestHandler):
    # One request at a time (HTTPServer): a client that stalls mid-body must
    # not freeze the cockpit for everyone.
    timeout = 10

    def do_GET(self):
        rel = self.path.split("?")[0].lstrip("/") or "holotable.html"  # the front page (marlin-adr-080)
        if rel == "phone":
            rel = "phone.html"  # the look-only phone page

        if rel == "api/health":
            results = []
            for svc in SERVICES:
                status, latency = check_service(svc["name"], svc["url"])
                results.append({"name": svc["name"], "status": status, "latency": latency})
            code, ctype, body = _json({"services": results, "operator": OPERATOR_NAME, "checked": datetime.now().isoformat()})
            self._respond(code, body, ctype)
            return

        if rel == "api/operator":
            code, ctype, body = _json({"operator": OPERATOR_NAME, "agent_content": OPERATOR_AGENT, "ttyd_port": TTYD_PORT, "spellbook_path": SPELLBOOK_PATH})
            self._respond(code, body, ctype)
            return

        if rel == "api/vault/context":
            ctx = vault_context()
            code, ctype, body = _json(ctx)
            self._respond(code, body, ctype)
            return

        if rel == "api/map":
            query = parse_qs(self.path.split("?", 1)[1]) if "?" in self.path else {}
            detail = "verbose" if query.get("detail", ["brief"])[0] == "verbose" else "brief"
            code, ctype, body = _json(_map_payload(detail))
            self._respond(code, body, ctype)
            return

        if rel == "api/holotable":
            code, ctype, body = _json(_holotable_payload())
            self._respond(code, body, ctype)
            return

        if rel == "api/holotable/view":
            code, ctype, body = _json(_holotable_view())
            self._respond(code, body, ctype)
            return
        if rel == "api/holotable/search":
            qs = parse_qs(self.path.split("?", 1)[1] if "?" in self.path else "")
            code, ctype, body = _json(_holotable_search((qs.get("q") or [""])[0]))
            self._respond(code, body, ctype)
            return
        if rel.startswith("api/holotable/intel/"):
            status, data = _holotable_intel(rel[len("api/holotable/intel/"):])
            code, ctype, body = _json(data, status)
            self._respond(code, body, ctype)
            return

        if rel == "api/state-map":
            code, ctype, body = _json(_state_map_payload())
            self._respond(code, body, ctype)
            return

        # Inbox notification (cockpit feed): entries newest first, with how
        # many arrived since the operator last looked.
        if rel == "api/inbox":
            code, ctype, body = _json(build_feed(VAULT / "Inbox.md", _inbox_seen_path(), vault_resolver(VAULT)))
            self._respond(code, body, ctype)
            return
        # The Reader's browser: folders of notes (no Private, dot or backup folders).
        if rel == "api/vault/tree":
            code, ctype, body = _json(build_tree(VAULT))
            self._respond(code, body, ctype)
            return
        # Session maps in the Reader (spec 2026-12-11-session-map-reader-design.md):
        # the list with the current one named, or one map parsed. Read-only.
        if rel == "api/sessionmaps":
            maps = list_maps(_session_maps_dir())
            code, ctype, body = _json({"maps": maps, "current": current_map(maps)})
            self._respond(code, body, ctype)
            return
        if rel.startswith("api/sessionmaps/"):
            map_id = rel[len("api/sessionmaps/"):]
            path = _session_maps_dir() / f"{map_id}.md"
            if not MAP_ID.match(map_id) or not path.is_file():  # never a path built from free input
                self._respond(404, b"Not found")
                return
            code, ctype, body = _json(_session_map(map_id, path))
            self._respond(code, body, ctype)
            return
        if rel in ("api/photos", "api/photos/file"):
            qs = self.path.split("?", 1)[1] if "?" in self.path else ""
            code, ctype, body = _photo_proxy("/" + rel + ("?" + qs if qs else ""))
            if len(body) > PHOTO_FILE_MAX:
                code, ctype, body = 413, "text/plain", b"Too large"
            self._respond(code, body, ctype)
            return
        if rel.startswith("api/vault/read/"):
            note_path = unquote(rel[len("api/vault/read/"):])  # ids carry spaces and em dashes
            try:
                target = (VAULT / note_path).resolve()
            except (ValueError, OSError):  # e.g. a decoded %00
                self._respond(404, b"Not found")
                return
            if not target.is_relative_to(VAULT):
                self._respond(403, b"Forbidden")
                return
            if target.is_file() and target.suffix == ".md":
                body = target.read_bytes()
                self._respond(200, body, "text/markdown")
            else:
                self._respond(404, b"Not found")
            return

        # Files beside the vault, for the Reader: the list, or one file. Read-only.
        if rel == "api/files":
            code, ctype, body = _json(list_files(FILES))
            self._respond(code, body, ctype)
            return
        if rel.startswith("api/files/"):
            try:
                target, ctype = find_file(FILES, unquote(rel[len("api/files/"):]))
                body = target.read_bytes()
            except FileError as e:
                self._respond(e.status, str(e).encode())
            except OSError:
                self._respond(404, b"file not found")
            else:
                self._respond(200, body, ctype, {"X-Content-Type-Options": "nosniff"})
            return

        # Never serve a dot segment: the tree and the image hold .git (history, backup refs)
        # and git-ignored ledgers. Same 404 as a missing file, so nothing is confirmed.
        if any(part.startswith(".") for part in rel.split("/")):
            self._respond(404, b"Not found")
            return
        file_path = (STATIC / rel).resolve()
        if not file_path.is_relative_to(STATIC):
            self._respond(403, b"Forbidden")
            return
        if not file_path.is_file():
            self._respond(404, b"Not found")
            return
        mime = mimetypes.guess_type(str(file_path))[0] or "text/plain"
        body = file_path.read_bytes()
        if rel == "holotable.html":
            inject = f'<script>window.COCKPIT_ENV="{COCKPIT_ENV}";</script>'.encode()
            body = body.replace(b"</head>", inject + b"</head>", 1)
        self._respond(200, body, mime)

    def do_POST(self):
        _check_vault()
        path = self.path.split("?")[0].rstrip("/")
        # Every POST is a JSON API call from the cockpit's own page. Requiring
        # the JSON content type makes a browser ask first (CORS preflight),
        # which this server never grants, so another site can't post here.
        # A present Origin must be this cockpit's own host.
        ctype = (self.headers.get("Content-Type") or "").split(";")[0].strip().lower()
        if ctype != "application/json":
            self._respond(415, b"JSON only")
            return
        # Host names only: nginx forwards Host without the port ($host).
        origin = self.headers.get("Origin")
        same_host = lambda hp: hp.rsplit(":", 1)[0] if hp.count(":") == 1 else hp
        if origin and same_host(origin.split("://", 1)[-1]) != same_host(self.headers.get("Host") or ""):
            self._respond(403, b"Cross-origin post refused")
            return
        try:
            length = int(self.headers.get("Content-Length", 0))
        except ValueError:
            length = -1
        if length < 0:
            self._respond(400, b"Bad Content-Length")
            return
        if path == "/api/photos/draft":
            if length > PHOTO_DRAFT_MAX:
                self._respond(413, b"Too large")
                return
            code, ctype, body = _photo_proxy("/api/photos/draft", self.rfile.read(length) if length else b"{}")
            self._respond(code, body, ctype)
            return
        if path == "/api/reader/copy" and length > COPY_MAX_BYTES:
            self._respond(413, b"Too large")
            return
        if path == "/api/holotable/view" and length > VIEW_MAX_BYTES:
            self._respond(413, b"Too large")
            return
        raw = self.rfile.read(length) if length else b"{}"

        try:
            data = json.loads(raw) if raw else {}
        except (ValueError, RecursionError):   # bad JSON, bad UTF-8, absurd nesting
            code, ctype, body = _json({"error": "invalid JSON"}, 400)
            self._respond(code, body, ctype)
            return

        if path == "/api/holotable/view":
            view = clean_view(data)
            if view is None:
                code, ctype, body = _json({"error": "bad view"}, 400)
            else:
                _view_state.clear()
                _view_state.update(view, updated=datetime.now().isoformat(timespec="seconds"))
                code, ctype, body = _json({"ok": True})
            self._respond(code, body, ctype)

        elif path == "/api/inbox/seen":
            try:
                through = mark_seen(_inbox_seen_path(), data.get("through") if isinstance(data, dict) else None)
            except ValueError as e:
                code, ctype, body = _json({"error": str(e)}, 400)
            except OSError as e:
                code, ctype, body = _json({"error": str(e)}, 500)
            else:
                code, ctype, body = _json({"seen_through": through})
            self._respond(code, body, ctype)

        elif path == "/api/vault/write":
            rel = data.get("path", "")
            content = data.get("content", "")
            target = (VAULT / rel).resolve()
            if not target.is_relative_to(VAULT):
                code, ctype, body = _json({"error": "path traversal denied"}, 403)
            else:
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_text(content, encoding="utf-8")
                print(f"[cockpit] Wrote {len(content)}b → {rel}")
                code, ctype, body = _json({"written": rel, "bytes": len(content)})
            self._respond(code, body, ctype)

        elif path == "/api/reader/copy":
            # Copy to: Outbox, Inbox or a session map (spec LMF 006). The
            # clipboard never reaches the server.
            try:
                result = reader_copy(VAULT, _session_maps_dir(), data, OPERATOR_NAME, append_capture)
            except CopyError as e:
                code, ctype, body = _json({"ok": False, "error": str(e)}, e.status)
            except UnicodeDecodeError:
                code, ctype, body = _json({"ok": False, "error": "not UTF-8 text"}, 422)
            except OSError as e:
                # Fail loudly, as the inbox does: never let a copy look held.
                code, ctype, body = _json({"ok": False, "error": str(e)}, 500)
            else:
                print(f"[cockpit] Copied {data.get('note')} → {result['written']}")
                code, ctype, body = _json({"ok": True, **result})
            self._respond(code, body, ctype)

        elif path == "/api/vault/append-inbox":
            # One-line entry, or verbatim payload in Inbox/ plus a one-line
            # stub when the text has line breaks (see inbox_capture.py).
            text = data.get("text", "")
            inbox = VAULT / "Inbox.md"
            try:
                payload = append_capture(inbox, text, author=OPERATOR_NAME.title())
            except OSError as e:
                # Fail loudly: a capture the operator believes was held but
                # was not is the costliest failure a prosthetic can have.
                code, ctype, body = _json({"appended": False, "error": str(e)}, 500)
            else:
                print(f"[cockpit] Appended to Inbox.md: {text[:60]}...")
                code, ctype, body = _json({"appended": True,
                                           "payload": payload.name if payload else None})
            self._respond(code, body, ctype)

        else:
            self._respond(404, b"Not found")

    def _respond(self, code, body, content_type="text/plain", extra=None):
        self.send_response(code)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        for name, value in (extra or {}).items():
            self.send_header(name, value)
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, format, *args):
        pass


def _inbox_seen_path() -> Path:
    # Tool state, not vault content: the vault's git-ignored .lmf/ (never served:
    # dot segments 404). One mark per operator, shared by all their screens.
    return VAULT / ".lmf" / "cockpit" / f"inbox-seen-{OPERATOR_NAME}.json"


class ViewOnlyHandler(BaseHTTPRequestHandler):
    """The view, and nothing else: what Claude in Spellbook reads on the
    loopback port that skips the password front (view sync design). Every
    other path is 404 and every write is 405, so this port can never reach
    the vault or the rest of the API."""
    timeout = 10

    def do_GET(self):
        if self.path.split("?")[0] == "/api/holotable/view":
            body = json.dumps(_holotable_view()).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        else:
            self.send_error(404)

    def _refuse(self):
        self.send_error(405)

    do_POST = do_PUT = do_DELETE = do_PATCH = _refuse

    def log_message(self, *args):
        pass


def main():
    _check_vault()
    view_port = os.environ.get("COCKPIT_VIEW_PORT")
    if view_port:
        view_server = HTTPServer(("0.0.0.0", int(view_port)), ViewOnlyHandler)
        threading.Thread(target=view_server.serve_forever, daemon=True).start()
        print(f"View-only listener on :{view_port} (GET /api/holotable/view)")
    server = HTTPServer(("0.0.0.0", PORT), CockpitHandler)
    print(f"Cockpit on http://0.0.0.0:{PORT}  operator={OPERATOR_NAME}")
    print(f"Vault: {VAULT}")
    server.serve_forever()


if __name__ == "__main__":
    main()
