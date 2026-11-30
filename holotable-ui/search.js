// holotable-ui/search.js — the top-bar search's pure helpers (search design
// 2026-11-29). Plain JS, no DOM: unit-tested with `node --test tests-js/`.
(function (root) {
  // The highlighted row after an arrow key: within [0, n-1], -1 when empty.
  function moveCursor(i, n, delta) {
    if (n <= 0) return -1;
    return Math.min(n - 1, Math.max(0, i + delta));
  }

  // What Enter picks: the highlighted row (or the first), but only when the
  // list on screen was produced by the query now in the box. While a newer
  // query is still on its way, Enter picks nothing rather than a stale row.
  function enterPick(results, resultsFor, query, cursor) {
    if (!results.length || resultsFor !== String(query).trim()) return null;
    return results[cursor >= 0 && cursor < results.length ? cursor : 0];
  }

  const api = { moveCursor, enterPick };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Holo = Object.assign(root.Holo || {}, api);
})(typeof window !== 'undefined' ? window : globalThis);
