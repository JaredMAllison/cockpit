// Intel and Reader helpers. Note text is untrusted: these return plain data, never markup.
const test = require('node:test');
const assert = require('node:assert/strict');
const { noteUrl, briefLines, markdownBlocks, scanCommand } = require('../holotable-ui/intel.js');

test('noteUrl encodes each path segment, keeping the slashes', () => {
  assert.equal(noteUrl('/api/holotable/intel', 'Tasks/a b — c'),
    '/api/holotable/intel/Tasks/a%20b%20%E2%80%94%20c');
  assert.equal(noteUrl('/api/vault/read', 'Tasks/x?y#z', '.md'), '/api/vault/read/Tasks/x%3Fy%23z.md');
});

test('noteUrl refuses unresolved (?raw) ids and empty ones', () => {
  assert.equal(noteUrl('/api/holotable/intel', '?ghost'), null);
  assert.equal(noteUrl('/api/holotable/intel', ''), null);
});

test('briefLines: title, layer, move, unknowns, then links', () => {
  const lines = briefLines({
    id: 'Tasks/a', title: 'A',
    brief: { layer: 'hostile', move: 'call them', unknowns: ['which form?'], links: ['Projects/b'] },
  });
  assert.deepEqual(lines.map(l => l.kind), ['title', 'layer', 'move', 'unknown', 'link']);
  assert.equal(lines[4].id, 'Projects/b');
  assert.equal(lines[2].text, 'call them');
});

test('briefLines skips what is missing and survives null', () => {
  assert.deepEqual(briefLines({ id: 'X', title: 'X', brief: { layer: null, move: null, unknowns: [], links: [] } })
    .map(l => l.kind), ['title']);
  assert.deepEqual(briefLines(null), []);
});

test('markdownBlocks strips frontmatter and keeps markup as literal text', () => {
  const b = markdownBlocks('---\ntitle: x\n---\n# H\n- [ ] ⏳ wait\n<script>alert(1)</script>');
  assert.deepEqual(b.map(x => x.type), ['h', 'step', 'p']);
  assert.equal(b[0].level, 1);
  assert.equal(b[1].done, false);
  assert.equal(b[1].text, '⏳ wait');
  assert.equal(b[2].text, '<script>alert(1)</script>');
});

test('markdownBlocks: bullets, done steps, fenced code, wikilinks reported not rendered', () => {
  const b = markdownBlocks('- [x] done [[Projects/b|B]]\n* bullet\n\n```\n[[not a link]]\n```\npara [[c#h]]\nmore');
  assert.deepEqual(b.map(x => x.type), ['step', 'bullet', 'code', 'p']);
  assert.equal(b[0].done, true);
  assert.deepEqual(b[0].links, ['Projects/b']);
  assert.equal(b[0].text, 'done [[Projects/b|B]]');
  assert.equal(b[2].text, '[[not a link]]');
  assert.deepEqual(b[2].links, []);
  assert.equal(b[3].text, 'para [[c#h]]\nmore');
  assert.deepEqual(b[3].links, ['c']);
});

test('markdownBlocks: an unclosed fence or empty input does not throw', () => {
  assert.deepEqual(markdownBlocks(''), []);
  assert.equal(markdownBlocks('```\ncode').at(-1).type, 'code');
  assert.deepEqual(markdownBlocks(null), []);
});

// The copied line may be pasted straight into bash (Spellbook is a shell that
// may not have Claude running), so only plain task ids get one.
test('scanCommand builds the paste line for a plain task id only', () => {
  assert.equal(scanCommand('Tasks/call-the-dentist'), '/marlin-scan Tasks/call-the-dentist.md');
  for (const bad of ['Tasks/../x', 'Tasks/a b', 'Tasks/x;rm', 'Projects/x', 'Tasks/', '', null, undefined, 42])
    assert.equal(scanCommand(bad), null);
});
