// holotable-ui/model.js — pure layout and display logic for the holotable screen.
// Plain JS, no JSX, no DOM: unit-tested with `node --test tests-js/`.
// In the browser it attaches to window.Holo; under Node it is a CommonJS module.
//
// Every position comes from a seeded hash of the contact's id (and its date
// for distance), never from list order, so a refresh never reshuffles the map
// (ttf-adr-004). Every layout is a single O(n) pass.
(function (root) {
  const TAU = 2 * Math.PI;

  // FNV-1a, 32-bit: a tiny, well-known string hash with good spread. It only
  // has to be deterministic and stable across sessions, not cryptographic.
  function fnv1a(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    // FNV-1a alone mixes its last characters poorly into the high bits, so ids
    // that differ only at the end ("…-1", "…-2") bunched onto one angle.
    // MurmurHash3's fmix32 finalizer avalanches every bit across the word.
    h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b);
    h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35);
    h ^= h >>> 16;
    return h >>> 0;
  }

  function seededAngle(id) {
    return (fnv1a(String(id)) / 0x100000000) * TAU;
  }

  const LABELLED = new Set(['hostile', 'move']);
  const INNER = 0.15, OUTER = 1.0, NODATE = 1.07, FLOTSAM = 1.15, DRIFT = 1.25;
  // Battle plan: projects orbit here; clusters spread up to 0.19 around it, so
  // the outermost contact (1.09) stays inside the unprojected drift band.
  const ORBIT = 0.9;
  // Projects not given a slot (shown only because they have live signal) sit
  // at a fixed hashed spot on an inner ring, so a data refresh can't respace
  // the slotted ones; their clusters (0.31..0.69) never reach the outer ring.
  const HASH_ORBIT = 0.5;

  function point(contact, r, angle) {
    return {
      id: contact.id,
      layer: contact.layer,
      x: r * Math.cos(angle),
      y: r * Math.sin(angle),
      r,
      label: LABELLED.has(contact.layer) && !contact.unlabelled ? (contact.label || contact.id) : null,
    };
  }

  // Engagement: the local fight. Distance from centre is time: overdue is
  // innermost, the sensor ring (ringDays) sits about 70% out, and anything
  // past twice the ring is off this view (it lives on the battle plan).
  function engagementLayout(contacts, ringDays) {
    const lo = -ringDays, hi = 2 * ringDays;
    const out = [];
    for (const c of contacts) {
      const angle = seededAngle(c.id);
      if (c.layer === 'derelict') { out.push(point(c, FLOTSAM, angle)); continue; }
      const t = c.trajectory;
      if (!t) {
        // A hostile with no date (a silent hold, a stale wait) is still a live
        // fire: keep it on the map, innermost. An undated move (a project's next
        // step) has no distance to plot, so it waits in a no-date band just past
        // the dated map, inside the derelicts. Other undated contacts are off.
        if (c.layer === 'hostile') out.push(point(c, INNER, angle));
        else if (c.layer === 'move') {
          // Unlabelled, like the derelicts: a full ring of titles at one radius
          // smears into the live labels. Selecting a dot still labels it.
          const p = point(c, NODATE, angle); p.label = null; out.push(p);
        }
        continue;
      }
      if (t.days_out > hi) continue;
      const d = Math.min(Math.max(t.days_out, lo), hi);
      out.push(point(c, INNER + ((d - lo) / (hi - lo)) * (OUTER - INNER), angle));
    }
    return out;
  }

  // Where the sensor ring falls in engagement space, for the scene to draw.
  function ringRadius(ringDays) {
    return INNER + ((ringDays + ringDays) / (3 * ringDays)) * (OUTER - INNER);
  }

  // A project's fixed orbit position, from its own name: a hidden project
  // comes back exactly where it was, and a P1 marker sits on its cluster.
  function projectAnchor(name) {
    const pa = seededAngle('project:' + name);
    return { x: HASH_ORBIT * Math.cos(pa), y: HASH_ORBIT * Math.sin(pa) };
  }

  // `anchors` ({key: {x, y}}, from filters.battleView) overrides the hashed
  // position, so shown projects can be spaced evenly; own keys only.
  const anchorIn = (anchors, key) =>
    (anchors && Object.prototype.hasOwnProperty.call(anchors, key)) ? anchors[key] : projectAnchor(key);

  // Battle plan: every contact, grouped by project. Each project holds an
  // orbit position (given, or fixed from its own name); its contacts cluster
  // around it. Unprojected contacts drift in an outer band.
  function battleLayout(contacts, anchors) {
    const out = [];
    for (const c of contacts) {
      const own = seededAngle(c.id);
      if (!c.project) { out.push(point(c, DRIFT + (fnv1a(c.id) % 100) / 1000, own)); continue; }
      const { x: cx, y: cy } = anchorIn(anchors, c.project);
      const spread = 0.05 + (fnv1a('r:' + c.id) % 100) / 700; // 0.05..0.19
      const x = cx + spread * Math.cos(own), y = cy + spread * Math.sin(own);
      const p = point(c, Math.hypot(x, y), 0);
      p.x = x; p.y = y;
      out.push(p);
    }
    return out;
  }

  // Projects' anchor points, for orbit labels on the battle plan.
  function projectAnchors(contacts, anchors) {
    const seen = new Map();
    for (const c of contacts) {
      if (!c.project || seen.has(c.project)) continue;
      seen.set(c.project, { name: c.project, ...anchorIn(anchors, c.project) });
    }
    return [...seen.values()];
  }

  const PALETTE = {
    hostile:   { color: '#ff5c5c', pulse: true,  size: 1.6 },
    move:      { color: '#3fe0c5', pulse: false, size: 1.3 },
    body:      { color: '#f2c14e', pulse: false, size: 1.0 },
    blip:      { color: '#5a7a8a', pulse: false, size: 0.8 },
    unplotted: { color: '#5a7a8a', pulse: false, size: 0.7 },
    derelict:  { color: '#6b7c88', pulse: false, size: 0.6 },
  };

  function styleFor(layer) {
    return PALETTE[layer] || PALETTE.unplotted;
  }

  function forecastText(payload, error) {
    if (!payload || !payload.forecast) {
      return error ? `MAP UNREACHABLE: ${error.message || error}` : 'WAITING FOR MAP';
    }
    const f = payload.forecast;
    let text = f.in_range === 0
      ? 'NO CONTACTS IN RANGE'
      : `TARGETS: ${f.on_track} OF ${f.in_range} ON TRACK` + (f.uncertain ? ` (${f.uncertain} UNCERTAIN)` : '');
    if (payload.stale) text = `STALE: ${payload.stale_reason || 'unknown'} · ${text}`;
    return text;
  }

  // Mode is operator-declared (marlin-adr-005), so the screen must show what
  // Marlin actually holds. A click shows at once, but only until the next poll
  // answers: a failed POST or a change made elsewhere then shows truthfully.
  function shownMode(polled, pollSeq, override) {
    if (override && override.seq === pollSeq) return override.mode;
    return polled || null;
  }

  const api = { ORBIT, HASH_ORBIT, shownMode, seededAngle, projectAnchor, engagementLayout, battleLayout, projectAnchors, ringRadius, styleFor, forecastText };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Holo = Object.assign(root.Holo || {}, api);
})(typeof window !== 'undefined' ? window : globalThis);
