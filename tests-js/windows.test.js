// Hero/tile window state. Only the operator moves the hero (marlin-adr-005, marlin-adr-080).
const test = require('node:test');
const assert = require('node:assert/strict');
const { initialWindows, windowsReducer: r } = require('../holotable-ui/windows.js');

test('starts with Spellbook as hero and three live tiles', () => {
  assert.deepEqual(initialWindows(),
    { hero: 'spellbook', tiles: ['engagement', 'battle', 'reader'], selected: null, readerNote: null });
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
