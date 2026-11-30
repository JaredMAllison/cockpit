// holotable-ui/labels.js — where each name goes on a map, so names never
// overlap names or dots (spacing design 2026-11-29).
// Plain JS, no DOM: unit-tested with `node --test tests-js/`. In the browser
// it attaches to window.Holo; under Node it is a CommonJS module.
//
// Everything is in screen pixels: names keep a fixed pixel size at any zoom,
// so whether two collide depends on the zoom, and the scene re-runs this
// whenever the view settles. Greedy placement, highest priority first; each
// name tries four spots around its dot and takes the first free one.
// O(n * k * m) for n names, k = 4 spots, m names already placed: fine for
// the hundreds a map holds.
(function (root) {
  const GAP = 4;   // px between a dot and its name

  // Top-left corners of the spots around a dot, in preference order.
  function candidates(it) {
    const r = it.r || 0;
    return [
      { x: it.x + r + GAP, y: it.y - it.h / 2 },               // right
      { x: it.x - r - GAP - it.w, y: it.y - it.h / 2 },        // left
      { x: it.x - it.w / 2, y: it.y - r - GAP - it.h },        // above
      { x: it.x - it.w / 2, y: it.y + r + GAP },               // below
    ];
  }

  const overlaps = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

  // items: [{ id, x, y, w, h, r, priority, always }] (x, y: the dot's centre)
  // dots:  [{ x, y, r }]
  // opts:  { bounds: {x0,y0,x1,y1}, blocked: [{x0,y0,x1,y1}] }: a name stays
  //        inside the map and off anything drawn over it (index, legend).
  // Returns Map id -> { x, y } (the name's top-left) or null (hidden). A name
  // marked `always` (the selected contact, project names) is placed at its
  // first free spot, or its preferred spot if none is free.
  function placeLabels(items, dots, opts = {}) {
    const b = opts.bounds, blocked = opts.blocked || [];
    const inside = (bx) => !b || (bx.x0 >= b.x0 && bx.y0 >= b.y0 && bx.x1 <= b.x1 && bx.y1 <= b.y1);
    const dotBoxes = (dots || []).map(d => ({ x0: d.x - d.r, y0: d.y - d.r, x1: d.x + d.r, y1: d.y + d.r }));
    const order = items.slice().sort((a, b) =>
      (b.priority || 0) - (a.priority || 0) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const placed = [];
    const out = new Map();
    for (const it of order) {
      let chosen = null;
      for (const c of candidates(it)) {
        const bx = { x0: c.x, y0: c.y, x1: c.x + it.w, y1: c.y + it.h };
        if (!inside(bx) || blocked.some(k => overlaps(k, bx))) continue;
        if (placed.some(p => overlaps(p, bx)) || dotBoxes.some(d => overlaps(d, bx))) continue;
        chosen = c; break;
      }
      if (!chosen && it.always) chosen = candidates(it)[0];
      if (chosen) placed.push({ x0: chosen.x, y0: chosen.y, x1: chosen.x + it.w, y1: chosen.y + it.h });
      out.set(it.id, chosen);
    }
    return out;
  }

  // Which project name (if any) is under a click, using where each name is
  // drawn *now*: its dot's current screen position (toPx) plus the offset
  // placement chose. Boxes saved at placement go stale while the camera eases.
  // names: [{ project, wx, wy, off: {dx, dy} (to the left-middle), w, h }]
  function nameAt(names, px, py, toPx) {
    for (const n of names) {
      if (!n.off) continue;
      const p = toPx(n.wx, n.wy), x0 = p.x + n.off.dx, y0 = p.y + n.off.dy - n.h / 2;
      if (px >= x0 && px <= x0 + n.w && py >= y0 && py <= y0 + n.h) return n.project;
    }
    return null;
  }

  const api = { placeLabels, nameAt };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Holo = Object.assign(root.Holo || {}, api);
})(typeof window !== 'undefined' ? window : globalThis);
