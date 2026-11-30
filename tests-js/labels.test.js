// Name placement on the maps: names never overlap names or dots (spacing design 2026-11-29).
const test = require('node:test');
const assert = require('node:assert/strict');
const { placeLabels } = require('../holotable-ui/labels.js');

const item = (id, x, y, extra = {}) => ({ id, x, y, w: 60, h: 14, r: 4, priority: 0, always: false, ...extra });
const box = (p, it) => ({ x0: p.x, y0: p.y, x1: p.x + it.w, y1: p.y + it.h });
const hit = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

test('a lone name sits to the right of its dot, clear of it', () => {
  const it = item('a', 100, 100);
  const p = placeLabels([it], [{ x: 100, y: 100, r: 4 }]).get('a');
  assert.ok(p.x > 104);
  assert.ok(p.y < 100 && p.y + it.h > 100);
});

test('two names at one point are both placed, without overlapping', () => {
  const a = item('a', 100, 100), b = item('b', 100, 100);
  const m = placeLabels([a, b], []);
  assert.ok(m.get('a') && m.get('b'));
  assert.equal(hit(box(m.get('a'), a), box(m.get('b'), b)), false);
});

test('the higher priority keeps the right-hand spot', () => {
  const lo = item('lo', 100, 100), hi = item('hi', 100, 100, { priority: 5 });
  const m = placeLabels([lo, hi], []);
  assert.ok(m.get('hi').x > 100);
  assert.ok(m.get('lo').x + lo.w < 100 || m.get('lo').y !== m.get('hi').y);
});

test('a crowded name with no free spot is hidden, unless it must always show', () => {
  const many = [1, 2, 3, 4].map(i => item(`x${i}`, 100, 100, { priority: 10 }));
  const extra = item('extra', 100, 100);
  assert.equal(placeLabels([...many, extra], []).get('extra'), null);
  const kept = item('kept', 100, 100, { always: true });
  assert.ok(placeLabels([...many, kept], []).get('kept'));
});

test('a name never covers another dot when a free spot exists', () => {
  const it = item('a', 100, 100);
  const dots = [{ x: 100, y: 100, r: 4 }, { x: 130, y: 100, r: 4 }];   // a dot where "right" would go
  const p = placeLabels([it], dots).get('a');
  for (const d of dots) assert.equal(hit(box(p, it), { x0: d.x - d.r, y0: d.y - d.r, x1: d.x + d.r, y1: d.y + d.r }), false);
});

test('placement is identical for identical input', () => {
  const items = [item('a', 100, 100), item('b', 105, 102), item('c', 98, 99, { priority: 2 })];
  const a = [...placeLabels(items, []).entries()], b = [...placeLabels(items.slice().reverse(), []).entries()];
  assert.deepEqual(new Map(a), new Map(b));
});

test('a name never leaves the map when a free spot exists', () => {
  const it = item('a', 380, 100);                   // "right" would cross the map's right edge
  const p = placeLabels([it], [], { bounds: { x0: 0, y0: 0, x1: 400, y1: 300 } }).get('a');
  assert.ok(p.x >= 0 && p.y >= 0 && p.x + it.w <= 400 && p.y + it.h <= 300);
});

test('a name never sits under something drawn over the map when a free spot exists', () => {
  const it = item('a', 100, 100);
  const panel = { x0: 102, y0: 0, x1: 300, y1: 300 };   // the index panel where "right" would go
  const p = placeLabels([it], [], { blocked: [panel] }).get('a');
  assert.equal(hit(box(p, it), panel), false);
});

test('nameAt finds a name where it is drawn now, not where it was placed', () => {
  const { nameAt } = require('../holotable-ui/labels.js');
  const names = [{ project: 'garden', wx: 0, wy: 0, off: { dx: 8, dy: 0 }, w: 60, h: 14 }];
  const still = (x, y) => ({ x: 100 + x * 100, y: 100 - y * 100 });
  const panned = (x, y) => ({ x: 300 + x * 100, y: 100 - y * 100 });   // camera moved; boxes not re-placed yet
  assert.equal(nameAt(names, 120, 100, still), 'garden');
  assert.equal(nameAt(names, 120, 100, panned), null);
  assert.equal(nameAt(names, 320, 100, panned), 'garden');
});
