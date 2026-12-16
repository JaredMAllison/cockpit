// Reader "Copy to" helpers (spec LMF 006). Invented data only.
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../holotable-ui/copy.js');

test('stripFrontmatter matches the server rule', () => {
  assert.equal(C.stripFrontmatter('---\na: 1\n---\n\nbody\n'), 'body\n');
  assert.equal(C.stripFrontmatter('no front\n---\nx'), 'no front\n---\nx');
  assert.equal(C.stripFrontmatter('---\nnever closed\n'), '---\nnever closed\n');
  assert.equal(C.stripFrontmatter('---\r\na: 1\r\n---\r\nbody'), 'body');
  assert.equal(C.stripFrontmatter(null), '');
});

test('clipboardText: selection wins, else the body', () => {
  assert.equal(C.clipboardText('---\na: 1\n---\nbody', 'picked'), 'picked');
  assert.equal(C.clipboardText('---\na: 1\n---\nbody', '  '), 'body');
});

test('selectionWithin: only a selection inside the Reader counts', () => {
  const reader = { contains: (n) => n === 'inside' };
  const sel = (node, text, collapsed = false) => ({
    rangeCount: 1, isCollapsed: collapsed, toString: () => text,
    getRangeAt: () => ({ commonAncestorContainer: node }),
  });
  assert.equal(C.selectionWithin(sel('inside', 'hello'), reader), 'hello');
  assert.equal(C.selectionWithin(sel('elsewhere', 'hello'), reader), '');
  assert.equal(C.selectionWithin(sel('inside', '', true), reader), '');
  assert.equal(C.selectionWithin(null, reader), '');
});

test('mapChoice: one open map, several, or none', () => {
  const m = (id, status) => ({ id, status });
  assert.deepEqual(C.mapChoice({ maps: [m('2026-01-02-01', 'open'), m('2026-01-01-01', 'closed')] }),
                   { kind: 'one', id: '2026-01-02-01' });
  assert.deepEqual(C.mapChoice({ maps: [m('2026-01-02-01', 'open'), m('2026-01-01-01', 'open')] }),
                   { kind: 'pick', ids: ['2026-01-02-01', '2026-01-01-01'] });
  assert.deepEqual(C.mapChoice({ maps: [m('2026-01-01-01', 'closed')] }), { kind: 'none' });
  assert.deepEqual(C.mapChoice(null), { kind: 'none' });
});

test('copyRequest: map ignores the selection; outbox and inbox keep it', () => {
  const o = { selection: 'sel', value: 'v', map: '2026-01-02-01' };
  assert.deepEqual(C.copyRequest('map', 'Tasks/x', o), { to: 'map', note: 'Tasks/x', entry: 'v', map: '2026-01-02-01' });
  assert.deepEqual(C.copyRequest('inbox', 'Tasks/x', o), { to: 'inbox', note: 'Tasks/x', entry: 'v', selection: 'sel' });
  assert.deepEqual(C.copyRequest('outbox', 'Tasks/x', o), { to: 'outbox', note: 'Tasks/x', destination: 'v', selection: 'sel' });
  assert.deepEqual(C.copyRequest('inbox', 'Tasks/x', { value: 'v' }), { to: 'inbox', note: 'Tasks/x', entry: 'v' });
});

test('resultText never claims a failed write', () => {
  assert.equal(C.resultText('map', { ok: false, error: 'that map is closed' }), 'not sent: that map is closed');
  assert.equal(C.resultText('inbox', null), 'not sent: no answer');
  assert.equal(C.resultText('outbox', { ok: true, written: 'Outbox/x-2026-01-01.md' }), 'sent to Outbox/x-2026-01-01.md');
  assert.equal(C.resultText('map', { ok: true, map: '2026-01-02-01' }), 'on map 2026-01-02-01 (Open)');
  assert.equal(C.resultText('inbox', { ok: true, payload: '2026-01-01-1200.md' }), 'on the inbox (Inbox/2026-01-01-1200.md)');
});
