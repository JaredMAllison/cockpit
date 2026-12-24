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

  const LABELLED = new Set(['hostile', 'due', 'locked', 'move']);
  const INNER = 0.15, OUTER = 1.0, NODATE = 1.07, FLOTSAM = 1.15, DRIFT = 1.25;
  // Battle plan: projects orbit here; clusters spread up to 0.19 around it, so
  // the outermost contact (1.09) stays inside the unprojected drift band.
  const ORBIT = 0.9;
  // Projects not given a slot (shown only because they have live signal) sit
  // at a fixed hashed spot on an inner ring, so a data refresh can't respace
  // the slotted ones; their clusters (0.31..0.69) never reach the outer ring.
  const HASH_ORBIT = 0.5;

  // Sectors (marlin-adr-085): the Battle plan's circle in five equal arcs,
  // Work centred at the top, then clockwise Build, Self-work, Home, Play, so
  // each sector borders the ones it shares a boundary with.
  const SECTORS = ['work', 'build', 'self', 'home', 'play'];
  const SECTOR_LABEL = { work: 'WORK', build: 'BUILD', self: 'SELF-WORK', home: 'HOME', play: 'PLAY' };
  const SECTOR_HALF = Math.PI / SECTORS.length;
  function sectorArc(sector) {
    const i = SECTORS.indexOf(sector);
    if (i < 0) return null;
    return { center: Math.PI / 2 - i * 2 * SECTOR_HALF, half: SECTOR_HALF };
  }

  // Dots never overlap: centres at least this far apart (world units), a bit
  // more than the largest dot's diameter at zoom 1 (hostile: 0.022 * 1.6 * 2).
  const MIN_DOT_GAP = 0.06;
  const SEPARATE_PASSES = 200;

  // Pairwise relaxation: any two points closer than minDist are pushed apart
  // equally along the line between them, pass after pass, until none are too
  // close (or the pass budget runs out). Exactly coincident points part along
  // a direction hashed from both ids, so the result is the same every load.
  // With angleOnly every point keeps its distance from the centre (on the
  // Engagement map distance is days): the push is turned into a slide around
  // the ring. With band: [lo, hi] every point stays between those radii.
  // O(n^2) per pass; it runs only when the layout changes, and
  // stops at the first pass with nothing to fix. Returns new objects.
  function separate(points, minDist, opts = {}) {
    const out = points.map(p => ({ ...p }));
    const radius = out.map(p => Math.hypot(p.x, p.y));
    const clampBand = (p) => {
      if (!opts.band) return;
      const r = Math.hypot(p.x, p.y), [lo, hi] = opts.band;
      const k = r < 1e-12 ? 1 : Math.min(Math.max(r, lo), hi) / r;
      p.x *= k; p.y *= k;
    };
    // Angle-only: slide a point around its own ring by an arc length.
    const slide = (i, arc) => {
      const r0 = radius[i];
      if (r0 < 1e-12) return;
      const p = out[i], t = Math.atan2(p.y, p.x) + arc / r0;
      p.x = r0 * Math.cos(t); p.y = r0 * Math.sin(t);
    };
    let passes = 0, best = Infinity, stalled = 0;
    for (; passes < SEPARATE_PASSES; passes++) {
      let overlap = 0;
      for (let i = 0; i < out.length; i++) {
        for (let j = i + 1; j < out.length; j++) {
          const a = out[i], b = out[j];
          let dx = b.x - a.x, dy = b.y - a.y;
          const d = Math.hypot(dx, dy);
          if (d >= minDist - 1e-9) continue;
          overlap += minDist - d;
          const push = ((minDist - d) / 2) * 1.05;
          if (opts.angleOnly) {
            // Slide apart around the ring: by which way b lies from a in
            // angle, or a hashed way when they sit on one line out from the
            // centre (a straight-out push has no sideways part).
            let dt = Math.atan2(b.y, b.x) - Math.atan2(a.y, a.x);
            dt = Math.atan2(Math.sin(dt), Math.cos(dt));
            const way = Math.abs(dt) > 1e-12 ? Math.sign(dt) : (fnv1a(a.id + '|' + b.id) & 1 ? 1 : -1);
            slide(i, -way * push); slide(j, way * push);
            continue;
          }
          if (d < 1e-12) {
            const t = seededAngle(a.id + '|' + b.id);
            dx = Math.cos(t); dy = Math.sin(t);
          } else { dx /= d; dy /= d; }
          a.x -= dx * push; a.y -= dy * push; clampBand(a);
          b.x += dx * push; b.y += dy * push; clampBand(b);
        }
      }
      if (overlap === 0) break;
      // A crowd that can't fit (a full ring) stops once passes stop helping:
      // ten in a row without a 1% gain on the best so far.
      if (overlap < best * 0.99) { best = overlap; stalled = 0; }
      else if (++stalled >= 10) { passes++; break; }
    }
    if (opts.stats) out.passes = passes;
    return out;
  }

  function point(contact, r, angle) {
    return {
      id: contact.id,
      layer: contact.layer,
      x: r * Math.cos(angle),
      y: r * Math.sin(angle),
      r,
      label: contact.lit || (LABELLED.has(contact.layer) && !contact.unlabelled) ? (contact.label || contact.id) : null,
      ...(contact.lit ? { lit: true } : {}),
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
        if (c.layer === 'hostile' || c.layer === 'due' || c.layer === 'locked') out.push(point(c, INNER, angle));
        else if (c.layer === 'move' || c.lit) {   // a search hit always has a place
          // Unlabelled, like the derelicts: a full ring of titles at one radius
          // smears into the live labels. Selecting a dot still labels it.
          const p = point(c, NODATE, angle); if (!c.lit) p.label = null; out.push(p);
        }
        continue;
      }
      if (t.days_out > hi) continue;
      const d = Math.min(Math.max(t.days_out, lo), hi);
      out.push(point(c, INNER + ((d - lo) / (hi - lo)) * (OUTER - INNER), angle));
    }
    return separate(out, MIN_DOT_GAP, { angleOnly: true });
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
    return separate(out, MIN_DOT_GAP);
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
    due:       { color: '#ff9f43', pulse: false, size: 1.45 },   // a step dated today, before the red hour
    locked:    { color: '#a99cf0', pulse: false, size: 1.3 },    // behind, but can't be acted on yet (2026-12-20)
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
      : `TARGETS: ${f.on_track} OF ${f.in_range} ON TRACK` + (f.uncertain ? ` (${f.uncertain} UNCERTAIN)` : '')
        + (f.locked ? ` · ${f.locked} LOCKED` : '');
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

  // The target list behind the forecast line (design 2026-11-30). The backend
  // names the targets and their status, so the list always agrees with the
  // count; this only turns each into plain words for one row.
  const TARGET_MARK = { off: '✗', locked: '🔒', uncertain: '?', on: '✓' };
  const WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  function targetWhen(days, date) {
    if (days < 0) return `${-days}d over`;
    if (days === 0) return 'today';
    if (days === 1) return 'tomorrow';
    if (days < 7 && /^\d{4}-\d{2}-\d{2}$/.test(date || '')) {
      return WEEKDAY[new Date(date + 'T00:00:00Z').getUTCDay()];   // UTC: no zone shift
    }
    return `in ${days}d`;
  }

  // overdue_days is not here: it is skipped in targetReason, because the
  // when column already says "Nd over".
  const REASON = {
    hold_silent_days: v => `silent hold ${v}d`,
    no_since: v => (v === 'waiting' ? 'waiting, no since date' : 'hold, no since date'),
    invalid_since: () => 'bad since date',
    invalid_waiting_since: () => 'bad since date',
    waiting_days: v => `waiting ${v}d`,
    hold_days_left: v => `holds need ${v}d`,
    unscanned: () => 'not broken down',
    dated_step_overdue_days: v => `dated step ${v}d over`,
    dated_step_due_today: v => (v === 1 ? 'step due today' : `${v} steps due today`),
    dated_step_late_today: v => `step due today, past ${v}:00`,
    invalid_by: () => 'bad by date',
    scan_open: () => 'scan open',
    locked_until: v => `opens ${v}`,
    locked_waiting: v => `waiting: ${v}`,
    opens_after_due: v => `opens ${v}, after it's due: re-date`,
    invalid_available_from: () => 'bad available_from',
  };

  function targetReason(why) {
    const list = (why || []).filter(w => w.measure !== 'next_move' && w.measure !== 'overdue_days');
    const days = list.find(w => w.measure === 'days_left');
    const hasSteps = list.some(w => w.measure === 'steps_left');
    const nextDated = list.find(w => w.measure === 'next_dated');
    const out = [];
    for (const w of list) {
      if (w.measure === 'days_left' && hasSteps) continue;  // folded into the steps phrase
      if (w.measure === 'next_dated') continue;             // folded into the dated phrase
      if (w.measure === 'dated_steps') {
        out.push(`${w.value} dated` + (nextDated ? `, next ${nextDated.value}` : ''));
        continue;
      }
      if (w.measure === 'steps_left') {
        out.push(`${w.value} steps` + (days ? `, ${days.value} days` : ''));
      } else if (REASON[w.measure]) {
        out.push(REASON[w.measure](w.value));
      } else {
        out.push(`${w.measure} ${w.value}`);                 // never drop an unknown reason
      }
    }
    return out.join(' · ');
  }

  function targetRows(payload) {
    const targets = payload && payload.forecast && payload.forecast.targets;
    if (!Array.isArray(targets)) return [];
    const byId = new Map((payload.contacts || []).map(c => [c.id, c]));
    const rows = [];
    for (const t of targets) {
      const c = byId.get(t.id);
      if (!c || !c.trajectory) continue;                     // count and contacts raced: skip, don't throw
      rows.push({ id: c.id, status: t.status, mark: TARGET_MARK[t.status] || '?', label: c.label || c.id,
                  when: targetWhen(c.trajectory.days_out, c.date), reason: targetReason(c.why), move: c.move || null });
    }
    return rows;
  }

  const api = { targetRows, targetReason, SECTORS, SECTOR_LABEL, sectorArc, ORBIT, HASH_ORBIT, MIN_DOT_GAP, SEPARATE_PASSES, separate, shownMode, seededAngle, projectAnchor, engagementLayout, battleLayout, projectAnchors, ringRadius, styleFor, forecastText };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Holo = Object.assign(root.Holo || {}, api);
})(typeof window !== 'undefined' ? window : globalThis);
