// holotable-ui/Holotable.jsx — the one-screen cockpit (marlin-adr-080).
//
// Hero + live tiles: Spellbook, Engagement, Battle plan, Reader. All four
// windows stay mounted in a fixed order and are only *positioned* into the
// hero or a tile slot, so swapping never reloads the Spellbook terminal or
// rebuilds a WebGL scene. Only an operator click moves the hero.
//
// Security: every string from the vault (titles, moves, unknowns, why lines,
// note bodies) is rendered as a React text child, which React escapes. This
// file must never use raw-HTML injection; tests/test_holotable_page.py checks.

const H = window.Holo;
const FONT = '"VT323", ui-monospace, monospace';
const C = {
  bg: '#04131a', panel: '#071d26', edge: '#1d4a55', text: '#9fc6d0', dim: '#5a7a8a',
  hostile: '#ff5c5c', move: '#3fe0c5', body: '#f2c14e', grey: '#6b7c88',
};
const MODES = [
  { id: 'available', label: 'AVAILABLE' },
  { id: 'deep-work', label: 'DEEP WORK' },
  { id: 'transit',   label: 'TRANSIT' },
  { id: 'relaxing',  label: 'RELAXING' },
  { id: 'sleeping',  label: 'SLEEPING' },
];
const TITLES = { spellbook: 'SPELLBOOK', engagement: 'ENGAGEMENT', battle: 'BATTLE PLAN', reader: 'READER' };

const fetchHolotable = () => fetch('/api/holotable').then(r => { if (!r.ok) throw new Error(`holotable ${r.status}`); return r.json(); });
const fetchHealth    = () => fetch('/api/health').then(r => { if (!r.ok) throw new Error(`health ${r.status}`); return r.json(); });

// Wait for the three.js module (loaded via the import map) to announce itself.
function useHoloScene() {
  const [ready, setReady] = React.useState(!!window.HoloScene);
  React.useEffect(() => {
    if (ready) return;
    const on = () => setReady(true);
    window.addEventListener('holoscene-ready', on);
    if (window.HoloScene) setReady(true);
    return () => window.removeEventListener('holoscene-ready', on);
  }, [ready]);
  return ready ? window.HoloScene : null;
}

// One map window: a canvas driven by scene.js. `kind` picks the layout.
function MapView({ kind, payload, live, selected, onSelect }) {
  const canvasRef = React.useRef(null);
  const sceneRef = React.useRef(null);
  const onSelectRef = React.useRef(onSelect);
  onSelectRef.current = onSelect;
  const HoloScene = useHoloScene();

  React.useEffect(() => {
    if (!HoloScene || !canvasRef.current) return;
    const s = HoloScene.createScene(canvasRef.current, { onSelect: (id) => onSelectRef.current(id) });
    sceneRef.current = s;
    return () => { s.dispose(); sceneRef.current = null; };
  }, [HoloScene]);

  const contacts = payload ? payload.contacts : [];
  const ringDays = payload && payload.config ? payload.config.ring_days : 7;
  React.useEffect(() => {
    const s = sceneRef.current;
    if (!s) return;
    if (kind === 'engagement') {
      s.update(H.engagementLayout(contacts, ringDays), { rings: [H.ringRadius(ringDays)], selected });
    } else {
      s.update(H.battleLayout(contacts), { rings: [0.6], selected, anchors: H.projectAnchors(contacts) });
    }
  }, [payload, selected, kind, HoloScene]);

  React.useEffect(() => { if (sceneRef.current) sceneRef.current.setLive(live); }, [live, HoloScene]);

  return <canvas ref={canvasRef} style={{ width: '100%', height: '100%', display: 'block', touchAction: 'none' }} />;
}

function ForecastLine({ payload, error, hero }) {
  const text = H.forecastText(payload, error);
  const hot = (!payload && error) || payload && (payload.stale || payload.contacts.some(c => c.layer === 'hostile'));
  return (
    <div style={{ position: 'absolute', top: 0, left: 0, right: 0, padding: hero ? '8px 14px' : '3px 8px',
                  fontSize: hero ? 26 : 16, letterSpacing: 2, color: hot ? C.hostile : C.move,
                  background: 'linear-gradient(#04131aee, #04131a00)', pointerEvents: 'none', zIndex: 2 }}>
      {text}
    </div>
  );
}

function Legend() {
  const item = (color, text) => <span style={{ marginRight: 14 }}><span style={{ color }}>●</span> {text}</span>;
  return (
    <div style={{ position: 'absolute', left: 12, bottom: 8, fontSize: 16, color: C.dim, pointerEvents: 'none' }}>
      {item(C.hostile, 'hostile')}{item(C.move, 'move')}{item(C.body, 'body')}{item(C.dim, 'blip / unplotted')}{item(C.grey, 'derelict')}
    </div>
  );
}

// The Reader: a note as text blocks. Never markup (see intel.js).
function ReaderView({ noteId, onOpen }) {
  const [state, setState] = React.useState({ text: null, error: null, links: [] });
  React.useEffect(() => {
    if (!noteId) return;
    let alive = true;
    const url = H.noteUrl('/api/vault/read', noteId, '.md');
    if (!url) { setState({ text: null, error: 'unresolved link: no note exists yet', links: [] }); return; }
    setState({ text: null, error: null, links: [] });
    fetch(url).then(r => { if (!r.ok) throw new Error(r.status === 404 ? 'note not found' : `read failed (${r.status})`); return r.text(); })
      .then(text => alive && setState(s => ({ ...s, text })))
      .catch(e => alive && setState(s => ({ ...s, error: e.message })));
    const iurl = H.noteUrl('/api/holotable/intel', noteId);
    fetch(iurl).then(r => r.ok ? r.json() : null).then(d => alive && d && setState(s => ({ ...s, links: d.out || [] }))).catch(() => {});
    return () => { alive = false; };
  }, [noteId]);

  if (!noteId) return <div style={{ padding: 40, color: C.dim, fontSize: 22 }}>Select a contact, then ELABORATE ▸ to read it here.</div>;
  return (
    <div className="holo-scroll" style={{ height: '100%', overflowY: 'auto', padding: '40px 28px 28px', fontSize: 20, lineHeight: 1.35 }}>
      <div style={{ color: C.dim, fontSize: 16, marginBottom: 10 }}>{noteId}</div>
      {state.error && <div style={{ color: C.hostile }}>{state.error}</div>}
      {state.text === null && !state.error && <div style={{ color: C.dim }}>reading…</div>}
      {state.text !== null && H.markdownBlocks(state.text).map((b, i) => {
        if (b.type === 'h') return <div key={i} style={{ color: C.move, fontSize: 30 - b.level * 2, margin: '14px 0 6px' }}>{b.text}</div>;
        if (b.type === 'step') return <div key={i} style={{ color: b.done ? C.dim : C.text, textDecoration: b.done ? 'line-through' : 'none' }}>{b.done ? '☑' : '☐'} {b.text}</div>;
        if (b.type === 'bullet') return <div key={i} style={{ paddingLeft: 14 }}>• {b.text}</div>;
        if (b.type === 'code') return <pre key={i} style={{ background: C.panel, padding: 8, whiteSpace: 'pre-wrap', fontFamily: 'ui-monospace, monospace', fontSize: 14 }}>{b.text}</pre>;
        return <p key={i} style={{ margin: '6px 0', whiteSpace: 'pre-wrap' }}>{b.text}</p>;
      })}
      {state.links.length > 0 && (
        <div style={{ marginTop: 20, borderTop: `1px solid ${C.edge}`, paddingTop: 10 }}>
          <div style={{ color: C.dim }}>LINKS OUT</div>
          {state.links.map(l => l.startsWith('?')
            ? <div key={l} style={{ color: C.grey }}>{l.slice(1)} (unresolved link)</div>
            : <button key={l} onClick={() => onOpen(l)} style={linkBtn}>{l} ▸</button>)}
        </div>
      )}
    </div>
  );
}

const linkBtn = { display: 'block', background: 'none', border: 'none', color: C.move, fontFamily: FONT, fontSize: 18, cursor: 'pointer', padding: '2px 0', textAlign: 'left' };

// Intel: brief first, with the measured reasons ("why is this red?").
function IntelPanel({ id, contact, onClose, onElaborate, onSelect }) {
  const [intel, setIntel] = React.useState({ data: null, error: null });
  React.useEffect(() => {
    let alive = true;
    const url = H.noteUrl('/api/holotable/intel', id);
    if (!url) { setIntel({ data: null, error: 'unresolved link: no note exists yet' }); return; }
    setIntel({ data: null, error: null });
    fetch(url).then(r => { if (!r.ok) throw new Error(r.status === 404 ? 'note not found' : `intel failed (${r.status})`); return r.json(); })
      .then(d => alive && setIntel({ data: d, error: null }))
      .catch(e => alive && setIntel({ data: null, error: e.message }));
    return () => { alive = false; };
  }, [id]);

  const lines = H.briefLines(intel.data);
  const layerColor = contact ? H.styleFor(contact.layer).color : C.text;
  return (
    <div style={{ position: 'absolute', right: 14, bottom: 40, width: 380, maxHeight: '70%', overflowY: 'auto',
                  background: '#061820f2', border: `1px solid ${layerColor}`, padding: 12, zIndex: 5, fontSize: 18 }}
         className="holo-scroll">
      <div style={{ display: 'flex', justifyContent: 'space-between', color: C.dim, fontSize: 15 }}>
        <span>INTEL</span><button onClick={onClose} style={{ ...linkBtn, display: 'inline', color: C.dim }}>✕ close</button>
      </div>
      {intel.error && <div style={{ color: C.hostile }}>{intel.error}</div>}
      {!intel.data && !intel.error && <div style={{ color: C.dim }}>fetching intel…</div>}
      {lines.map((l, i) => {
        if (l.kind === 'title') return <div key={i} style={{ color: layerColor, fontSize: 24 }}>{l.text}</div>;
        if (l.kind === 'layer') return <div key={i} style={{ color: layerColor }}>{l.text.toUpperCase()}</div>;
        if (l.kind === 'move') return <div key={i}>NEXT MOVE ▸ {l.text}</div>;
        if (l.kind === 'unknown') return <div key={i} style={{ color: C.body }}>? {l.text}</div>;
        return <button key={i} onClick={() => onSelect(l.id)} style={linkBtn}>⟶ {l.text}</button>;
      })}
      {contact && contact.why.length > 0 && (
        <div style={{ marginTop: 8, color: C.dim, fontSize: 16 }}>
          {contact.why.map((w, i) => <div key={i}>{w.measure}: {String(w.value)} <span style={{ opacity: 0.7 }}>({w.source})</span></div>)}
        </div>
      )}
      {intel.data && <button onClick={() => onElaborate(id)} style={{ ...linkBtn, marginTop: 10, fontSize: 20 }}>ELABORATE ▸</button>}
    </div>
  );
}

function TopBar({ payload, health, mode, onMode }) {
  const services = health ? health.services : [];
  const fl = payload ? payload.flotsam : null;
  return (
    <div style={{ height: 34, display: 'flex', alignItems: 'center', gap: 18, padding: '0 12px',
                  borderBottom: `1px solid ${C.edge}`, fontSize: 18, color: C.dim }}>
      <span style={{ color: C.text, letterSpacing: 3 }}>HOLOTABLE</span>
      <span style={{ display: 'flex', gap: 4 }}>
        {MODES.map(m => (
          <button key={m.id} onClick={() => onMode(m.id)}
                  style={{ fontFamily: FONT, fontSize: 16, padding: '1px 8px', cursor: 'pointer',
                           background: mode === m.id ? C.edge : 'transparent', color: mode === m.id ? C.move : C.dim,
                           border: `1px solid ${mode === m.id ? C.move : C.edge}` }}>{m.label}</button>
        ))}
      </span>
      <span style={{ flex: 1 }} />
      <span title="derelicts: more than 14 days overdue; inbox: unprocessed lines">
        {fl ? `${fl.derelicts} derelicts · ${fl.inbox_lines === null ? '?' : fl.inbox_lines} inbox lines` : '…'}
      </span>
      <span style={{ display: 'flex', gap: 8 }}>
        {services.map(s => (
          <span key={s.name} title={`${s.name}: ${s.status} ${s.latency}`}
                style={{ color: s.status === 'ok' ? C.dim : s.status === 'degraded' ? C.body : C.hostile }}>
            {s.status === 'ok' ? '●' : '▲'} {s.name}
          </span>
        ))}
      </span>
    </div>
  );
}

function Holotable() {
  const [win, dispatch] = React.useReducer(H.windowsReducer, undefined, H.initialWindows);
  const { data, error } = usePoll(fetchHolotable, 30000);
  const { data: health } = usePoll(fetchHealth, 30000);
  const { data: marlinState } = usePoll(fetchState, 30000);
  const [modeOverride, setModeOverride] = React.useState(null);
  const [ttydPort, setTtydPort] = React.useState(null);

  React.useEffect(() => {
    fetch('/api/operator').then(r => r.ok ? r.json() : null).then(d => d && setTtydPort(d.ttyd_port)).catch(() => {});
  }, []);
  React.useEffect(() => { dispatch({ type: 'dataRefreshed' }); }, [data]);
  React.useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') dispatch({ type: 'deselect' }); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Keep the last good map when a poll fails, and say so: never blank.
  const payload = data && error
    ? { ...data, stale: true, stale_reason: [data.stale_reason, 'map fetch failed'].filter(Boolean).join('; ') }
    : data;
  // Count Marlin's state polls, so a clicked mode can expire on the next one.
  const pollSeq = React.useRef(0);
  const seenState = React.useRef(null);
  if (marlinState !== seenState.current) { seenState.current = marlinState; pollSeq.current += 1; }
  const mode = H.shownMode(marlinState && marlinState.mode, pollSeq.current, modeOverride);
  const onMode = (id) => { setModeOverride({ mode: id, seq: pollSeq.current }); postMarlinMode(encodeURIComponent(id)).catch(() => {}); };
  const select = (id) => dispatch(id ? { type: 'select', id } : { type: 'deselect' });
  const openReader = (id) => dispatch({ type: 'openReader', noteId: id });
  const contact = payload && win.selected ? payload.contacts.find(c => c.id === win.selected) : null;

  const slot = (name) => {
    if (win.hero === name) return { left: 0, top: 0, width: '78%', height: '100%' };
    const i = win.tiles.indexOf(name);
    return { left: 'calc(78% + 6px)', top: `calc(${i * 33.333}% + ${i ? 3 : 0}px)`, width: 'calc(22% - 6px)', height: 'calc(33.333% - 4px)' };
  };
  const frame = (name, child) => {
    const hero = win.hero === name;
    return (
      <div key={name} style={{ position: 'absolute', ...slot(name), border: `1px solid ${hero ? C.edge : '#12343d'}`,
                               background: C.bg, overflow: 'hidden', transition: 'all 0.18s ease' }}>
        {child(hero)}
        {!hero && (
          <button onClick={() => dispatch({ type: 'activate', window: name })} title={`Make ${TITLES[name]} the main view`}
                  style={{ position: 'absolute', inset: 0, background: 'transparent', border: 'none', cursor: 'pointer', zIndex: 4,
                           display: 'flex', alignItems: 'flex-end', padding: 6, fontFamily: FONT, fontSize: 16, color: C.dim }}>
            {TITLES[name]}
          </button>
        )}
      </div>
    );
  };

  return (
    <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', background: C.bg, color: C.text, fontFamily: FONT }}>
      <TopBar payload={payload} health={health} mode={mode} onMode={onMode} />
      <div style={{ position: 'relative', flex: 1, margin: 6 }}>
        {frame('spellbook', () => ttydPort
          ? <iframe src={`http://localhost:${ttydPort}`} title="Spellbook" style={{ width: '100%', height: '100%', border: 'none', background: '#000' }} />
          : <div style={{ padding: 20, color: C.dim }}>Resolving operator…</div>)}
        {frame('engagement', (hero) => (
          <React.Fragment>
            <ForecastLine payload={payload} error={error} hero={hero} />
            <MapView kind="engagement" payload={payload} live={hero} selected={win.selected} onSelect={select} />
            {payload && payload.contacts.length === 0 && (
              <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', color: C.dim, fontSize: 24, pointerEvents: 'none' }}>
                No contacts in range
              </div>
            )}
            {hero && <Legend />}
          </React.Fragment>
        ))}
        {frame('battle', (hero) => (
          <React.Fragment>
            {hero && <div style={{ position: 'absolute', top: 8, left: 14, fontSize: 22, color: C.dim, zIndex: 2, pointerEvents: 'none' }}>BATTLE PLAN · by project</div>}
            <MapView kind="battle" payload={payload} live={hero} selected={win.selected} onSelect={select} />
            {hero && <Legend />}
          </React.Fragment>
        ))}
        {frame('reader', () => <ReaderView noteId={win.readerNote} onOpen={openReader} />)}
        {win.selected && (win.hero === 'engagement' || win.hero === 'battle') && (
          <div style={{ position: 'absolute', left: 0, top: 0, width: '78%', height: '100%', pointerEvents: 'none' }}>
            <div style={{ pointerEvents: 'auto' }}>
              <IntelPanel id={win.selected} contact={contact} onClose={() => select(null)} onElaborate={openReader} onSelect={select} />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(<Holotable />);
