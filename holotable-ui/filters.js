// holotable-ui/filters.js — what each holotable map shows.
// Plain JS, no DOM: unit-tested with `node --test tests-js/`. In the browser it
// attaches to window.Holo (after model.js); under Node it is a CommonJS module.
//
// The operator's choices are stored as overrides only: the projects and layers
// they explicitly toggled. Everything else follows the default rule (a project
// is shown when it is an active P1 or has live contacts), so a project that
// picks up live signal tomorrow appears without anyone turning it on.
//
// Security: project names come from the vault and are untrusted. They are only
// used as object keys built with computed keys or Object.fromEntries (which
// define own properties, so a key like "__proto__" cannot touch a prototype),
// and rendered elsewhere as text, never markup.
(function (root) {
  const model = (typeof module !== 'undefined' && module.exports) ? require('./model.js') : null;
  const M = () => model || root.Holo;

  const LIVE_LAYERS = ['hostile', 'due', 'locked', 'move', 'body', 'blip'];
  const LIVE = new Set(LIVE_LAYERS);
  const BATTLE_OFF = new Set(['unplotted', 'derelict']);   // the Battle plan's quiet default
  const NO_PROJECT = '';
  const PROJECT_GAP = 0.12;          // inner projects: room for a name above or below
  const INNER_BAND = [0.3, 0.7];     // inner projects stay inside the P1 ring (0.9)

  function emptyFocus() {
    return { projects: {}, layers: { battle: {}, engagement: {} }, focus: null };
  }

  const lower = (s) => String(s).trim().toLowerCase();

  // Lookup from any spelling of a project (slug or title, any case) to its row
  // key. Slugs are entered first and titles never overwrite them, so a title
  // that equals another project's slug can't steal its contacts. projectRows
  // and battleView both resolve through this one rule, so a row's count and
  // its cluster always agree.
  function resolver(entries) {
    const m = new Map();
    for (const [key] of entries) m.set(lower(key), key);
    for (const [key, title] of entries) if (!m.has(lower(title))) m.set(lower(title), key);
    return m;
  }
  function keyLookup(rows) {
    const m = resolver(rows.filter(r => r.key !== NO_PROJECT).map(r => [r.key, r.label]));
    return (raw) => (raw ? (m.get(lower(raw)) ?? lower(raw)) : NO_PROJECT);
  }

  // One row per project: every project the backend lists (so a P1 with no
  // contacts is still there), plus any project named only by contacts, plus
  // one "(no project)" row. One pass over projects, one over contacts: O(n).
  function projectRows(payloadProjects, contacts) {
    const rows = new Map();
    for (const p of Array.isArray(payloadProjects) ? payloadProjects : []) {
      if (!p || !p.name || rows.has(String(p.name))) continue;
      const key = String(p.name);
      rows.set(key, { key, label: String(p.title || key), p1: p.p1 === true, sector: p.sector || null, live: 0, total: 0 });
    }
    const names = resolver([...rows.values()].map(r => [r.key, r.label]));
    for (const c of contacts || []) {
      let key = NO_PROJECT;
      if (c.project) {
        key = names.get(lower(c.project));
        if (key === undefined) {
          // Named only by contacts: keyed by its lower-cased spelling and
          // labelled with the spelling that sorts first, so contact order
          // (which changes between polls) can't change either.
          key = lower(c.project);
          names.set(key, key);
          rows.set(key, { key, label: String(c.project).trim(), p1: false, live: 0, total: 0, contactOnly: true });
        }
        const r0 = rows.get(key), spelled = String(c.project).trim();
        if (r0.contactOnly && spelled < r0.label) r0.label = spelled;
      } else if (!rows.has(NO_PROJECT)) {
        rows.set(NO_PROJECT, { key: NO_PROJECT, label: '(no project)', p1: false, live: 0, total: 0 });
      }
      const r = rows.get(key);
      r.total++;
      if (LIVE.has(c.layer)) r.live++;
    }
    return [...rows.values()].sort((a, b) =>
      (a.key === NO_PROJECT) - (b.key === NO_PROJECT) ||
      b.live - a.live || b.total - a.total || a.label.localeCompare(b.label));
  }

  function projectVisible(row, focus) {
    if (focus.focus !== null && focus.focus !== undefined) return row.key === focus.focus;
    const o = focus.projects[row.key];
    return typeof o === 'boolean' ? o : (row.p1 || row.live > 0);
  }

  function layerVisible(kind, layer, focus) {
    const o = (focus.layers[kind] || {})[layer];
    if (typeof o === 'boolean') return o;
    return !(kind === 'battle' && BATTLE_OFF.has(layer));
  }

  // Where the P1s sit: evenly spaced around the outer orbit, in a fixed
  // order (by each name's hash), so clusters never pile onto one angle. Only
  // P1s get slots, so no toggle, refresh or focus can move one; only a vault
  // priority change can (operator: "P1's should stay where they are
  // regardless of the visibility of other projects"). Every other shown
  // project takes its fixed hashed spot on the inner ring
  // (model.projectAnchor). Sorting is O(p log p) in projects.
  // Marked projects: every P1, and every project the operator turned on.
  const marked = (r, focus) => r.key !== NO_PROJECT && (r.p1 || focus.projects[r.key] === true);
  function slotAnchors(rows) {
    const ang = (k) => M().seededAngle('project:' + k);
    const byHash = (a, b) => ang(a) - ang(b) || (a < b ? -1 : a > b ? 1 : 0);
    const p1 = rows.filter(r => r.key !== NO_PROJECT && r.p1);
    const at = (t) => ({ x: M().ORBIT * Math.cos(t), y: M().ORBIT * Math.sin(t) });
    if (!sectored(rows)) {
      const keys = p1.map(r => r.key).sort(byHash);
      return Object.fromEntries(keys.map((k, i) => [k, at((i / keys.length) * 2 * Math.PI)]));
    }
    // Sectors (marlin-adr-085): each P1 is spaced evenly, clockwise, inside
    // its own sector's arc. A P1 with no sector keeps its hashed angle.
    const out = {};
    for (const s of M().SECTORS) {
      const { center, half } = M().sectorArc(s);
      const keys = p1.filter(r => r.sector === s).map(r => r.key).sort(byHash);
      keys.forEach((k, i) => { out[k] = at(center + half - ((i + 0.5) / keys.length) * 2 * half); });
    }
    for (const r of p1) if (!out[r.key]) out[r.key] = at(ang(r.key));
    return out;
  }

  const sectored = (rows) => rows.some(r => M().sectorArc(r.sector));

  // An inner project's starting spot: its hashed angle folded into its
  // sector's arc (kept off the edges), or its plain hashed spot.
  function innerStart(row) {
    const arc = M().sectorArc(row.sector);
    if (!arc) return M().projectAnchor(row.key);
    const frac = M().seededAngle('project:' + row.key) / (2 * Math.PI);
    const t = arc.center + arc.half * 0.8 * (2 * frac - 1);
    return { x: M().HASH_ORBIT * Math.cos(t), y: M().HASH_ORBIT * Math.sin(t) };
  }

  // Pull a point back inside its sector's arc (same radius), if spreading
  // pushed it over an edge.
  function clampToArc(p, sector) {
    const arc = M().sectorArc(sector);
    if (!arc) return p;
    let d = Math.atan2(p.y, p.x) - arc.center;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    const lim = arc.half * 0.95;
    if (Math.abs(d) <= lim) return p;
    const r = Math.hypot(p.x, p.y), t = arc.center + Math.sign(d) * lim;
    return { ...p, x: r * Math.cos(t), y: r * Math.sin(t) };
  }

  // The sector guides: a faint divider on each boundary and each sector's
  // name outside the drift band. None when no project has a sector.
  const SECTOR_RIM = [0.2, 1.3], SECTOR_NAME_R = 1.4;
  function sectorGuides(rows) {
    if (!sectored(rows)) return null;
    const dividers = [], labels = [];
    for (const s of M().SECTORS) {
      const { center, half } = M().sectorArc(s);
      const b = center + half;
      dividers.push({ x1: SECTOR_RIM[0] * Math.cos(b), y1: SECTOR_RIM[0] * Math.sin(b),
                      x2: SECTOR_RIM[1] * Math.cos(b), y2: SECTOR_RIM[1] * Math.sin(b) });
      labels.push({ key: s, label: M().SECTOR_LABEL[s], x: SECTOR_NAME_R * Math.cos(center), y: SECTOR_NAME_R * Math.sin(center) });
    }
    return { dividers, labels };
  }

  // The Battle plan: contacts keyed to their row (so a cluster and its marker
  // share one anchor), filtered by project and layer, the selected contact
  // always kept; plus a marker for every slotted project (every P1, which no
  // toggle can remove, and every project the operator turned on).
  // Moves stay unlabelled unless their project is focused or they are
  // selected: a ring of titles is the clutter this view exists to remove.
  // `lit`: ids of the active search's results (a Set). They stay on the map,
  // marked and named, whatever the project and layer toggles say, until the
  // search is cleared (operator, 2026-11-29: a picked hit vanished on click-away).
  function battleView(contacts, rows, focus, selected, lit) {
    const keyOf = keyLookup(rows);
    const shown = new Map(rows.map(r => [r.key, projectVisible(r, focus)]));
    const focused = focus.focus !== null && focus.focus !== undefined;
    const out = [];
    for (const c of contacts || []) {
      const key = keyOf(c.project);
      const isLit = !!(lit && lit.has(c.id));
      const keep = c.id === selected || isLit || (shown.get(key) !== false && layerVisible('battle', c.layer, focus));
      if (!keep) continue;
      const quiet = c.layer === 'move' && c.id !== selected && !isLit && !(focused && focus.focus === key);
      out.push({ ...c, project: key || null, unlabelled: quiet, ...(isLit ? { lit: true } : {}) });
    }
    const anchors = slotAnchors(rows);
    // Every other shown project (live signal, or turned on) starts at its
    // hashed spot on the inner ring; several can land together, so they are
    // spread apart within the inner band. P1 slots are never touched.
    const inner = new Set();
    // Built from visibility *without* the focus, so focusing a project only
    // dims the rest and never moves anything.
    const unfocused = { ...focus, focus: null };
    for (const r of rows) {
      if (r.key === NO_PROJECT || anchors[r.key]) continue;
      if (projectVisible(r, unfocused) || marked(r, unfocused)) inner.add(r.key);
    }
    const rowOf = new Map(rows.map(r => [r.key, r]));
    const spread = M().separate([...inner].sort().map(k => ({ id: k, ...innerStart(rowOf.get(k)) })), PROJECT_GAP, { band: INNER_BAND });
    for (const p of spread) {
      const q = clampToArc(p, rowOf.get(p.id).sector);
      anchors[p.id] = { x: q.x, y: q.y };
    }
    // A selected contact kept from a hidden project with no slot has no
    // cluster to sit in; at its hashed spot it would read as part of whatever
    // cluster is there. It goes to the empty centre, under its project's name.
    for (const c of out) {
      if (c.project && c.id === selected && shown.get(c.project) === false && !anchors[c.project]) {
        anchors[c.project] = { x: 0, y: 0 };
      }
    }
    // Every P1 gets its marker at its slot; a project the operator turned on
    // gets its marker at its fixed spot, so its cluster is never nameless.
    const markers = rows.filter(r => marked(r, focus)).map(r => ({
      key: r.key, label: r.label, ...(anchors[r.key] || M().projectAnchor(r.key)),
      hollow: r.live === 0, dim: focused && focus.focus !== r.key,
      // Names that always show; the rest appear where there is room, so a
      // crowd of projects never prints names on top of each other.
      mustShow: r.p1 || (focused && focus.focus === r.key),
      // In a tile (thumbnail) P1 names hide so the small view stays readable;
      // the marker itself still draws, so a P1 never falls out of sight. Only
      // the focused project keeps its name there (operator, 2026-12-01).
      keepInTile: !!(focused && focus.focus === r.key),
    }));
    return { contacts: out, markers, anchors, sectors: sectorGuides(rows), focusKey: focused ? focus.focus : null };
  }

  // The Engagement map filters by layer only: it is time across everything,
  // and hiding a project there could hide a hostile.
  function engagementView(contacts, focus, selected, lit) {
    return (contacts || [])
      .filter(c => c.id === selected || (lit && lit.has(c.id)) || layerVisible('engagement', c.layer, focus))
      .map(c => (lit && lit.has(c.id) ? { ...c, lit: true } : c));
  }

  // Focus on a project that has left the data (completed, renamed) would pan
  // to empty space; the screen ends the focus and says why.
  function focusLost(focus, rows) {
    return focus.focus !== null && focus.focus !== undefined && !rows.some(r => r.key === focus.focus);
  }

  function toggleProject(focus, row) {
    const now = projectVisible(row, { ...focus, focus: null });
    return { ...focus, projects: { ...focus.projects, [row.key]: !now } };
  }
  function toggleLayer(focus, kind, layer) {
    const now = layerVisible(kind, layer, focus);
    return { ...focus, layers: { ...focus.layers, [kind]: { ...(focus.layers[kind] || {}), [layer]: !now } } };
  }
  function focusProject(focus, key) {
    return { ...focus, focus: focus.focus === key ? null : key };
  }
  // A click on a project's name on the map: focus it (as a double-click in
  // the index does) and select its note, so its intel opens; a click on the
  // focused project's name ends the focus and clears the selection.
  function projectClick(focus, key) {
    const leaving = focus.focus === key;
    return { focus: focusProject(focus, key), selected: leaving ? null : `Projects/${key}` };
  }
  const setAll = (focus, rows, v) => ({ ...focus, focus: null, projects: Object.fromEntries(rows.map(r => [r.key, v])) });
  const showAll = (focus, rows) => setAll(focus, rows, true);
  const showNone = (focus, rows) => setAll(focus, rows, false);

  // The index delays a single click so a double-click (focus) leaves no stray
  // toggle. A click on a different row must not cancel a pending one: the
  // pending toggle is flushed (applied now) instead of silently dropped.
  function nextClick(pending, row) {
    return { flush: pending && pending.key !== row.key ? pending : null, pending: row };
  }

  // Saved state is untrusted text (another tab, an old version, a hand edit):
  // keep only boolean entries in plain objects, drop the rest. Focus is never
  // restored, so a new day never opens on one project with the rest hidden.
  const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  const bools = (v) => isObj(v) ? Object.fromEntries(Object.entries(v).filter(([, b]) => typeof b === 'boolean')) : {};
  function parseSaved(text) {
    let v;
    try { v = JSON.parse(text); } catch (_) { return emptyFocus(); }
    if (!isObj(v)) return emptyFocus();
    const layers = isObj(v.layers) ? v.layers : {};
    return { projects: bools(v.projects), layers: { battle: bools(layers.battle), engagement: bools(layers.engagement) }, focus: null };
  }
  function serializeFocus(focus) {
    return JSON.stringify({ projects: focus.projects, layers: focus.layers });
  }

  const api = { PROJECT_GAP, INNER_BAND,
    LIVE_LAYERS, emptyFocus, projectRows, projectVisible, layerVisible, battleView, engagementView,
    toggleProject, toggleLayer, focusProject, projectClick, focusLost, showAll, showNone, parseSaved, serializeFocus, nextClick,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Holo = Object.assign(root.Holo || {}, api);
})(typeof window !== 'undefined' ? window : globalThis);
