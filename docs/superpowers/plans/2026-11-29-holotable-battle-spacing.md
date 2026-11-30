# Battle Plan Spacing Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** P1 positions never move on a toggle, dots and names never collide, and clicking a project name focuses it and opens its intel.

**Architecture:** Positions and dot separation are pure functions in `filters.js` / `model.js`; label placement is a new pure module `holotable-ui/labels.js`; `scene.js` measures text, runs placement when the view settles, and hit-tests names; `Holotable.jsx` turns a name click into focus + selection through a pure helper.

**Tech Stack:** React 18 UMD + Babel, three.js 0.170, node `--test`, pytest.

**Spec:** `docs/superpowers/specs/2026-11-29-holotable-battle-spacing-design.md`

## Global Constraints

- Tests: `node --test tests-js/` and `python3 -m pytest -q`, green at every commit.
- Vault text is drawn as text only; no `innerHTML`.
- Engagement dots move only in angle (radius encodes days).
- Deterministic: the same data gives the same positions on every load.

## Review Focus

1. Two dots at exactly the same point (same project anchor, same hash): `separate` must still part them, deterministically. Pinned in Task 2.
2. A selected contact whose name has no free spot: it must still show. Pinned in Task 3.
3. A contact-only project (no `Projects/<key>.md`): clicking its name focuses it; intel says "no such note" without breaking. Pinned in Task 4 (helper) and live check.
4. Toggling a project on and off returns every P1 to the identical position. Pinned in Task 1.
5. A name click inside a dot's pick radius: the name wins (names are tested first). Pinned in Task 4 live check.

---

### Task 1: P1-only slots; toggled projects at their fixed spot

**Files:** Modify `holotable-ui/filters.js` (`slotAnchors`, `battleView` markers). Test `tests-js/filters.test.js`.

- [ ] **Step 1: Tests (RED).** Replace the Task-0 regression test's anchor assertion:

```js
test('battleView: toggling a project never moves a P1', () => {
  const rows = rowsOf();
  const before = F.battleView(CONTACTS, rows, F.emptyFocus(), null).anchors;
  const on = F.toggleProject(F.emptyFocus(), rows.find(r => r.key === 'workshop'));
  const after = F.battleView(CONTACTS, rows, on, null);
  assert.deepEqual(after.anchors.garden, before.garden);
  assert.deepEqual(after.anchors.paperwork, before.paperwork);
  const m = after.markers.find(x => x.key === 'workshop');
  const home = require('../holotable-ui/model.js').projectAnchor('workshop');
  assert.deepEqual({ x: m.x, y: m.y }, home);
  assert.equal(m.hollow, true);
});
```

- [ ] **Step 2:** `node --test tests-js/filters.test.js` — Expected: FAIL (garden moved; workshop at a slot).
- [ ] **Step 3: Implement.** `slotAnchors` spaces rows with `r.p1` only. Markers: rows that are P1 or `focus.projects[key] === true`, positioned at `anchors[key]` if present, else `projectAnchor(key)`.
- [ ] **Step 4:** both suites — Expected: PASS. **Commit** `fix(holotable): P1s keep their places; a toggled project sits at its own spot`.

### Task 2: Dots never overlap

**Files:** Modify `holotable-ui/model.js` (add `separate`, apply in `battleLayout`, angle-only in `engagementLayout`; export). Test `tests-js/model.test.js`.

**Produces:** `separate(points: {id,x,y}[], minDist: number, opts?: {angleOnly?: boolean}) -> same array shape, new objects`; `MIN_DOT_GAP = 0.06`.

- [ ] **Step 1: Tests (RED).**

```js
test('separate parts every pair closer than minDist', () => {
  const pts = [{id:'a',x:0,y:0},{id:'b',x:0.01,y:0},{id:'c',x:0,y:0.01}];
  const out = separate(pts, 0.06);
  for (let i = 0; i < out.length; i++) for (let j = i + 1; j < out.length; j++)
    assert.ok(Math.hypot(out[i].x - out[j].x, out[i].y - out[j].y) >= 0.06 - 1e-6);
});
test('separate parts exactly coincident points, the same way every time', () => {
  const pts = [{id:'a',x:0.5,y:0.5},{id:'b',x:0.5,y:0.5}];
  assert.deepEqual(separate(pts, 0.06), separate(pts, 0.06));
  const [a, b] = separate(pts, 0.06);
  assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= 0.06 - 1e-6);
});
test('separate leaves already-spaced points alone', () => {
  const pts = [{id:'a',x:0,y:0},{id:'b',x:1,y:0}];
  assert.deepEqual(separate(pts, 0.06).map(p => [p.x, p.y]), [[0,0],[1,0]]);
});
test('separate with angleOnly keeps every radius', () => {
  const pts = [{id:'a',x:0.5,y:0},{id:'b',x:0.5,y:0.005}];
  for (const p of separate(pts, 0.06, { angleOnly: true }))
    assert.ok(Math.abs(Math.hypot(p.x, p.y) - Math.hypot(pts.find(q => q.id === p.id).x, pts.find(q => q.id === p.id).y)) < 1e-9);
});
```

- [ ] **Step 2:** RED. **Step 3: Implement** relaxation (up to 30 passes, stop early when no pair is too close; coincident pairs pushed along `seededAngle(a.id + '|' + b.id)`; angleOnly converts the push to tangential and re-projects onto the original radius). Apply to `battleLayout` output and (angleOnly) `engagementLayout` output. Note: angle-only may not fully part two dots at a tiny radius; the test uses radius 0.5.
- [ ] **Step 4:** both suites PASS. **Commit** `feat(holotable): dots never overlap`.

### Task 3: Names never overlap names or dots

**Files:** Create `holotable-ui/labels.js`; modify `holotable.html` (load after `filters.js`), `scene.js` (measure text width in `labelSprite`; per label: id, priority, always; run placement when the layout changes or the camera has moved and settled; apply offsets and visibility). Test `tests-js/labels.test.js`, page test parametrize.

**Produces:** `placeLabels(items: {id,x,y,w,h,priority,always}[], dots: {x,y,r}[]) -> Map<id, {dx,dy}|null>` (screen px; null = hidden).

- [ ] **Step 1: Tests (RED).** Two items at one point: both placed, boxes disjoint. A third crowded item with no free candidate and `always:false`: null. Same with `always:true`: placed. Higher priority keeps the right-hand spot. A name never covers a dot box when a free candidate exists. Placement is identical for identical input.
- [ ] **Step 2:** RED. **Step 3: Implement** greedy over priority (desc, then id), candidates right/left/above/below with a 4 px gap, AABB tests. O(n·k·m); fine for hundreds.
- [ ] **Step 4:** suites PASS; live check on `:9112` with [all]: no overlapping names (screenshot). **Commit** `feat(holotable): names never overlap names or dots`.

### Task 4: Project names are clickable

**Files:** Modify `filters.js` (add `projectClick`), `scene.js` (`onProjectClick` option; pick tests placed project-name boxes first), `Holotable.jsx` (wire). Test `tests-js/filters.test.js`.

**Produces:** `projectClick(focus, key) -> { focus, selected: string|null }`.

- [ ] **Step 1: Tests (RED).**

```js
test('projectClick focuses the project and selects its note', () => {
  const r = F.projectClick(F.emptyFocus(), 'workshop');
  assert.equal(r.focus.focus, 'workshop');
  assert.equal(r.selected, 'Projects/workshop');
});
test('projectClick on the focused project ends the focus and clears the selection', () => {
  const r = F.projectClick(F.focusProject(F.emptyFocus(), 'workshop'), 'workshop');
  assert.equal(r.focus.focus, null);
  assert.equal(r.selected, null);
});
```

- [ ] **Step 2:** RED. **Step 3: Implement** and wire: `Holotable` applies `focus` (persisted as today) and dispatches the selection.
- [ ] **Step 4:** suites PASS; live check: click a P1 name → map pans, others dim, intel shows the project; click again → focus ends. **Commit** `feat(holotable): click a project name to focus it`.

### Task 5: Docs and follow-up

- [ ] CHANGELOG entry. Vault task `Tasks/holotable-project-scan.md` (scanning a project into tasks; seeded, not designed). Commit each repo.
