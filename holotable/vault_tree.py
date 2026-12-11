"""The vault as folders of notes, for the Reader's browser.

Markdown only. Dot folders (.git, .lmf, ...), _backup and Private/ are left
out: Private is the operator's own space and is never ambient (vault
CLAUDE.md). Within a folder, notes are newest first.
"""
from pathlib import Path

HIDDEN = {"_backup", "Private"}


def list_notes(vault: Path) -> list[tuple[str, float]]:
    out = []
    for path in vault.rglob("*.md"):
        rel = path.relative_to(vault)
        if any(p.startswith(".") or p in HIDDEN or p.startswith("_backup") for p in rel.parts[:-1]):
            continue
        if rel.name.startswith("."):
            continue
        try:
            out.append((rel.with_suffix("").as_posix(), path.stat().st_mtime))
        except OSError:
            continue
    return out


def build_tree(vault: Path) -> dict:
    folders: dict[str, list] = {}
    for note_id, mtime in list_notes(vault):
        folder, _, name = note_id.rpartition("/")
        folders.setdefault(folder, []).append({"id": note_id, "name": name, "mtime": int(mtime)})
    return {"folders": [{"name": f or "(vault root)", "path": f,
                         "notes": sorted(n, key=lambda x: (-x["mtime"], x["name"]))}
                        for f, n in sorted(folders.items(), key=lambda kv: (kv[0] != "", kv[0].lower()))]}


def resolver(vault: Path):
    """Wikilink target -> note id, by exact path or a unique file name (the
    rule holotable/links.py uses). Hidden folders never resolve."""
    ids = [i for i, _ in list_notes(vault)]
    exact = set(ids)
    by_stem: dict[str, list[str]] = {}
    for i in ids:
        by_stem.setdefault(i.rsplit("/", 1)[-1].lower(), []).append(i)

    def resolve(raw: str):
        target = raw[:-3] if raw.endswith(".md") else raw
        if target in exact:
            return target
        hits = by_stem.get(target.rsplit("/", 1)[-1].lower(), [])
        return hits[0] if len(hits) == 1 else None
    return resolve
