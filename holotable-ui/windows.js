// holotable-ui/windows.js — hero/tile window state, as a pure reducer.
// The one rule it exists to enforce: only an operator action moves the hero.
// A data refresh, a new hostile or a timer never does (marlin-adr-005,
// marlin-adr-080). `dataRefreshed` is a no-op on purpose so the shell can
// dispatch it and the tests can prove it.
(function (root) {
  const WINDOWS = ['spellbook', 'engagement', 'battle', 'reader'];
  // The Reader's vault browser is a Reader page with this id. '#' never
  // appears in a note id (it ends a wikilink target), so no note can take it.
  const BROWSE = '#browse';
  // The session map page (spec 2026-12-11-session-map-reader-design.md):
  // '#map' is the current map, '#map/<id>' a named one. Same '#' trick.
  const MAP = '#map';
  const mapPage = (id) => (id ? `${MAP}/${id}` : MAP);
  const isMapPage = (note) => note === MAP || (typeof note === 'string' && note.startsWith(`${MAP}/`));
  const mapIdOf = (note) => (note && note.startsWith(`${MAP}/`) ? note.slice(MAP.length + 1) : null);
  // Reader pages that are not notes: never reported as "the note on screen".
  const isPage = (note) => typeof note === 'string' && note.startsWith('#');

  function initialWindows() {
    return { hero: 'spellbook', tiles: ['engagement', 'battle', 'reader'], selected: null, readerNote: null,
             readerTrail: [], selTrail: [], scan: null };
  }

  // Swap the named window into the hero slot; the old hero takes its tile slot.
  function promote(state, win) {
    if (win === state.hero || !state.tiles.includes(win)) return state;
    return { ...state, hero: win, tiles: state.tiles.map(t => (t === win ? state.hero : t)) };
  }

  // Back navigation: each trail is a stack of where you were, newest last,
  // capped so a long session can't grow it without bound (oldest dropped).
  const HISTORY_MAX = 50;
  const push = (trail, item) => (item == null ? trail : [...trail, item].slice(-HISTORY_MAX));
  // Moving from `from` to `to`: record `from`, and never leave `to` itself on
  // top of the trail, or BACK would land on what is already showing.
  const step = (trail, from, to) => {
    const t = push(trail, from);
    let n = t.length;
    while (n && t[n - 1] === to) n--;
    return n === t.length ? t : t.slice(0, n);
  };

  // Leaving a selection (for another contact, or ESC) records it, so BACK
  // returns to it. Reselecting the same contact is not a step.
  function moveSelection(state, id) {
    if (id === state.selected) return state;
    return { ...state, selected: id, selTrail: step(state.selTrail, state.selected, id) };
  }

  // Leaving scan view restores the windows as they were; the Reader keeps the
  // scanned note so the finished route stays in view.
  function endScan(state) {
    if (!state.scan) return state;
    return { ...state, hero: state.scan.before.hero, tiles: state.scan.before.tiles, scan: null };
  }

  // What occupies the hero space and the tile column. In scan view Spellbook
  // and the Reader share the hero space and the two maps take the tiles.
  function arrangement(state) {
    if (state.scan) return { heroes: ['spellbook', 'reader'], tiles: ['engagement', 'battle'] };
    return { heroes: [state.hero], tiles: state.tiles };
  }

  function windowsReducer(state, action) {
    switch (action && action.type) {
      // A tile click during a scan is the operator leaving scan view for that window.
      case 'activate':   return promote(endScan(state), action.window);
      case 'startScan':  return {
        ...state, readerNote: action.noteId, readerTrail: [],
        // A second scan switches the note but keeps the layout from before the first.
        scan: { noteId: action.noteId, before: state.scan ? state.scan.before : { hero: state.hero, tiles: state.tiles } },
      };
      case 'endScan':    return endScan(state);
      case 'select':     return moveSelection(state, action.id);
      case 'deselect':   return moveSelection(state, null);
      // ELABORATE opens a note fresh: a new trail, not a step in the old one.
      case 'openReader': return { ...promote(state, 'reader'), readerNote: action.noteId, readerTrail: [] };
      case 'followLink': return { ...promote(state, 'reader'), readerNote: action.noteId,
                                  readerTrail: step(state.readerTrail, state.readerNote, action.noteId) };
      case 'browseVault': return { ...promote(state, 'reader'), readerNote: BROWSE,
                                   readerTrail: step(state.readerTrail, state.readerNote, BROWSE) };
      case 'openMap': {
        const page = mapPage(action.id);
        return { ...promote(state, 'reader'), readerNote: page, readerTrail: step(state.readerTrail, state.readerNote, page) };
      }
      case 'readerBack':
        if (!state.readerTrail.length) return state;
        return { ...state, readerNote: state.readerTrail[state.readerTrail.length - 1], readerTrail: state.readerTrail.slice(0, -1) };
      case 'selectBack':
        if (!state.selTrail.length) return state;
        return { ...state, selected: state.selTrail[state.selTrail.length - 1], selTrail: state.selTrail.slice(0, -1) };
      default:           return state; // includes 'dataRefreshed'
    }
  }

  // Spellbook (ttyd) is an unauthenticated shell. Behind a front (floor_setup's nginx: TLS +
  // basic auth, ttyd on a UNIX socket) the server hands over a same-origin path, which works
  // from any device that can reach the front. Without one, ttyd listens on loopback only and
  // the cockpit reaches it from this machine's browser and nowhere else.
  function spellbookUrl(port, path) {
    if (typeof path === 'string' && path.startsWith('/') && !path.startsWith('//')) return path;
    if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
    return `http://localhost:${port}`;
  }

  const api = { WINDOWS, BROWSE, MAP, mapPage, isMapPage, mapIdOf, isPage, HISTORY_MAX, initialWindows, windowsReducer, arrangement, spellbookUrl };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Holo = Object.assign(root.Holo || {}, api);
})(typeof window !== 'undefined' ? window : globalThis);
