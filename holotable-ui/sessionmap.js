// holotable-ui/sessionmap.js — the session map Reader page, as plain functions.
// Spec: docs/superpowers/specs/2026-12-11-session-map-reader-design.md.
// The page ids live in windows.js (MAP); this file turns a map line into the
// pieces the Reader draws: text runs and link runs, never markup.
(function (root) {
  // Display order: where the session is, what's left, what's done, what waits.
  const MAP_SECTIONS = ['Now', 'Open', 'Done', 'Parked'];
  const LINK = /(!?)\[\[([^\]]+)\]\]/g;

  // A line as runs: { kind: 'text', text } and { kind: 'link', label, id }.
  // `id` is the resolved note id from the server's `links`, or null when the
  // link resolves to nothing (it is then drawn as plain dim text). An embed
  // (![[...]]) stays text, as the server doesn't count it as a link.
  function lineRuns(text, links) {
    const ids = {};
    (links || []).forEach(l => { ids[l.target] = l.id; });
    const runs = [];
    let last = 0;
    String(text).replace(LINK, (whole, bang, inner, at) => {
      if (at > last) runs.push({ kind: 'text', text: text.slice(last, at) });
      const [rawTarget, alias] = inner.split('|');
      const target = rawTarget.split('#')[0].trim();
      if (bang) runs.push({ kind: 'text', text: whole });
      else runs.push({ kind: 'link', label: (alias || rawTarget).trim(), id: ids[target] || null });
      last = at + whole.length;
      return whole;
    });
    if (last < text.length) runs.push({ kind: 'text', text: text.slice(last) });
    return runs;
  }

  // The steps to show under a line: one per linked task that has a next step.
  function lineSteps(links) {
    return (links || []).filter(l => l.id && l.next_step)
      .map(l => ({ id: l.id, hold: l.next_step.type === 'hold', text: l.next_step.text }));
  }

  // Is the page showing the live map? Only the current map refreshes.
  function isLive(mapId, list) {
    return !!list && (mapId == null || mapId === list.current);
  }

  const api = { MAP_SECTIONS, lineRuns, lineSteps, isLive };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Holo = Object.assign(root.Holo || {}, api);
})(typeof window !== 'undefined' ? window : globalThis);
