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
  hostile: '#ff5c5c', move: '#3fe0c5', body: '#f2c14e', grey: '#6b7c88', p1: '#9fd8e6',
};
const FOCUS_KEY = 'holotable.focus.v1';   // saved toggles (overrides only, see filters.js)
const MODES = [
  { id: 'available', label: 'AVAILABLE' },
  { id: 'deep-work', label: 'DEEP WORK' },
  { id: 'transit',   label: 'TRANSIT' },
  { id: 'relaxing',  label: 'RELAXING' },
  { id: 'sleeping',  label: 'SLEEPING' },
];
const TITLES = { spellbook: 'SPELLBOOK', engagement: 'ENGAGEMENT', battle: 'BATTLE PLAN', reader: 'READER' };

const fetchSearch = (q) => fetch(`/api/holotable/search?q=${encodeURIComponent(q)}`)
  .then(r => { if (!r.ok) throw new Error(`search ${r.status}`); return r.json(); });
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
// The map shows `view`, already filtered by filters.js: { contacts, markers }.
function MapView({ kind, payload, view, live, selected, onSelect, onProjectClick, focusTarget, camera }) {
  const canvasRef = React.useRef(null);
  const sceneRef = React.useRef(null);
  const onSelectRef = React.useRef(onSelect);
  onSelectRef.current = onSelect;
  const onProjectRef = React.useRef(onProjectClick);
  onProjectRef.current = onProjectClick;
  const HoloScene = useHoloScene();

  React.useEffect(() => {
    if (!HoloScene || !canvasRef.current) return;
    const s = HoloScene.createScene(canvasRef.current, {
      onSelect: (id) => onSelectRef.current(id),
      onProjectClick: (key) => onProjectRef.current && onProjectRef.current(key),
    });
    sceneRef.current = s;
    return () => { s.dispose(); sceneRef.current = null; };
  }, [HoloScene]);

  const ringDays = payload && payload.config ? payload.config.ring_days : 7;
  const laidOut = React.useRef([]);   // the last layout, for the search's camera move
  React.useEffect(() => {
    const s = sceneRef.current;
    if (!s) return;
    if (kind === 'engagement') {
      laidOut.current = H.engagementLayout(view.contacts, ringDays);
      s.update(laidOut.current, { rings: [H.ringRadius(ringDays)], selected });
    } else {
      // A P1 project is named by its marker, so its anchor label would double it.
      const marked = new Set(view.markers.map(m => m.key));
      const anchors = H.projectAnchors(view.contacts, view.anchors).filter(a => !marked.has(a.name));
      laidOut.current = H.battleLayout(view.contacts, view.anchors);
      s.update(laidOut.current, { rings: [H.ORBIT], selected, anchors, markers: view.markers, sectors: view.sectors, focusKey: view.focusKey });
    }
  }, [view, selected, kind, ringDays, HoloScene]);

  // Search: a picked result eases the Battle plan to its node; clearing the
  // search re-centres both maps. Runs after the layout above, so a just-
  // selected (previously hidden) node is already laid out.
  React.useEffect(() => {
    const s = sceneRef.current;
    if (!s || !camera) return;
    if (camera.kind === 'reset') s.resetView();
    else if (camera.kind === 'to' && kind === 'battle') {
      const p = laidOut.current.find(q => q.id === camera.id);
      if (p) s.focus(p.x, p.y);
    }
  }, [camera && camera.seq, HoloScene]);

  // Double-click focus on a project eases the camera there; leaving focus resets it.
  React.useEffect(() => {
    const s = sceneRef.current;
    if (!s || focusTarget === undefined) return;
    if (focusTarget) s.focus(focusTarget.x, focusTarget.y); else s.resetView();
  }, [focusTarget, HoloScene]);

  React.useEffect(() => { if (sceneRef.current) sceneRef.current.setLive(live); }, [live, HoloScene]);

  return <canvas ref={canvasRef} style={{ width: '100%', height: '100%', display: 'block', touchAction: 'none' }} />;
}

// In the hero, the line's text is the switch for the target list. Only the
// text takes the tap, so the rest of the strip still passes clicks to the map;
// in a tile nothing takes it, so a tap still promotes the tile.
function ForecastLine({ payload, error, hero, open, onToggle }) {
  const text = H.forecastText(payload, error);
  const hot = (!payload && error) || payload && (payload.stale || payload.contacts.some(c => c.layer === 'hostile'));
  return (
    <div data-map-occluder style={{ position: 'absolute', top: 0, left: 0, right: 0, padding: hero ? '8px 14px' : '3px 8px',
                  fontSize: hero ? 26 : 16, letterSpacing: 2, color: hot ? C.hostile : C.move,
                  background: 'linear-gradient(#04131aee, #04131a00)', pointerEvents: 'none', zIndex: 2 }}>
      {hero
        ? <span onClick={onToggle} title={open ? 'Hide the target list' : 'Show which targets these are'}
                style={{ pointerEvents: 'auto', cursor: 'pointer' }}>{text} {open ? '▴' : '▾'}</span>
        : text}
    </div>
  );
}

// The targets behind the forecast count, worst first (design 2026-11-30).
// Vault text renders as React text only.
const TARGET_COLOR = { off: C.hostile, locked: '#a99cf0', uncertain: C.dim, on: C.move };
function TargetList({ rows, onSelect }) {
  return (
    <div data-map-occluder className="holo-scroll" style={{ position: 'absolute', left: 14, top: 50, maxWidth: '62%', maxHeight: '45%',
                  overflowY: 'auto', background: '#061820e6', border: `1px solid ${C.edge}`, padding: '6px 10px', zIndex: 2, fontSize: 18 }}>
      {rows.length === 0 && <div style={{ color: C.dim }}>No targets in range</div>}
      {rows.map(r => (
        <div key={r.id} onClick={() => onSelect(r.id)} style={{ cursor: 'pointer', padding: '3px 0', lineHeight: 1.3 }}>
          <span style={{ color: TARGET_COLOR[r.status] || C.dim, display: 'inline-block', width: 22 }}>{r.mark}</span>
          <span style={{ color: C.text }}>{r.label}</span>
          <span style={{ color: TARGET_COLOR[r.status] || C.dim }}> · {r.when}</span>
          {r.reason && <span style={{ color: C.dim }}> · {r.reason}</span>}
          {r.move && <div style={{ color: C.move, paddingLeft: 22, fontSize: 16 }}>→ {r.move}</div>}
        </div>
      ))}
    </div>
  );
}

// The legend is the layer switch: click a layer to show or hide it on this map.
const LEGEND = [['hostile', C.hostile], ['due', '#ff9f43'], ['locked', '#a99cf0'], ['move', C.move], ['body', C.body], ['blip', C.dim], ['unplotted', C.dim], ['derelict', C.grey]];
function Legend({ kind, focus, onToggle }) {
  return (
    <div data-map-occluder style={{ position: 'absolute', left: 12, bottom: 6, fontSize: 16, zIndex: 2 }}>
      {LEGEND.map(([layer, color]) => {
        const on = H.layerVisible(kind, layer, focus);
        return (
          <button key={layer} onClick={() => onToggle(kind, layer)} title={`${on ? 'Hide' : 'Show'} ${layer}`}
                  style={{ ...linkBtn, display: 'inline', fontSize: 16, marginRight: 14, color: on ? C.text : C.edge,
                           textDecoration: on ? 'none' : 'line-through' }}>
            <span style={{ color: on ? color : C.edge }}>●</span> {layer}
          </button>
        );
      })}
    </div>
  );
}

// The Battle plan's project index. Click toggles a project; double-click
// focuses on it. A P1's marker stays on the map whatever its row says.
function ProjectIndex({ rows, focus, note, onToggle, onFocus, onAll, onNone, onDefault }) {
  const clickTimer = React.useRef(null);
  const pending = React.useRef(null);
  // A double-click also fires two clicks: hold the single-click toggle briefly
  // so a focus gesture doesn't leave a stray toggle behind. Clicking another
  // row meanwhile applies the held toggle at once (H.nextClick).
  const click = (row) => {
    clearTimeout(clickTimer.current);
    const step = H.nextClick(pending.current, row);
    if (step.flush) onToggle(step.flush);
    pending.current = step.pending;
    clickTimer.current = setTimeout(() => { pending.current = null; onToggle(row); }, 230);
  };
  const dbl = (row) => { clearTimeout(clickTimer.current); pending.current = null; onFocus(row.key); };
  React.useEffect(() => () => clearTimeout(clickTimer.current), []);
  const btn = { ...linkBtn, display: 'inline', fontSize: 16, color: C.dim, marginRight: 10 };
  return (
    <div data-map-occluder className="holo-scroll" style={{ position: 'absolute', left: 14, top: 38, width: 300, maxHeight: '62%', overflowY: 'auto',
                                          background: '#061820e6', border: `1px solid ${C.edge}`, padding: '6px 10px', zIndex: 3, fontSize: 17 }}>
      <div style={{ color: C.dim, fontSize: 15, display: 'flex', alignItems: 'baseline', gap: 2,
                    position: 'sticky', top: -6, background: '#061820', padding: '2px 0' }}>
        <span style={{ flex: 1 }}>PROJECTS</span>
        {focus.focus !== null
          ? <button onClick={() => onFocus(focus.focus)} style={{ ...btn, marginRight: 0 }}>✕ leave focus</button>
          : <React.Fragment>
              <button onClick={onAll} style={btn}>[all]</button>
              <button onClick={onNone} style={btn}>[none]</button>
              <button onClick={onDefault} style={{ ...btn, marginRight: 0 }}>[default]</button>
            </React.Fragment>}
      </div>
      {note && <div style={{ color: C.move, fontSize: 15, padding: '2px 0' }}>{note}</div>}
      {rows.map(r => {
        const shown = H.projectVisible(r, focus);
        const glyph = r.p1 && r.live === 0 ? '◇' : shown ? '■' : '□';
        return (
          <button key={r.key} onClick={() => click(r)} onDoubleClick={() => dbl(r)}
                  title={`${shown ? 'Hide' : 'Show'} (double-click to focus)`}
                  style={{ ...linkBtn, display: 'flex', width: '100%', gap: 8, fontSize: 17, padding: '1px 0',
                           color: shown ? (r.p1 ? C.p1 : C.text) : C.edge,
                           background: focus.focus === r.key ? C.edge : 'none' }}>
            <span>{glyph}</span>
            <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.label}</span>
            {r.live > 0 && <span style={{ color: shown ? C.move : C.edge }}>●{r.live}</span>}
            <span style={{ minWidth: 26, textAlign: 'right' }}>{r.total}</span>
          </button>
        );
      })}
    </div>
  );
}

function BackButton({ onClick, title, style }) {
  return (
    <button onClick={onClick} title={title}
            style={{ position: 'absolute', zIndex: 3, fontFamily: FONT, fontSize: 18, padding: '1px 10px', cursor: 'pointer',
                     background: '#061820e6', color: C.move, border: `1px solid ${C.edge}`, ...style }}>◀ BACK</button>
  );
}

// Copy to (spec LMF 006): Clipboard, Outbox, Map, Inbox. The selection is
// read when the menu opens, because clicking the menu clears it.
function CopyTo({ noteId, text, readerRef }) {
  const [open, setOpen] = React.useState(false);
  const [pending, setPending] = React.useState(null);   // { to, prompt, selection, choice }
  const [value, setValue] = React.useState('');
  const [map, setMap] = React.useState(null);
  const [busy, setBusy] = React.useState(false);
  const [result, setResult] = React.useState(null);
  const ticket = React.useRef(0);   // a slow map-list answer must not reopen a panel the operator left
  React.useEffect(() => { ticket.current++; setOpen(false); setPending(null); setResult(null); }, [noteId]);
  const selection = () => H.selectionWithin(window.getSelection && window.getSelection(), readerRef.current);

  const choose = (d, sel) => {
    const mine = ++ticket.current;
    setOpen(false); setResult(null); setValue(''); setMap(null); setPending(null);
    if (d.id === 'clipboard') {
      const out = H.clipboardText(text, sel);
      if (!navigator.clipboard) { setResult('not copied: this page has no clipboard access'); return; }
      navigator.clipboard.writeText(out).then(() => setResult(sel && sel.trim() ? 'copied the selection' : 'copied the note'))
        .catch(e => setResult(`not copied: ${e.message || 'the browser refused'}`));
      return;
    }
    if (d.id === 'map') {
      fetch('/api/sessionmaps').then(r => (r.ok ? r.json() : null)).then(list => {
        if (mine !== ticket.current) return;
        const choice = H.mapChoice(list);
        if (choice.kind === 'none') { setResult('not sent: no open session map'); return; }
        setMap(choice.kind === 'one' ? choice.id : choice.ids[0]);
        setPending({ to: d.id, prompt: d.prompt, selection: '', choice });
      }).catch(() => setResult('not sent: could not read the session maps'));
      return;
    }
    setPending({ to: d.id, prompt: d.prompt, selection: sel });
  };

  const send = () => {
    if (!pending || busy) return;
    setBusy(true);
    fetch('/api/reader/copy', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(H.copyRequest(pending.to, noteId, { selection: pending.selection, value, map })) })
      .then(r => r.json().catch(() => ({ ok: false, error: `answer ${r.status}` })))
      .then(res => { setResult(H.resultText(pending.to, res)); if (res && res.ok) setPending(null); })
      .catch(e => setResult(`not sent: ${e.message}`))
      .finally(() => setBusy(false));
  };

  const field = { fontFamily: FONT, fontSize: 16, background: C.bg, color: C.text, border: `1px solid ${C.edge}`, padding: '2px 6px' };
  return (
    <div style={{ position: 'relative' }}>
      <button onMouseDown={(e) => { e.preventDefault(); }} onClick={() => { setOpen(o => !o); setPending(p => (open ? p : null)); }}
              title="Copy this note somewhere" style={chipBtn}>COPY TO</button>
      {open && (
        <div style={{ position: 'absolute', right: 0, top: 26, zIndex: 4, background: '#061820f2', border: `1px solid ${C.edge}`, padding: 4, minWidth: 130 }}>
          {H.COPY_DESTINATIONS.map(d => (
            <button key={d.id} onMouseDown={(e) => { e.preventDefault(); choose(d, selection()); }}
                    style={{ ...linkBtn, display: 'block', width: '100%', textAlign: 'left' }}>{d.label}</button>
          ))}
        </div>
      )}
      {pending && (
        <div style={{ position: 'absolute', right: 0, top: 26, zIndex: 4, background: '#061820f2', border: `1px solid ${C.edge}`, padding: 8, width: 340, fontSize: 16 }}>
          <div style={{ color: C.move, marginBottom: 4 }}>
            {pending.to.toUpperCase()}{pending.selection ? ' · with the selection' : ''}
          </div>
          {pending.choice && pending.choice.kind === 'pick' && (
            <select value={map || ''} onChange={e => setMap(e.target.value)} style={{ ...field, width: '100%', marginBottom: 4 }}>
              {pending.choice.ids.map(id => <option key={id} value={id}>{id}</option>)}
            </select>
          )}
          <input autoFocus value={value} placeholder={pending.prompt} onChange={e => setValue(e.target.value)}
                 onKeyDown={e => { if (e.key === 'Enter') send(); if (e.key === 'Escape') setPending(null); }}
                 style={{ ...field, width: '100%', boxSizing: 'border-box' }} />
          <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
            <button onClick={send} disabled={busy} style={chipBtn}>{busy ? 'SENDING…' : 'SEND'}</button>
            <button onClick={() => { setPending(null); setResult(null); }} style={chipBtn}>CANCEL</button>
          </div>
          {result && <div style={{ marginTop: 6, color: result.startsWith('not ') ? C.hostile : C.move }}>{result}</div>}
        </div>
      )}
      {result && (
        <div onClick={() => setResult(null)} title="Dismiss"
             style={{ position: 'absolute', right: 0, top: 26, zIndex: 3, whiteSpace: 'nowrap', fontSize: 16, cursor: 'pointer',
                      color: result.startsWith('not ') ? C.hostile : C.move, background: '#061820e6', padding: '1px 6px',
                      display: pending ? 'none' : 'block' }}>{result}</div>
      )}
    </div>
  );
}

// The Reader: a note as text blocks. Never markup (see intel.js).
function ReaderView({ noteId, onOpen, canBack, onBack, refreshMs, onBrowse, onMap }) {
  const [state, setState] = React.useState({ text: null, error: null, links: [] });
  const readerRef = React.useRef(null);
  const browsing = !noteId || noteId === H.BROWSE;
  const mapping = H.isMapPage(noteId);
  const filing = H.isFilePage(noteId);
  React.useEffect(() => {
    if (browsing || mapping || filing) return;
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
  // During a scan the file changes as steps are agreed: re-read it quietly.
  // Same text keeps the same state (no re-render); a failed re-read keeps
  // what is showing. Never back to "reading…", so the scroll stays put.
  React.useEffect(() => {
    const url = !browsing && !mapping && !filing && refreshMs ? H.noteUrl('/api/vault/read', noteId, '.md') : null;
    if (!url) return;
    let alive = true;
    const t = setInterval(() => {
      fetch(url).then(r => (r.ok ? r.text() : null))
        .then(text => alive && text !== null && setState(s => (s.text === text ? s : { ...s, text, error: null })))
        .catch(() => {});
    }, refreshMs);
    return () => { alive = false; clearInterval(t); };
  }, [noteId, refreshMs]);

  if (browsing) return <VaultBrowser onOpen={onOpen} canBack={canBack} onBack={onBack} onMap={onMap} />;
  if (mapping) return <SessionMapView mapId={H.mapIdOf(noteId)} onOpen={onOpen} onMap={onMap} canBack={canBack} onBack={onBack} onBrowse={onBrowse} />;
  if (filing) return <FileView fileId={H.fileIdOf(noteId)} canBack={canBack} onBack={onBack} onBrowse={onBrowse} />;
  return (
    <div ref={readerRef} className="holo-scroll" style={{ height: '100%', overflowY: 'auto', padding: '40px 28px 28px', fontSize: 20, lineHeight: 1.35 }}>
      {canBack && <BackButton onClick={onBack} title="Back to the previous note" style={{ top: 8, left: 12 }} />}
      <div style={{ position: 'absolute', zIndex: 3, top: 8, right: 14, display: 'flex', gap: 8 }}>
        {state.text !== null && <CopyTo noteId={noteId} text={state.text} readerRef={readerRef} />}
        {onMap && <button onClick={() => onMap()} title="This session's map" style={chipBtn}>MAP</button>}
        {onBrowse && <button onClick={onBrowse} title="Browse the vault" style={chipBtn}>BROWSE</button>}
      </div>
      <div style={{ color: C.dim, fontSize: 16, marginBottom: 10 }}>{noteId}</div>
      {state.error && <div style={{ color: C.hostile }}>{state.error}</div>}
      {state.text === null && !state.error && <div style={{ color: C.dim }}>reading…</div>}
      {state.text !== null && H.filesIn(state.text).map(f => (
        <button key={f} onClick={() => onOpen(H.filePage(f))} title={f} style={{ ...linkBtn, fontSize: 22, color: C.body }}>▣ OPEN {H.fileName(f)}</button>
      ))}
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

// A file beside the vault: a PDF in the browser's own viewer, an image fitted
// to the width, or plain text. It is fetched first, so a missing or refused
// file says so in words instead of showing a broken frame.
function FileView({ fileId, canBack, onBack, onBrowse }) {
  const url = H.fileUrl(fileId);
  const kind = H.fileKind(fileId);
  const [state, setState] = React.useState({ src: null, text: null, error: null });
  React.useEffect(() => {
    let alive = true, src = null;
    setState({ src: null, text: null, error: null });
    fetch(url).then(async r => {
      if (!r.ok) throw new Error((await r.text()) || `read failed (${r.status})`);
      const got = kind === 'text' ? { text: await r.text(), src: null } : { text: null, blob: await r.blob() };
      if (!alive) return;
      if (got.blob) src = URL.createObjectURL(got.blob);
      setState({ src, text: got.text, error: null });
    }).catch(e => alive && setState({ src: null, text: null, error: e.message }));
    return () => { alive = false; if (src) URL.revokeObjectURL(src); };
  }, [url]);
  const pad = { flex: 1, minHeight: 0, overflow: 'auto', padding: '0 28px 28px' };
  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column', paddingTop: 40, fontSize: 20 }}>
      {canBack && <BackButton onClick={onBack} title="Back to the previous note" style={{ top: 8, left: 12 }} />}
      <div style={{ position: 'absolute', zIndex: 3, top: 8, right: 14, display: 'flex', gap: 8 }}>
        <a href={url} target="_blank" rel="noopener" title="Open in its own browser tab" style={{ ...chipBtn, textDecoration: 'none' }}>TAB</a>
        <a href={url} download={H.fileName(fileId)} title="Save to this computer's Downloads" style={{ ...chipBtn, textDecoration: 'none' }}>SAVE</a>
        {onBrowse && <button onClick={onBrowse} title="Browse the vault" style={chipBtn}>BROWSE</button>}
      </div>
      <div style={{ color: C.dim, fontSize: 16, padding: '0 28px 6px' }}>{fileId}</div>
      {state.error && <div style={{ color: C.hostile, padding: '0 28px' }}>{state.error}</div>}
      {!state.error && !state.src && state.text === null && <div style={{ color: C.dim, padding: '0 28px' }}>reading…</div>}
      {state.src && kind === 'pdf' && <iframe src={state.src} title={H.fileName(fileId)} style={{ flex: 1, width: '100%', border: 'none', background: '#fff' }} />}
      {state.src && kind === 'image' && <div className="holo-scroll" style={pad}><img src={state.src} alt={H.fileName(fileId)} style={{ maxWidth: '100%', display: 'block' }} /></div>}
      {state.text !== null && <pre className="holo-scroll" style={{ ...pad, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontFamily: 'ui-monospace, monospace', fontSize: 15 }}>{state.text}</pre>}
    </div>
  );
}

const chipBtn = { fontFamily: FONT, fontSize: 16, padding: '1px 8px', cursor: 'pointer', background: C.bg, color: C.move, border: `1px solid ${C.edge}` };

// The vault browser: folders of notes, newest first, opening in the Reader.
// Private, dot and backup folders never appear (holotable/vault_tree.py).
// Which folders are open is remembered on this screen.
function VaultBrowser({ onOpen, canBack, onBack, onMap }) {
  const [tree, setTree] = React.useState({ data: null, error: null });
  const [filter, setFilter] = React.useState('');
  const [open, setOpen] = React.useState(() => {
    try { return JSON.parse(localStorage.getItem('holotable-browse-open') || '{}') || {}; } catch { return {}; }
  });
  const [files, setFiles] = React.useState([]);
  const load = React.useCallback(() => {
    fetch('/api/files').then(r => (r.ok ? r.json() : { folders: [] })).then(d => setFiles(d.folders || [])).catch(() => setFiles([]));
    fetch('/api/vault/tree').then(r => { if (!r.ok) throw new Error(`tree failed (${r.status})`); return r.json(); })
      .then(d => setTree({ data: d, error: null })).catch(e => setTree({ data: null, error: e.message }));
  }, []);
  React.useEffect(load, [load]);
  const toggle = (path) => setOpen(o => {
    const next = { ...o, [path]: !o[path] };
    try { localStorage.setItem('holotable-browse-open', JSON.stringify(next)); } catch {}
    return next;
  });
  const q = filter.trim().toLowerCase();
  const folders = tree.data ? tree.data.folders.map(f => ({ ...f, notes: q ? f.notes.filter(n => n.id.toLowerCase().includes(q)) : f.notes }))
                                                 .filter(f => !q || f.notes.length) : [];
  return (
    <div className="holo-scroll" style={{ height: '100%', overflowY: 'auto', padding: '40px 28px 28px', fontSize: 20, lineHeight: 1.35 }}>
      {canBack && <BackButton onClick={onBack} title="Back to the previous note" style={{ top: 8, left: 12 }} />}
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 10 }}>
        <span style={{ color: C.dim, fontSize: 16 }}>VAULT</span>
        <input value={filter} onChange={e => setFilter(e.target.value)} placeholder="filter by name…" aria-label="Filter notes by name"
               style={{ flex: 1, fontFamily: FONT, fontSize: 18, background: C.panel, color: C.text, border: `1px solid ${C.edge}`, padding: '1px 6px' }} />
        <button onClick={load} title="Reload the folder list" style={chipBtn}>↻</button>
        {onMap && <button onClick={() => onMap()} title="This session's map" style={chipBtn}>MAP</button>}
      </div>
      {tree.error && <div style={{ color: C.hostile }}>{tree.error}</div>}
      {!tree.data && !tree.error && <div style={{ color: C.dim }}>reading…</div>}
      {folders.map(f => {
        const shown = q || open[f.path];
        return (
          <div key={f.path}>
            <button onClick={() => toggle(f.path)} style={{ ...linkBtn, color: C.text }}>
              {shown ? '▾' : '▸'} {f.name} <span style={{ color: C.dim }}>({f.notes.length})</span>
            </button>
            {shown && f.notes.map(n => (
              <button key={n.id} onClick={() => onOpen(n.id)} title={n.id} style={{ ...linkBtn, paddingLeft: 22 }}>{n.name}</button>
            ))}
          </div>
        );
      })}
      {files.length > 0 && <div style={{ color: C.dim, fontSize: 16, margin: '16px 0 4px' }}>FILES OUTSIDE THE VAULT</div>}
      {files.map(f => {
        const hits = q ? f.files.filter(x => x.id.toLowerCase().includes(q)) : f.files;
        if (!hits.length) return null;
        const key = `files:${f.path}`, shown = q || open[key];
        return (
          <div key={key}>
            <button onClick={() => toggle(key)} style={{ ...linkBtn, color: C.text }}>
              {shown ? '▾' : '▸'} {f.name} <span style={{ color: C.dim }}>({hits.length})</span>
            </button>
            {shown && hits.map(x => (
              <button key={x.id} onClick={() => onOpen(H.filePage(x.id))} title={x.id} style={{ ...linkBtn, paddingLeft: 22 }}>{x.name}</button>
            ))}
          </div>
        );
      })}
    </div>
  );
}

// The session map (spec 2026-12-11-session-map-reader-design.md): the
// current chat's map by default, earlier maps one click away. A linked line
// opens its note and shows the task's next step; on an open map, a line with
// no task is marked: the close sweep will send it to the inbox. Read-only.
const MAP_REFRESH_MS = 5000;
function SessionMapView({ mapId, onOpen, onMap, canBack, onBack, onBrowse }) {
  const [list, setList] = React.useState(null);
  const [map, setMap] = React.useState({ data: null, error: null });
  // The list, and which map is current, can change under the page (a new
  // chat starts a map; close sweeps one): on the default page, re-read it too.
  React.useEffect(() => {
    let alive = true;
    const load = (quiet) => fetch('/api/sessionmaps').then(r => { if (!r.ok) throw new Error(`maps failed (${r.status})`); return r.json(); })
      .then(d => alive && setList(l => (l && JSON.stringify(l) === JSON.stringify(d) ? l : d)))
      .catch(e => alive && !quiet && setMap({ data: null, error: e.message }));
    load(false);
    const t = mapId ? null : setInterval(() => load(true), MAP_REFRESH_MS);
    return () => { alive = false; if (t) clearInterval(t); };
  }, [mapId]);
  const shown = mapId || (list && list.current);
  const live = H.isLive(mapId, list);
  React.useEffect(() => {
    if (!shown) return;
    let alive = true;
    const url = `/api/sessionmaps/${encodeURIComponent(shown)}`;
    const load = (quiet) => fetch(url).then(r => { if (!r.ok) throw new Error(r.status === 404 ? 'map not found' : `map failed (${r.status})`); return r.json(); })
      // Same text keeps the same state: no re-render, the scroll stays put.
      .then(d => alive && setMap(m => (m.data && JSON.stringify(m.data) === JSON.stringify(d) ? m : { data: d, error: null })))
      .catch(e => alive && !quiet && setMap({ data: null, error: e.message }));
    setMap({ data: null, error: null });
    load(false);
    const t = live ? setInterval(() => load(true), MAP_REFRESH_MS) : null;
    return () => { alive = false; if (t) clearInterval(t); };
  }, [shown, live]);

  const m = map.data;
  return (
    <div className="holo-scroll" style={{ height: '100%', overflowY: 'auto', padding: '40px 28px 28px', fontSize: 20, lineHeight: 1.35 }}>
      {canBack && <BackButton onClick={onBack} title="Back to the previous note" style={{ top: 8, left: 12 }} />}
      {onBrowse && <button onClick={onBrowse} title="Browse the vault" style={{ ...chipBtn, position: 'absolute', zIndex: 3, top: 8, right: 14 }}>BROWSE</button>}
      <div style={{ color: C.dim, fontSize: 16, marginBottom: 6 }}>
        SESSION MAP {m ? m.id : ''}{m && <span style={{ color: m.status === 'open' ? C.move : C.dim }}> · {m.status.toUpperCase()}</span>}
        {m && m.updated && <span> · updated {m.updated}</span>}
      </div>
      {list && list.maps.length > 1 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
          {list.maps.map(x => (
            <button key={x.id} onClick={() => onMap(x.id === list.current ? null : x.id)} title={`${x.id} (${x.status})`}
                    style={{ ...chipBtn, fontSize: 14, color: x.id === shown ? C.bg : (x.status === 'open' ? C.move : C.text),
                             background: x.id === shown ? C.move : C.bg }}>{x.id}</button>
          ))}
        </div>
      )}
      {map.error && <div style={{ color: C.hostile }}>{map.error}</div>}
      {list && !list.current && <div style={{ color: C.dim }}>No session maps yet.</div>}
      {!m && !map.error && list && list.current && <div style={{ color: C.dim }}>reading…</div>}
      {m && H.MAP_SECTIONS.map(name => (
        <div key={name}>
          <div style={{ color: C.move, fontSize: 24, margin: '14px 0 6px' }}>{name.toUpperCase()}</div>
          {m.sections[name].length === 0 && <div style={{ color: C.dim }}>—</div>}
          {m.sections[name].map((line, i) => (
            <div key={i} style={{ margin: '4px 0', paddingLeft: 14, color: name === 'Done' ? C.dim : C.text }}>
              <div style={{ whiteSpace: 'pre-wrap' }}>
                • {H.lineRuns(line.text, line.links).map((r, j) => r.kind === 'text' ? <span key={j}>{r.text}</span>
                    : r.id ? <button key={j} onClick={() => onOpen(r.id)} title={r.id} style={{ ...linkBtn, display: 'inline', fontSize: 20 }}>{r.label}</button>
                    : <span key={j} title="unresolved link" style={{ color: C.grey }}>{r.label}</span>)}
                {line.loose && <span title="No task: the close sweep sends this line to the inbox"
                                     style={{ color: C.body, fontSize: 15, marginLeft: 10 }}>→ INBOX AT CLOSE</span>}
              </div>
              {name !== 'Done' && H.lineSteps(line.links).map(s => (
                <div key={s.id} style={{ paddingLeft: 18, fontSize: 17, color: s.hold ? C.body : C.move }}>
                  {s.hold ? '⏳' : 'NEXT ▸'} {s.text}
                </div>
              ))}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

const linkBtn = { display: 'block', background: 'none', border: 'none', color: C.move, fontFamily: FONT, fontSize: 18, cursor: 'pointer', padding: '2px 0', textAlign: 'left' };

// Intel: brief first, with the measured reasons ("why is this red?").
function IntelPanel({ id, contact, onClose, onElaborate, onSelect, onScan }) {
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
    <div data-map-occluder style={{ position: 'absolute', right: 14, bottom: 40, width: 380, maxHeight: '70%', overflowY: 'auto',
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
      <div style={{ display: 'flex', gap: 24, marginTop: 10 }}>
        {intel.data && <button onClick={() => onElaborate(id)} style={{ ...linkBtn, fontSize: 20 }}>ELABORATE ▸</button>}
        {H.scanCommand(id) && <button onClick={() => onScan(id)} title="Break this task into steps with Claude in Spellbook"
                                      style={{ ...linkBtn, fontSize: 20 }}>SCAN ▸</button>}
      </div>
    </div>
  );
}

// Top-bar search (phase 1, grep): type, pick a result, its node is selected
// on both maps. Esc or ✕ clears and re-centres the maps; the selection stays.
function SearchBox({ onPick, onClear, onResults }) {
  const [q, setQ] = React.useState('');
  const [results, setResults] = React.useState([]);
  const [resultsFor, setResultsFor] = React.useState('');   // the query that produced `results`
  const [cursor, setCursor] = React.useState(-1);
  const [open, setOpen] = React.useState(false);
  const seq = React.useRef(0);
  React.useEffect(() => {
    const query = q.trim();
    const mine = ++seq.current;   // also retires any answer still on its way for an older query
    if (!query) { setResults([]); setResultsFor(''); setCursor(-1); return; }
    const t = setTimeout(() => {
      // A late answer never reopens the list: opening is the box's own (typing, focus, arrows).
      fetchSearch(query).then(d => { if (mine === seq.current) { setResults(d.results || []); setResultsFor(query); setCursor(-1); } })
        .catch(() => { if (mine === seq.current) { setResults([]); setResultsFor(query); } });
    }, 200);
    return () => clearTimeout(t);
  }, [q]);
  // Results that belong to the query in the box stay lit on the maps.
  React.useEffect(() => { onResults(resultsFor && resultsFor === q.trim() ? results.map(r => r.id) : []); },
                  [results, resultsFor, q]);
  const clear = () => { seq.current++; setQ(''); setResults([]); setResultsFor(''); setCursor(-1); setOpen(false); onClear(); };
  const pick = (r) => { setOpen(false); onPick(r.id); };
  const onKey = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); clear(); return; }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault(); setOpen(true);
      setCursor(c => H.moveCursor(c, results.length, e.key === 'ArrowDown' ? 1 : -1));
    } else if (e.key === 'Enter') {
      const r = H.enterPick(results, resultsFor, q, cursor);
      if (r) pick(r);
    }
  };
  return (
    <span style={{ position: 'relative', display: 'flex', alignItems: 'center', minWidth: 0, flexShrink: 1 }}>
      <input value={q} placeholder="search" spellCheck={false}
             onChange={e => { setQ(e.target.value); setOpen(true); }} onKeyDown={onKey}
             onFocus={() => setOpen(true)} onBlur={() => setOpen(false)}
             style={{ fontFamily: FONT, fontSize: 16, width: 170, minWidth: 60, flexShrink: 1, background: C.panel, color: C.text,
                      border: `1px solid ${C.edge}`, padding: '1px 6px', outline: 'none' }} />
      {q && <button onClick={clear} title="clear search and re-centre the maps"
                    style={{ ...linkBtn, display: 'inline', fontSize: 16, color: C.dim, marginLeft: 4 }}>✕</button>}
      {open && q.trim() && (
        <div style={{ position: 'absolute', top: 28, left: 0, width: 520, maxHeight: 420, overflowY: 'auto', zIndex: 20,
                      background: C.panel, border: `1px solid ${C.edge}`, fontSize: 16 }}>
          {resultsFor !== q.trim()
            ? <div style={{ padding: '4px 8px', color: C.dim }}>searching…</div>
            : results.length === 0 && <div style={{ padding: '4px 8px', color: C.dim }}>no matches</div>}
          {results.map((r, i) => (
            <div key={r.id} onMouseDown={(e) => { e.preventDefault(); pick(r); }} onMouseEnter={() => setCursor(i)}
                 style={{ padding: '3px 8px', cursor: 'pointer', background: i === cursor ? C.edge : 'transparent' }}>
              <div style={{ color: C.text }}>{r.label}{r.project ? <span style={{ color: C.dim }}> · {r.project}</span> : null}</div>
              {r.line && <div style={{ color: C.dim, fontSize: 14, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.line}</div>}
            </div>
          ))}
        </div>
      )}
    </span>
  );
}

// The inbox notification: a counter that stands out while something new has
// arrived. Opening the dropdown is looking: it marks everything up to the
// newest entry as seen, on every screen. New only by default, ALL by toggle.
// Entries are text, never markup.
const INBOX_POLL_MS = 30000;
function InboxButton({ onOpenNote }) {
  const [feed, setFeed] = React.useState(null);
  const [open, setOpen] = React.useState(false);
  const [showAll, setShowAll] = React.useState(false);
  const [snapshot, setSnapshot] = React.useState(null);   // what was new when opened: stays marked while open
  const load = React.useCallback(() => {
    fetch('/api/inbox').then(r => (r.ok ? r.json() : null)).then(d => d && setFeed(d)).catch(() => {});
  }, []);
  React.useEffect(() => { load(); const t = setInterval(load, INBOX_POLL_MS); return () => clearInterval(t); }, [load]);
  React.useEffect(() => {
    if (!open) return;
    const esc = (e) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [open]);
  const toggle = () => {
    if (open) { setOpen(false); return; }
    setSnapshot(feed); setShowAll(!(feed && feed.new > 0)); setOpen(true);
    const through = H.seenThrough(feed);
    if (through) {
      fetch('/api/inbox/seen', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ through }) })
        .then(r => (r.ok ? load() : null)).catch(() => {});
    }
  };
  const b = H.inboxBadge(feed);
  const items = H.inboxShown(snapshot, showAll);
  return (
    <span style={{ position: 'relative' }}>
      <button onClick={toggle} title="Inbox: new captures stand out until you open this"
              style={{ fontFamily: FONT, fontSize: 16, padding: '1px 8px', cursor: 'pointer', background: b.fresh ? C.edge : 'transparent',
                       color: b.fresh ? C.body : C.dim, border: `1px solid ${b.fresh ? C.body : C.edge}` }}>
        INBOX {b.total === null ? '?' : b.total}{b.fresh > 0 && ` · ${b.fresh} NEW`}
      </button>
      {open && (
        <div style={{ position: 'absolute', right: 0, top: 30, zIndex: 20, width: 560, maxHeight: '60vh', overflowY: 'auto',
                      background: C.panel, border: `1px solid ${C.edge}`, padding: 10, fontSize: 18 }} className="holo-scroll">
          <div style={{ display: 'flex', gap: 8, marginBottom: 8, alignItems: 'center' }}>
            <span style={{ color: C.dim }}>{showAll ? 'ALL ENTRIES' : 'NEW SINCE YOU LAST LOOKED'}</span>
            <span style={{ flex: 1 }} />
            <button onClick={() => setShowAll(v => !v)} style={chipBtn}>{showAll ? 'NEW' : `ALL (${snapshot ? snapshot.items.length : 0})`}</button>
            <button onClick={() => setOpen(false)} title="Close" style={chipBtn}>✕</button>
          </div>
          {items.length === 0 && <div style={{ color: C.dim }}>{showAll ? 'The inbox is empty.' : 'Nothing new.'}</div>}
          {items.map((it, i) => (
            <div key={i} style={{ padding: '4px 0', borderTop: i ? `1px solid ${C.edge}` : 'none', color: it.new ? C.text : C.dim }}>
              <div style={{ fontSize: 15, color: C.dim }}>
                {it.new && <span style={{ color: C.body }}>● </span>}{it.ts || 'no time'}{it.who ? ` · ${it.who}` : ''}
              </div>
              <div style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{it.text}</div>
              {it.open && <button onClick={() => { setOpen(false); onOpenNote(it.open); }} style={linkBtn}>{it.open} ▸</button>}
            </div>
          ))}
        </div>
      )}
    </span>
  );
}

function TopBar({ payload, health, mode, onMode, adls, onAdlDone, search, inbox }) {
  const services = health ? health.services : [];
  const fl = payload ? payload.flotsam : null;
  return (
    // Wraps on a narrow window rather than cutting off the service lights: a
    // health light that silently falls off the edge is a quiet HUD failure.
    <div style={{ minHeight: 34, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12, padding: '0 12px',
                  borderBottom: `1px solid ${C.edge}`, fontSize: 18, color: C.dim }}>
      <span style={{ color: C.text, letterSpacing: 3 }}>HOLOTABLE</span>
      {window.COCKPIT_ENV === 'dev' && <span style={{ color: C.hostile, border: `1px solid ${C.hostile}`, padding: '0 6px' }}>DEV</span>}
      {search}
      <span style={{ display: 'flex', gap: 4 }}>
        {MODES.map(m => (
          <button key={m.id} onClick={() => onMode(m.id)}
                  style={{ fontFamily: FONT, fontSize: 16, padding: '1px 8px', cursor: 'pointer',
                           background: mode === m.id ? C.edge : 'transparent', color: mode === m.id ? C.move : C.dim,
                           border: `1px solid ${mode === m.id ? C.move : C.edge}` }}>{m.label}</button>
        ))}
      </span>
      {adls.length > 0 && (
        <span style={{ display: 'flex', gap: 4, alignItems: 'center' }} title="ADLs due: click one when done">
          <span style={{ color: C.body }}>ADL</span>
          {adls.map(t => (
            <button key={t} onClick={() => onAdlDone(t)}
                    style={{ fontFamily: FONT, fontSize: 16, padding: '1px 8px', cursor: 'pointer',
                             background: 'transparent', color: C.body, border: `1px solid ${C.edge}` }}>{t}</button>
          ))}
        </span>
      )}
      <span style={{ flex: 1 }} />
      <span title="derelicts: more than 14 days overdue">
        {fl ? `${fl.derelicts} derelicts` : '…'}
      </span>
      {inbox}
      <span style={{ display: 'flex', gap: 8, flexShrink: 0 }}>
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
  const { data: adlData } = usePoll(fetchAdls, 30000);
  // ADLs marked done since the last poll: hidden at once, forgotten when Marlin answers again.
  const [adlDone, setAdlDone] = React.useState([]);
  React.useEffect(() => { setAdlDone([]); }, [adlData]);
  const adls = adlDone.reduce(H.withoutAdl, H.adlTitles(adlData));
  const onAdlDone = (title) => { markAdlDone(title); setAdlDone(d => [...d, title]); };
  const [modeOverride, setModeOverride] = React.useState(null);
  // Target list: opened and closed only by the operator's tap, never by a poll.
  const [targetsOpen, setTargetsOpen] = React.useState(false);
  const [spellbook, setSpellbook] = React.useState({ port: null, path: null });
  const spellbookSrc = H.spellbookUrl(spellbook.port, spellbook.path);

  React.useEffect(() => {
    fetch('/api/operator').then(r => r.ok ? r.json() : null)
      .then(d => d && setSpellbook({ port: d.ttyd_port, path: d.spellbook_path })).catch(() => {});
  }, []);
  React.useEffect(() => { dispatch({ type: 'dataRefreshed' }); }, [data]);
  React.useEffect(() => {
    // Esc deselects, except while typing in a field (the search box clears itself).
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      const t = e.target;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
      dispatch({ type: 'deselect' });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Keep the last good map when a poll fails, and say so: never blank.
  // Memoised, so a stale map isn't rebuilt (and both scenes redrawn) every render.
  const payload = React.useMemo(() => (data && error
    ? { ...data, stale: true, stale_reason: [data.stale_reason, 'map fetch failed'].filter(Boolean).join('; ') }
    : data), [data, error]);

  // What the maps show: the operator's toggles, saved as overrides only.
  // Storage can throw (private mode, quota), so both directions are guarded.
  const [focus, setFocus] = React.useState(() => {
    try { return H.parseSaved(localStorage.getItem(FOCUS_KEY)); } catch (_) { return H.emptyFocus(); }
  });
  React.useEffect(() => { try { localStorage.setItem(FOCUS_KEY, H.serializeFocus(focus)); } catch (_) { /* unsaved, still works */ } }, [focus]);
  // Memoised, so every hook below can list it honestly as a dependency.
  const contacts = React.useMemo(() => (payload ? payload.contacts : []), [payload]);
  const rows = React.useMemo(() => H.projectRows(payload && payload.projects, contacts), [payload, contacts]);
  // The active search's results: kept on both maps until the search is cleared.
  const [litIds, setLitIds] = React.useState([]);
  const litKey = litIds.join('\n');
  const lit = React.useMemo(() => new Set(litIds), [litKey]);
  const battle = React.useMemo(() => H.battleView(contacts, rows, focus, win.selected, lit), [contacts, rows, focus, win.selected, lit]);
  const engagement = React.useMemo(() => ({ contacts: H.engagementView(contacts, focus, win.selected, lit), markers: [] }),
                                    [contacts, focus, win.selected, lit]);
  // A focused project that leaves the data (completed, renamed): end the
  // focus and say why, rather than pan to empty space. The note stays until
  // the operator next uses the index or a legend.
  const lost = payload ? H.focusLost(focus, rows) : false;
  const [lostNote, setLostNote] = React.useState(null);
  React.useEffect(() => {
    if (!lost) return;
    setLostNote(`${focus.focus} left the map, focus ended`);
    setFocus(f => ({ ...f, focus: null }));
  }, [lost]);
  const act = (fn) => { setLostNote(null); setFocus(fn); };
  // A project's name clicked on the battle plan: focus it and open its intel
  // (or, on the focused one, leave focus).
  const projectClicked = (key) => {
    const r = H.projectClick(focus, key);
    act(() => r.focus);
    select(r.selected);
  };
  // Keyed on the numbers, not the object, so selecting a contact while
  // focused doesn't re-pan the camera.
  const fa = focus.focus === null || lost ? null : (battle.anchors[focus.focus] || H.projectAnchor(focus.focus));
  const fx = fa ? fa.x : null, fy = fa ? fa.y : null;
  const focusTarget = React.useMemo(() => (fx === null ? null : { x: fx, y: fy }), [fx, fy]);
  const toggleLayer = (kind, layer) => act(f => H.toggleLayer(f, kind, layer));
  // Count Marlin's state polls, so a clicked mode can expire on the next one.
  const pollSeq = React.useRef(0);
  const seenState = React.useRef(null);
  if (marlinState !== seenState.current) { seenState.current = marlinState; pollSeq.current += 1; }
  const mode = H.shownMode(marlinState && marlinState.mode, pollSeq.current, modeOverride);
  const onMode = (id) => { setModeOverride({ mode: id, seq: pollSeq.current }); postMarlinMode(encodeURIComponent(id)).catch(() => {}); };
  const select = (id) => dispatch(id ? { type: 'select', id } : { type: 'deselect' });
  // Tell the cockpit what is on screen, so Claude in Spellbook can see it
  // (/marlin-look). Ids only; the server keeps it in memory, never the vault.
  React.useEffect(() => {
    fetch('/api/holotable/view', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reader: (win.readerNote && !H.isPage(win.readerNote)) ? win.readerNote : null, selected: win.selected || null,
                             focus: focus.focus || null, hero: win.hero }),
    }).catch(() => {});
  }, [win.readerNote, win.selected, focus.focus, win.hero]);

  // Search camera commands, numbered so the same command can repeat.
  const [camera, setCamera] = React.useState(null);
  const searchPick = (id) => { select(id); setCamera(c => ({ kind: 'to', id, seq: (c ? c.seq : 0) + 1 })); };
  const searchClear = () => setCamera(c => ({ kind: 'reset', seq: (c ? c.seq : 0) + 1 }));
  const openReader = (id) => dispatch({ type: 'openReader', noteId: id });
  const followLink = (id) => dispatch({ type: 'followLink', noteId: id });
  const mapBack = win.selTrail.length > 0 && (
    <BackButton onClick={() => dispatch({ type: 'selectBack' })} title="Back to the previous contact" style={{ top: 8, right: 14 }} />);
  const contact = payload && win.selected ? payload.contacts.find(c => c.id === win.selected) : null;

  // Scan view: Spellbook and the Reader share the hero space under a header
  // line; the maps take the tile column. Frames move, never remount.
  const arr = H.arrangement(win);
  const SCAN_BAR = 30;
  const slot = (name) => {
    const h = arr.heroes.indexOf(name);
    if (h >= 0) {
      const top = win.scan ? SCAN_BAR : 0;
      if (arr.heroes.length === 1) return { left: 0, top, width: '78%', height: `calc(100% - ${top}px)` };
      return { left: h ? 'calc(39% + 3px)' : 0, top, width: 'calc(39% - 3px)', height: `calc(100% - ${top}px)` };
    }
    const i = arr.tiles.indexOf(name), n = arr.tiles.length, pct = 100 / n;
    return { left: 'calc(78% + 6px)', top: `calc(${i * pct}% + ${i ? 3 : 0}px)`, width: 'calc(22% - 6px)', height: `calc(${pct}% - 4px)` };
  };
  const startScan = (id) => {
    const cmd = H.scanCommand(id);
    if (!cmd) return;
    // Copying needs a secure origin (localhost is; a LAN IP is not). The
    // header always shows the command too, selectable, so a failed copy costs nothing.
    try { navigator.clipboard.writeText(cmd).catch(() => {}); } catch (_) { /* header fallback */ }
    dispatch({ type: 'startScan', noteId: id });
  };
  const scanCmd = win.scan ? H.scanCommand(win.scan.noteId) : null;
  const scanned = win.scan && payload ? payload.contacts.find(c => c.id === win.scan.noteId) : null;
  const frame = (name, child) => {
    const hero = arr.heroes.includes(name);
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
      <TopBar payload={payload} health={health} mode={mode} onMode={onMode} adls={adls} onAdlDone={onAdlDone}
              search={<SearchBox onPick={searchPick} onClear={searchClear} onResults={setLitIds} />}
              inbox={<InboxButton onOpenNote={openReader} />} />
      <div style={{ position: 'relative', flex: 1, margin: 6 }}>
        {win.scan && (
          <div style={{ position: 'absolute', left: 0, top: 0, width: '78%', height: SCAN_BAR - 4, display: 'flex', alignItems: 'center',
                        gap: 10, fontSize: 18, color: C.dim, borderBottom: `1px solid ${C.edge}`, overflow: 'hidden', whiteSpace: 'nowrap' }}>
            <span style={{ color: C.move }}>SCANNING</span>
            <span style={{ color: C.text, overflow: 'hidden', textOverflow: 'ellipsis' }}>{scanned ? scanned.label : win.scan.noteId}</span>
            <span>· paste into Claude in Spellbook:</span>
            <span style={{ color: C.text, userSelect: 'all' }}>{scanCmd}</span>
            <span style={{ flex: 1 }} />
            <button onClick={() => dispatch({ type: 'endScan' })} style={{ ...linkBtn, display: 'inline', fontSize: 18, color: C.dim }}>✕ end scan view</button>
          </div>
        )}
        {frame('spellbook', () => spellbookSrc
          ? <iframe src={spellbookSrc} title="Spellbook" style={{ width: '100%', height: '100%', border: 'none', background: '#000' }} />
          : <div style={{ padding: 20, color: C.dim }}>Resolving operator…</div>)}
        {frame('engagement', (hero) => (
          <React.Fragment>
            <ForecastLine payload={payload} error={error} hero={hero} open={targetsOpen} onToggle={() => setTargetsOpen(o => !o)} />
            {hero && targetsOpen && <TargetList rows={H.targetRows(payload)} onSelect={select} />}
            <MapView kind="engagement" payload={payload} view={engagement} live={hero} selected={win.selected} onSelect={select} camera={camera} />
            {hero && mapBack}
            {payload && payload.contacts.length === 0 && (
              <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', color: C.dim, fontSize: 24, pointerEvents: 'none' }}>
                No contacts in range
              </div>
            )}
            {hero && <Legend kind="engagement" focus={focus} onToggle={toggleLayer} />}
          </React.Fragment>
        ))}
        {frame('battle', (hero) => (
          <React.Fragment>
            {hero && <div data-map-occluder style={{ position: 'absolute', top: 8, left: 14, fontSize: 22, color: C.dim, zIndex: 2, pointerEvents: 'none' }}>BATTLE PLAN · by project</div>}
            <MapView kind="battle" payload={payload} view={battle} live={hero} selected={win.selected} onSelect={select}
                     onProjectClick={projectClicked} focusTarget={focusTarget} camera={camera} />
            {hero && mapBack}
            {hero && (
              <ProjectIndex rows={rows} focus={focus} note={lostNote}
                            onToggle={(row) => act(f => H.toggleProject(f, row))}
                            onFocus={(key) => act(f => H.focusProject(f, key))}
                            onAll={() => act(f => H.showAll(f, rows))}
                            onNone={() => act(f => H.showNone(f, rows))}
                            onDefault={() => act(H.emptyFocus())} />
            )}
            {hero && <Legend kind="battle" focus={focus} onToggle={toggleLayer} />}
          </React.Fragment>
        ))}
        {frame('reader', (hero) => <ReaderView noteId={win.readerNote} onOpen={followLink} refreshMs={win.scan ? 2000 : 0} onBrowse={() => dispatch({ type: 'browseVault' })}
                                                onMap={(id) => dispatch({ type: 'openMap', id: id || null })}
                                                canBack={hero && win.readerTrail.length > 0} onBack={() => dispatch({ type: 'readerBack' })} />)}
        {win.selected && !win.scan && (win.hero === 'engagement' || win.hero === 'battle') && (
          <div style={{ position: 'absolute', left: 0, top: 0, width: '78%', height: '100%', pointerEvents: 'none' }}>
            <div style={{ pointerEvents: 'auto' }}>
              <IntelPanel id={win.selected} contact={contact} onClose={() => select(null)} onElaborate={openReader} onSelect={select} onScan={startScan} />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(<Holotable />);
