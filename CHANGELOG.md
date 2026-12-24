# Changelog

## 2026-12-24 — Phone page (look-only)

- `/phone`: four banners, Map, Engagement, Battle plan, Reader. Opening one closes the others, and each closed banner still says one line (what's next, how many are red, the top project, the last note). Reads only: it has no way to write.
- Map shows today's timed and untimed tasks, then the current session map. Engagement lists red first, then due, not broken down, waiting, on track; tap a task for its steps. Battle plan lists projects by priority. Reader searches notes and files in one box; a PDF opens in the phone's own viewer.
- The open banner and note live in the address, so the phone's back button works. When the server can't be reached, the last answer stays with its time.
- No Babel and no three.js on this page. `phone.html`, `holotable-ui/phone.js` (logic), `phone-page.js`, `phone.css`.
- `/api/holotable` contacts carry `start_time` (`HH:MM` or null). `/api/sessionmaps/<id>` adds `extra`: headings outside the usual four, which were dropped before.

## 2026-12-24 — Reader: files beside the vault (PDF, images, text)

- A note that names a file in `~/Documents/vault/` (`file_path:` or in its text) shows **OPEN <file>** at the top. PDFs open in the browser's own viewer, images fit the width, text shows as text. BACK returns to the note; TAB opens the file by itself; SAVE downloads it to the computer you're on. BROWSE lists the files under the notes, with the same filter.
- `GET /api/files` and `GET /api/files/<id>`, read-only. Only `images/`, `emails/` and `packets/`, and only PDF, PNG, JPEG, GIF, WebP and plain text: HTML, SVG and saved emails can carry script. A link out of a folder is refused. The voice folder is never served.
- `FILES_PATH` (default `~/Documents/vault`). In a container, mount only the three folders, read-only.
- `holotable/files.py`, `holotable-ui/files.js`, `FileView` in `Holotable.jsx`.

## 2026-12-20 — Engagement: a "locked" state (red means behind *and* actionable now)

- A target that would be off track but can't be acted on right now is **locked** instead of hostile: lavender, no pulse, 🔒 in the target list, counted apart on the forecast line (`· N LOCKED`). Can't act now means: `available_from` is in the future; the context includes `business-hours` and it's outside Mon–Fri 09:00–17:00 (no holiday list); or the next step is a `⏳` hold still inside its chase days (or the task is `waiting` inside them). The reason says when it opens.
- Only a forecast is ever locked. A miss (overdue, a dated step past its date, a hold or waiting task silent too long) stays hostile, and so does a target that only opens after it is due (`opens_after_due`: re-date it). A target due today stays red all day when it can be acted on (the 2026-11-28 ruling, kept).
- Operator, 2026-12-20: *"It seems like there are hostile dots that I cant do anything about."* An event later today (`start_time`) is not a lock (operator's call). Pacing by task size is deferred until after a week of use.
- `holotable/contacts.py` (`_lock`, `_business_open`), forecast `locked` count and status, layer order, UI palette/legend/filters/target list; `tests/test_holotable_locked.py`.

## 2026-12-15 — Reader: COPY TO (clipboard, Outbox, session map, Inbox)

- COPY TO beside MAP and BROWSE on Reader note pages. Clipboard is browser-only: the note body without frontmatter, or the selection inside the Reader. Outbox writes a new `Outbox/` note (never overwrites) with the destination you type and a `Copied from [[note]]` line. Map appends one line, your words plus the link, to the Open section of an open session map (amends the 2026-12-11 design: the cockpit may append, never edit). Inbox captures your words and the link through the inbox contract, with the selection quoted after them.
- `POST /api/reader/copy` (256 KiB cap, existing POST guards); `holotable/reader_copy.py`; `holotable-ui/copy.js`. Spec: LMF `specs/006-reader-copy-to`.

## 2026-12-01 — Battle plan tile hides P1 names

- In a tile (thumbnail), the Battle plan no longer draws P1 project names; the P1 markers still draw, so a P1 cannot fall out of sight. The focused project keeps its name in a tile. The hero is unchanged: P1 names always show.
- `filters.js` markers carry `keepInTile`; `scene.js` reads it for tile label visibility instead of reusing `mustShow`.

## 2026-11-30 — Target list (which targets are on track)

- Tap the Engagement forecast line (main view only, marked ▾) to list the targets behind the count: ✗ not on track, ? uncertain, ✓ on track, most urgent first, each with when, the reason in plain words and the next move. Tap a row to select that contact. Only the operator opens or closes it; a poll never does.
- The forecast now names its targets (`forecast.targets`, `[{id, status}]`, status `off`/`uncertain`/`on`) from the same pass as the counts, so the list cannot disagree with the number above it.

## 2026-11-29 — Search hits stay lit

- While a search is active, every result stays on both maps with a faint amber ring and its name, whatever the project and layer toggles say (undated hits get a place in Engagement's no-date band). Clearing the search removes them. Before, a picked hit vanished on click-away when its project or layer was off.

## 2026-11-29 — View sync (Claude in Spellbook sees the screen)

- The holotable posts what is on screen (Reader note, selected node, focused project, hero) to `POST /api/holotable/view` on every change; ids only, validated (no `..`, no leading `/`, no control characters, 300 chars), body capped at 4 KB, kept in memory only.
- `GET /api/holotable/view` returns it with `updated`. The vault skill `/marlin-look` reads it and then reads the note, so "this note" means the note on screen.
- `COCKPIT_VIEW_PORT` starts a second, view-only listener (GET of the view, nothing else) for a loopback-only port that skips the password front.
- Every POST now requires `Content-Type: application/json` and a same-host `Origin` when one is sent; Content-Length is parsed strictly; requests time out after 10 s.

## 2026-11-29 — Search (phase 1, grep)

- Top-bar search box. Case-insensitive literal text over each map contact's title, project and task body (frontmatter excluded); title hits first, then project, then body with the matching line; up to 20.
- Pick a result (click, or ↑/↓ and Enter): the contact is selected on both maps, its intel opens, and the Battle plan eases to it.
- Esc in the box or ✕ clears it and re-centres both maps; the selection stays. Esc elsewhere still deselects.
- `GET /api/holotable/search?q=` (read-only) greps the task text the map was built from.

## 2026-11-29 — Battle plan spacing

- P1 projects keep fixed places on the outer ring; switching other projects on or off never moves them.
- A project switched on gets its name marker (hollow when nothing live shows) instead of an empty slot; inner projects spread within a band so their rings don't pile up.
- Dots are pushed apart so they don't overlap (both maps; on Engagement they slide around the ring only, since distance is days, so a ring with more dots than it can hold, e.g. many undated hostiles at the centre, still overlaps).
- Names avoid names, dots, the map edges and the panels over the map. P1 names, the focused project and the selected contact always show; other names appear where there is room, and as you zoom in. A must-show name with no free spot is still drawn, so it can overlap.
- Click a project's name on the battle plan to focus it and open its intel; click again to leave focus.

## 2026-11-29 — Cutover: the holotable is the cockpit

- `/` serves the holotable (marlin-adr-080). The panel-switching screen is removed: `index.html`, `app.jsx`, the Zelda frame, `buttons/` (inbox field, theme toggle, terminal button) and every `panels/` file (Ink Blotter, AI chat, vault browser, TTF, State Map panel, Quickhacks).
- Quickhacks comes along: today's ADLs sit in the top bar beside the mode switch; clicking one marks it done through Marlin's `/done`.
- Spellbook stays on `localhost` (ttyd listens on loopback only); the port is validated.
- The static route never serves a path with a dot segment (`.git`, git-ignored ledgers); `.git` was servable before.
- `DEV` marker in the top bar when `COCKPIT_ENV=dev`.
- Backend endpoints are unchanged. The USB package in `deploy/` still targets the removed screen.

## 2026-10-01 — Map (`/api/map`)

- `GET /api/map?detail=brief|verbose`: the day as short spoken-ready text (due today with the overdue count, next up, a calendar slot, systems), for the wearable's `map` Quickhack and other renderings
- Sections and their order come from the vault's `System/StateMap/map-sections.yaml`; unknown names and unreadable lines are spoken, not dropped
- Sources fetched once per request and cached 30 s; a failed source costs its sentence, never the map
- `_fetch_json` takes an optional bearer token (voice base); token-bearing requests refuse redirects
- Waiting tasks are never counted as overdue
- `expected_off:` in the section file: things off by choice are silent in brief, named in verbose, and said when running again (no expiry)
- Brief and verbose are built from one fetch and cached together, so "elaborate" matches the brief; `generated_at` carries its UTC offset
- Malformed inputs (non-UTF-8 section file, non-object upstream JSON, broken snapshot) are spoken, never a 500

## 2026-05-08 — InkBlotter + deployment polish

- InkBlotter panel: multi-tool creative surface (sketch, notes, docs, diagrams) with vault write API
- TTF panel: improved event display and interaction
- Generic PII-safe system prompt in ai-chat panel
- USB deployment pipeline: `build-jsx.sh` compiles JSX via Babel for prod, `init.py` wizard added
- Cross-platform bootstrap: RAM/disk preflight, `download-deps.bat` for Windows
- Corner flourish alignment fix (BUG-001b)

## 2026-05-05 — Genuine Ariel integration

- Ariel chat panel wired to real POST /chat endpoint with local turn history
- File citations from orchestrator `files_read` tracking — click switches to Items subscreen
- Activity indicator with client-side elapsed timer
- ThreadedHTTPServer for non-blocking health checks during inference
- Port normalized to 8742; stale worktree processes cleaned up

## 2026-05-03 — Vault browser + Quickhacks

- Vault file tree panel with on-demand file preview
- Quickhacks panel: mode switcher + inbox capture
- Arrow key sub-screen navigation
- Edit mode for label customization with localStorage persistence

## 2026-05-01 — Initial release

- Three-panel layout: Quest Status, Map, Items
- Keyboard nav (1/2/3, [, ])
- Zelda OoT chrome (top bar, shoulder buttons, bottom strip)
- 220ms cross-fade transition between sub-screens
- Marlin state/tasks/ADL integration
- TTF calendar week view (iframe)
- Project dashboard panel

## Holotable screen v1
- `holotable.html`: one screen (marlin-adr-080). Hero plus three live tiles: Spellbook, Engagement, Battle plan, Reader. Windows are positioned, never remounted, so swapping keeps the Spellbook session. Only an operator click moves the hero.
- Engagement map: distance from centre is time (overdue innermost, sensor ring, a no-date band for undated moves, derelicts in an outer band). Battle plan: contacts clustered by project. three.js 0.170.0, pinned, through an import map; continuous zoom, drag pan, click to select, pulsing hostiles.
- Intel on select, brief first, with the measured `why`; ELABORATE opens the note in the Reader. Note text is rendered as text only, never markup.
- Top bar: mode switcher, derelict and inbox counts, service health. A failed poll keeps the last map and marks it STALE.
- Battle plan focus: a project index (toggle a project, double-click to focus, [all] [none] [default]); every active P1 keeps a marker on the map, hollow when it has nothing live; by default only P1s and projects with live signal show, unplotted and derelicts off; shown projects spaced evenly on a wider orbit; moves labelled only inside a focused project. Toggles persist in the browser as overrides only.
- Both maps: the legend toggles layers. BACK buttons step back through selected contacts and through notes followed in the Reader.
- `/api/holotable` gains `projects` (name, title, priority, status, p1); `"P1"`-style priorities are read as 1.
- Pure logic in `holotable-ui/{model,windows,intel,filters}.js`, tested with `node --test tests-js/`.
- Review follow-ups: BACK never lands on what is already showing; a project's slug beats another project's identical title, so a row's count and its cluster agree; a project named only by tasks keeps one key across spellings and polls; a selected task from a hidden project draws at the map's centre, not inside another cluster; a focused project that leaves the data ends the focus with a note.
- Scan: a SCAN button on a task's intel copies `/marlin-scan` and opens Spellbook and the Reader side by side under a header that also shows the command; the Reader re-reads every 2 s while the scan is open. Ending scan view restores the earlier layout. A task carrying a `Scan open:` line counts as unscanned.
- `index.html` and prod are unchanged.

## Holotable backend v1
- `GET /api/holotable`: contacts (hostile, move, blip, body, unplotted, each with its `why`), forecast and flotsam, derived live from Marlin and the vault. Stale-flagged when Marlin is unreachable.
- `GET /api/holotable/intel/<note>`: a note's link neighborhood (out and in links), brief first. Path-guarded.
- New `holotable/` package: route parser, wikilink index, contact classifier, forecast, assembly.
