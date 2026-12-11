// Inbox notification: what the dropdown lists and what the counter says. Invented data only.
const test = require('node:test');
const assert = require('node:assert/strict');
const I = require('../holotable-ui/inbox.js');

const FEED = { new: 1, newest: '2026-01-03 10:30', seen_through: '2026-01-02 09:00', items: [
  { ts: '2026-01-03 10:30', who: 'Email', text: 'b', new: true, open: 'Emails/x' },
  { ts: '2026-01-02 09:00', who: 'Ann (SMS)', text: 'a', new: false, open: null },
] };

test('shown: new only by default, everything with the toggle', () => {
  assert.deepEqual(I.inboxShown(FEED, false).map(i => i.text), ['b']);
  assert.deepEqual(I.inboxShown(FEED, true).map(i => i.text), ['b', 'a']);
  assert.deepEqual(I.inboxShown(null, true), []);
});

test('badge: total always, the new count only while there is one', () => {
  assert.deepEqual(I.inboxBadge(FEED), { total: 2, fresh: 1 });
  assert.deepEqual(I.inboxBadge({ ...FEED, new: 0 }), { total: 2, fresh: 0 });
  assert.deepEqual(I.inboxBadge(null), { total: null, fresh: 0 });
});

test('seenThrough: looking marks up to the newest entry, and only when something is new', () => {
  assert.equal(I.seenThrough(FEED), '2026-01-03 10:30');
  assert.equal(I.seenThrough({ ...FEED, new: 0 }), null);
  assert.equal(I.seenThrough(null), null);
});
