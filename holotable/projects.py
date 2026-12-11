"""Project rows for the holotable's project index.

Pure: takes the Marlin project rows the cockpit already fetched and returns
what the screen needs to keep every active P1 on the map (marlin-adr-080,
focus design 2026-11-29). Counting contacts per project happens in the
browser, where projects with no Marlin row are counted too.
"""

# Evergreen projects never complete, so they stay P1 for as long as they are P1.
P1_STATUSES = {"active", "evergreen"}


def normalize_priority(raw):
    """1, 2, 3, "R" or None. The schema form is 1|2|3|R, but some notes say
    "P1"; read both, so a hand-written prefix never drops a P1 off the map."""
    if isinstance(raw, bool):
        return None
    if isinstance(raw, int):
        return raw if raw in (1, 2, 3) else None
    if not isinstance(raw, str):
        return None
    s = raw.strip().upper()
    if s == "R":
        return "R"
    if s.startswith("P"):
        s = s[1:]
    return int(s) if s in ("1", "2", "3") else None


# marlin-adr-085: every project sits in one sector of the Battle plan.
SECTORS = ("work", "build", "self", "home", "play")


def normalize_sector(raw):
    s = str(raw or "").strip().lower()
    return s if s in SECTORS else None


def project_rows(projects: list[dict]) -> list[dict]:
    rows = []
    for p in projects:
        if not isinstance(p, dict):   # one bad element must never blank the map
            continue
        slug = str(p.get("slug") or "").strip()
        if not slug:
            continue
        priority = normalize_priority(p.get("priority"))
        status = str(p.get("status") or "")
        rows.append({"name": slug, "title": str(p.get("title") or slug), "priority": priority,
                     "status": status, "p1": priority == 1 and status in P1_STATUSES,
                     "sector": normalize_sector(p.get("sector"))})
    return rows
