"""Wikilink index: what each note links to, and what links back.

`extract_links` and `build_link_index` are pure. `load_notes` is the only
I/O here. Resolution is by exact vault path, else by a unique filename stem
(case-insensitive), which is how Obsidian resolves a bare [[name]].
Time and space are O(total links) via a stem -> paths dict.
"""
import re
from pathlib import Path

_LINK = re.compile(r"(!?)\[\[([^\]]+)\]\]")
_FENCE = "```"
SKIP_DIRS = {"_backup"}


def extract_links(text: str) -> list[str]:
    """Link targets in order, de-duplicated. Embeds and fenced code excluded."""
    seen, out, fenced = set(), [], False
    for line in text.splitlines():
        if line.lstrip().startswith(_FENCE):
            fenced = not fenced
            continue
        if fenced:
            continue
        for bang, inner in _LINK.findall(line):
            if bang:
                continue
            target = inner.split("|", 1)[0].split("#", 1)[0].strip()
            if target and target not in seen:
                seen.add(target)
                out.append(target)
    return out


def build_link_index(notes: dict[str, str]) -> dict[str, dict]:
    """{note_id: {"out": [...], "in": [...]}}. Unresolved targets are '?raw'."""
    by_stem: dict[str, list[str]] = {}
    for note_id in notes:
        by_stem.setdefault(note_id.rsplit("/", 1)[-1].lower(), []).append(note_id)

    def resolve(raw: str):
        target = raw[:-3] if raw.endswith(".md") else raw
        if target in notes:
            return target
        matches = by_stem.get(target.rsplit("/", 1)[-1].lower(), [])
        return matches[0] if len(matches) == 1 else None

    index = {note_id: {"out": [], "in": []} for note_id in notes}
    for note_id, text in notes.items():
        for raw in extract_links(text):
            hit = resolve(raw)
            if hit is None:
                index[note_id]["out"].append("?" + raw)
                continue
            if hit not in index[note_id]["out"]:
                index[note_id]["out"].append(hit)
            if note_id not in index[hit]["in"]:
                index[hit]["in"].append(note_id)
    return index


def load_notes(vault: Path) -> dict[str, str]:
    """Every markdown note under the vault, keyed by path without '.md'."""
    notes = {}
    for path in vault.rglob("*.md"):
        rel = path.relative_to(vault)
        if any(part in SKIP_DIRS or part.startswith(".") for part in rel.parts[:-1]):
            continue
        try:
            notes[rel.with_suffix("").as_posix()] = path.read_text(encoding="utf-8", errors="replace")
        except OSError:
            continue
    return notes
