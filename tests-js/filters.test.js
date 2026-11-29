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

test('focusProject on the focused project again leaves focus', () => {
  const f = F.focusProject(F.focusProject(F.emptyFocus(), 'garden'), 'garden');
  assert.equal(f.focus, null);
});

test('battleView: markers sit on the project anchor and contacts are keyed to their row', () => {
  const rows = F.projectRows(PROJECTS, [c('Tasks/a', 'move', 'Garden')]);
  const v = F.battleView([c('Tasks/a', 'move', 'Garden')], rows, F.emptyFocus(), null);
  assert.equal(v.contacts[0].project, 'garden');
  const g = v.markers.find(x => x.key === 'garden');
  const M = require('../holotable-ui/model.js');
  assert.deepEqual({ x: g.x, y: g.y }, M.projectAnchor('garden'));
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
