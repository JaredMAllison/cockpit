// holotable-ui/scene.js — the three.js holotable: one canvas, one map view.
// ES module, loaded through holotable.html's import map (three@0.170.0, pinned).
//
//   createScene(canvas, { onSelect(id) })
//     -> { update(points, opts), setLive(bool), resetView(), focus(x, y, zoom), stats(), dispose() }
//
// points come from Holo.engagementLayout / Holo.battleLayout (model.js):
//   [{ id, layer, x, y, r, label|null }]
// opts: { rings: [radius...], selected: id|null, anchors: [{name, x, y}],
//         markers: [{key, label, x, y, hollow, dim}] }   (P1 projects, filters.js)
//
// Labels are canvas-drawn text (fillText), never parsed HTML: note titles are
// untrusted input and a canvas can't execute them.
import * as THREE from 'three';

const ZOOM_MIN = 0.5, ZOOM_MAX = 8;
const PULSE_PERIOD = 1.6;           // seconds, hostiles only
const TILE_FPS = 10;                // tiles stay live, but cheap
const PICK_PX = 14;                 // click tolerance in screen pixels
const VIEW = 1.45;                  // half-height of the view in world units at zoom 1
const LABEL_PX = 40;                // label sprite height on screen in CSS pixels (text is ~half)
const MARKER_COLOR = '#9fd8e6';     // P1 project markers: brighter than anchor labels, not a layer colour
const FOCUS_ZOOM = 2.5;

function labelSprite(text, color) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 64;
  const g = c.getContext('2d');
  g.font = '30px "VT323", monospace';
  g.fillStyle = color;
  g.textBaseline = 'middle';
  g.fillText(String(text).slice(0, 42), 4, 32);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const s = new THREE.Sprite(mat);
  s.center.set(-0.04, 0.5);          // anchor at the left, just right of the dot
  // An orthographic camera ignores sizeAttenuation, so the render loop sizes
  // every label in screen pixels each frame (see sizeLabels).
  s.userData.label = true;
  s.renderOrder = 10;
  return s;
}

function ringLoop(radius, color, opacity) {
  const pts = [];
  for (let i = 0; i <= 96; i++) {
    const a = (i / 96) * Math.PI * 2;
    pts.push(new THREE.Vector3(radius * Math.cos(a), radius * Math.sin(a), 0));
  }
  const geo = new THREE.BufferGeometry().setFromPoints(pts);
  return new THREE.Line(geo, new THREE.LineBasicMaterial({ color, transparent: true, opacity }));
}

export function createScene(canvas, { onSelect } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearColor(0x04131a, 1);

  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
  camera.position.set(0, 0, 10);
  camera.lookAt(0, 0, 0);

  const dotGeo = new THREE.CircleGeometry(0.022, 20);
  const haloGeo = new THREE.RingGeometry(0.04, 0.05, 32);
  // P1 markers: a filled disc when the project has live contacts, a ring when
  // it has none ("P1 with no next step"). Shared geometry; materials per opacity.
  const markerFillGeo = new THREE.CircleGeometry(0.045, 32);
  const markerRingGeo = new THREE.RingGeometry(0.038, 0.05, 40);
  const markerMat = { on: new THREE.MeshBasicMaterial({ color: MARKER_COLOR, transparent: true, opacity: 0.9 }),
                      dim: new THREE.MeshBasicMaterial({ color: MARKER_COLOR, transparent: true, opacity: 0.2 }) };
  const materials = new Map();     // color -> material, shared across dots
  const matFor = (color) => {
    if (!materials.has(color)) materials.set(color, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95 }));
    return materials.get(color);
  };

  const dynamic = new THREE.Group();   // everything rebuilt by update()
  scene.add(dynamic);
  scene.add(ringLoop(0.15, 0x1d4a55, 0.9));   // the "now" core
  const selHalo = new THREE.Mesh(haloGeo, new THREE.MeshBasicMaterial({ color: 0xffffff }));
  selHalo.visible = false;
  scene.add(selHalo);

  let points = [], dots = [], pulsing = [], labels = [], markers = [];
  let targetZoom = 1, live = true, raf = 0, lastFrame = 0, disposed = false;
  const panTarget = new THREE.Vector2(0, 0);

  function clearDynamic() {
    for (const obj of [...dynamic.children]) {
      dynamic.remove(obj);
      if (obj.isSprite) { obj.material.map.dispose(); obj.material.dispose(); }
      // marker meshes share geometry and materials (disposed in dispose())
      else if (obj.isLine) { obj.geometry.dispose(); obj.material.dispose(); }
    }
  }

  function update(next, opts = {}) {
    clearDynamic();
    points = next || [];
    dots = []; pulsing = []; labels = [];
    for (const r of opts.rings || []) dynamic.add(ringLoop(r, 0x2f7f8f, 0.55));
    for (const a of opts.anchors || []) {
      const s = labelSprite(a.name, '#7fa7b5');
      s.position.set(a.x, a.y + 0.25, 1);
      s.userData.always = false;
      dynamic.add(s); labels.push(s);
    }
    // P1 markers sit under the dots, are never pickable, and are always
    // labelled (even in a tile): they exist so a P1 can't fall out of sight.
    markers = [];
    for (const mk of opts.markers || []) {
      const m = new THREE.Mesh(mk.hollow ? markerRingGeo : markerFillGeo, mk.dim ? markerMat.dim : markerMat.on);
      m.position.set(mk.x, mk.y, 0.2);
      dynamic.add(m); markers.push(m);
      const s = labelSprite(mk.label, MARKER_COLOR);
      s.material.opacity = mk.dim ? 0.3 : 1;
      s.position.set(mk.x + 0.05, mk.y - 0.06, 1);
      s.userData.always = true;
      dynamic.add(s); labels.push(s);
    }
    const Holo = window.Holo;
    for (const p of points) {
      const st = Holo.styleFor(p.layer);
      const m = new THREE.Mesh(dotGeo, matFor(st.color));
      m.position.set(p.x, p.y, 0.5);
      m.userData = { id: p.id, size: st.size };
      m.scale.setScalar(st.size);
      dynamic.add(m);
      dots.push(m);
      if (st.pulse) pulsing.push(m);
      const isSel = opts.selected === p.id;
      if (p.label || isSel) {
        const s = labelSprite(p.label || p.id, st.color);
        s.position.set(p.x, p.y, 1);
        s.userData.always = isSel;   // the selected contact stays labelled even in a tile
        dynamic.add(s); labels.push(s);
      }
    }
    const sel = points.find(p => p.id === opts.selected);
    selHalo.visible = !!sel;
    if (sel) selHalo.position.set(sel.x, sel.y, 0.6);
  }

  function resize() {
    const w = canvas.clientWidth || 1, h = canvas.clientHeight || 1;
    renderer.setSize(w, h, false);
    const aspect = w / h;
    camera.left = -VIEW * aspect; camera.right = VIEW * aspect;
    camera.top = VIEW; camera.bottom = -VIEW;
    camera.updateProjectionMatrix();
  }
  const ro = new ResizeObserver(resize);
  ro.observe(canvas);
  resize();

  // --- input: wheel/pinch zoom (continuous, eased), drag pan, click pick ---
  const setZoom = (z) => { targetZoom = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z)); };
  const onWheel = (e) => { e.preventDefault(); setZoom(targetZoom * Math.exp(-e.deltaY * 0.0015)); };
  canvas.addEventListener('wheel', onWheel, { passive: false });

  const pointers = new Map();
  let drag = null, pinch = null;
  const worldPerPx = () => (2 * VIEW) / camera.zoom / (canvas.clientHeight || 1);

  function onDown(e) {
    try { canvas.setPointerCapture(e.pointerId); } catch (_) { /* synthetic or already-released pointer */ }
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 1) drag = { x: e.clientX, y: e.clientY, moved: 0 };
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), z: targetZoom };
      drag = null;
    }
  }
  function onMove(e) {
    if (!pointers.has(e.pointerId)) return;
    const prev = pointers.get(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      setZoom(pinch.z * Math.hypot(a.x - b.x, a.y - b.y) / (pinch.d || 1));
      return;
    }
    if (drag) {
      const dx = e.clientX - prev.x, dy = e.clientY - prev.y;
      drag.moved += Math.abs(dx) + Math.abs(dy);
      const k = worldPerPx();
      panTarget.x -= dx * k; panTarget.y += dy * k;
    }
  }
  function onUp(e) {
    pointers.delete(e.pointerId);
    if (drag && drag.moved < 5) pick(e);
    if (pointers.size < 2) pinch = null;
    if (pointers.size === 0) drag = null;
  }
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);

  // Picking is nearest-dot in screen space within PICK_PX: small dots stay
  // easy to hit at any zoom. O(n) per click, which is fine for hundreds.
  function pick(e) {
    const rect = canvas.getBoundingClientRect();
    const ndc = new THREE.Vector3(((e.clientX - rect.left) / rect.width) * 2 - 1,
                                  -((e.clientY - rect.top) / rect.height) * 2 + 1, 0);
    const world = ndc.unproject(camera);
    const tol = PICK_PX * worldPerPx();
    let best = null, bestD = tol;
    for (const p of points) {
      const d = Math.hypot(p.x - world.x, p.y - world.y);
      if (d < bestD) { best = p; bestD = d; }
    }
    if (onSelect) onSelect(best ? best.id : null);
  }

  // --- render loop ---
  function frame(now) {
    if (disposed) return;
    raf = requestAnimationFrame(frame);
    if (!live && now - lastFrame < 1000 / TILE_FPS) return;
    lastFrame = now;
    camera.zoom += (targetZoom - camera.zoom) * 0.18;
    camera.position.x += (panTarget.x - camera.position.x) * 0.25;
    camera.position.y += (panTarget.y - camera.position.y) * 0.25;
    camera.updateProjectionMatrix();
    // Dots grow a little as you zoom in (the "visceral" zoom), but slower than
    // the map, so a close view spreads them apart instead of merging them.
    const grow = 1 / Math.pow(camera.zoom, 0.6);
    const pulse = 1 + 0.35 * Math.sin((now / 1000) * (2 * Math.PI / PULSE_PERIOD));
    for (const m of dots) m.scale.setScalar(m.userData.size * grow);
    for (const m of pulsing) m.scale.setScalar(m.userData.size * grow * pulse);
    selHalo.scale.setScalar(grow);
    for (const m of markers) m.scale.setScalar(grow);
    // Labels: a fixed pixel height at any zoom. In a tile only the selected
    // contact keeps its label, so a small view stays readable instead of a smear.
    const h = LABEL_PX * worldPerPx();
    for (const s of labels) { s.visible = live || s.userData.always; s.scale.set(h * 8, h, 1); }
    renderer.render(scene, camera);
  }
  raf = requestAnimationFrame(frame);

  return {
    update,
    setLive(v) { live = !!v; },
    resetView() { targetZoom = 1; panTarget.set(0, 0); },
    // Ease the camera to a point (a focused project); the render loop's easing carries it.
    focus(x, y, zoom = FOCUS_ZOOM) { setZoom(zoom); panTarget.set(x, y); },
    stats() { return { dots: dots.length, markers: markers.length, labels: labels.length }; },
    dispose() {
      disposed = true;
      cancelAnimationFrame(raf);
      ro.disconnect();
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onUp);
      clearDynamic();
      dotGeo.dispose(); haloGeo.dispose(); selHalo.material.dispose();
      markerFillGeo.dispose(); markerRingGeo.dispose(); markerMat.on.dispose(); markerMat.dim.dispose();
      for (const m of materials.values()) m.dispose();
      for (const obj of scene.children) if (obj.isLine) { obj.geometry.dispose(); obj.material.dispose(); }
      renderer.dispose();
    },
  };
}

window.HoloScene = { createScene };
window.dispatchEvent(new Event('holoscene-ready'));
