// What each holotable map shows: project rows, P1 markers, saved toggles. Invented data only.
const test = require('node:test');
const assert = require('node:assert/strict');
const F = require('../holotable-ui/filters.js');

const c = (id, layer, project = null) => ({ id, layer, project, label: id, trajectory: null });
const PROJECTS = [
  { name: 'garden', title: 'Garden', priority: 1, status: 'active', p1: true },
  { name: 'paperwork', title: 'Paperwork', priority: 1, status: 'active', p1: true },
  { name: 'workshop', title: 'Workshop', priority: 2, status: 'active', p1: false },
];
const CONTACTS = [
  c('Tasks/g1', 'move', 'garden'), c('Tasks/g2', 'move', 'garden'), c('Tasks/g3', 'derelict', 'garden'),
  ...[1, 2, 3, 4, 5].map(i => c(`Tasks/w${i}`, 'unplotted', 'workshop')),
  c('Tasks/loose', 'unplotted', null),
];
const ids = (cs) => cs.map(x => x.id).sort();
const rowsOf = () => F.projectRows(PROJECTS, CONTACTS);

test('projectRows: sorted live-first, P1 with no contacts listed, no-project row last', () => {
  const rows = rowsOf();
  assert.deepEqual(rows.map(r => r.key), ['garden', 'workshop', 'paperwork', '']);
  const by = Object.fromEntries(rows.map(r => [r.key, r]));
  assert.equal(by.paperwork.p1, true);
  assert.equal(by.paperwork.total, 0);
  assert.equal(by.garden.live, 2);
  assert.equal(by.garden.total, 3);
  assert.equal(by.workshop.total, 5);
  assert.equal(by[''].label, '(no project)');
});

test('projectRows: a contact naming the project by title or other case joins its row', () => {
  const rows = F.projectRows(PROJECTS, [c('Tasks/a', 'move', 'Garden'), c('Tasks/b', 'body', 'GARDEN')]);
  const garden = rows.filter(r => r.key === 'garden');
  assert.equal(garden.length, 1);
  assert.equal(garden[0].total, 2);
  assert.equal(rows.filter(r => r.label.toLowerCase() === 'garden').length, 1);
});

test('projectRows: payload without projects still lists contact projects', () => {
  const rows = F.projectRows(undefined, CONTACTS);
  assert.deepEqual(rows.map(r => r.key).sort(), ['', 'garden', 'workshop']);
  assert.ok(rows.every(r => r.p1 === false));
});

test('battleView default: P1 and live projects shown, unplotted and derelicts off', () => {
  const v = F.battleView(CONTACTS, rowsOf(), F.emptyFocus(), null);
  assert.deepEqual(ids(v.contacts), ['Tasks/g1', 'Tasks/g2']);
});

test('battleView: P1 markers hollow when nothing live, dimmed outside focus', () => {
  const rows = rowsOf();
  let v = F.battleView(CONTACTS, rows, F.emptyFocus(), null);
  const m = Object.fromEntries(v.markers.map(x => [x.key, x]));
  assert.deepEqual(Object.keys(m).sort(), ['garden', 'paperwork']);
  assert.equal(m.paperwork.hollow, true);
  assert.equal(m.garden.hollow, false);
  assert.equal(m.garden.dim, false);
  const f = F.focusProject(F.toggleLayer(F.emptyFocus(), 'battle', 'unplotted'), 'workshop');
  v = F.battleView(CONTACTS, rows, f, null);
  assert.deepEqual(ids(v.contacts), ['Tasks/w1', 'Tasks/w2', 'Tasks/w3', 'Tasks/w4', 'Tasks/w5']);
  assert.ok(v.markers.every(x => x.dim));
  const g = F.battleView(CONTACTS, rows, F.focusProject(F.emptyFocus(), 'garden'), null);
  const gm = Object.fromEntries(g.markers.map(x => [x.key, x]));
  assert.equal(gm.garden.dim, false);
  assert.equal(gm.paperwork.dim, true);
  assert.deepEqual(ids(g.contacts), ['Tasks/g1', 'Tasks/g2']);
});

test('battleView: P1 names hide in a tile; only the focused project keeps its name there', () => {
  // Operator, 2026-12-01: hide P1 project names on the Battle plan in thumbnail
  // view. The marker itself stays, so a P1 still cannot fall out of sight.
  const rows = rowsOf();
  const v = F.battleView(CONTACTS, rows, F.emptyFocus(), null);
  const m = Object.fromEntries(v.markers.map(x => [x.key, x]));
  assert.equal(m.garden.mustShow, true);          // hero: a P1 name always shows
  assert.equal(m.garden.keepInTile, false);       // tile: P1 names hide
  assert.equal(m.paperwork.keepInTile, false);
  const g = F.battleView(CONTACTS, rows, F.focusProject(F.emptyFocus(), 'garden'), null);
  const gm = Object.fromEntries(g.markers.map(x => [x.key, x]));
  assert.equal(gm.garden.keepInTile, true);       // the focused project stays named
  assert.equal(gm.paperwork.keepInTile, false);
});

test('focusProject on the focused project again leaves focus', () => {
  const f = F.focusProject(F.focusProject(F.emptyFocus(), 'garden'), 'garden');
  assert.equal(f.focus, null);
});

test('battleView: markers sit on their project anchor and contacts are keyed to their row', () => {
  const rows = F.projectRows(PROJECTS, [c('Tasks/a', 'move', 'Garden')]);
  const v = F.battleView([c('Tasks/a', 'move', 'Garden')], rows, F.emptyFocus(), null);
  assert.equal(v.contacts[0].project, 'garden');
  const g = v.markers.find(x => x.key === 'garden');
  assert.deepEqual({ x: g.x, y: g.y }, v.anchors.garden);
});

test('battleView spaces shown projects evenly on the ring, in a fixed order', () => {
  const many = Array.from({ length: 12 }, (_, i) => ({ name: `plot-${i}`, title: `Plot ${i}`, p1: true }));
  const v = F.battleView([], F.projectRows(many, []), F.emptyFocus(), null);
  const angles = Object.values(v.anchors).map(a => Math.atan2(a.y, a.x)).sort((a, b) => a - b);
  assert.equal(angles.length, 12);
  for (let i = 1; i < angles.length; i++) assert.ok(Math.abs(angles[i] - angles[i - 1] - Math.PI / 6) < 1e-9);
  for (const a of Object.values(v.anchors)) assert.ok(Math.abs(Math.hypot(a.x, a.y) - 0.9) < 1e-9);   // ORBIT
  const again = F.battleView([], F.projectRows([...many].reverse(), []), F.emptyFocus(), null);
  assert.deepEqual(again.anchors, v.anchors);
});

test('focusing a project moves nothing', () => {
  const rows = rowsOf();
  const a = F.battleView(CONTACTS, rows, F.emptyFocus(), null).anchors;
  const b = F.battleView(CONTACTS, rows, F.focusProject(F.emptyFocus(), 'workshop'), null).anchors;
  assert.deepEqual(b, a);
});

test('battleView: moves are unlabelled unless their project is focused or they are selected', () => {
  const rows = rowsOf();
  const quiet = F.battleView(CONTACTS, rows, F.emptyFocus(), 'Tasks/g2').contacts;
  assert.equal(quiet.find(x => x.id === 'Tasks/g1').unlabelled, true);
  assert.ok(!quiet.find(x => x.id === 'Tasks/g2').unlabelled);
  const focused = F.battleView(CONTACTS, rows, F.focusProject(F.emptyFocus(), 'garden'), null).contacts;
  assert.ok(!focused.find(x => x.id === 'Tasks/g1').unlabelled);
});

test('battleView: the selected contact is drawn even when filtered out', () => {
  const v = F.battleView(CONTACTS, rowsOf(), F.emptyFocus(), 'Tasks/w3');
  assert.ok(ids(v.contacts).includes('Tasks/w3'));
});

test('toggleProject hides a default-visible project and shows a hidden one; overrides only', () => {
  const rows = rowsOf();
  const garden = rows.find(r => r.key === 'garden'), workshop = rows.find(r => r.key === 'workshop');
  let f = F.toggleProject(F.emptyFocus(), garden);
  assert.deepEqual(f.projects, { garden: false });
  assert.equal(F.projectVisible(garden, f), false);
  f = F.toggleProject(f, workshop);
  assert.deepEqual(f.projects, { garden: false, workshop: true });
  assert.equal(F.projectVisible(workshop, f), true);
});

test('a P1 marker survives its project being toggled off', () => {
  const rows = rowsOf();
  const f = F.toggleProject(F.emptyFocus(), rows.find(r => r.key === 'garden'));
  const v = F.battleView(CONTACTS, rows, f, null);
  assert.ok(v.markers.some(m => m.key === 'garden'));
  assert.ok(!v.contacts.some(x => x.project === 'garden'));
});

test('showAll and showNone set an override for every row', () => {
  const rows = rowsOf();
  assert.ok(rows.every(r => F.projectVisible(r, F.showAll(F.emptyFocus(), rows))));
  assert.ok(rows.every(r => !F.projectVisible(r, F.showNone(F.emptyFocus(), rows))));
});

test('parseSaved discards junk; a valid value round-trips without focus', () => {
  for (const junk of ['nope', '[]', 'null', '{"projects":{"a":"yes"}}', '{"layers":{"battle":{"move":1}}}', '{"projects":[true]}']) {
    assert.deepEqual(F.parseSaved(junk), F.emptyFocus(), junk);
  }
  assert.deepEqual(F.parseSaved(null), F.emptyFocus());
  const f = F.focusProject(F.toggleLayer(F.toggleProject(F.emptyFocus(), rowsOf()[0]), 'engagement', 'derelict'), 'garden');
  const back = F.parseSaved(F.serializeFocus(f));
  assert.deepEqual(back, { ...f, focus: null });
});

test('engagementView keeps everything by default and drops a toggled-off layer', () => {
  assert.equal(F.engagementView(CONTACTS, F.emptyFocus(), null).length, CONTACTS.length);
  const f = F.toggleLayer(F.emptyFocus(), 'engagement', 'derelict');
  assert.ok(!F.engagementView(CONTACTS, f, null).some(x => x.layer === 'derelict'));
  assert.ok(F.engagementView(CONTACTS, f, 'Tasks/g3').some(x => x.id === 'Tasks/g3'));
});

test('layer defaults: battle hides unplotted and derelict, engagement shows all', () => {
  const f = F.emptyFocus();
  assert.equal(F.layerVisible('battle', 'unplotted', f), false);
  assert.equal(F.layerVisible('battle', 'derelict', f), false);
  assert.equal(F.layerVisible('battle', 'hostile', f), true);
  assert.equal(F.layerVisible('engagement', 'derelict', f), true);
  assert.equal(F.layerVisible('battle', 'derelict', F.toggleLayer(f, 'battle', 'derelict')), true);
});

test('a project named __proto__ stays a plain key (no prototype pollution)', () => {
  const f = F.parseSaved('{"projects":{"__proto__":true,"toString":false}}');
  assert.equal(Object.getPrototypeOf(f.projects), Object.prototype);
  assert.equal(({}).polluted, undefined);
  const row = { key: '__proto__', label: '__proto__', p1: false, live: 0, total: 1 };
  const g = F.toggleProject(F.emptyFocus(), row);
  assert.equal(Object.getPrototypeOf(g.projects), Object.prototype);
  assert.equal(g.projects['__proto__'], true);
});

test('a data refresh moves no cluster: a non-P1 project gaining a live contact leaves every anchor in place', () => {
  const before = [c('Tasks/g1', 'move', 'garden'), c('Tasks/w1', 'unplotted', 'workshop')];
  const after = [...before, c('Tasks/w2', 'blip', 'workshop')];
  const a = F.battleView(before, F.projectRows(PROJECTS, before), F.emptyFocus(), null).anchors;
  const vb = F.battleView(after, F.projectRows(PROJECTS, after), F.emptyFocus(), null);
  for (const k of Object.keys(a)) assert.deepEqual(vb.anchors[k], a[k], k);
  const M = require('../holotable-ui/model.js');
  const w = M.battleLayout(vb.contacts, vb.anchors).find(p => p.id === 'Tasks/w2');
  const home = M.projectAnchor('workshop');
  assert.ok(Math.hypot(w.x - home.x, w.y - home.y) < 0.2);       // clusters at its fixed hashed spot
});

test('a click on another row while one is pending flushes the pending toggle, never drops it', () => {
  const a = { key: 'garden' }, b = { key: 'workshop' };
  assert.deepEqual(F.nextClick(null, a), { flush: null, pending: a });
  assert.deepEqual(F.nextClick(a, b), { flush: a, pending: b });
  assert.deepEqual(F.nextClick(a, a), { flush: null, pending: a });   // same row twice is a double-click in the making
});

// A row's count and its cluster must agree on which project a contact is in.
test('a title equal to another project\'s slug: the slug wins, in the count and on the map', () => {
  const projects = [
    { name: 'garden', title: 'Workshop', p1: false },
    { name: 'workshop', title: 'Workshop Bench', p1: false },
  ];
  const contacts = [c('Tasks/x', 'move', 'workshop')];
  const rows = F.projectRows(projects, contacts);
  const by = Object.fromEntries(rows.map(r => [r.key, r]));
  assert.equal(by.workshop.total, 1);
  assert.equal(by.garden.total, 0);
  const view = F.battleView(contacts, rows, F.emptyFocus(), null);
  assert.equal(view.contacts[0].project, 'workshop');
});

// Contact order changes between polls; a key that follows it loses the
// operator's toggle and moves the cluster.
test('a contact-only project keeps one key and label whatever spelling comes first', () => {
  const a = F.projectRows([], [c('Tasks/1', 'move', 'Shed'), c('Tasks/2', 'move', 'shed')]);
  const b = F.projectRows([], [c('Tasks/2', 'move', 'shed'), c('Tasks/1', 'move', 'Shed')]);
  const strip = (rows) => rows.map(r => [r.key, r.label, r.total]);
  assert.deepEqual(strip(a), strip(b));
  assert.equal(a.filter(r => r.key !== '').length, 1);
});

// A selected contact from a hidden, unslotted project has no cluster of its
// own on the map; at its hashed spot it reads as part of whichever cluster
// is there. It goes to the empty centre instead, under its project's name.
test('a selected contact from a hidden unslotted project is drawn at the centre', () => {
  const rows = rowsOf();   // workshop: not P1, nothing live, so hidden by default
  const view = F.battleView(CONTACTS, rows, F.emptyFocus(), 'Tasks/w1');
  assert.deepEqual(ids(view.contacts.filter(x => x.project === 'workshop')), ['Tasks/w1']);
  assert.deepEqual(view.anchors.workshop, { x: 0, y: 0 });
});

test('a selected contact from a hidden P1 stays at its P1 slot', () => {
  const rows = rowsOf();
  const hidden = F.toggleProject(F.emptyFocus(), rows.find(r => r.key === 'garden'));
  const before = F.battleView(CONTACTS, rows, F.emptyFocus(), null).anchors.garden;
  assert.deepEqual(F.battleView(CONTACTS, rows, hidden, 'Tasks/g1').anchors.garden, before);
});

// Focus on a project that has since left the data would pan to empty space.
test('focusLost: true only when the focused project has no row', () => {
  const rows = rowsOf();
  assert.equal(F.focusLost(F.focusProject(F.emptyFocus(), 'garden'), rows), false);
  assert.equal(F.focusLost(F.focusProject(F.emptyFocus(), 'gone'), rows), true);
  assert.equal(F.focusLost(F.emptyFocus(), rows), false);
});

test('battleView: toggling a project never moves a P1', () => {
  // A non-P1 turned on once took a ring slot, respacing every P1 (operator:
  // "P1's should stay where they are regardless of the visibility of other projects").
  const rows = rowsOf();
  const before = F.battleView(CONTACTS, rows, F.emptyFocus(), null).anchors;
  const ws = rows.find(r => r.key === 'workshop');
  const on = F.toggleProject(F.emptyFocus(), ws);
  const after = F.battleView(CONTACTS, rows, on, null);
  assert.deepEqual(after.anchors.garden, before.garden);
  assert.deepEqual(after.anchors.paperwork, before.paperwork);
  const m = after.markers.find(x => x.key === 'workshop');
  assert.ok(m, 'workshop has a marker');
  assert.equal(m.label, 'Workshop');
  assert.equal(m.hollow, true);
  const home = require('../holotable-ui/model.js').projectAnchor('workshop');
  assert.deepEqual({ x: m.x, y: m.y }, home);
  const off = F.battleView(CONTACTS, rows, F.toggleProject(on, ws), null);
  assert.equal(off.markers.some(x => x.key === 'workshop'), false);
  assert.deepEqual(off.anchors.garden, before.garden);
});

test('battleView: shown non-P1 projects are spread within the inner band; P1s never move', () => {
  // Their spots come from their names, so several can land together; spread
  // them within the inner band instead of piling up.
  const names = Array.from({ length: 30 }, (_, i) => `side${i}`);
  const projects = [...PROJECTS, ...names.map(n => ({ name: n, title: n, priority: 3, status: 'active', p1: false }))];
  const contacts = [...CONTACTS, ...names.map(n => c(`Tasks/${n}`, 'move', n))];
  const rows = F.projectRows(projects, contacts);
  const base = F.battleView(CONTACTS, F.projectRows(PROJECTS, CONTACTS), F.emptyFocus(), null).anchors;
  const v = F.battleView(contacts, rows, F.emptyFocus(), null);
  assert.deepEqual(v.anchors.garden, base.garden);
  assert.deepEqual(v.anchors.paperwork, base.paperwork);
  const M = require('../holotable-ui/model.js');
  for (const n of names) {
    const r = Math.hypot(v.anchors[n].x, v.anchors[n].y);
    assert.ok(r >= F.INNER_BAND[0] - 1e-9 && r <= F.INNER_BAND[1] + 1e-9, `${n} at ${r}`);
  }
  for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) {
    const a = v.anchors[names[i]], b = v.anchors[names[j]];
    assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= F.PROJECT_GAP - 1e-6, `${names[i]} / ${names[j]}`);
  }
});

test('battleView: markers say which names must always show (P1s and the focused project)', () => {
  // Operator: when names can't all fit, non-P1 project names appear as you zoom in.
  const rows = rowsOf();
  const ws = rows.find(r => r.key === 'workshop');
  const on = F.toggleProject(F.emptyFocus(), ws);
  let m = Object.fromEntries(F.battleView(CONTACTS, rows, on, null).markers.map(x => [x.key, x]));
  assert.equal(m.garden.mustShow, true);
  assert.equal(m.workshop.mustShow, false);
  const v = F.battleView(CONTACTS, rows, F.focusProject(on, 'workshop'), null);
  m = Object.fromEntries(v.markers.map(x => [x.key, x]));
  assert.equal(m.workshop.mustShow, true);
  assert.equal(v.focusKey, 'workshop');
});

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

test('battleView: focusing a project moves nothing (inner spots ignore focus)', () => {
  const names = Array.from({ length: 12 }, (_, i) => `side${i}`);
  const projects = [...PROJECTS, ...names.map(n => ({ name: n, title: n, priority: 3, status: 'active', p1: false }))];
  const contacts = [...CONTACTS, ...names.map(n => c(`Tasks/${n}`, 'move', n))];
  const rows = F.projectRows(projects, contacts);
  const free = F.battleView(contacts, rows, F.emptyFocus(), null).anchors;
  const focused = F.battleView(contacts, rows, F.focusProject(F.emptyFocus(), 'side3'), null).anchors;
  for (const n of names) assert.deepEqual(focused[n], free[n], n);
});

test('search hits stay on both maps, marked, whatever the filters say', () => {
  // Operator: a picked search hit vanished on click-away when its project or
  // layer was off. While a search is active its results stay lit.
  const rows = rowsOf();
  const lit = new Set(['Tasks/w1', 'Tasks/g3']);   // undated workshop task; garden derelict (layer off)
  const v = F.battleView(CONTACTS, rows, F.emptyFocus(), null, lit);
  const byId = Object.fromEntries(v.contacts.map(c => [c.id, c]));
  assert.ok(byId['Tasks/w1'] && byId['Tasks/w1'].lit);
  assert.ok(byId['Tasks/g3'] && byId['Tasks/g3'].lit);
  assert.equal(byId['Tasks/g1'].lit, undefined);
  const e = F.engagementView(CONTACTS, F.emptyFocus(), null, lit);
  assert.ok(e.some(c => c.id === 'Tasks/w1' && c.lit));
  // No search: unchanged.
  assert.equal(F.battleView(CONTACTS, rows, F.emptyFocus(), null).contacts.some(c => c.id === 'Tasks/w1'), false);
});

// marlin-adr-085: sectors. Five equal arcs, Work centred at the top, then
// clockwise Build, Self-work, Home, Play. Invented data only.
const M = require('../holotable-ui/model.js');
global.Holo = M;
const angleOf = (p) => Math.atan2(p.y, p.x);
const inArc = (p, sector) => {
  const { center, half } = M.sectorArc(sector);
  let d = angleOf(p) - center;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return Math.abs(d) <= half + 1e-9;
};
const SECTORED = [
  { name: 'garden', title: 'Garden', priority: 1, status: 'active', p1: true, sector: 'play' },
  { name: 'paperwork', title: 'Paperwork', priority: 1, status: 'active', p1: true, sector: 'work' },
  { name: 'ledger', title: 'Ledger', priority: 1, status: 'active', p1: true, sector: 'work' },
  { name: 'workshop', title: 'Workshop', priority: 2, status: 'active', p1: false, sector: 'build' },
];
const SC = [...CONTACTS, c('Tasks/l1', 'move', 'ledger')];

test('sectorArc: five equal arcs, work at the top, clockwise', () => {
  assert.deepEqual(M.SECTORS, ['work', 'build', 'self', 'home', 'play']);
  const w = M.sectorArc('work'), b = M.sectorArc('build');
  assert.ok(Math.abs(w.center - Math.PI / 2) < 1e-9);
  assert.ok(Math.abs(w.half - Math.PI / 5) < 1e-9);
  assert.ok(Math.abs((w.center - b.center) - 2 * Math.PI / 5) < 1e-9);   // clockwise
  assert.equal(M.sectorArc('chores'), null);
});

test('projectRows: carry the sector', () => {
  const by = Object.fromEntries(F.projectRows(SECTORED, SC).map(r => [r.key, r]));
  assert.equal(by.garden.sector, 'play');
  assert.equal(by.workshop.sector, 'build');
});

test('battleView: every slotted and shown project sits inside its sector arc', () => {
  const rows = F.projectRows(SECTORED, SC);
  const v = F.battleView(SC, rows, F.emptyFocus(), null);
  for (const p of SECTORED) {
    if (v.anchors[p.name]) assert.ok(inArc(v.anchors[p.name], p.sector), p.name);
  }
  assert.ok(v.anchors.garden && v.anchors.paperwork && v.anchors.ledger);
});

test('battleView: two P1s in one sector are spaced apart inside it', () => {
  const v = F.battleView(SC, F.projectRows(SECTORED, SC), F.emptyFocus(), null);
  const a = v.anchors.paperwork, b = v.anchors.ledger;
  assert.ok(Math.hypot(a.x - b.x, a.y - b.y) > 0.2);
});

test('battleView: sector guides only when some project has a sector', () => {
  const v = F.battleView(SC, F.projectRows(SECTORED, SC), F.emptyFocus(), null);
  assert.equal(v.sectors.labels.length, 5);
  assert.equal(v.sectors.dividers.length, 5);
  assert.deepEqual(v.sectors.labels.map(l => l.label), ['WORK', 'BUILD', 'SELF-WORK', 'HOME', 'PLAY']);
  const plain = F.battleView(CONTACTS, F.projectRows(PROJECTS, CONTACTS), F.emptyFocus(), null);
  assert.equal(plain.sectors, null);
});
