"""Photo board: sort the photos on a plugged-in drive, from the cockpit.

A throwaway service run on the host while the operator sorts (the board rules
of marlin-adr-084): started for the job, stopped after. It lists every photo
on one mounted drive by extension, serves the image bytes, and saves the
operator's choice and note for each photo as drafts in its own directory,
outside the vault, one file per drive serial.

It never moves, renames or deletes anything on the drive. Choices are applied
later, in chat, after the operator approves the batch.

It binds one address (the deck's WireGuard address in practice). The cockpit
proxies /api/photos/* to it, so screens reach it only through the cockpit's
login. Spec: docs/superpowers/specs/2026-12-11-photo-board-design.md.

Usage: python3 board.py --root /run/media/deck/<label> [--bind 198.51.100.1] [--port 7850]
"""
from __future__ import annotations

import argparse
import base64
import json
import os
import subprocess
import sys
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

EXTENSIONS = {
    ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".gif": "image/gif",
    ".webp": "image/webp", ".bmp": "image/bmp", ".tif": "image/tiff", ".tiff": "image/tiff",
    ".heic": "image/heic", ".heif": "image/heif", ".avif": "image/avif",
    ".cr2": "image/x-canon-cr2", ".nef": "image/x-nikon-nef", ".arw": "image/x-sony-arw",
    ".dng": "image/x-adobe-dng", ".raf": "image/x-fuji-raf", ".orf": "image/x-olympus-orf",
}
# Browsers draw these; the rest (HEIC, RAW, TIFF) are listed with no preview.
VIEWABLE = {".jpg", ".jpeg", ".png", ".gif", ".webp", ".bmp", ".avif"}
# Folders that hold game, app or system files: their images are assets, not photos.
SKIP_DIRS = {"$recycle.bin", "system volume information", "steamlibrary", "steamapps",
             "windowsapps", "wpsystem", "program files", "program files (x86)", ".git",
             "node_modules", "found.000", "lost+found"}
ACTIONS = {"keep", "delete", "marlin", "partner"}
NOTE_MAX = 2000
BODY_MAX = 8192


def _id_for(rel: str) -> str:
    """A URL-safe id. Names that aren't valid UTF-8 (old FAT/exFAT drives) carry
    lone surrogates from os.walk; those get a b64: id that round-trips the bytes."""
    try:
        rel.encode("utf-8")
        return rel
    except UnicodeEncodeError:
        return "b64:" + base64.urlsafe_b64encode(os.fsencode(rel)).decode("ascii")


def _shown(text: str) -> str:
    """Display form: undecodable bytes become \\xNN, never a lone surrogate."""
    return os.fsencode(text).decode("utf-8", "backslashreplace")


def _rel_of(photo_id: str):
    if photo_id.startswith("b64:"):
        try:
            return os.fsdecode(base64.urlsafe_b64decode(photo_id[4:].encode("ascii")))
        except (ValueError, UnicodeError):
            return None
    return photo_id


def scan(root: Path, skip=SKIP_DIRS) -> list[dict]:
    """Every photo under root by extension, sorted by path. Symlinks not followed."""
    out = []
    for dirpath, dirnames, filenames in os.walk(root, followlinks=False):
        dirnames[:] = sorted(d for d in dirnames if d.lower() not in skip)
        for name in filenames:
            ext = os.path.splitext(name)[1].lower()
            if ext not in EXTENSIONS:
                continue
            p = Path(dirpath) / name
            try:
                st = p.lstat()
            except OSError:
                continue
            if not p.is_file() or p.is_symlink():
                continue
            rel = p.relative_to(root).as_posix()
            out.append({"id": _id_for(rel), "path": _shown(str(p)), "folder": _shown(rel.rpartition("/")[0]),
                        "size": st.st_size, "mtime": int(st.st_mtime), "viewable": ext in VIEWABLE})
    out.sort(key=lambda x: x["id"].lower())
    return out


def resolve(root: Path, photo_id: str):
    """The file for an id, or None: must sit inside root, be a regular file with
    a photo extension, and not be reached through a symlink."""
    rel = _rel_of(photo_id) if isinstance(photo_id, str) else None
    if not rel or "\x00" in rel:
        return None
    base = root.resolve()
    try:
        real = (base / rel).resolve(strict=True)
    except (OSError, RuntimeError, ValueError):
        return None
    # The resolved path must be the literal one: no "..", no symlink anywhere on the way.
    if real != base / rel or not real.is_relative_to(base):
        return None
    if real.suffix.lower() not in EXTENSIONS or not real.is_file():
        return None
    return real


class Drafts:
    """The operator's choices, one JSON file per drive. Written atomically."""

    def __init__(self, path: Path):
        self.path = path
        self.lock = threading.Lock()
        try:
            self.data = json.loads(path.read_text(encoding="utf-8"))
            if not isinstance(self.data, dict):
                self.data = {}
        except (OSError, ValueError):
            self.data = {}

    UNSET = object()

    def set(self, photo_id: str, action=UNSET, note=UNSET) -> dict:
        """Set the stated fields to exactly these values: action None clears it,
        note "" clears it. Never a toggle, so a screen showing old state can't
        undo another screen's choice. Saved to disk before memory changes."""
        if action is not Drafts.UNSET and action is not None and action not in ACTIONS:
            raise ValueError("unknown action")
        if note is not Drafts.UNSET and (not isinstance(note, str) or len(note) > NOTE_MAX):
            raise ValueError("bad note")
        with self.lock:
            entry = dict(self.data.get(photo_id, {}))
            if action is not Drafts.UNSET:
                if action is None:
                    entry.pop("action", None)
                else:
                    entry["action"] = action
            if note is not Drafts.UNSET:
                if note.strip():
                    entry["note"] = note
                else:
                    entry.pop("note", None)
            new = dict(self.data)
            if entry:
                new[photo_id] = entry
            else:
                new.pop(photo_id, None)
            self.path.parent.mkdir(parents=True, exist_ok=True)
            fd, tmp = tempfile.mkstemp(dir=self.path.parent, prefix=".drafts-")
            try:
                with os.fdopen(fd, "w", encoding="utf-8") as f:
                    json.dump(new, f, indent=1, sort_keys=True)
                os.replace(tmp, self.path)
            except BaseException:
                try:
                    os.unlink(tmp)
                except OSError:
                    pass
                raise
            self.data = new
            return entry


def drive_identity(root: Path) -> dict:
    """Serial and label of the device mounted at root (lsblk), best effort."""
    ident = {"mount": str(root), "serial": None, "label": None, "uuid": None, "source": None}
    try:
        src = subprocess.run(["findmnt", "-no", "SOURCE", "--target", str(root)],
                             capture_output=True, text=True, timeout=5).stdout.strip()
        ident["source"] = src or None
        if src:
            info = json.loads(subprocess.run(["lsblk", "-J", "-s", "-o", "NAME,SERIAL,LABEL,UUID", src],
                                             capture_output=True, text=True, timeout=5).stdout)
            dev = info["blockdevices"][0]
            ident["label"] = dev.get("label")
            ident["uuid"] = dev.get("uuid")
            stack = [dev]
            while stack:
                d = stack.pop()
                if d.get("serial"):
                    ident["serial"] = d["serial"].strip()
                    break
                stack += d.get("children", [])
    except (OSError, ValueError, KeyError, IndexError, subprocess.SubprocessError):
        pass
    return ident


def drafts_key(ident: dict, root: Path, is_mount: bool) -> str | None:
    """Which drafts file a drive uses: its serial, else its filesystem UUID.
    None if neither is known: the board refuses to start rather than share a
    drafts file between drives (camera ids like DCIM/100CANON/IMG_0001.JPG
    repeat across cards). A folder that isn't the mount point adds its name."""
    def clean(t):
        return "".join(c if c.isalnum() or c in "-_" else "_" for c in t)
    if ident.get("serial"):
        key = clean(ident["serial"])
    elif ident.get("uuid"):
        key = "fs-" + clean(ident["uuid"])
    else:
        return None
    return key if is_mount else key + "-" + clean(root.name)


class Scanner:
    """Scans in the background, so a big drive never makes a request wait."""

    def __init__(self, root: Path):
        self.root, self.items, self.scanning, self.lock = root, [], False, threading.Lock()

    def start(self):
        with self.lock:
            if self.scanning:
                return
            self.scanning = True
        threading.Thread(target=self._run, daemon=True).start()

    def _run(self):
        try:
            items = scan(self.root)
        except OSError:
            items = self.items
        with self.lock:
            self.items, self.scanning = items, False


def make_handler(root: Path, drafts: Drafts, ident: dict, scanner: "Scanner | None" = None):
    if scanner is None:
        scanner = Scanner(root)
        scanner.items = scan(root)

    class Handler(BaseHTTPRequestHandler):
        timeout = 30

        def log_message(self, *a):  # quiet: paths are private
            pass

        def _send(self, code, body: bytes, ctype="application/json"):
            self.send_response(code)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store" if ctype == "application/json" else "private, max-age=3600")
            self.end_headers()
            self.wfile.write(body)

        def _json(self, code, obj):
            self._send(code, json.dumps(obj).encode())

        def do_GET(self):
            u = urlsplit(self.path)
            q = parse_qs(u.query)
            if u.path == "/api/photos":
                if q.get("rescan"):
                    scanner.start()
                self._json(200, {"drive": ident, "scanning": scanner.scanning, "items": scanner.items,
                                 "drafts": drafts.data})
                return
            if u.path == "/api/photos/file":
                p = resolve(root, (q.get("id") or [""])[0])
                if p is None:
                    self._send(404, b"Not found", "text/plain")
                    return
                try:
                    body = p.read_bytes()
                except OSError:
                    self._send(404, b"Not found", "text/plain")
                    return
                self._send(200, body, EXTENSIONS[p.suffix.lower()])
                return
            self._send(404, b"Not found", "text/plain")

        def do_POST(self):
            if urlsplit(self.path).path != "/api/photos/draft":
                self._send(404, b"Not found", "text/plain")
                return
            try:
                length = int(self.headers.get("Content-Length") or 0)
            except ValueError:
                length = -1
            if length < 0 or length > BODY_MAX:
                self._json(413, {"error": "too large"})
                return
            try:
                data = json.loads(self.rfile.read(length) or b"{}")
                pid = data.get("id")
                if not isinstance(pid, str) or resolve(root, pid) is None:
                    raise ValueError("unknown photo")
                kw = {k: data[k] for k in ("action", "note") if k in data}
                entry = drafts.set(pid, **kw)
            except (ValueError, AttributeError) as e:
                self._json(400, {"error": str(e)})
                return
            except OSError as e:
                self._json(500, {"error": f"could not save the draft: {e.strerror or e}"})
                return
            self._json(200, {"id": pid, "draft": entry})

    return Handler


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--root", required=True, type=Path, help="the drive's mount point")
    ap.add_argument("--bind", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=7850)
    ap.add_argument("--drafts-dir", type=Path,
                    default=Path(os.environ.get("XDG_STATE_HOME", Path.home() / ".local/state")) / "marlin/photo-board")
    a = ap.parse_args(argv)
    root = a.root.resolve()
    if not root.is_dir():
        print(f"not a directory: {root}", file=sys.stderr)
        return 2
    ident = drive_identity(root)
    key = drafts_key(ident, root, os.path.ismount(root))
    if key is None:
        print(f"no serial or filesystem UUID for {root}: refusing to share a drafts file", file=sys.stderr)
        return 2
    drafts = Drafts(a.drafts_dir / f"{key}.json")
    scanner = Scanner(root)
    scanner.start()
    srv = ThreadingHTTPServer((a.bind, a.port), make_handler(root, drafts, ident, scanner))
    print(f"photo board: {root} (serial {ident['serial']}) on {a.bind}:{a.port}; drafts {drafts.path}", flush=True)
    srv.serve_forever()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
