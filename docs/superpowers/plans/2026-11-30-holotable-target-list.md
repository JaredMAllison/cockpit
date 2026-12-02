# Holotable Target List Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tapping the Engagement forecast line opens a list naming every target in range, grouped not on track / uncertain / on track, with when, why and next move.

**Architecture:** The backend's `forecast()` names the targets it counts (`targets: [{id, status}]`), so the list and the count can never disagree. A pure `targetRows(payload)` in `model.js` turns that into display rows. `Holotable.jsx` makes the forecast line a toggle (hero only) and renders the rows; a row tap dispatches the existing `select`.

**Tech Stack:** Python 3 (pytest), plain JS dual-export modules (`node --test`), React 18 via Babel standalone.

**Spec:** `docs/superpowers/specs/2026-11-30-holotable-target-list-design.md`

## Global Constraints

- No new window or panel (marlin-adr-080). The list is intel on the Engagement window.
- Only an operator action opens or closes the list; a data refresh never does (marlin-adr-005, marlin-adr-080).
- Status values are exactly `off`, `uncertain`, `on`. Order: off → uncertain → on, then `days_out` ascending.
- Vault-derived text renders as React text only (no `dangerouslySetInnerHTML`).
- Baseline: `python3 -m pytest -q` 219 passed; `node --test tests-js/` 104 passed. Both must stay green.

## Review Focus

1. A payload from an older backend with no `forecast.targets` → `targetRows` returns `[]` and the line stays a plain, working toggle showing nothing (Task 2 test).
2. A target id with no matching contact (race between count and contacts) → that row is skipped, no crash (Task 2 test).
3. A `why` measure the wording table doesn't know → rendered as `measure value`, never dropped silently (Task 2 test).
4. Engagement as a tile → tapping the line promotes the tile as before; the list never opens in a tile (Task 3 manual check).
5. Stale or unreachable payload → line keeps its STALE / UNREACHABLE text; the list shows whatever targets the payload carries, or nothing (Task 3 manual check).

---

### Task 1: Backend names the targets

**Files:**
- Modify: `holotable/forecast.py`
- Test: `tests/test_holotable_assemble.py`

**Interfaces:**
- Produces: `forecast(contacts, cfg=None) -> dict` gains key `targets: list[{"id": str, "status": "off"|"uncertain"|"on"}]`, ordered off → uncertain → on, then `trajectory.days_out` ascending. Existing keys unchanged.

- [ ] **Step 1: Write the failing tests** (append to `tests/test_holotable_assemble.py`)

```python
def _t(id, layer, kind, days_out):
    return {"id": id, "layer": layer, "kind": kind, "date": "2026-12-01",
            "trajectory": {"days_out": days_out, "in_ring": days_out <= 7}}


def test_forecast_names_targets_in_status_then_urgency_order():
    f = forecast([_t("on-late", "move", "route", 5), _t("unc", "blip", "task", 3),
                  _t("off-b", "hostile", "route", 0), _t("on-early", "move", "route", 1),
                  _t("off-a", "hostile", "route", -10)])
    assert f["targets"] == [
        {"id": "off-a", "status": "off"}, {"id": "off-b", "status": "off"},
        {"id": "unc", "status": "uncertain"},
        {"id": "on-early", "status": "on"}, {"id": "on-late", "status": "on"}]


def test_forecast_targets_agree_with_counts_and_exclude_non_targets():
    f = forecast([_t("a", "hostile", "route", -1), _t("b", "move", "route", 2),
                  _t("c", "body", "task", 4), _t("dead", "derelict", "task", -20),
                  _t("far", "body", "task", 31)])
    statuses = [t["status"] for t in f["targets"]]
    assert len(f["targets"]) == f["in_range"] == 3
    assert statuses.count("on") == f["on_track"]
    assert statuses.count("uncertain") == f["uncertain"]
    assert {t["id"] for t in f["targets"]} == {"a", "b", "c"}
```

- [ ] **Step 2: Run to verify they fail**

Run: `python3 -m pytest -q tests/test_holotable_assemble.py -k targets`
Expected: 2 failed, `KeyError: 'targets'`.

- [ ] **Step 3: Implement in `holotable/forecast.py`**

Classify each existing target once (`off` if hostile, else `on` if kind `route`, else `uncertain`), derive `on_track`/`uncertain` counts from that same classification, sort by `(status rank, days_out)`, and return `targets`. Update the module docstring to mention the list.

- [ ] **Step 4: Run the full Python suite**

Run: `python3 -m pytest -q`
Expected: 221 passed.

- [ ] **Step 5: Commit**

```bash
git add holotable/forecast.py tests/test_holotable_assemble.py
git commit -m "feat(holotable): forecast names its targets with status"
```

---

### Task 2: `targetRows` in the pure model

**Files:**
- Modify: `holotable-ui/model.js` (add to the `api` export object)
- Test: `tests-js/model.test.js`

**Interfaces:**
- Consumes: `payload.forecast.targets` (Task 1), `payload.contacts[]` with `id, label, move, why[{measure, value}], trajectory.days_out, date`.
- Produces: `targetRows(payload) -> Array<{id, status, mark, label, when, reason, move}>`; `mark` is `'✗'` (off), `'?'` (uncertain), `'✓'` (on). Order is the backend's order, unchanged.

Wording (pinned):
- `when` from `days_out` d: d<0 → `` `${-d}d over` ``; 0 → `today`; 1 → `tomorrow`; 2–6 → short weekday of `contact.date` parsed as UTC (`Thu`); ≥7 → `` `in ${d}d` ``.
- `reason`: the contact's `why` entries, `next_move` excluded, joined with ` · `. `overdue_days` → `Nd over`; `hold_silent_days` → `silent hold Nd`; `waiting_days` → `waiting Nd`; `steps_left` + `days_left` → one phrase `N steps, M days`; `hold_days_left` → `holds need Nd`; `unscanned` → `not broken down`; `scan_open` → `scan open`; any other measure → `` `${measure} ${value}` ``.

- [ ] **Step 1: Write the failing tests** (append to `tests-js/model.test.js`)

```js
const tp = (targets, contacts) => ({ forecast: { targets }, contacts });

test('targetRows: keeps backend order and marks each status', () => {
  const rows = M.targetRows(tp(
    [{ id: 'a', status: 'off' }, { id: 'b', status: 'uncertain' }, { id: 'c', status: 'on' }],
    [c('a', 'hostile', -10), c('b', 'blip', 3, { date: '2026-12-03' }), c('c', 'move', 5, { date: '2026-12-05', move: 'Do it' })]));
  assert.deepEqual(rows.map(r => [r.id, r.mark]), [['a', '✗'], ['b', '?'], ['c', '✓']]);
  assert.equal(rows[2].move, 'Do it');
});

test('targetRows: when wording', () => {
  const when = (d, date) => M.targetRows(tp([{ id: 'x', status: 'on' }], [c('x', 'move', d, { date })]))[0].when;
  assert.equal(when(-10, '2026-11-20'), '10d over');
  assert.equal(when(0, '2026-11-30'), 'today');
  assert.equal(when(1, '2026-12-01'), 'tomorrow');
  assert.equal(when(3, '2026-12-03'), 'Thu');
  assert.equal(when(7, '2026-12-07'), 'in 7d');
});

test('targetRows: reasons in plain words, unknown measures kept, next_move excluded', () => {
  const why = [{ measure: 'overdue_days', value: 10 }, { measure: 'hold_silent_days', value: 18 },
               { measure: 'steps_left', value: 3 }, { measure: 'days_left', value: 0 },
               { measure: 'mystery', value: 'x' }, { measure: 'next_move', value: 'Call' }];
  const r = M.targetRows(tp([{ id: 'a', status: 'off' }], [c('a', 'hostile', -10, { why })]))[0];
  assert.equal(r.reason, '10d over · silent hold 18d · 3 steps, 0 days · mystery x');
  const u = M.targetRows(tp([{ id: 'b', status: 'uncertain' }], [c('b', 'blip', 3, { why: [{ measure: 'unscanned', value: true }] })]))[0];
  assert.equal(u.reason, 'not broken down');
});

test('targetRows: no targets key, missing payload, or unknown id gives no row and no throw', () => {
  assert.deepEqual(M.targetRows(null), []);
  assert.deepEqual(M.targetRows({ forecast: { in_range: 0 }, contacts: [] }), []);
  assert.deepEqual(M.targetRows(tp([{ id: 'ghost', status: 'off' }], [])), []);
});
```

Note: the existing `c()` helper sets no `why`; `targetRows` must treat a missing `why` as `[]` (reason `''`).

- [ ] **Step 2: Run to verify they fail**

Run: `node --test tests-js/model.test.js`
Expected: the 4 new tests fail with `M.targetRows is not a function`.

- [ ] **Step 3: Implement `targetRows(payload)` in `holotable-ui/model.js`** and add it to `api`.

- [ ] **Step 4: Run the JS suite**

Run: `node --test tests-js/`
Expected: `# pass 108`, `# fail 0`.

- [ ] **Step 5: Commit**

```bash
git add holotable-ui/model.js tests-js/model.test.js
git commit -m "feat(holotable): targetRows, the target list in plain words"
```

---

### Task 3: The list on screen

**Files:**
- Modify: `holotable-ui/Holotable.jsx` (`ForecastLine` ~L109, the engagement `frame` ~L571, shell state in `Holotable` ~L411)
- Modify: `CHANGELOG.md`, `README.md` (a line each)

**Interfaces:**
- Consumes: `H.targetRows(payload)` (Task 2), existing `select(id)` in `Holotable`.

- [ ] **Step 1: Shell state.** In `Holotable`, `const [targetsOpen, setTargetsOpen] = React.useState(false);`. Nothing but the line's tap handler calls `setTargetsOpen`; no effect depends on `payload` to change it.

- [ ] **Step 2: `ForecastLine({ payload, error, hero, open, onToggle })`.** When `hero`: `pointerEvents: 'auto'`, `cursor: 'pointer'`, `onClick={onToggle}`, and append ` ▾` (closed) or ` ▴` (open) to the text. When not hero: unchanged (`pointerEvents: 'none'`, so the tile's own click still promotes it).

- [ ] **Step 3: `TargetList({ rows, onSelect })`**, rendered in the engagement frame only when `hero && targetsOpen`. Absolutely positioned under the line at top left (`top` just below the hero line, `left: 14`), `data-map-occluder`, `className="holo-scroll"`, `maxHeight` about 45%, `zIndex: 2`. One row per target: mark coloured by status (`off` → `C.hostile`, `uncertain` → `C.dim`, `on` → `C.move`), label, when, reason (dim), `→ move` when present. Row click → `onSelect(row.id)`. Empty rows → one dim line `No targets in range`.

- [ ] **Step 4: Verify in the dev cockpit.**

Copy the worktree's changed files over the dev tree only after review, or run the worktree directly: `COCKPIT_PORT=9111 COCKPIT_ENV=dev MARLIN_PROJECTS_URL=http://localhost:7833/api/projects MARLIN_TASKS_URL=http://localhost:7832/api/tasks python3 cockpit.py`, open `http://localhost:9111`, make Engagement the hero.
Expected: line reads `TARGETS: 1 OF 4 ON TRACK (1 UNCERTAIN) ▾`; tap opens 4 rows in off → uncertain → on order; tapping a row opens its intel panel; with Engagement as a tile, tapping it promotes it and no list appears; waiting through a 30s poll does not close an open list.

- [ ] **Step 5: Full suites, docs, commit**

Run: `python3 -m pytest -q && node --test tests-js/` — expected 221 passed, 108 pass.
Add a CHANGELOG entry (target list) and amend the README `holotable/` row to mention the forecast's target list.

```bash
git add holotable-ui/Holotable.jsx CHANGELOG.md README.md
git commit -m "feat(holotable): tap the forecast line for the target list"
```
