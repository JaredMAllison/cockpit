# Session map in the Reader

Status: approved by the operator 2026-12-11.
Decisions: vault `Tasks/design-live-session-record.md`, "Display decisions (operator, 2026-12-11)".
Session map feature: LMF `features/session_map/` (spec `2026-12-03-session-map-design.md`).

## Why

Each chat keeps a session map (`System/SessionMaps/YYYY-MM-DD-NN.md`: Done, Now, Open,
Parked). Today it is only seen when someone opens the file. Operator, 2026-12-03: *"A
cockpit display showing 'The current map' of the agent conversation."* The map should be
in view, and its lines should lead to the work they name.

## Decisions (operator, 2026-12-11)

1. Defaults to the **current** map.
2. **Previous maps can be browsed.**
3. It is a **Reader view**, not a new window.
4. **Open and Done lines link their task** by `[[wikilink]]`; a linked task shows its next
   route step, read live from the task file (never copied into the map).
5. An Open line with **no task** carries an indicator meaning **"goes to the inbox at
   close"**, on **open maps only** (a closed map has already been swept).

### Amendment (operator, 2026-12-15): the cockpit may append one line

Originally the cockpit only read maps; the assistant wrote them. **Reader "Copy to → Map"** (LMF spec
`specs/006-reader-copy-to`) lets the cockpit **append exactly one line** to the **Open** section of an
**open** map: `- <operator's words> [[note]]`. It never edits, moves or removes an existing line, and
refuses a closed map or one with no `## Open`. Operator: "Append one line" and "Open" (2026-12-15).
Code: `holotable/reader_copy.py`.

## Design

### Backend: `holotable/session_maps.py` (pure, tested)

- `list_maps(dir)`: every `YYYY-MM-DD-NN.md` in `System/SessionMaps/` (README and anything
  else ignored), newest first, each `{id, status, started, updated}`.
- `current(maps)`: the newest **open** map; if none is open, the newest map.
- `read_map(text, resolve, route_of)`: frontmatter plus the four sections. Each line becomes
  `{text, links: [{target, id | null, next_step | null}], loose}`:
  - `id` comes from the existing wikilink resolver (`vault_tree.resolver`, same rule as
    `links.py`); unresolved links stay as text and are marked unresolved.
  - `next_step` is the first undone step of a linked `Tasks/` note, from `routes.parse_route`
    on its body. Holds show as holds. A task with no route shows nothing.
  - `loose` is true for an **Open or Parked** line with no resolved link, **only when the map
    is open**. Parked is included because the close sweep (`session_map.py sweep`) sends Parked
    lines to the inbox too; marking only Open would under-report what tonight's sweep takes.
  - The parser follows the session map's own rules (`## ` heading, case-insensitive, `- ` items),
    tolerant of hand edits: never raises.

Endpoints:
- `GET /api/sessionmaps` → `{maps: [...], current: id | null}`
- `GET /api/sessionmaps/<id>` → the parsed map. The id must match `YYYY-MM-DD-NN`; anything
  else is a 404 (no path built from free input).

### Frontend

- The Reader gets a **MAP** chip beside **BROWSE**. It opens a Reader page `#map` (same trick
  as `#browse`: `#` never appears in a note id), so **BACK** works through the existing trail.
- `#map` shows the current map; `#map/<id>` a named one.
- Layout: header with the map id, status (OPEN / CLOSED) and updated time, and a list of
  previous maps (newest first, one click each). Then Now, Open, Done, Parked as headed lists.
- A linked line: its text with each link as a button that opens the note in the Reader
  (`followLink`), and under it `NEXT ▸ <step>` (or `⏳ <hold>`) when the task has one. Done lines
  link but show no step: the work they record is finished, and the step would be noise.
- A loose line: a dim `→ INBOX AT CLOSE` tag after the text.
- The current map re-reads every 5 s while showing (the map changes during the session);
  a previous map doesn't refresh. Same quiet re-read as the scan view: no flicker, keep scroll.
- `windows.js`: `MAP = '#map'`, action `openMap` (with optional id), mirrored on `browseVault`.

### Read-only

The cockpit never writes a map. Only the assistant and `session_map.py` write maps.

## Out of scope

- Showing which chat a map belongs to beyond its id.
- Editing, sweeping or closing maps from the cockpit.
- Coloring lines by sector or by route status.

## Tests

- `tests/test_session_maps.py`: listing and order, README ignored, current = newest open
  then newest, sections parse (incl. trailing colon, unknown heading, blank lines), link
  resolution, next step and hold, done route gives none, `loose` on Open and Parked only and
  only when open, bad id rejected.
- `tests-js/windows.test.js`: `openMap` puts `#map` in the Reader and BACK returns.
