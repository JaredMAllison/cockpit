# Holotable Scan Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A `/marlin-scan` skill that writes a task's route as it is agreed, a scan mark that keeps an unfinished scan honest on the map, and a holotable Scan button that opens Spellbook and a live-refreshing Reader side by side.

**Architecture:** The backend's route reader learns the `Scan open:` line and the classifier treats a marked task as unscanned. The screen gains pure, node-tested pieces (`scanCommand` in `intel.js`; `startScan`, `endScan` and `arrangement` in `windows.js`) and the JSX wires them. The skill is a vault Markdown file; the task file is the only contract between it and the screen.

**Tech Stack:** Python 3 stdlib + pytest (backend); React 18 UMD, in-browser Babel, no build step; `node --test tests-js/`; Claude Code skill (Markdown) in the vault.

**Spec:** `docs/superpowers/specs/2026-11-29-holotable-scan-design.md`

## Global Constraints

- The holotable never writes the task file. Only the skill does.
- Scan mark: a body line at column 0, `Scan open: YYYY-MM-DD`, outside fenced code blocks.
- A marked task counts as unscanned for the forecast (uncertain, never on track); its intel carries why `scan_open` with the date, source `scan mark in body`. Its steps still appear in `route`.
- Scan button only when the contact id matches `^Tasks/[A-Za-z0-9_-]+$`; copied text is exactly `/marlin-scan <id>.md`.
- Scan view: Spellbook left half of the hero space, Reader right half, the two maps in the tile column. The Reader re-reads every 2000 ms while scan view is open.
- Only an operator action enters or leaves scan view (marlin-adr-005, marlin-adr-080). Spellbook is never remounted.
- Note text renders as text only, never markup.
- Public repo: invented names only in tests and docs (garden, workshop, paperwork).

## Review Focus

1. A `Scan open:` line inside a fenced code block, indented, or mid-paragraph is not a mark (a note that documents the format must not mark itself). Task 1 tests it.
2. A mark with a bad date (`Scan open: soon`) still marks the task; it must not silently fall back to "scanned". Task 1 tests it.
3. Starting a scan on task B while task A's scan view is open keeps the arrangement from before A, so ending restores the operator's original layout. Task 2 tests it.
4. Ids like `Tasks/../x`, `Tasks/a b`, `Tasks/x;rm`, `Projects/x`, `""`, `null` get no Scan button. Task 2 tests it.
5. The 2 s re-read must not flash "reading…" or reset scroll on every tick. Task 3 live check measures it.

---

### Task 1: Backend reads the scan mark

**Files:**
- Modify: `holotable/routes.py` (add `parse_scan_open`)
- Modify: `holotable/contacts.py` (`classify` gains `scan_open=None`)
- Modify: `holotable/assemble.py:36` (pass it)
- Test: `tests/test_holotable_routes.py`, `tests/test_holotable_contacts.py`

**Interfaces:**
- Produces: `parse_scan_open(body: str) -> str | None` returning the raw text after `Scan open:` (stripped), or `None` when there is no mark. `classify(task, steps, unknowns, projects, today, cfg, scan_open=None)`.

- [ ] **Step 1: Write the failing tests**

In `test_holotable_routes.py`:
```python
def test_scan_open_mark_is_read():
    assert parse_scan_open("Scan open: 2026-11-29\n- [ ] a") == "2026-11-29"

def test_scan_open_bad_date_still_marks():
    assert parse_scan_open("Scan open: soon") == "soon"

def test_scan_open_ignored_in_fence_indent_or_midline():
    assert parse_scan_open("```\nScan open: 2026-11-29\n```") is None
    assert parse_scan_open("  Scan open: 2026-11-29") is None
    assert parse_scan_open("Notes. Scan open: 2026-11-29") is None
    assert parse_scan_open("") is None
```
In `test_holotable_contacts.py` (use the file's existing helpers and `DEFAULTS`; a task with `goal_date` inside the ring):
```python
def test_scan_open_task_counts_as_unscanned_but_keeps_its_steps():
    # route has an undone move, so without the mark it would be a 'route' move
    c = classify(task_in_ring, parse_route("- [ ] call"), [], PROJECTS, TODAY, dict(DEFAULTS), scan_open="2026-11-29")
    assert c["kind"] == "task"
    assert c["layer"] == "blip"
    assert c["route"][0]["text"] == "call"
    assert {"measure": "scan_open", "value": "2026-11-29", "source": "scan mark in body"} in c["why"]
```
And in `test_holotable_assemble.py`, one test that a body containing `Scan open: 2026-11-29` yields a contact with `kind == "task"` and a `scan_open` why.

- [ ] **Step 2: Run to verify they fail**

Run: `python3 -m pytest -q tests/test_holotable_routes.py tests/test_holotable_contacts.py tests/test_holotable_assemble.py`
Expected: FAIL (ImportError on `parse_scan_open`, TypeError on `scan_open`)

- [ ] **Step 3: Implement**

`parse_scan_open`: iterate `_unfenced_lines`, match `^Scan open:(.*)$` (case-insensitive), return group stripped, first match wins. In `classify`: `scanned = bool(steps) and scan_open is None`; when `scan_open is not None`, append the why above. The `unscanned` why stays only for the no-checklist case. In `assemble.py`, pass `scan_open=parse_scan_open(text)`.

- [ ] **Step 4: Run the full suite**

Run: `python3 -m pytest -q`
Expected: all pass

- [ ] **Step 5: Commit** `feat(holotable): scan mark makes a route read as unscanned`

---

### Task 2: Pure screen logic for scanning

**Files:**
- Modify: `holotable-ui/intel.js` (add `scanCommand`)
- Modify: `holotable-ui/windows.js` (`scan` state, `startScan`, `endScan`, `arrangement`)
- Test: `tests-js/intel.test.js`, `tests-js/windows.test.js`

**Interfaces:**
- Produces: `scanCommand(id) -> string | null`. State gains `scan: null | { noteId, before: { hero, tiles } }`. Actions `{type:'startScan', noteId}`, `{type:'endScan'}`. `arrangement(state) -> { heroes: string[], tiles: string[] }`.

- [ ] **Step 1: Write the failing tests**

```js
test('scanCommand builds the paste line for a plain task id only', () => {
  assert.equal(scanCommand('Tasks/call-the-dentist'), '/marlin-scan Tasks/call-the-dentist.md');
  for (const bad of ['Tasks/../x', 'Tasks/a b', 'Tasks/x;rm', 'Projects/x', 'Tasks/', '', null, undefined, 42])
    assert.equal(scanCommand(bad), null);
});
```
In `windows.test.js`:
```js
test('startScan splits the hero space: spellbook and reader, maps in tiles', () => {
  const s = r(initialWindows(), { type: 'startScan', noteId: 'Tasks/a' });
  assert.deepEqual(arrangement(s), { heroes: ['spellbook', 'reader'], tiles: ['engagement', 'battle'] });
  assert.equal(s.readerNote, 'Tasks/a');
});
test('endScan restores the arrangement from before the scan; the reader keeps the note', () => {
  let s = r(initialWindows(), { type: 'activate', window: 'battle' });
  const before = arrangement(s);
  s = r(r(s, { type: 'startScan', noteId: 'Tasks/a' }), { type: 'endScan' });
  assert.deepEqual(arrangement(s), before);
  assert.equal(s.readerNote, 'Tasks/a');
  assert.equal(s.scan, null);
});
test('a second startScan switches the note but keeps the original arrangement', () => {
  let s = r(initialWindows(), { type: 'activate', window: 'engagement' });
  const before = arrangement(s);
  s = r(r(r(s, { type: 'startScan', noteId: 'Tasks/a' }), { type: 'startScan', noteId: 'Tasks/b' }), { type: 'endScan' });
  assert.deepEqual(arrangement(s), before);
  assert.equal(s.readerNote, 'Tasks/b');
});
test('a data refresh never ends scan view; endScan when not scanning changes nothing', () => {
  const s = r(initialWindows(), { type: 'startScan', noteId: 'Tasks/a' });
  assert.equal(r(s, { type: 'dataRefreshed' }), s);
  const q = initialWindows();
  assert.equal(r(q, { type: 'endScan' }), q);
});
test('activating a map tile during a scan ends scan view, then promotes it', () => {
  let s = r(initialWindows(), { type: 'startScan', noteId: 'Tasks/a' });
  s = r(s, { type: 'activate', window: 'battle' });
  assert.equal(s.scan, null);
  assert.equal(arrangement(s).heroes[0], 'battle');
});
test('arrangement outside a scan is the hero and three tiles', () => {
  assert.deepEqual(arrangement(initialWindows()), { heroes: ['spellbook'], tiles: ['engagement', 'battle', 'reader'] });
});
```
Update the initial-state test for `scan: null`.

- [ ] **Step 2: Run to verify they fail**

Run: `node --test tests-js/`
Expected: FAIL (`scanCommand`/`arrangement` not functions)

- [ ] **Step 3: Implement**

`startScan`: `before` is taken only when `state.scan` is null; set `readerNote` to the note, `readerTrail: []`. `endScan`: restore `hero`/`tiles` from `before`. `activate` while scanning: `endScan` first, then `promote`. `arrangement`: when scanning, `heroes: ['spellbook','reader']` and `tiles` = `['engagement','battle']`; otherwise `[hero]` and `tiles`.

- [ ] **Step 4: Run** `node --test tests-js/` — Expected: all pass

- [ ] **Step 5: Commit** `feat(holotable): scan view state and the scan command`

---

### Task 3: Wire the screen

**Files:**
- Modify: `holotable-ui/Holotable.jsx` (IntelPanel Scan button, `slot` from `arrangement`, scan header, ReaderView `refreshMs`)
- Modify: `CHANGELOG.md`
- Test: `tests/test_holotable_page.py` (static: page still uses no `innerHTML`/`dangerouslySetInnerHTML`), live CDP check

**Interfaces:**
- Consumes: `H.scanCommand`, `H.arrangement`, actions `startScan`/`endScan` (Task 2); contacts' `kind`/`why` (Task 1).

- [ ] **Step 1: IntelPanel.** When `H.scanCommand(id)` is non-null, show `SCAN ▸` beside ELABORATE. On click: `navigator.clipboard?.writeText(cmd)` (errors ignored), then `dispatch({type:'startScan', noteId:id})`.
- [ ] **Step 2: Layout.** `slot(name)` reads `H.arrangement(win)`: two heroes split the 78% hero width in half (`0–39%`, `39%–78%`, 6 px gap); tiles stack in the right column at `100% / tiles.length` each. A hero frame never shows the tile overlay button.
- [ ] **Step 3: Scan header.** While `win.scan`, a line across the top of the hero space: `SCANNING <contact label or id> · paste into Claude in Spellbook: <cmd>` with the command in a `user-select: all` span (the clipboard fallback), and `✕ end scan view` dispatching `endScan`.
- [ ] **Step 4: Reader re-read.** `ReaderView` takes `refreshMs`; when set, an interval refetches the text and replaces it without resetting state to `reading…` (scroll stays because the container persists). Pass `2000` while `win.scan`.
- [ ] **Step 5: Verify.** Run `python3 -m pytest -q` and `node --test tests-js/` (all pass). Live check on :9111 (restart the dev server first): select a task, press SCAN; assert Spellbook and Reader frames are both in the hero space with widths within 2% of each other, the header shows `/marlin-scan Tasks/<slug>.md`, `✕ end scan view` restores the prior hero; with a scratch edit simulated by stubbing `/api/vault/read` responses in the page (no vault write), the Reader text changes within 3 s and its scroll position and the absence of `reading…` hold across 3 ticks.
- [ ] **Step 6: Commit** with the CHANGELOG line: `- Scan: a SCAN button on a task's intel copies /marlin-scan and opens Spellbook and the Reader side by side; the Reader re-reads every 2 s while the scan is open. A task carrying a "Scan open:" line counts as unscanned.`

---

### Task 4: The skill and the format docs (vault)

**Files (vault repo, branch `vault/2026-11-28-session`):**
- Create: `System/Skills/marlin-scan/SKILL.md`
- Modify: `System/Vault/schemas.md` ("Routes": scan mark, `(by YYYY-MM-DD)` anchors, `## Intel`)
- Modify: `CLAUDE.md` (skills table row)

- [ ] **Step 1: Write `SKILL.md`** with frontmatter `name: marlin-scan` and a description carrying triggers (`/marlin-scan`, "scan this task", "break this down"). Body, in the spec's order: Open (read task and linked notes, `date`, write `Scan open: <today>` as the body's first line, one-or-two-line summary); Dialogue (one question per turn, propose a concrete step, write on yes with Edit, formats for move/hold/anchor/unknown/intel exactly as the spec); Existing routes (extend, never delete checked steps or reword); Close (play back the route, remove the mark); Limits (only that file's body, never frontmatter, never another note, no guessed steps). Include one worked example route.
- [ ] **Step 2: Verify the example parses.** Run from the cockpit worktree:
  `python3 -c "import re,sys;from holotable.routes import parse_route,parse_unknowns,parse_scan_open;t=open('$HOME/Documents/Obsidian/Marlin/System/Skills/marlin-scan/SKILL.md').read();ex=re.search(r'\`\`\`markdown\n(.*?)\`\`\`',t,re.S).group(1);print(parse_route(ex),parse_unknowns(ex),parse_scan_open(ex))"`
  Expected: steps with at least one hold carrying `since` and `chase_days`, one step text ending `(by ...)`, at least one unknown, and `None` for the mark (the closed example carries none).
- [ ] **Step 3: Docs.** Add the three conventions to `schemas.md` Routes, and the skills-table row to `CLAUDE.md`.
- [ ] **Step 4: Commit** (vault) `skill: marlin-scan, route conventions for the scan`.
