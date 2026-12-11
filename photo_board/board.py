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

Usage: python3 board.py --root /run/media/deck/<label> [--bind 10.77.0.1] [--port 7850]
"""
from __future__ import annotations

import argparse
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
ACTIONS = {"keep", "delete", "marlin", "tori"}
NOTE_MAX = 2000
BODY_MAX = 8192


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
            out.append({"id": rel, "path": str(p), "folder": rel.rpartition("/")[0],
                        "size": st.st_size, "mtime": int(st.st_mtime), "viewable": ext in VIEWABLE})
    out.sort(key=lambda x: x["id"].lower())
    return out


def resolve(root: Path, photo_id: str):
    """The file for an id, or None: must sit inside root, be a regular file with
    a photo extension, and not be reached through a symlink."""
    if not photo_id or "\x00" in photo_id:
        return None
    base = root.resolve()
    try:
        real = (base / photo_id).resolve(strict=True)
    except (OSError, RuntimeError, ValueError):
        return None
    # The resolved path must be the literal one: no "..", no symlink anywhere on the way.
    if real != base / photo_id or not real.is_relative_to(base):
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

    def set(self, photo_id: str, action, note) -> dict:
        if action is not None and action not in ACTIONS:
            raise ValueError("unknown action")
        if note is not None and (not isinstance(note, str) or len(note) > NOTE_MAX):
            raise ValueError("bad note")
        with self.lock:
            entry = dict(self.data.get(photo_id, {}))
            if action is not None:
                if action == entry.get("action"):
                    entry.pop("action", None)  # pressing the lit button again clears it
                else:
                    entry["action"] = action
            if note is not None:
                if note.strip():
                    entry["note"] = note
                else:
                    entry.pop("note", None)
            if entry:
                self.data[photo_id] = entry
            else:
                self.data.pop(photo_id, None)
            self.path.parent.mkdir(parents=True, exist_ok=True)
            fd, tmp = tempfile.mkstemp(dir=self.path.parent, prefix=".drafts-")
            with os.fdopen(fd, "w", encoding="utf-8") as f:
                json.dump(self.data, f, indent=1, sort_keys=True)
            os.replace(tmp, self.path)
            return entry


def drive_identity(root: Path) -> dict:
    """Serial and label of the device mounted at root (lsblk), best effort."""
    ident = {"mount": str(root), "serial": None, "label": None, "source": None}
    try:
        src = subprocess.run(["findmnt", "-no", "SOURCE", "--target", str(root)],
                             capture_output=True, text=True, timeout=5).stdout.strip()
        ident["source"] = src or None
        if src:
            info = json.loads(subprocess.run(["lsblk", "-J", "-s", "-o", "NAME,SERIAL,LABEL", src],
                                             capture_output=True, text=True, timeout=5).stdout)
            dev = info["blockdevices"][0]
            ident["label"] = dev.get("label")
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


def make_handler(root: Path, drafts: Drafts, ident: dict):
    cache = {"items": None}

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
                if cache["items"] is None or q.get("rescan"):
                    cache["items"] = scan(root)
                self._json(200, {"drive": ident, "items": cache["items"], "drafts": drafts.data})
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
                entry = drafts.set(pid, data.get("action"), data.get("note"))
            except (ValueError, AttributeError) as e:
                self._json(400, {"error": str(e)})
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
    # A whole drive is keyed by its serial, so its drafts follow it to any mount
    # point. A folder that isn't a mount point adds its own name, so two folders
    # on one disk never share a drafts file.
    key = ident["serial"] or "unknown"
    if not os.path.ismount(root):
        key += "-" + "".join(c if c.isalnum() or c in "-_" else "_" for c in root.name)
    drafts = Drafts(a.drafts_dir / f"{key}.json")
    srv = ThreadingHTTPServer((a.bind, a.port), make_handler(root, drafts, ident))
    print(f"photo board: {root} (serial {ident['serial']}) on {a.bind}:{a.port}; drafts {drafts.path}", flush=True)
    srv.serve_forever()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
