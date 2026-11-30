"""Holotable search, phase 1: grep over map contacts.

A contact matches when the query appears (case-insensitive, as literal
text) in its title, its project, or its task body below the frontmatter.
Title hits rank first, then project, then body; within a rank the
contacts keep their given order. One pass over the contacts and their
text: O(total text).

Security: the query is only ever used as a substring (`in`), never as a
regex, shell argument or path. Results are vault text; the screen renders
them as text.
"""

MAX_QUERY = 200
LINE_MAX = 120
_RANK = {"title": 0, "project": 1, "body": 2}


def _body_text(body):
    """The body below a leading frontmatter block (frontmatter keys such as
    `status` would otherwise match every task)."""
    if not body:
        return ""
    if body.startswith("---\n"):
        end = body.find("\n---", 4)
        if end != -1:
            nl = body.find("\n", end + 4)
            return "" if nl == -1 else body[nl + 1:]
    return body


def search(contacts, bodies, query, limit=20):
    q = (query or "").strip().lower()
    if not q or len(q) > MAX_QUERY:
        return []
    hits = []
    for order, c in enumerate(contacts or []):
        label = str(c.get("label") or "")
        project = str(c.get("project") or "")
        where, line = None, None
        if q in label.lower():
            where = "title"
        elif q in project.lower():
            where = "project"
        else:
            for raw in _body_text((bodies or {}).get(c.get("id"))).splitlines():
                if q in raw.lower():
                    where, line = "body", raw.strip()[:LINE_MAX]
                    break
        if where:
            hits.append((_RANK[where], order, {"id": c.get("id"), "label": label,
                                               "project": c.get("project"), "where": where, "line": line}))
    hits.sort(key=lambda h: (h[0], h[1]))
    return [h[2] for h in hits[:limit]]
