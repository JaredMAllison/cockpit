// holotable-ui/windows.js — hero/tile window state, as a pure reducer.
// The one rule it exists to enforce: only an operator action moves the hero.
// A data refresh, a new hostile or a timer never does (marlin-adr-005,
// marlin-adr-080). `dataRefreshed` is a no-op on purpose so the shell can
// dispatch it and the tests can prove it.
(function (root) {
  const WINDOWS = ['spellbook', 'engagement', 'battle', 'reader'];

  function initialWindows() {
    return { hero: 'spellbook', tiles: ['engagement', 'battle', 'reader'], selected: null, readerNote: null };
  }

  // Swap the named window into the hero slot; the old hero takes its tile slot.
  function promote(state, win) {
    if (win === state.hero || !state.tiles.includes(win)) return state;
    return { ...state, hero: win, tiles: state.tiles.map(t => (t === win ? state.hero : t)) };
  }

  function windowsReducer(state, action) {
    switch (action && action.type) {
      case 'activate':   return promote(state, action.window);
      case 'select':     return { ...state, selected: action.id };
      case 'deselect':   return { ...state, selected: null };
      case 'openReader': return { ...promote(state, 'reader'), readerNote: action.noteId };
      default:           return state; // includes 'dataRefreshed'
    }
  }

  const api = { WINDOWS, initialWindows, windowsReducer };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Holo = Object.assign(root.Holo || {}, api);
})(typeof window !== 'undefined' ? window : globalThis);
