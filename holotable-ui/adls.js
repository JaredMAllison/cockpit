// holotable-ui/adls.js — the ADL strip (Quickhacks comes along, marlin-adr-080).
// ADL titles are untrusted vault text: these return plain strings, never markup.
(function (root) {
  // Marlin's /api/adls list -> unique, non-empty titles, in Marlin's order.
  // Anything that is not a list (Marlin down, an error object) is no ADLs.
  function adlTitles(data) {
    if (!Array.isArray(data)) return [];
    const seen = new Set();
    for (const item of data) {
      const t = item && item.title;
      if (typeof t === 'string' && t !== '') seen.add(t);
    }
    return [...seen];
  }

  // The list with one title removed, once it has been marked done.
  function withoutAdl(titles, title) {
    return titles.filter(t => t !== title);
  }

  const api = { adlTitles, withoutAdl };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Holo = Object.assign(root.Holo || {}, api);
})(typeof window !== 'undefined' ? window : globalThis);
