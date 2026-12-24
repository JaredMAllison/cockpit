const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../holotable-ui/phone.js');

const now = new Date(2026, 11, 24, 12, 9);
const c = (id, layer, date, extra = {}) => ({ id: `Tasks/${id}`, label: id, layer, date, start_time: null, project: null, route: [], why: [], move: null,
  trajectory: date ? { days_out: 0, in_ring: true } : null, ...extra });
const pay = (contacts, forecast = {}, projects = []) => ({ contacts, projects, forecast: { in_range: 4, on_track: 2, targets: [], ...forecast } });

test('opening one banner closes the others; tapping the open one closes it', () => {
  assert.equal(P.tapHash(null, 'map'), '#map');
  assert.equal(P.tapHash('map', 'battle'), '#battle');
  assert.equal(P.tapHash('map', 'map'), '#');
  assert.equal(P.parseHash('#').open, null);
  assert.equal(P.parseHash('#nonsense').open, null);
});

test('note and file addresses round-trip, odd characters included', () => {
  for (const id of ['Tasks/x', 'Tasks/a — b? #1', 'Applications/a/b']) assert.deepEqual(P.parseHash(P.noteHash(id)), { open: 'reader', note: id, file: null });
  assert.equal(P.parseHash(P.fileHash('images/a b.pdf')).file, 'images/a b.pdf');
  assert.equal(P.parseHash('#reader/n/%E0%A4%A').note, null);
});

test('plain text drops vault markup', () => {
  assert.equal(P.plain('Leave, see [[Tasks/a|the task]] and [[Images/b]] **now** (by 2026-12-24)'), 'Leave, see the task and b now');
  assert.equal(P.plain('Clinic sends forms (since 2026-12-21) (chase 21d)'), 'Clinic sends forms');
});

test('the map line: next timed, then the passed one, then untimed, then a later day', () => {
  const trip = c('drive', 'hostile', '2026-12-24', { start_time: '14:00' }), wash = c('wash', 'hostile', '2026-12-24');
  const later = c('moot', 'move', '2026-12-26', { start_time: '18:30' });
  assert.equal(P.mapLine(pay([wash, trip]), now).text, '2:00 PM · drive');
  assert.equal(P.mapLine(pay([wash, trip]), new Date(2026, 11, 24, 14, 10)).text, 'since 2:00 PM · drive');
  assert.equal(P.mapLine(pay([wash, later]), now).text, '1 today, no set time · wash');
  assert.equal(P.mapLine(pay([later]), now).text, 'Sat 6:30 PM · moot');
  assert.equal(P.mapLine(pay([]), now).text, 'nothing dated');
});

test('something locked is never the next thing', () => {
  assert.equal(P.mapLine(pay([c('truck', 'locked', '2026-12-24', { start_time: '13:00' })]), now).text, 'nothing dated');
});

test('midnight and noon', () => {
  assert.deepEqual(['00:05', '12:00', '13:30'].map(P.clock12), ['12:05 AM', '12:00 PM', '1:30 PM']);
  assert.equal(P.dayWord('2027-01-05', now), 'Tue 1-5');
  assert.equal(P.dayWord('2026-12-23', now), 'Wed 12-23');
});

test('the engagement line counts every red, dated or not', () => {
  const p = pay([c('a', 'hostile', '2026-12-24'), c('silent', 'hostile', null), c('b', 'due', '2026-12-24')]);
  assert.deepEqual(P.engagementLine(p), { text: '2 red · 1 due today · 2 of 4 on track', tone: 'red' });
  assert.equal(P.engagementLine(pay([])).text, 'nothing red · 2 of 4 on track');
  assert.equal(P.engagementLine(null).tone, 'dim');
});

test('engagement groups: red first, each task once, undated red included', () => {
  const p = pay([c('ok', 'move', '2026-12-26'), c('a', 'hostile', '2026-12-24'), c('silent', 'hostile', null, { why: [{ measure: 'waiting_days', value: 9 }] }),
                 c('lock', 'locked', '2026-12-26'), c('far', 'body', '2027-02-01')],
                { targets: [{ id: 'Tasks/a', status: 'off' }, { id: 'Tasks/ok', status: 'on' }, { id: 'Tasks/lock', status: 'locked' }] });
  const g = P.engagementGroups(p);
  assert.deepEqual(g.map(x => [x.id, x.rows.map(r => r.c.label)]), [['red', ['a', 'silent']], ['wait', ['lock']], ['ok', ['ok']]]);
  assert.equal(g[0].rows[1].reason, 'waiting 9d');
});

test('projects in priority order, tasks inside worst first, no-project last', () => {
  const projects = [{ name: 'low', title: 'Low', priority: 3 }, { name: 'top', title: 'Top', priority: 1, p1: true }, { name: 'none', title: 'Empty', priority: 1 }];
  const rows = P.battleRows(pay([c('l', 'hostile', null, { project: 'low' }), c('t1', 'unplotted', null, { project: 'Top' }), c('t2', 'hostile', null, { project: 'top' }), c('x', 'hostile', null)], {}, projects));
  assert.deepEqual(rows.map(r => r.label), ['Top', 'Low', '(no project)']);
  assert.deepEqual(rows[0].tasks.map(t => t.label), ['t2', 't1']);
  assert.deepEqual(rows[2].tasks.map(t => t.label), ['x']);
  assert.match(P.battleLine(pay([c('t', 'move', null, { project: 'top' })], {}, projects)).text, /^P1 · Top/);
});

test('one search box finds notes and files by words in any order', () => {
  const tree = { folders: [{ path: 'Tasks', name: 'Tasks', notes: [{ id: 'Tasks/sample-tablet-claim', name: 'sample-tablet-claim' }] }] };
  const files = { folders: [{ path: 'images', files: [{ id: 'images/sample-form.pdf', name: 'sample-form.pdf' }] }] };
  assert.deepEqual(P.nameHits(tree, files, 'claim sample').map(x => x.id), ['Tasks/sample-tablet-claim']);
  assert.deepEqual(P.nameHits(tree, files, 'sample').map(x => x.kind), ['note', 'file']);
  assert.deepEqual(P.nameHits(null, null, 'sample'), []);
  assert.deepEqual(P.nameHits(tree, files, 'j'), []);
});

test('nested folders gather under their first part; links resolve by name', () => {
  const tree = { folders: [{ path: 'Applications/a', name: 'Applications/a', notes: [{ id: '1' }] }, { path: 'Applications/b', name: 'Applications/b', notes: [{ id: '2' }] }] };
  assert.deepEqual(P.topFolders(tree).map(f => [f.name, f.notes.length]), [['Applications', 2]]);
  assert.equal(P.linkId('truck', ['?gone', 'Projects/truck']), 'Projects/truck');
  assert.equal(P.linkId('gone', ['?gone']), null);
});

test('italic marks come off quotes, but a lone star stays', () => {
  assert.equal(P.unmark('He said *"Going today, not later."*, then left'), 'He said "Going today, not later.", then left');
  assert.equal(P.unmark('2 * 3 * 4'), '2 * 3 * 4');
});

test('a note title comes from its frontmatter only', () => {
  assert.equal(P.titleOf('---\ntitle: "Say \\"hi\\" now"\ntype: task\n---\ntitle: no'), 'Say "hi" now');
  assert.equal(P.titleOf('title: no'), null);
});
