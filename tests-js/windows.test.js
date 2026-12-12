// Hero/tile window state. Only the operator moves the hero (marlin-adr-005, marlin-adr-080).
const test = require('node:test');
const assert = require('node:assert/strict');
const { initialWindows, arrangement, spellbookUrl, windowsReducer: r } = require('../holotable-ui/windows.js');

test('starts with Spellbook as hero and three live tiles', () => {
  assert.deepEqual(initialWindows(),
    { hero: 'spellbook', tiles: ['engagement', 'battle', 'reader'], selected: null, readerNote: null,
      readerTrail: [], selTrail: [], scan: null });
});

test('activating a tile swaps it with the hero, keeping three tiles', () => {
  const s = r(initialWindows(), { type: 'activate', window: 'engagement' });
  assert.equal(s.hero, 'engagement');
  assert.deepEqual(s.tiles, ['spellbook', 'battle', 'reader']);
});

test('activating the current hero changes nothing', () => {
  const s0 = initialWindows();
  assert.deepEqual(r(s0, { type: 'activate', window: 'spellbook' }), s0);
});

test('openReader makes the Reader hero and sets the note', () => {
  const s = r(initialWindows(), { type: 'openReader', noteId: 'Tasks/x' });
  assert.equal(s.hero, 'reader');
  assert.equal(s.readerNote, 'Tasks/x');
  assert.ok(s.tiles.includes('spellbook') && s.tiles.length === 3);
});

test('a data refresh never moves the hero or drops the selection', () => {
  const s0 = r(r(initialWindows(), { type: 'activate', window: 'battle' }), { type: 'select', id: 'Tasks/a' });
  const s1 = r(s0, { type: 'dataRefreshed' });
  assert.deepEqual(s1, s0);
  assert.equal(s1.selected, 'Tasks/a');
});

test('deselect clears the selection; unknown actions change nothing', () => {
  const s0 = r(initialWindows(), { type: 'select', id: 'Tasks/a' });
  assert.equal(r(s0, { type: 'deselect' }).selected, null);
  assert.deepEqual(r(s0, { type: 'bogus' }), s0);
  assert.deepEqual(r(s0, { type: 'activate', window: 'nope' }), s0);
});

const W2 = require('../holotable-ui/windows.js');
const run = (actions, s = W2.initialWindows()) => actions.reduce(W2.windowsReducer, s);

test('followLink then readerBack returns to the previous note', () => {
  let s = run([{ type: 'openReader', noteId: 'Tasks/a' }, { type: 'followLink', noteId: 'Tasks/b' }]);
  assert.equal(s.readerNote, 'Tasks/b');
  assert.equal(s.hero, 'reader');
  s = W2.windowsReducer(s, { type: 'readerBack' });
  assert.equal(s.readerNote, 'Tasks/a');
  assert.deepEqual(s.readerTrail, []);
});

test('openReader starts a fresh trail', () => {
  const s = run([{ type: 'openReader', noteId: 'Tasks/a' }, { type: 'followLink', noteId: 'Tasks/b' },
                 { type: 'openReader', noteId: 'Tasks/c' }]);
  assert.deepEqual(s.readerTrail, []);
});

test('select A, select B, ESC, back, back gives B then A', () => {
  let s = run([{ type: 'select', id: 'A' }, { type: 'select', id: 'B' }, { type: 'deselect' }]);
  assert.equal(s.selected, null);
  s = W2.windowsReducer(s, { type: 'selectBack' });
  assert.equal(s.selected, 'B');
  s = W2.windowsReducer(s, { type: 'selectBack' });
  assert.equal(s.selected, 'A');
});

test('reselecting the same contact adds no step', () => {
  const s = run([{ type: 'select', id: 'A' }, { type: 'select', id: 'A' }]);
  assert.deepEqual(s.selTrail, []);
});

test('back with an empty trail changes nothing', () => {
  const s = W2.initialWindows();
  assert.equal(W2.windowsReducer(s, { type: 'selectBack' }), s);
  assert.equal(W2.windowsReducer(s, { type: 'readerBack' }), s);
});

test('trails cap at 50, oldest dropped', () => {
  const acts = [];
  for (let i = 0; i < 60; i++) acts.push({ type: 'select', id: `T${i}` });
  const s = run(acts);
  assert.equal(s.selTrail.length, 50);
  assert.equal(s.selTrail[0], 'T9');
  assert.equal(s.selTrail[49], 'T58');
});

test('selectBack re-selects an id the map no longer has', () => {
  const s = run([{ type: 'select', id: 'Tasks/gone' }, { type: 'select', id: 'Tasks/b' }, { type: 'selectBack' }]);
  assert.equal(s.selected, 'Tasks/gone');
});

test('dataRefreshed leaves the trails alone', () => {
  const s = run([{ type: 'select', id: 'A' }, { type: 'select', id: 'B' }]);
  assert.equal(W2.windowsReducer(s, { type: 'dataRefreshed' }), s);
});

// A BACK that lands on what is already showing looks like a dead button.
test('select A, ESC, select A: the trail no longer ends at A, so BACK is not a no-op', () => {
  let s = r(initialWindows(), { type: 'select', id: 'A' });
  s = r(s, { type: 'deselect' });
  s = r(s, { type: 'select', id: 'A' });
  assert.deepEqual(s.selTrail, []);
});

test('following a link to the note already open adds no step', () => {
  let s = r(initialWindows(), { type: 'openReader', noteId: 'n1' });
  s = r(s, { type: 'followLink', noteId: 'n1' });
  assert.deepEqual(s.readerTrail, []);
});

// Scan view: Spellbook and the Reader share the hero space. Only the operator
// enters or leaves it, and leaving puts the windows back as they were.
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

test('spellbookUrl always points at this machine: ttyd listens on loopback only, unauthenticated', () => {
  assert.equal(spellbookUrl(7682), 'http://localhost:7682');
  assert.equal(spellbookUrl(7683), 'http://localhost:7683');
});

test('spellbookUrl refuses a non-port', () => {
  assert.equal(spellbookUrl(null), null);
  assert.equal(spellbookUrl(0), null);
  assert.equal(spellbookUrl(70000), null);
  assert.equal(spellbookUrl('7682/x'), null);
});

test('spellbookUrl uses the front\'s same-origin path when the server gives one', () => {
  assert.equal(spellbookUrl(7682, '/spellbook/'), '/spellbook/');
  assert.equal(spellbookUrl(null, '/spellbook/'), '/spellbook/');
});

test('spellbookUrl ignores a path that would leave this origin', () => {
  assert.equal(spellbookUrl(7682, '//evil.example/'), 'http://localhost:7682');
  assert.equal(spellbookUrl(7682, 'https://evil.example/'), 'http://localhost:7682');
  assert.equal(spellbookUrl(null, 'spellbook/'), null);
});

// The Reader's vault browser: a page of the Reader with a fixed id that no
// note can have, so the trail and BACK work as they do for notes.
test('browseVault: shows the browser in the hero and BACK returns to the note', () => {
  const W2 = require('../holotable-ui/windows.js');
  let s = W2.windowsReducer(W2.initialWindows(), { type: 'openReader', noteId: 'Tasks/a' });
  s = W2.windowsReducer(s, { type: 'browseVault' });
  assert.equal(s.hero, 'reader');
  assert.equal(s.readerNote, W2.BROWSE);
  s = W2.windowsReducer(s, { type: 'followLink', noteId: 'Tasks/b' });
  assert.equal(s.readerNote, 'Tasks/b');
  s = W2.windowsReducer(s, { type: 'readerBack' });
  assert.equal(s.readerNote, W2.BROWSE);
  s = W2.windowsReducer(s, { type: 'readerBack' });
  assert.equal(s.readerNote, 'Tasks/a');
  assert.ok(W2.BROWSE.startsWith('#'));
});

// The session map page: '#map' is the current map, '#map/<id>' a named one.
test('openMap: current then a named map, BACK walks the trail', () => {
  const W2 = require('../holotable-ui/windows.js');
  let s = W2.windowsReducer(W2.initialWindows(), { type: 'openReader', noteId: 'Tasks/a' });
  s = W2.windowsReducer(s, { type: 'openMap' });
  assert.equal(s.hero, 'reader');
  assert.equal(s.readerNote, W2.MAP);
  s = W2.windowsReducer(s, { type: 'openMap', id: '2026-01-04-01' });
  assert.equal(s.readerNote, '#map/2026-01-04-01');
  assert.equal(W2.mapIdOf(s.readerNote), '2026-01-04-01');
  s = W2.windowsReducer(s, { type: 'readerBack' });
  assert.equal(s.readerNote, W2.MAP);
  assert.equal(W2.mapIdOf(s.readerNote), null);
  s = W2.windowsReducer(s, { type: 'readerBack' });
  assert.equal(s.readerNote, 'Tasks/a');
});

test('map and browse pages are pages, not notes', () => {
  const W2 = require('../holotable-ui/windows.js');
  assert.ok(W2.isMapPage('#map') && W2.isMapPage('#map/2026-01-04-01'));
  assert.ok(!W2.isMapPage('#mapx') && !W2.isMapPage('Tasks/map') && !W2.isMapPage(null));
  assert.ok(W2.isPage(W2.BROWSE) && W2.isPage(W2.MAP) && !W2.isPage('Tasks/a') && !W2.isPage(null));
});
