// Files beside the vault: names found in note text become file ids, nothing more.
const test = require('node:test');
const assert = require('node:assert/strict');
const F = require('../holotable-ui/files.js');
const { isPage } = require('../holotable-ui/windows.js');

test('a stub note names its file, spaces and quotes included', () => {
  assert.deepEqual(F.filesIn('---\ntitle: x\nfile_path: ~/Documents/vault/images/a b.pdf\n---\nbody'), ['images/a b.pdf']);
  assert.deepEqual(F.filesIn('---\nfile_path: "~/Documents/vault/images/a.PDF"\n---\n'), ['images/a.PDF']);
});

test('names in running text, once each, without trailing punctuation', () => {
  const t = 'See `~/Documents/vault/images/a.png`, then ~/Documents/vault/packets/x/p.pdf.\n(/home/user/Documents/vault/images/a.png)';
  assert.deepEqual(F.filesIn(t), ['images/a.png', 'packets/x/p.pdf']);
});

test('other folders, types and words are not files', () => {
  assert.deepEqual(F.filesIn('---\nfile_path: none, no document exists\n---\n~/Documents/vault/voice/a.txt ~/Documents/vault/images/a.html ~/Documents/vault/images/set/ ~/Downloads/a.pdf'), []);
  assert.deepEqual(F.filesIn(null), []);
});

test('a file page round-trips, and is a page, not a note', () => {
  const p = F.filePage('images/a b.pdf');
  assert.equal(F.fileIdOf(p), 'images/a b.pdf');
  assert.ok(F.isFilePage(p) && isPage(p));
  assert.equal(F.fileIdOf('Tasks/x'), null);
});

test('kinds and urls', () => {
  assert.deepEqual(['a.pdf', 'a.JPG', 'a.txt', 'a.html', 'a'].map(F.fileKind), ['pdf', 'image', 'text', null, null]);
  assert.equal(F.fileUrl('images/a b#1.pdf'), '/api/files/images/a%20b%231.pdf');
});
