# Holotable view sync: Claude in Spellbook can see what the screen shows

Status: approved by the operator (option 1, *"1"*), 2026-11-29.

## Why

Operator: *"It may be useful for spellbook to be able see what is in the Reader."* Asked what for: *"talking about the note I'm reading, or pop up a document/highlight a relevent task/project.. etc. But for now, talking about the note I am reading is primary benefit."*

## Goals

1. The holotable reports what is on screen (Reader note, selected node, focused project, hero window) to the cockpit server whenever it changes.
2. Claude in Spellbook gets it with one step (`/marlin-look`, or "what am I reading?"), then reads the note from the vault itself.
3. Works on production, behind the password front, without giving Claude the password.

## Non-goals

- Claude driving the screen (open a note, highlight a node). Phase 2, same channel the other way; seeded as a task.
- Persisting the view. Memory only; a cockpit restart forgets it until the next change.

## Approaches (operator picked 1)

1. **Chosen:** browser posts the view to the cockpit server (memory only); Claude reads it over a loopback-only port.
2. Rejected: browser state written to a file outside the vault via a shared mount. More moving parts.
3. Rejected: a COPY button for the note path. A manual step every time.

## Design

- `holotable/view.py`: `clean_view(data) -> dict | None`. Keeps `reader`, `selected`, `focus`, `hero`. Each is null or a string. Note ids (`reader`, `selected`) must look like a vault note id: no leading `/`, no `..` segment, no control characters, at most 300 chars. `focus` is a project key (same checks). `hero` is one of the four window names. Anything else → None (400).
- `cockpit.py`:
  - `POST /api/holotable/view`: body capped at 4096 bytes (413 above), cleaned, stored in memory with `updated` (ISO time). 204-style `{"ok": true}`.
  - `GET /api/holotable/view`: the stored view plus `updated`; `{}` fields null before the first post.
- `Holotable.jsx`: an effect on `[readerNote, selected, focus, hero]` posts the view (fire and forget).
- **Reaching production without the password:** the cockpit starts a second, view-only listener when `COCKPIT_VIEW_PORT` is set. It answers `GET /api/holotable/view` and nothing else (every other path 404, every write 405). Compose publishes it on loopback only: `127.0.0.1:9101` for the first operator, `127.0.0.1:9201` for the second. *(Amended after review: the first draft published the whole API on loopback. Any web page in the operator's browser could then have posted to it and written the vault.)* Dev (`:9110`) has no password.
- **Skill `marlin-look`** (vault `System/Skills/marlin-look/SKILL.md`): reads the view (operator's prod loopback port, else dev `:9110`), says how old it is, refuses ids with `..` or a leading `/`, and reads the note from the vault. Read-only.

## Security

- The POST stores ids only, after validation; it never touches the vault.
- Every POST must be `Content-Type: application/json` (a browser must ask first, and the cockpit never grants cross-origin), and a present `Origin` must name this cockpit's host (ports ignored: nginx forwards `Host` without one). Content-Length is parsed strictly (negative or non-numeric: 400); the view body is capped at 4 KB; requests time out after 10 s.
- The loopback port is view-only, so it exposes the ids of what is on screen, to this machine, and nothing else.
- A page could still post a false view from the cockpit's own origin only; the skill says which note it read. Accepted.
- Dev `:9110` binds 0.0.0.0 with no password: the JSON and Origin checks now cover its POSTs too, but its GETs (vault reads) stay open to the LAN. Tracked as its own task (`dev-cockpit-9110-lan-exposure`).

## Left to the builder

Debounce of the post, the skill's wording, how stale is "stale" (Claude's call: say the age; call it stale past 10 minutes).
