"""Files that live beside the vault, for the Reader (PDFs, images, text).

The vault keeps no binaries (marlin-adr-010): a stub note names the file, and
the file sits in ~/Documents/vault/. This module turns a file id such as
"images/letter.pdf" into a path the server may send, and refuses the rest.

Read-only, and closed by default:
- Only the folders in ROOTS. The voice folder is a sibling and is never one:
  recordings and transcripts stay out of the browser.
- Only the types in TYPES. HTML, SVG and saved emails can carry script and
  would run as the cockpit's own page, so they are not served.
"""
from pathlib import Path

ROOTS = ("images", "emails", "packets")
TYPES = {
    ".pdf": "application/pdf",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".gif": "image/gif",
    ".webp": "image/webp",
    ".txt": "text/plain; charset=utf-8",
}
MAX_BYTES = 64 * 1024 * 1024
MAX_ID = 400


class FileError(Exception):
    """A refused file. `status` is the HTTP status the route answers with."""

    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status


def find_file(base: Path, file_id: str) -> tuple[Path, str]:
    """(path, content type) for one file id, or FileError."""
    parts = file_id.split("/")
    if (len(file_id) > MAX_ID or len(parts) < 2 or parts[0] not in ROOTS
            or any(p in ("", "..") or p.startswith(".") for p in parts)
            or any(ord(ch) < 32 or ord(ch) == 127 for ch in file_id)):
        raise FileError(404, "file not found")
    ctype = TYPES.get(Path(parts[-1]).suffix.lower())
    if ctype is None:
        raise FileError(415, "the Reader can't show that type of file")
    try:
        root = (base / parts[0]).resolve()
        target = (base / file_id).resolve()
        # A link inside an allowed folder must not lead out of it.
        if not target.is_relative_to(root) or not target.is_file():
            raise FileError(404, "file not found")
        size = target.stat().st_size
    except (ValueError, OSError):
        raise FileError(404, "file not found")
    if size > MAX_BYTES:
        raise FileError(413, "that file is too large for the Reader")
    return target, ctype


def list_files(base: Path) -> dict:
    """The showable files as folders, newest first, like vault_tree.build_tree."""
    folders: dict[str, list] = {}
    for root in ROOTS:
        top = base / root
        if not top.is_dir():
            continue
        for path in top.rglob("*"):
            file_id = path.relative_to(base).as_posix()
            try:
                find_file(base, file_id)
                mtime = int(path.stat().st_mtime)
            except (FileError, OSError):
                continue
            folder, _, name = file_id.rpartition("/")
            folders.setdefault(folder, []).append({"id": file_id, "name": name, "mtime": mtime})
    return {"folders": [{"name": f, "path": f, "files": sorted(n, key=lambda x: (-x["mtime"], x["name"]))}
                        for f, n in sorted(folders.items(), key=lambda kv: kv[0].lower())]}
