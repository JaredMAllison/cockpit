// Session map Reader page: how a map line becomes runs. Invented data only.
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../holotable-ui/sessionmap.js');

test('lineRuns splits text and links, with aliases and unresolved links', () => {
  const links = [{ target: 'clean-gutter', id: 'Tasks/clean-gutter' }, { target: 'nowhere', id: null }];
  assert.deepEqual(S.lineRuns('Check [[clean-gutter|the gutter]] and [[nowhere]].', links), [
    { kind: 'text', text: 'Check ' },
    { kind: 'link', label: 'the gutter', id: 'Tasks/clean-gutter' },
    { kind: 'text', text: ' and ' },
    { kind: 'link', label: 'nowhere', id: null },
    { kind: 'text', text: '.' },
  ]);
});

test('lineRuns: plain text, embeds and heading links', () => {
  assert.deepEqual(S.lineRuns('no links here', []), [{ kind: 'text', text: 'no links here' }]);
  assert.deepEqual(S.lineRuns('![[pic]]', []), [{ kind: 'text', text: '![[pic]]' }]);
  assert.deepEqual(S.lineRuns('[[a#Part]]', [{ target: 'a', id: 'Tasks/a' }]),
    [{ kind: 'link', label: 'a#Part', id: 'Tasks/a' }]);
});

test('lineSteps lists the next step of each linked task that has one', () => {
  const links = [
    { target: 'a', id: 'Tasks/a', next_step: { text: 'Ladder from Ben', type: 'hold' } },
    { target: 'b', id: 'Tasks/b', next_step: null },
    { target: 'c', id: null, next_step: null },
    { target: 'd', id: 'Tasks/d', next_step: { text: 'Clean it', type: 'move' } },
  ];
  assert.deepEqual(S.lineSteps(links), [
    { id: 'Tasks/a', hold: true, text: 'Ladder from Ben' },
    { id: 'Tasks/d', hold: false, text: 'Clean it' },
  ]);
});

test('isLive: only the current map refreshes', () => {
  const list = { current: '2026-01-05-01', maps: [] };
  assert.ok(S.isLive(null, list) && S.isLive('2026-01-05-01', list));
  assert.ok(!S.isLive('2026-01-04-01', list) && !S.isLive(null, null));
});
