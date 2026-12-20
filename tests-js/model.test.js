// Pure layout and forecast-text logic for the holotable screen. Invented data only.
const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('../holotable-ui/model.js');

const c = (id, layer, days_out, extra = {}) => ({
  id, layer, kind: 'task', label: id, move: null, project: null,
  trajectory: days_out === null ? null : { days_out, in_ring: days_out <= 7 },
  ...extra,
});
const byId = (pts) => Object.fromEntries(pts.map(p => [p.id, p]));

test('seededAngle is deterministic and spreads ids', () => {
  assert.equal(M.seededAngle('Tasks/a'), M.seededAngle('Tasks/a'));
  assert.notEqual(M.seededAngle('Tasks/a'), M.seededAngle('Tasks/b'));
  const a = M.seededAngle('Tasks/a');
  assert.ok(a >= 0 && a < 2 * Math.PI);
});

test('engagement: overdue sits inside a later contact; far contacts are off the map', () => {
  const pts = byId(M.engagementLayout([
    c('Tasks/late', 'hostile', -2), c('Tasks/soon', 'move', 5), c('Tasks/far', 'body', 40),
  ], 7));
  assert.ok(pts['Tasks/late'].r < pts['Tasks/soon'].r);
  assert.equal(pts['Tasks/far'], undefined);
});

test('engagement: derelicts sit in the outer flotsam band', () => {
  const pts = byId(M.engagementLayout([c('Tasks/old', 'derelict', -30)], 7));
  assert.equal(pts['Tasks/old'].r, 1.15);
});

test('engagement: an undated hostile is still on the map, innermost', () => {
  const pts = byId(M.engagementLayout([c('Tasks/hold', 'hostile', null)], 7));
  assert.equal(pts['Tasks/hold'].r, 0.15);
});

test('engagement: an undated move sits in a no-date band, outside the dated map, inside the derelicts', () => {
  const pts = byId(M.engagementLayout([
    c('Tasks/next-step', 'move', null), c('Tasks/old', 'derelict', -30), c('Tasks/idle', 'body', null),
  ], 7));
  const r = pts['Tasks/next-step'].r;
  assert.ok(r > 1.0 && r < pts['Tasks/old'].r, `no-date band r=${r}`);
  assert.equal(pts['Tasks/next-step'].label, null);   // unlabelled like derelicts; the selected one is labelled by the scene
  assert.equal(pts['Tasks/idle'], undefined);   // other undated contacts stay off this view
});

test('labels only for hostile and move', () => {
  const pts = byId(M.engagementLayout([
    c('Tasks/h', 'hostile', 1), c('Tasks/m', 'move', 2), c('Tasks/b', 'blip', 3), c('Tasks/y', 'body', 4),
  ], 7));
  assert.equal(pts['Tasks/h'].label, 'Tasks/h');
  assert.equal(pts['Tasks/m'].label, 'Tasks/m');
  assert.equal(pts['Tasks/b'].label, null);
  assert.equal(pts['Tasks/y'].label, null);
});

test('positions do not depend on list order', () => {
  const list = [c('Tasks/a', 'move', 1), c('Tasks/b', 'body', 3), c('Tasks/c', 'blip', 6)];
  assert.deepEqual(byId(M.engagementLayout(list, 7)), byId(M.engagementLayout([...list].reverse(), 7)));
  assert.deepEqual(byId(M.battleLayout(list)), byId(M.battleLayout([...list].reverse())));
});

test('300 contacts lay out, no more points than contacts', () => {
  const many = Array.from({ length: 300 }, (_, i) => c(`Tasks/n${i}`, i % 3 ? 'body' : 'hostile', (i % 30) - 10));
  assert.ok(M.engagementLayout(many, 7).length <= 300);
  assert.equal(M.battleLayout(many).length, 300);
});

test('battle: contacts of one project share an orbit angle region; unprojected drift outside', () => {
  const pts = byId(M.battleLayout([
    c('Tasks/p1', 'move', 2, { project: 'Alpha' }), c('Tasks/p2', 'body', 9, { project: 'Alpha' }),
    c('Tasks/loose', 'body', 3),
  ]));
  const d = (p) => Math.hypot(p.x - pts['Tasks/p2'].x, p.y - pts['Tasks/p2'].y);
  assert.ok(d(pts['Tasks/p1']) < 0.5);
  assert.ok(pts['Tasks/loose'].r > 1.0);
});

test('styleFor follows the spec palette', () => {
  assert.deepEqual([M.styleFor('hostile').color, M.styleFor('hostile').pulse], ['#ff5c5c', true]);
  assert.equal(M.styleFor('move').color, '#3fe0c5');
  assert.equal(M.styleFor('body').color, '#f2c14e');
  assert.equal(M.styleFor('blip').color, '#5a7a8a');
  assert.equal(M.styleFor('unplotted').color, '#5a7a8a');
  assert.equal(M.styleFor('derelict').color, '#6b7c88');
  assert.equal(M.styleFor('move').pulse, false);
});

test('forecastText formats', () => {
  const fc = (in_range, on_track, uncertain = 0) => ({ forecast: { in_range, on_track, uncertain }, stale: false, stale_reason: '' });
  assert.equal(M.forecastText(fc(3, 2)), 'TARGETS: 2 OF 3 ON TRACK');
  assert.equal(M.forecastText(fc(3, 0, 1)), 'TARGETS: 0 OF 3 ON TRACK (1 UNCERTAIN)');
  assert.equal(M.forecastText(fc(0, 0)), 'NO CONTACTS IN RANGE');
  assert.equal(M.forecastText({ ...fc(3, 2), stale: true, stale_reason: 'projects unreachable' }),
    'STALE: projects unreachable · TARGETS: 2 OF 3 ON TRACK');
  assert.equal(M.forecastText(null), 'WAITING FOR MAP');
});

test('seededAngle spreads ids that differ only at the end (real ids share "Tasks/")', () => {
  const octants = new Set();
  for (let i = 0; i < 40; i++) octants.add(Math.floor(M.seededAngle(`Tasks/sample-${i}`) / (Math.PI / 4)));
  assert.ok(octants.size >= 7, `only ${octants.size} of 8 octants used`);
});

test('forecastText: unreachable on first load says so, never "waiting"', () => {
  assert.equal(M.forecastText(null, new Error('holotable 502')), 'MAP UNREACHABLE: holotable 502');
});

test('shownMode: a clicked mode shows only until the next poll answers', () => {
  const override = { mode: 'deep-work', seq: 3 };
  assert.equal(M.shownMode('transit', 3, override), 'deep-work');   // same poll as the click
  assert.equal(M.shownMode('transit', 4, override), 'transit');     // a newer poll wins (failed POST, or changed elsewhere)
  assert.equal(M.shownMode('relaxing', 4, null), 'relaxing');
  assert.equal(M.shownMode(undefined, 0, null), null);
});

test('battleLayout uses given anchors, and an unlabelled contact has no label', () => {
  const pts = M.battleLayout([{ id: 'Tasks/a', layer: 'move', project: 'garden', label: 'A', unlabelled: true },
                              { id: 'Tasks/b', layer: 'hostile', project: 'garden', label: 'B' }],
                             { garden: { x: 0.6, y: 0 } });
  for (const p of pts) assert.ok(Math.hypot(p.x - 0.6, p.y) < 0.2);
  assert.equal(pts.find(p => p.id === 'Tasks/a').label, null);
  assert.equal(pts.find(p => p.id === 'Tasks/b').label, 'B');
  assert.deepEqual(M.projectAnchors([{ project: 'garden' }], { garden: { x: 0.6, y: 0 } }), [{ name: 'garden', x: 0.6, y: 0 }]);
});

test('orbits: slotted projects on 0.9, hashed (live-only) projects on an inner 0.5 ring', () => {
  assert.equal(M.ORBIT, 0.9);
  assert.equal(M.HASH_ORBIT, 0.5);
  const a = M.projectAnchor('garden');
  assert.ok(Math.abs(Math.hypot(a.x, a.y) - 0.5) < 1e-9);
});

// Dots never overlap (spacing design 2026-11-29).
const gaps = (pts) => {
  let min = Infinity;
  for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++)
    min = Math.min(min, Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y));
  return min;
};

test('separate parts every pair closer than minDist', () => {
  const pts = [{ id: 'a', x: 0, y: 0 }, { id: 'b', x: 0.01, y: 0 }, { id: 'c', x: 0, y: 0.01 }];
  assert.ok(gaps(M.separate(pts, 0.06)) >= 0.06 - 1e-6);
});

test('separate parts exactly coincident points, the same way every time', () => {
  const pts = [{ id: 'a', x: 0.5, y: 0.5 }, { id: 'b', x: 0.5, y: 0.5 }];
  assert.deepEqual(M.separate(pts, 0.06), M.separate(pts, 0.06));
  assert.ok(gaps(M.separate(pts, 0.06)) >= 0.06 - 1e-6);
});

test('separate leaves already-spaced points alone and does not mutate its input', () => {
  const pts = [{ id: 'a', x: 0, y: 0 }, { id: 'b', x: 1, y: 0 }];
  assert.deepEqual(M.separate(pts, 0.06).map(p => [p.x, p.y]), [[0, 0], [1, 0]]);
  const close = [{ id: 'a', x: 0, y: 0 }, { id: 'b', x: 0.01, y: 0 }];
  M.separate(close, 0.06);
  assert.deepEqual(close[1], { id: 'b', x: 0.01, y: 0 });
});

test('separate with angleOnly keeps every radius (distance is days on Engagement)', () => {
  const pts = [{ id: 'a', x: 0.5, y: 0 }, { id: 'b', x: 0.5, y: 0.005 }];
  const out = M.separate(pts, 0.06, { angleOnly: true });
  for (const p of out) {
    const q = pts.find(x => x.id === p.id);
    assert.ok(Math.abs(Math.hypot(p.x, p.y) - Math.hypot(q.x, q.y)) < 1e-9);
  }
  assert.ok(gaps(out) >= 0.06 - 1e-6);
});

test('battleLayout leaves no two dots closer than MIN_DOT_GAP', () => {
  const cs = Array.from({ length: 40 }, (_, i) => ({ id: `Tasks/t${i}`, layer: 'move', project: 'p', label: 't' }));
  assert.ok(gaps(M.battleLayout(cs, {})) >= M.MIN_DOT_GAP - 1e-6);
});

test('separate with a radius band keeps every point inside it', () => {
  const pts = Array.from({ length: 30 }, (_, i) => ({ id: `p${i}`, x: 0.5, y: 0.001 * i }));
  const out = M.separate(pts, 0.12, { band: [0.3, 0.7] });
  for (const p of out) { const r = Math.hypot(p.x, p.y); assert.ok(r >= 0.3 - 1e-9 && r <= 0.7 + 1e-9); }
  assert.ok(gaps(out) >= 0.12 - 1e-6);
});

test('separate angleOnly parts two dots on one line out from the centre', () => {
  // Same angle, different radius: a straight-out push has no sideways part.
  const out = M.separate([{ id: 'a', x: 0.5, y: 0 }, { id: 'b', x: 0.53, y: 0 }], 0.06, { angleOnly: true });
  assert.ok(gaps(out) >= 0.06 - 1e-6);
  assert.deepEqual(out, M.separate([{ id: 'a', x: 0.5, y: 0 }, { id: 'b', x: 0.53, y: 0 }], 0.06, { angleOnly: true }));
});

test('separate stops early when a full ring cannot be spread further', () => {
  // 30 dots on a ring that holds about 15: no layout fits, so it must give up
  // once a pass stops helping instead of spending its whole budget.
  const pts = Array.from({ length: 30 }, (_, i) => ({ id: `h${i}`, x: 0.15 * Math.cos(i * 0.01), y: 0.15 * Math.sin(i * 0.01) }));
  const out = M.separate(pts, 0.06, { angleOnly: true, stats: true });
  assert.ok(out.passes < M.SEPARATE_PASSES, `ran ${out.passes} passes`);
});

test('a lit contact (a search hit) is labelled whatever its layer', () => {
  const p = M.battleLayout([{ id: 'Tasks/u', layer: 'unplotted', project: 'p', label: 'Undated', lit: true }], {});
  assert.equal(p[0].label, 'Undated');
  assert.equal(p[0].lit, true);
});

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
  // overdue_days is left out: the when column already says "10d over".
  assert.equal(r.reason, 'silent hold 18d · 3 steps, 0 days · mystery x');
  const u = M.targetRows(tp([{ id: 'b', status: 'uncertain' }], [c('b', 'blip', 3, { why: [{ measure: 'unscanned', value: true }] })]))[0];
  assert.equal(u.reason, 'not broken down');
});

test('targetRows: dated-step reasons in plain words', () => {
  const why = [{ measure: 'dated_step_overdue_days', value: 2 }, { measure: 'invalid_by', value: '12/02' },
               { measure: 'dated_steps', value: 2 }, { measure: 'next_dated', value: '2026-12-11' }];
  const r = M.targetRows(tp([{ id: 'a', status: 'off' }], [c('a', 'hostile', 3, { why })]))[0];
  assert.equal(r.reason, 'dated step 2d over · bad by date · 2 dated, next 2026-12-11');
});

test('targetRows: no targets key, missing payload, or unknown id gives no row and no throw', () => {
  assert.deepEqual(M.targetRows(null), []);
  assert.deepEqual(M.targetRows({ forecast: { in_range: 0 }, contacts: [] }), []);
  assert.deepEqual(M.targetRows(tp([{ id: 'ghost', status: 'off' }], [])), []);
});

test('targetRows: missing or bad since dates read as plain words', () => {
  const reason = (why) => M.targetRows(tp([{ id: 'a', status: 'off' }], [c('a', 'hostile', -1, { why })]))[0].reason;
  assert.equal(reason([{ measure: 'no_since', value: 'waiting' }]), 'waiting, no since date');
  assert.equal(reason([{ measure: 'no_since', value: 'Wait for the reply' }]), 'hold, no since date');
  assert.equal(reason([{ measure: 'invalid_since', value: '2026-13-40' }]), 'bad since date');
  assert.equal(reason([{ measure: 'invalid_waiting_since', value: 'soon' }]), 'bad since date');
});

test('due: amber, labelled, live, and its reasons read plainly', () => {
  const M = require('../holotable-ui/model.js');
  const F = require('../holotable-ui/filters.js');
  assert.equal(M.styleFor('due').color, '#ff9f43');
  assert.ok(F.LIVE_LAYERS.includes('due'));
  const rows = M.targetRows({ forecast: { targets: [{ id: 'a', status: 'on' }] }, contacts: [
    { id: 'a', label: 'A', date: '2026-12-05', trajectory: { days_out: 4 },
      why: [{ measure: 'dated_step_due_today', value: 1 }] }] });
  assert.equal(rows[0].reason, 'step due today');
});

test('locked: its own colour, labelled, live, counted on the forecast line, reasons read plainly', () => {
  const M = require('../holotable-ui/model.js');
  const F = require('../holotable-ui/filters.js');
  assert.equal(M.styleFor('locked').color, '#a99cf0');
  assert.equal(M.styleFor('locked').pulse, false);
  assert.ok(F.LIVE_LAYERS.includes('locked'));
  assert.equal(M.forecastText({ forecast: { in_range: 5, on_track: 2, uncertain: 0, locked: 2 } }),
    'TARGETS: 2 OF 5 ON TRACK · 2 LOCKED');
  const rows = M.targetRows({ forecast: { targets: [{ id: 'a', status: 'locked' }, { id: 'b', status: 'off' }] }, contacts: [
    { id: 'a', label: 'A', date: '2026-12-21', trajectory: { days_out: 1 },
      why: [{ measure: 'locked_until', value: '2026-12-21 09:00' }] },
    { id: 'b', label: 'B', date: '2026-12-20', trajectory: { days_out: 0 },
      why: [{ measure: 'opens_after_due', value: '2026-12-21 09:00' }] }] });
  assert.equal(rows[0].mark, '🔒');
  assert.equal(rows[0].reason, 'opens 2026-12-21 09:00');
  assert.equal(rows[1].reason, "opens 2026-12-21 09:00, after it's due: re-date");
});
