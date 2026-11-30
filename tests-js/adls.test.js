// The ADL strip (Quickhacks comes along, marlin-adr-080). Titles are untrusted vault text.
const test = require('node:test');
const assert = require('node:assert/strict');
const { adlTitles, withoutAdl } = require('../holotable-ui/adls.js');

test('adlTitles keeps titles in order, exactly as given', () => {
  assert.deepEqual(adlTitles([{ title: 'Water plants' }, { title: 'Fish & chips? #2' }, { title: 'Café' }]),
    ['Water plants', 'Fish & chips? #2', 'Café']);
});

test('adlTitles is empty for anything that is not a list of titled items', () => {
  assert.deepEqual(adlTitles(null), []);
  assert.deepEqual(adlTitles({ error: 'down' }), []);
  assert.deepEqual(adlTitles([{ title: '' }, { title: 3 }, {}, null]), []);
});

test('adlTitles drops repeats', () => {
  assert.deepEqual(adlTitles([{ title: 'Water plants' }, { title: 'Water plants' }]), ['Water plants']);
});

test('withoutAdl removes only the one marked done', () => {
  assert.deepEqual(withoutAdl(['Water plants', 'Fish'], 'Water plants'), ['Fish']);
  assert.deepEqual(withoutAdl(['Water plants'], 'Other'), ['Water plants']);
});
