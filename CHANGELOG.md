# Changelog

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
