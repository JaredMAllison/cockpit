# Holotable Screen (v1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

> **Status:** drafted overnight 2026-11-29 at the operator's request (*"Start on the screen and Ill join you in the morning."*). **Not approved. Nothing is built until the operator reviews it.** The calls they need to check are listed under "For the morning".

**Goal:** A dev-only `holotable.html` page that draws `/api/holotable` as one screen: hero and live tiles (Spellbook, Engagement, Battle plan, Reader), continuous zoom, intel on selection, and the forecast line.

**Architecture:** Pure layout and state logic lives in plain-JS files (no JSX), unit-tested with `node --test`. A three.js scene module draws one canvas per map window. A React shell (in-browser Babel, as the cockpit already does) owns the hero/tile layout, polling and the intel and Reader overlays. The backend is untouched except for one static-route test.

**Tech Stack:** React 18 UMD and Babel standalone (existing). three.js **0.170.0** ES module via an import map from unpkg. Node 18's built-in `node --test` for pure JS. pytest for the route test.

**Spec:** `docs/superpowers/specs/2026-11-28-holotable-design.md`. Backend contract: plan `2026-11-28-holotable-backend.md` (merged as PR #16 or stacked on it).

## Global Constraints

- **No build step** (marlin-adr-027). No package.json, no bundler. three.js is pinned to `0.170.0` by exact URL.
- **Dev only:** a separate `holotable.html`. `index.html` and prod (`:9100`) are untouched until cutover (plan 4).
- **Only the operator switches the active window.** No data refresh, hostile or timer may change the hero (marlin-adr-005, marlin-adr-080).
- **Note text is untrusted.** Everything from `label`, `move`, `unknowns`, step text, `?raw` links and Reader content renders as text nodes. Never `innerHTML` or `dangerouslySetInnerHTML`. three.js labels are drawn as canvas text or CSS text, never parsed HTML. Note IDs are `encodeURIComponent`-encoded per path segment in every intel and Reader URL.
- **Stable positions:** a contact's position comes from a seeded hash of its `id` plus its date, never from list order (ttf-adr-004).
- **Layer palette (spec):** hostile `#ff5c5c` pulsing, move `#3fe0c5`, body `#f2c14e`, blip and unplotted dim `#5a7a8a`, derelict and flotsam grey `#6b7c88`.
- **Public repo:** fixtures use invented data.

## Review Focus

1. **The poll refreshes while a contact is selected or a tile is hero:** selection and hero must survive the refresh. → test in Task 2.
2. **A contact ID with spaces, an em dash or a `?raw` prefix** reaches intel or the Reader: it is encoded per segment. `?raw` IDs have no intel and show "unresolved link". → test in Task 3.
3. **The backend is stale or unreachable:** the forecast line shows "STALE: <reason>" and keeps the last good map. It never goes blank. → test in Task 1 (`forecastText`) and Task 5.
4. **An empty map** (zero contacts) renders an explicit quiet state, "No contacts in range", not an empty void. → test in Task 1.
5. **Hundreds of contacts** (the live vault has about 215): layout stays O(n), and labels show only for hostile, move and selected contacts so the screen doesn't turn into everything at once. → test in Task 1.

---

### Task 1: Layout and display logic (pure)

**Files:**
- Create: `holotable-ui/model.js` (plain JS; exports via `module.exports` when present, and also attaches to `window.Holo`)
- Test: `tests-js/model.test.js`

**Interfaces:**
- Produces: `seededAngle(id: string) -> number` (radians, 0..2π, deterministic, FNV-1a).
- Produces: `engagementLayout(contacts, ringDays) -> [{id, layer, x, y, r, label|null}]`. Only contacts with a trajectory within `2 × ringDays` plus derelicts. Radius = `clamp(days_out, -ringDays, 2×ringDays)` mapped to 0.15..1.0 (overdue sits innermost). Derelicts go in an outer flotsam band at radius 1.15. `label` is set only for hostile and move.
- Produces: `battleLayout(contacts) -> [{id, layer, x, y, r, label|null}]`. Contacts grouped by `project`. Each project gets a fixed orbit from `seededAngle(project)`. Unprojected contacts drift in an outer band.
- Produces: `styleFor(layer) -> {color, pulse: bool, size}` (palette above).
- Produces: `forecastText(payload|null) -> string`: `"TARGETS: 2 OF 3 ON TRACK"`, `"STALE: <reason>"` prefixed when `stale`, or `"NO CONTACTS IN RANGE"` when `in_range == 0`.

- [ ] **Step 1: Write failing tests:**
  - `seededAngle` is the same across calls and differs for `"Tasks/a"` and `"Tasks/b"`.
  - In `engagementLayout`, overdue (days_out −2) sits at a smaller radius than days_out 5. A far contact (days_out 40) is excluded. A derelict sits at r 1.15.
  - Labels exist only for hostile and move.
  - Position is unchanged when the input list is reversed (stable, not order-based).
  - With 300 synthetic contacts, the layout completes and returns ≤ 300 entries. Count only, no timing assertion.
  - `forecastText`: the three formats exactly, plus `null` gives `"WAITING FOR MAP"`.
- [ ] **Step 2: Run** `node --test tests-js/`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement** `holotable-ui/model.js`.
- [ ] **Step 4: Run** `node --test tests-js/`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(holotable-ui): pure layout and forecast text`.

### Task 2: Hero/tile window state (pure)

**Files:**
- Create: `holotable-ui/windows.js`
- Test: `tests-js/windows.test.js`

**Interfaces:**
- Produces: `initialWindows() -> {hero: "spellbook", tiles: ["engagement", "battle", "reader"], selected: null, readerNote: null}`.
- Produces: `windowsReducer(state, action) -> state`. Actions:
  - `{type: "activate", window}` swaps hero and that tile.
  - `{type: "select", id}` sets `selected`.
  - `{type: "openReader", noteId}` sets `readerNote` and makes the Reader the hero.
  - `{type: "deselect"}`.
  - `{type: "dataRefreshed"}` returns the state unchanged. It exists so the shell can prove a refresh never moves the hero.
  - Unknown actions return the state unchanged.

- [ ] **Step 1: Write failing tests:**
  - Activating `engagement` makes it the hero and puts `spellbook` in tiles, with tiles keeping 3 entries.
  - `openReader` gives hero `reader` and sets `readerNote`.
  - `dataRefreshed` returns a deep-equal state, so the hero is untouched (Review Focus 1).
  - Selecting, then `dataRefreshed`, keeps `selected`.
  - Activating the current hero is a no-op.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(holotable-ui): hero/tile state reducer`.

### Task 3: Intel and Reader helpers (pure)

**Files:**
- Create: `holotable-ui/intel.js`
- Test: `tests-js/intel.test.js`

**Interfaces:**
- Produces: `noteUrl(base: string, id: string) -> string|null`. Per-segment `encodeURIComponent`. A `?raw` ID returns `null`.
- Produces: `briefLines(intel) -> [{kind: "title"|"layer"|"move"|"unknown"|"link", text, id?}]`. Plain data the shell renders as text.
- Produces: `markdownBlocks(md: string) -> [{type: "h"|"p"|"step"|"bullet"|"code", level?, done?, text, links: [string]}]`. A minimal block parser (headings, checklists, bullets, fenced code, paragraphs) that **returns text only**. Wikilinks are reported in `links` and stay in `text` as their literal characters. Frontmatter is stripped.

- [ ] **Step 1: Write failing tests:**
  - `noteUrl("/api/holotable/intel", "Tasks/a b — c")` gives `"/api/holotable/intel/Tasks/a%20b%20%E2%80%94%20c"`. `noteUrl(..., "?ghost")` gives `null` (Review Focus 2).
  - `markdownBlocks` on `"---\ntitle: x\n---\n# H\n- [ ] ⏳ wait\n<script>alert(1)</script>"` gives a heading, a step and a paragraph whose `text` is the literal `<script>…` string, never markup.
  - `briefLines` orders title, layer, move, then unknowns, then links.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(holotable-ui): intel and reader helpers, text-only by construction`.

### Task 4: three.js scene module

**Files:**
- Create: `holotable-ui/scene.js` (an ES module, loaded by `holotable.html` through the import map)

**Interfaces:**
- Consumes: `engagementLayout`, `battleLayout`, `styleFor` (Task 1).
- Produces: `createScene(canvas: HTMLCanvasElement, {onSelect(id)}) -> {update(points), setLive(bool), dispose()}`. Exposed as `window.HoloScene.createScene` after the module loads, and announced with a `holoscene-ready` event.
  - Orthographic camera, top-down.
  - Wheel and pinch zoom are continuous: `camera.zoom` eases toward a target, clamped 0.5..8.
  - Drag pans. A raycaster click calls `onSelect(id)`.
  - Hostiles pulse with a sine on scale, 1.6 s period.
  - The ring and sensor ring are drawn as line loops.
  - Labels are canvas-text sprites for points with a `label`.
  - `setLive(false)` (tile mode) keeps rendering at a lower frame rate (about 10 fps) so tiles stay live.
  - `dispose()` frees geometry and the renderer.

- [ ] **Step 1: Manual check page:** `holotable-ui/scene-check.html` loads the module with 40 synthetic points (invented IDs).
- [ ] **Step 2: Verify in a browser** at `http://localhost:9110/holotable-ui/scene-check.html`:
  - Points draw and hostiles pulse.
  - The wheel zooms smoothly.
  - A click logs the ID.
  - Resizing keeps the aspect ratio.
  - **Screenshot it for the operator.**
- [ ] **Step 3: Commit** `feat(holotable-ui): three.js scene (orthographic, zoom, pick, pulse)`.

### Task 5: The React shell and page

**Files:**
- Create: `holotable-ui/Holotable.jsx`, `holotable.html`
- Test: `tests/test_holotable_page.py` (pytest, real server pattern from `tests/test_holotable_route.py`)

**Interfaces:**
- Consumes: Tasks 1–4, `usePoll` (existing, 30 s), `/api/holotable`, `/api/holotable/intel/<id>`, `/api/vault/read/<id>.md`, `/api/operator` (for the ttyd port, as `TerminalButton` does), and the existing mode endpoint `HOSTS.marlin/mode?set=<id>`.
- Layout:
  - The hero fills about 78 % of the width. Tiles stack in a right column, live.
  - The forecast line sits pinned at the top of Engagement, and stays readable in a tile.
  - The mode switcher is one tap: available, transit, deep-work.
  - A Health edge strip comes from `/api/health`, and a failing service shows red.
  - A flotsam readout shows "N derelicts · M inbox lines".
- The intel overlay opens on select. Brief first, with "ELABORATE ▸" to open the Reader.
- Spellbook is an iframe to the ttyd port, the same source `TerminalButton` uses.
- **The last good payload is kept when a poll fails** (Review Focus 3).

- [ ] **Step 1: Write a failing pytest:** `GET /holotable.html` returns 200 and contains `three@0.170.0` and `holotable-ui/Holotable.jsx`. `GET /holotable-ui/model.js` returns 200.
- [ ] **Step 2: Run** `python3 -m pytest tests/test_holotable_page.py -v`. Expected: FAIL (404).
- [ ] **Step 3: Implement** `holotable.html` (existing React and Babel tags, the import map, model, windows, intel and scene scripts, then `Holotable.jsx`) and the shell.
- [ ] **Step 4: Run** `python3 -m pytest tests -q && node --test tests-js/`. Expected: all pass.
- [ ] **Step 5: Live check on dev `:9110`** against the real backend. The forecast line, hostiles, moves and the derelict count must match `curl localhost:9110/api/holotable`. Click a hostile: the intel brief appears. Elaborate: the Reader shows the note as text. Activate a tile: the hero swaps. Wait 30 s: the hero does not move. **Screenshot it for the operator.**
- [ ] **Step 6: Commit** `feat(holotable-ui): one-screen shell with hero/tiles, intel, reader, mode, health`. Also add a CHANGELOG entry.

---

## For the morning (operator review)

1. **Reader rendering:** the spec says to reuse LMF feature 009's Markdown renderer, but that renderer is **Python, server-side**. This plan renders in the browser from a text-only block parser (Task 3), so markup in a note can never run. **Call: deviate from the spec**, or add a server endpoint that vendors 009's renderer.
2. **The page is a separate `holotable.html`** on dev, not a toggle inside `index.html`, so the current cockpit stays exactly as it is.
3. **three.js 0.170.0 from unpkg:** a pinned exact version, the same CDN the cockpit already trusts for React. No integrity hash yet, because import maps' integrity support is still uneven.
4. **The first version leaves out:** the scan split view, plot-on-contact and the communications layer. Those belong to plan 3 and later.
5. **Labels only on hostiles, moves and the selected contact,** to keep the screen quiet. Everything else is a dot until selected.
