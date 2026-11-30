# Holotable search, phase 1 (grep)

Status: approved by the operator (*"Yep. clearing the search re-centers the map."*), 2026-11-29.

## Why

Operator, using the dev holotable: *"There needs to be a search."* Then: *"I need it on engagement and battle-map to highlight a node from an item list. Grep then loom."*

## Goals

1. One search box in the top bar serves both maps (the selection is shared).
2. Grep: case-insensitive substring over each map contact's title, project and task body (frontmatter excluded). Title matches first, then project, then body (with the matching line). At most 20 results.
3. Picking a result (click, or arrows + Enter) selects the contact: highlighted on both maps, intel opens, and the Battle plan camera eases to it.
4. Clearing the search (Esc in the box, or the ✕) empties it and re-centres both maps. The selection stays.
5. Server: `GET /api/holotable/search?q=` from the task text the holotable already reads. Read-only.

## Non-goals

- Notes that are not map contacts (no node to highlight).
- Loom meaning-based search: phase 2, same box and list, once Loom is reachable from the cockpit (today it is MCP-only).

## Approaches

- **Chosen:** server-side grep over cached task bodies; the browser shows the list. Bodies stay on the server; one fetch per (debounced) query.
- Rejected: client-side title filter only. Not grep: misses body text.
- Rejected: grep the whole vault. Most hits would have no node to highlight.

## Design

- `holotable/search.py`: `search(contacts, bodies, query, limit=20) -> list[{id, label, project, where, line}]`. Pure. `where` is `title` | `project` | `body`; `line` is the first matching body line (trimmed, max 120 chars) for body hits, else null. Query trimmed; empty or over 200 chars → `[]`. Ties keep contact order.
- `cockpit.py`: the payload build caches its bodies beside the payload; the route reads `q` from the query string (URL-decoded) and returns `{query, results}`.
- `Holotable.jsx`: `SearchBox` in the top bar. Debounced 200 ms. A dropdown list (label, project, matched line). Keyboard: ↑/↓ moves, Enter picks, Esc clears. Picking calls the existing `select(id)`; Battle plan focus-easing reuses `scene.focus(x, y)` at the contact's laid-out position.
- Clearing calls `resetView()` on both maps.

## Security

Query text is only used as a substring (no regex, no shell, no paths). Results are vault text rendered as text. The route is read-only and capped.

## Left to the builder

Dropdown styling (v1 palette), debounce value, how the camera reaches the contact's position.
