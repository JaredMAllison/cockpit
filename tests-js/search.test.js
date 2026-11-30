// The search list's keyboard cursor (search design 2026-11-29).
const test = require('node:test');
const assert = require('node:assert/strict');
const { moveCursor } = require('../holotable-ui/search.js');

test('moveCursor steps through the list and stops at its ends', () => {
  assert.equal(moveCursor(-1, 3, 1), 0);    // nothing highlighted yet: down goes to the first
  assert.equal(moveCursor(0, 3, 1), 1);
  assert.equal(moveCursor(2, 3, 1), 2);     // stays on the last
  assert.equal(moveCursor(0, 3, -1), 0);    // stays on the first
});

test('moveCursor on an empty list highlights nothing', () => {
  assert.equal(moveCursor(-1, 0, 1), -1);
  assert.equal(moveCursor(4, 0, -1), -1);
});

test('moveCursor pulls a stale cursor back inside a shorter list', () => {
  assert.equal(moveCursor(7, 3, 1), 2);
});

test('enterPick picks only from results that belong to the query in the box', () => {
  const { enterPick } = require('../holotable-ui/search.js');
  const results = [{ id: 'Tasks/a' }, { id: 'Tasks/b' }];
  assert.deepEqual(enterPick(results, 'rent', 'rent', -1), { id: 'Tasks/a' });   // nothing highlighted: first
  assert.deepEqual(enterPick(results, 'rent', ' rent ', 1), { id: 'Tasks/b' });
  assert.equal(enterPick(results, 'rent', 'rental', 0), null);   // typed on; these are the old query's
  assert.equal(enterPick([], 'x', 'x', -1), null);
});
