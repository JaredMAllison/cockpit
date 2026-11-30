# Holotable Focus Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A project index with P1 permanence and layer toggles that quiet the Battle plan, layer toggles on Engagement, and back navigation in the Reader and on the maps.

**Architecture:** The backend adds a `projects` list (name, title, priority, status, p1) to `/api/holotable`. A new pure module `holotable-ui/filters.js` turns contacts, project rows and the operator's saved toggles into what each map shows and where the P1 markers go. `windows.js` gains two history stacks. The scene draws P1 markers and can ease to a point. `Holotable.jsx` wires it together.

**Tech Stack:** Python 3.12 `http.server` cockpit, pytest; React 18 UMD + in-browser Babel (no build step, marlin-adr-027); three.js 0.170.0 via import map; Node 18 `node --test tests-js/`.

**Spec:** `docs/superpowers/specs/2026-11-29-holotable-focus-design.md`

Status: draft, awaiting operator review.

## Global Constraints

- No build step; new browser files are plain scripts using the dual export (`module.exports` under node, `window.Holo` in the browser).
- Note titles and project names are untrusted: React text children and canvas `fillText` only, never `innerHTML` or `dangerouslySetInnerHTML`.
- The cockpit repo is PUBLIC: tests and docs use invented project and task names only.
- Only an operator action moves the hero or changes filters; a poll never does.
- Live layers: hostile, move, body, blip. "Active P1": priority 1 and status `active` or `evergreen`.
- Battle plan default layers: unplotted and derelict off. Engagement default: all on.
- Default visible project: P1, or at least one live contact.
- History stacks capped at 50 entries.

## Plan rulings (deviations from the spec, decided here)

- **Live/total counts are computed in the browser, not the backend.** The client must count projects that have contacts but no Marlin row anyway (8 on the live vault), so one counting rule in one place. The backend sends `{name, title, priority, status, p1}`.
- **Focus (double-click) is not persisted.** It is a moment's view; persisted focus would greet the operator tomorrow with 31 projects silently hidden. Toggles and layers persist.
- **Priority strings are normalized** (`"P1"`, `"p1"`, `"1"` → 1) in the cockpit backend. The three vault notes using `P1`/`P2` are also corrected to the schema form on the vault branch (Task 6), because Marlin's project API drops them before the cockpit ever sees them.

## Review Focus

1. A payload with no `projects` key (stale or older backend): the index still lists projects from contacts, no P1 markers, no crash. Test in Task 2.
2. Corrupt or foreign `localStorage` value: discarded, defaults apply. Test in Task 2.
3. A contact selected through an intel link while its project or layer is hidden: still drawn while selected. Test in Task 2.
4. A contact whose `project` is a title or differs in case from the slug ("Garden Plot" vs `garden-plot`): it joins that project's row and cluster, not a duplicate. Test in Task 2.
5. Back after the selected contact has left the map (done since): back still re-selects it; the intel panel shows its error state, nothing crashes. Test in Task 3 (reducer is id-only) plus the live check in Task 5.

---

### Task 1: Backend `projects` list and priority normalization

**Files:**
- Create: `holotable/projects.py`
- Modify: `holotable/assemble.py` (add `"projects"` to the payload), `holotable/contacts.py:35-42` (`_priority` returns the normalized value)
- Test: `tests/test_holotable_projects.py` (new), `tests/test_holotable_assemble.py` (payload key), `tests/test_holotable_contacts.py` (P-prefixed priority)

**Interfaces:**
- Produces: `normalize_priority(raw) -> int | str | None` (1, 2, 3, "R" or None); `project_rows(projects: list[dict]) -> list[dict]` returning `[{"name": slug, "title", "priority", "status", "p1": bool}]` in input order. Payload key `projects` holds that list.

- [ ] **Step 1: Write the failing tests** in `tests/test_holotable_projects.py`:

```python
from holotable.projects import normalize_priority, project_rows

def test_normalize_priority_accepts_schema_and_p_prefixed_forms():
    assert [normalize_priority(v) for v in (1, "1", "P1", "p1", " P2 ", 3, "R", "r", None, "high", 7)] \
        == [1, 1, 1, 1, 2, 3, "R", "R", None, None, None]

def test_project_rows_mark_active_and_evergreen_p1():
    rows = project_rows([
        {"slug": "garden", "title": "Garden", "priority": 1, "status": "active"},
        {"slug": "pond", "title": "Pond", "priority": "P1", "status": "evergreen"},
        {"slug": "shed", "title": "Shed", "priority": 1, "status": "complete"},
        {"slug": "fence", "title": "Fence", "priority": 2, "status": "active"},
    ])
    assert [(r["name"], r["p1"]) for r in rows] == [("garden", True), ("pond", True), ("shed", False), ("fence", False)]
    assert rows[1]["priority"] == 1

def test_project_rows_skip_rows_without_slug():
    assert project_rows([{"title": "Nameless", "priority": 1, "status": "active"}]) == []
```

And in `tests/test_holotable_assemble.py`:

```python
def test_payload_lists_projects():
    p = build([], {}, projects=[{"slug": "garden", "title": "Garden", "priority": 1, "status": "active"}])
    assert p["projects"] == [{"name": "garden", "title": "Garden", "priority": 1, "status": "active", "p1": True}]

```

And in `tests/test_holotable_contacts.py`, `test_p_prefixed_priority_counts_as_p1_for_moves`: a copy of `test_p1_project_route_out_of_ring_is_move` with the project's priority set to `"P1"` instead of `1`. Expected layer: `move`.

- [ ] **Step 2: Run to verify they fail**

Run: `python3 -m pytest tests/test_holotable_projects.py tests/test_holotable_assemble.py tests/test_holotable_contacts.py -q`
Expected: FAIL (module `holotable.projects` missing; `projects` key missing; the P1-string move is not `move`)

- [ ] **Step 3: Implement** `holotable/projects.py`, call `normalize_priority` inside `contacts._priority`, and add `"projects": project_rows(projects)` to the `build_holotable` return.

- [ ] **Step 4: Run the full suite**

Run: `python3 -m pytest -q`
Expected: all pass (162 + 5)

- [ ] **Step 5: Commit** `feat(holotable): projects list in payload, P-prefixed priorities normalized`

---

### Task 2: `filters.js`, what each map shows

**Files:**
- Create: `holotable-ui/filters.js`
- Modify: `holotable-ui/model.js` (export `projectAnchor(name) -> {x, y}`; `projectAnchors` and `battleLayout` use it)
- Test: `tests-js/filters.test.js` (new)

**Interfaces:**
- Consumes: `projectAnchor(name)` from model.js (node: `require('./model.js')`; browser: `root.Holo`).
- Produces (all pure, on `window.Holo`):
  - `LIVE_LAYERS` = `['hostile','move','body','blip']`
  - `emptyFocus() -> {projects: {}, layers: {battle: {}, engagement: {}}, focus: null}`. `projects` and `layers` hold only explicit operator overrides (key → bool).
  - `projectRows(payloadProjects, contacts) -> [{key, label, p1, live, total}]`. Contacts map to a row when `contact.project` matches a row's `name` or `title`, case-insensitive; unmatched project strings get their own row (`p1: false`, label = the string); contacts with no project go to key `''`, label `'(no project)'`, always last. Rows for P1 projects with no contacts are included. Order: live desc, total desc, label asc.
  - `projectVisible(row, focus) -> bool`: focused → only the focused key; else override, else `row.p1 || row.live > 0`.
  - `layerVisible(kind, layer, focus) -> bool`: override, else default (battle: unplotted and derelict off).
  - `battleView(contacts, rows, focus, selected) -> {contacts, markers}`: contacts rewritten so `project` is their row key (so clusters and markers share anchors), kept when their row and layer are visible, plus the selected contact always. `markers`: one per P1 row, `{key, label, x, y, hollow: live === 0, dim: focus.focus !== null && focus.focus !== key}`.
  - `engagementView(contacts, focus, selected) -> contacts` filtered by layer only, selected always kept.
  - `toggleProject(focus, row)`, `toggleLayer(focus, kind, layer)`, `focusProject(focus, key)` (same key again → `focus: null`), `showAll(focus, rows)`, `showNone(focus, rows)`, all returning a new focus object; `[default]` is `emptyFocus()`.
  - `parseSaved(text) -> focus` (malformed, non-object or non-boolean entries dropped; `focus` always null) and `serializeFocus(focus) -> string` (omits `focus`).

- [ ] **Step 1: Write the failing tests** in `tests-js/filters.test.js`, invented data only:
  - `projectRows: sorted live-first, P1 with no contacts listed, no-project row last`: payload projects `garden` (P1, active), `paperwork` (P1, no contacts), `workshop` (P2); contacts: 2 moves in garden, 5 unplotted in workshop, 1 unplotted with no project. Expect keys `['garden','workshop','paperwork','']`, `paperwork.p1 === true`, `garden.live === 2`, `workshop.total === 5`.
  - `projectRows: a contact naming the project by title or other case joins its row` (Review Focus 4): contact project `'Garden'` and `'GARDEN'` → one row `garden` with total 2.
  - `projectRows: payload without projects still lists contact projects` (Review Focus 1): `projectRows(undefined, contacts)` returns rows, all `p1: false`.
  - `battleView default: P1 and live projects shown, unplotted and derelicts off`: workshop (no live) hidden; garden's moves shown; a derelict in garden hidden.
  - `battleView: P1 markers hollow when nothing live, dimmed outside focus`: paperwork marker `hollow: true`; after `focusProject(f,'garden')` the paperwork marker `dim: true`, garden `dim: false`, and only garden contacts remain.
  - `battleView: the selected contact is drawn even when filtered out` (Review Focus 3).
  - `toggleProject hides a default-visible project and shows a hidden one; overrides only`: after toggling garden, `focus.projects` is `{garden: false}` and nothing else.
  - `a P1 marker survives its project being toggled off`: markers still include garden.
  - `parseSaved discards junk` (Review Focus 2): `parseSaved('nope')`, `parseSaved('[]')`, `parseSaved('{"projects":{"a":"yes"}}')` all deep-equal `emptyFocus()` in their `projects`; a valid saved value round-trips through `serializeFocus` and `parseSaved`, with `focus` null.
  - `engagementView keeps everything by default and drops a toggled-off layer`.

- [ ] **Step 2: Run to verify they fail**

Run: `node --test tests-js/`
Expected: FAIL (cannot find module `../holotable-ui/filters.js`)

- [ ] **Step 3: Implement** `filters.js` and `projectAnchor` in model.js. Each function is a single pass over contacts or rows, O(n).

- [ ] **Step 4: Run**

Run: `node --test tests-js/`
Expected: all pass (27 + 10)

- [ ] **Step 5: Commit** `feat(holotable): filters module, project index rows, P1 markers, saved toggles`

---

### Task 3: History stacks in `windows.js`

**Files:**
- Modify: `holotable-ui/windows.js`
- Test: `tests-js/windows.test.js`

**Interfaces:**
- Produces: state gains `readerTrail: []`, `selTrail: []`. Actions: `followLink {noteId}` (push current `readerNote` if set, open `noteId`, promote reader), `readerBack` (pop into `readerNote`; empty → unchanged), `selectBack` (pop into `selected`; empty → unchanged). `select` and `deselect` push the previous `selected` when it is non-null and differs. `openReader` resets `readerTrail` to `[]`. `HISTORY_MAX = 50`, oldest dropped.

- [ ] **Step 1: Write the failing tests:**
  - `followLink then readerBack returns to the previous note`
  - `openReader starts a fresh trail`
  - `select A, select B, ESC, back, back → B then A`
  - `back with an empty trail changes nothing` (returns the same state object)
  - `trails cap at 50, oldest dropped`
  - `selectBack re-selects an id the map no longer has` (Review Focus 5: the reducer holds ids only, so it restores `'Tasks/gone'` without question)
  - existing `dataRefreshed is a no-op` still holds with the new keys

- [ ] **Step 2: Run** `node --test tests-js/`. Expected: the new tests FAIL.

- [ ] **Step 3: Implement** in `windowsReducer`.

- [ ] **Step 4: Run** `node --test tests-js/`. Expected: all pass.

- [ ] **Step 5: Commit** `feat(holotable): back navigation history for the Reader and the maps`

---

### Task 4: Scene draws P1 markers and eases to a point

**Files:**
- Modify: `holotable-ui/scene.js`, `holotable-ui/scene-check.html`

**Interfaces:**
- Consumes: marker shape from Task 2.
- Produces: `update(points, {rings, selected, anchors, markers})`, where `markers` is `[{key, label, x, y, hollow, dim}]`; `focus(x, y, zoom = 2.5)` sets the pan and zoom targets (the existing easing carries it).

- Markers: filled circle (radius 0.06) or ring (0.05–0.065) when `hollow`, colour `#9fd8e6`, opacity 0.9, or 0.2 when `dim`. Label is the project name, always visible even in a tile (`userData.always = true`), drawn above the marker; dimmed labels at 0.3 opacity. Markers are not pickable. Disposed with the rest of `dynamic`.

- [ ] **Step 1:** Add two markers to `scene-check.html`'s invented data, one filled and one hollow-and-dim, and a `?selftest` line in `#log` reporting `markers: 2`.
- [ ] **Step 2: Run the browser check** (headless Chrome over CDP against `http://127.0.0.1:9111/holotable-ui/scene-check.html?selftest`). Expected before implementing: `#log` lacks `markers: 2`.
- [ ] **Step 3: Implement** markers and `focus` in scene.js.
- [ ] **Step 4: Re-run the check and screenshot.** Expected: `markers: 2`; the screenshot shows one filled and one faint hollow ring with labels.
- [ ] **Step 5: Commit** `feat(holotable): scene draws P1 markers, focus() eases to a point`

---

### Task 5: Wire the screen

**Files:**
- Modify: `holotable-ui/Holotable.jsx`, `holotable.html` (load `holotable-ui/filters.js`), `CHANGELOG.md`
- Test: `tests/test_holotable_page.py`

**Interfaces:**
- Consumes: everything above.

- Focus state lives in `Holotable`: initialised from `H.parseSaved(localStorage.getItem('holotable.focus.v1'))`, and saved with `serializeFocus` on change. Both calls wrapped in try, because storage can throw.
- `MapView` takes the already-filtered contacts and markers: battle uses `H.battleView`, engagement uses `H.engagementView`. Both are memoised on `[payload, focus, selected]`. It also takes `focusTarget {x, y, seq}`: a change calls `scene.focus`, and a null calls `scene.resetView`.
- `Legend kind focus onToggle`: each item is a button. Hidden layers show dim with a strikethrough.
- `ProjectIndex rows focus onToggle onFocus onAll onNone onDefault`: shown only when Battle is the hero. It sits top-right in the hero, scrolls, and its height is at most 70%. A row shows `■` (shown), `□` (hidden) or `◇` (P1, nothing live), then the label, `●live` when live > 0, and the total. Click toggles; double-click focuses.
- `◀ BACK`: in the Reader, top-left, shown when `readerTrail.length`, dispatches `readerBack`. On a map hero, beside the forecast line, shown when `selTrail.length`, dispatches `selectBack`. Reader links dispatch `followLink`; ELABORATE stays `openReader`.

- [ ] **Step 1: Write the failing tests** in `tests/test_holotable_page.py`: `holotable.html` loads `holotable-ui/filters.js` before `Holotable.jsx`; `/holotable-ui/filters.js` is served as JavaScript; the existing no-`innerHTML` test is extended to `filters.js`.
- [ ] **Step 2: Run** `python3 -m pytest tests/test_holotable_page.py -q`. Expected: FAIL on the script tag.
- [ ] **Step 3: Implement** the wiring and add a CHANGELOG line under "Unreleased: holotable screen v1".
- [ ] **Step 4: Run both suites.** `python3 -m pytest -q` and `node --test tests-js/` must both pass.
- [ ] **Step 5: Live check** (CDP, 127.0.0.1:9111, live vault, read-only). Expected:
  - Battle as hero shows the index.
  - Visible dots are far below 215.
  - Every active P1 has a marker.
  - Toggling a row changes the dot count; a reload keeps the toggle; [default] restores it.
  - Double-clicking a row focuses it, and the other P1 markers dim.
  - Select A, then B, then BACK re-selects A.
  - In the Reader, following a link and pressing BACK returns to the previous note.
  - The hero holds through a 30 s poll.
  - Screenshots go to `~/Documents/vault/images/`.
- [ ] **Step 6: Commit** `feat(holotable): project index, layer toggles, back buttons`

---

### Task 6: Vault priority fix (vault branch, not cockpit)

**Files:**
- Modify: the three project notes in the operator's vault whose frontmatter says `priority: P1`/`P2` (find them with `grep -lE "^priority: *P[0-9]" Projects/*.md`). Set them to `1`/`2`, the schema form (`System/Vault/schemas.md:76`).

- [ ] **Step 1:** Check each of the three slugs against `curl -s localhost:7833/api/projects`. Expected: absent (Marlin drops them today).
- [ ] **Step 2:** Edit the three frontmatter lines.
- [ ] **Step 3:** Re-run the check. Expected: all three present.
- [ ] **Step 4:** Commit on the vault branch: `fix: three project priorities to schema form (Marlin's API dropped them)`.
