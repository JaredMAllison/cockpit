// holotable-ui/phone-page.js — the look-only phone page. Reads, never writes.
//
// Security: vault text is untrusted. Everything is a React text child, which
// React escapes; no raw HTML anywhere (tests/test_phone_page.py checks).
(function () {
  const H = window.Holo, h = React.createElement;
  const { useState, useEffect, useRef, useCallback } = React;
  const TITLE = { map: 'MAP', engagement: 'ENGAGEMENT', battle: 'BATTLE PLAN', reader: 'READER' };
  const LAST = 'holotable.phone.last';
  const go = (hash) => { window.location.hash = hash; };
  const openNote = (id) => go(H.noteHash(id));
  const getJson = (url) => fetch(url).then(r => { if (!r.ok) throw new Error(`${r.status}`); return r.json(); });

  // Poll while the page is showing, and at once when the phone wakes. A failed
  // read keeps the last good answer and says so: never a blank screen.
  function useData(url, ms, on = true) {
    const [s, set] = useState({ data: null, error: null, at: null });
    useEffect(() => {
      if (!url || !on) return;
      let alive = true;
      const run = () => { if (document.hidden) return;
        getJson(url).then(data => alive && set({ data, error: null, at: new Date() }), error => alive && set(p => ({ ...p, error }))); };
      run();
      const t = ms ? setInterval(run, ms) : null;
      document.addEventListener('visibilitychange', run);
      return () => { alive = false; clearInterval(t); document.removeEventListener('visibilitychange', run); };
    }, [url, ms, on]);
    return s;
  }

  function Runs({ text, resolve }) {
    return H.lineRuns(String(text), resolve(text)).map((r, i) => r.kind === 'text' ? H.unmark(r.text)
      : r.id ? h('button', { key: i, className: 'link', onClick: (e) => { e.stopPropagation(); openNote(r.id); } }, r.label) : r.label);
  }

  const TONE = { hostile: 'red', due: 'due', locked: 'wait' };
  function Steps({ c, reason }) {
    return h('div', { className: 'steps' },
      reason && h('div', { className: 'sub' }, reason),
      c.route.length === 0 && h('div', { className: 'dim' }, 'No steps written yet'),
      c.route.map((s, i) => h('div', { key: i, className: 'step' + (s.done ? ' done' : '') },
        `${s.done ? '☑' : s.type === 'hold' ? '⏳' : '☐'} ${H.plain(s.text)}`)),
      h('button', { className: 'btn', onClick: () => openNote(c.id) }, 'OPEN NOTE ▸'));
  }

  // One task: tap for its steps, tap again to fold it.
  function Task({ c, now, tone, reason }) {
    const [open, setOpen] = useState(false);
    const when = c.date ? H.dayWord(c.date, now) + (c.start_time ? ' ' + H.clock12(c.start_time) : '') : '';
    return h('div', null,
      h('button', { className: 'row', 'aria-expanded': open, onClick: () => setOpen(o => !o) },
        h('span', { className: tone || TONE[c.layer] || '' }, H.plain(c.label)),
        when && h('span', { className: 'dim' }, ` · ${when}`),
        !open && c.move && h('span', { className: 'next' }, `→ ${H.plain(c.move)}`)),
      open && h(Steps, { c, reason }));
  }

  function MapPanel({ payload, now, on }) {
    const list = useData('/api/sessionmaps', 30000, on);
    const id = list.data && list.data.current;
    const map = useData(id ? `/api/sessionmaps/${encodeURIComponent(id)}` : null, 30000, on);
    const day = H.dayPlan(payload, now), m = map.data;
    const lines = (title, items, dim) => items && items.length > 0 && h('div', { key: title },
      h('div', { className: 'group' }, title.toUpperCase()),
      items.map((l, i) => h('div', { key: i, className: 'line-item' + (dim ? ' dim' : '') }, h(Runs, { text: l.text, resolve: () => l.links }),
        !dim && H.lineSteps(l.links).map(s => h('span', { key: s.id, className: s.hold ? 'sub' : 'next' }, `${s.hold ? '⏳' : '→'} ${H.plain(s.text)}`)))));
    return h('div', null,
      h('div', { className: 'group' }, 'TODAY'),
      day.timed.map(c => h(Task, { key: c.id, c, now, tone: c.passed ? 'past' : '' })),
      day.untimed.map(c => h(Task, { key: c.id, c, now })),
      !day.timed.length && !day.untimed.length && h('div', { className: 'dim' }, 'Nothing dated today'),
      day.later && h('div', { className: 'sub' }, `After today: ${H.dayWord(day.later.date, now)} · ${H.plain(day.later.label)}`),
      (list.error || map.error) && !m && h('div', { className: 'red' }, "Can't read the session map"),
      m && [lines('Now', m.sections.Now), lines('Open', m.sections.Open),
            ...(m.extra || []).map(x => lines(x.heading, x.lines)),
            lines('Parked', m.sections.Parked), lines('Done', m.sections.Done, true)],
      m && h('div', { className: 'sub' }, `Map ${m.id} · updated ${m.updated || 'unknown'}`));
  }

  function EngagementPanel({ payload, now }) {
    return H.engagementGroups(payload).map(g => h('div', { key: g.id },
      h('div', { className: 'group' }, `${g.title} · ${g.rows.length}`),
      g.rows.map(r => h(Task, { key: r.c.id, c: r.c, now, tone: g.id === 'uncertain' ? '' : g.id, reason: r.reason }))));
  }

  function BattlePanel({ payload, now }) {
    const [open, setOpen] = useState(null);
    return H.battleRows(payload).map(p => h('div', { key: p.key },
      h('button', { className: 'row', 'aria-expanded': open === p.key, onClick: () => setOpen(o => (o === p.key ? null : p.key)) },
        p.priority ? h('span', { className: 'amber' }, `P${p.priority} `) : null, p.label,
        h('span', { className: 'dim' }, ` · ${p.total} open`)),
      open === p.key && h('div', { className: 'steps' }, p.tasks.map(c => h(Task, { key: c.id, c, now })))));
  }

  function Back() { return h('button', { className: 'btn', onClick: () => go('#reader') }, '◂ SEARCH'); }

  function Note({ id }) {
    const [s, set] = useState({ text: null, error: null }), [out, setOut] = useState([]);
    useEffect(() => {
      let alive = true;
      set({ text: null, error: null }); setOut([]);
      fetch(H.noteUrl('/api/vault/read', id, '.md')).then(r => { if (!r.ok) throw new Error(r.status === 404 ? 'Note not found' : `Read failed (${r.status})`); return r.text(); })
        .then(text => { if (!alive) return; set({ text, error: null }); try { localStorage.setItem(LAST, id); window.dispatchEvent(new Event('phone-last')); } catch {} },
              e => alive && set({ text: null, error: e.message }));
      getJson(H.noteUrl('/api/holotable/intel', id)).then(d => alive && setOut(d.out || []), () => {});
      return () => { alive = false; };
    }, [id]);
    const resolve = (text) => [...String(text).matchAll(/\[\[([^\]|#]+)/g)].map(m => ({ target: m[1].trim(), id: H.linkId(m[1], out) }));
    const run = (t) => h(Runs, { text: t, resolve });
    return h('div', null, h(Back), h('div', { className: 'sub' }, id),
      s.text !== null && H.titleOf(s.text) && h('h2', null, H.titleOf(s.text)),
      s.error && h('div', { className: 'red' }, s.error),
      s.text === null && !s.error && h('div', { className: 'dim' }, 'reading…'),
      s.text !== null && H.filesIn(s.text).map(f => h(FileLink, { key: f, id: f })),
      s.text !== null && H.markdownBlocks(s.text).map((b, i) =>
        b.type === 'h' ? h(b.level < 3 ? 'h2' : 'h3', { key: i }, run(b.text))
          : b.type === 'step' ? h('div', { key: i, className: 'step' + (b.done ? ' done' : '') }, b.done ? '☑ ' : '☐ ', run(b.text))
            : b.type === 'bullet' ? h('div', { key: i, className: 'step' }, '• ', run(b.text))
              : b.type === 'code' ? h('pre', { key: i }, b.text) : h('p', { key: i }, run(b.text))));
  }

  // Phones don't show a PDF inside a page, so a PDF opens in its own tab, in
  // the phone's viewer. Images and text open here.
  function FileLink({ id, row }) {
    const cls = row ? 'row' : 'btn', name = `▣ ${H.fileName(id)}`;
    return H.fileKind(id) === 'pdf'
      ? h('a', { className: cls, href: H.fileUrl(id), target: '_blank', rel: 'noopener' }, name)
      : h('button', { className: cls, onClick: () => go(H.fileHash(id)) }, name);
  }
  function FilePage({ id }) {
    const url = H.fileUrl(id), kind = H.fileKind(id);
    const [s, set] = useState({ text: null, error: null });
    useEffect(() => {
      let alive = true; set({ text: null, error: null });
      if (kind === 'text') fetch(url).then(r => { if (!r.ok) throw new Error('File not found'); return r.text(); })
        .then(text => alive && set({ text, error: null }), e => alive && set({ text: null, error: e.message }));
      return () => { alive = false; };
    }, [url]);
    return h('div', null, h(Back), h('div', { className: 'sub' }, id), s.error && h('div', { className: 'red' }, s.error),
      kind === 'image' && h('a', { href: url, target: '_blank', rel: 'noopener' }, h('img', { src: url, alt: H.fileName(id), onError: () => set({ text: null, error: "Can't open this image" }) })),
      kind === 'pdf' && h(FileLink, { id }), s.text !== null && h('pre', null, s.text));
  }

  function ReaderHome({ on, last }) {
    const tree = useData('/api/vault/tree', 0, on), files = useData('/api/files', 0, on);
    const [q, setQ] = useState(''), [open, setOpen] = useState(null);
    const [hits, setHits] = useState({ q: '', rows: [], error: false });
    const query = q.trim();
    useEffect(() => {
      if (query.length < 2) return;
      let alive = true;
      const t = setTimeout(() => getJson(`/api/holotable/search?q=${encodeURIComponent(query)}`)
        .then(d => alive && setHits({ q: query, rows: d.results || [], error: false }), () => alive && setHits({ q: query, rows: [], error: true })), 300);
      return () => { alive = false; clearTimeout(t); };
    }, [query]);
    const names = H.nameHits(tree.data, files.data, query);
    const seen = new Set(names.map(n => n.id)), inside = hits.q === query ? hits.rows.filter(r => !seen.has(r.id)) : [];
    const noteRow = (n) => h('button', { key: n.id, className: 'row', onClick: () => openNote(n.id) }, n.name, h('span', { className: 'sub' }, n.id.split('/').slice(0, -1).join('/')));
    const folder = (key, name, count, body) => h('div', { key },
      h('button', { className: 'row', 'aria-expanded': open === key, onClick: () => setOpen(o => (o === key ? null : key)) }, `${open === key ? '▾' : '▸'} ${name} `, h('span', { className: 'dim' }, `(${count})`)),
      open === key && h('div', { className: 'steps' }, body()));
    return h('div', null,
      h('input', { className: 'search', type: 'search', value: q, onChange: e => setQ(e.target.value), placeholder: 'search notes and files…', 'aria-label': 'Search notes and files' }),
      query.length >= 2 ? h('div', null,
        names.map(n => n.kind === 'file' ? h(FileLink, { key: n.id, id: n.id, row: true }) : noteRow(n)),
        inside.length > 0 && h('div', { className: 'group' }, 'FOUND IN TASKS AND PROJECTS'),
        inside.map(r => h('button', { key: r.id, className: 'row', onClick: () => openNote(r.id) }, H.plain(r.label), r.where === 'body' && h('span', { className: 'sub' }, H.plain(r.line)))),
        hits.error && h('div', { className: 'red' }, "Can't search right now"),
        !names.length && !inside.length && !hits.error && h('div', { className: 'dim' }, hits.q === query ? 'Nothing found' : 'searching…'))
      : h('div', null,
        last && h('button', { className: 'row', onClick: () => openNote(last) }, h('span', { className: 'sub' }, 'LAST OPENED'), last.split('/').pop()),
        tree.error && !tree.data && h('div', { className: 'red' }, "Can't list the notes"),
        H.topFolders(tree.data).map(f => folder(f.name, f.name, f.notes.length, () => f.notes.slice(0, 60).map(noteRow)
          .concat(f.notes.length > 60 ? [h('div', { key: 'more', className: 'dim' }, `Newest 60 shown. Search finds the other ${f.notes.length - 60}.`)] : []))),
        ((files.data && files.data.folders) || []).map(f => folder('files:' + f.path, `files: ${f.name}`, f.files.length, () => f.files.slice(0, 60).map(x => h(FileLink, { key: x.id, id: x.id, row: true }))
          .concat(f.files.length > 60 ? [h('div', { key: 'more', className: 'dim' }, `Newest 60 shown. Search finds the other ${f.files.length - 60}.`)] : [])))));
  }

  function Phone() {
    const [at, setAt] = useState(() => H.parseHash(window.location.hash));
    const [now, setNow] = useState(() => new Date());
    const readLast = () => { try { return localStorage.getItem(LAST); } catch { return null; } };
    const [last, setLast] = useState(readLast);
    const { data, error, at: read } = useData('/api/holotable', 30000);
    const readerPanel = useRef(null);
    const sync = useCallback(() => setAt(H.parseHash(window.location.hash)), []);
    useEffect(() => {
      const tick = setInterval(() => setNow(new Date()), 15000), l = () => setLast(readLast());
      window.addEventListener('hashchange', sync); window.addEventListener('phone-last', l);
      return () => { clearInterval(tick); window.removeEventListener('hashchange', sync); window.removeEventListener('phone-last', l); };
    }, []);
    useEffect(() => { if (readerPanel.current) readerPanel.current.scrollTop = 0; }, [at.note, at.file]);
    // Once opened, a panel stays mounted, so folding it doesn't lose your place.
    const seen = useRef({}); if (at.open) seen.current[at.open] = true;
    const line = { map: H.mapLine(data, now), engagement: H.engagementLine(data), battle: H.battleLine(data),
                   reader: last ? { text: `last: ${last.split('/').pop()}`, tone: 'dim' } : { text: 'notes, PDFs and images', tone: 'dim' } };
    const body = { map: () => h(MapPanel, { payload: data, now, on: at.open === 'map' }), engagement: () => h(EngagementPanel, { payload: data, now }),
                   battle: () => h(BattlePanel, { payload: data, now }),
                   reader: () => h('div', null, h('div', { hidden: !!(at.note || at.file) }, h(ReaderHome, { on: at.open === 'reader', last })),
                     at.note && h(Note, { id: at.note }), at.file && h(FilePage, { id: at.file })) };
    const stamp = read ? H.clock12(`${read.getHours()}:${String(read.getMinutes()).padStart(2, '0')}`) : null;
    const bad = error || (data && data.stale);
    return h('div', { className: 'app' + (at.open ? ' anyopen' : '') },
      h('div', { className: 'stamp' + (bad ? ' bad' : ''), role: 'status' }, error ? (stamp ? `Can't reach the deck · showing ${stamp}` : "Can't reach the deck")
        : data && data.stale ? `Out of date: ${data.stale_reason}` : stamp ? `as of ${stamp}` : 'reading…'),
      H.BANNERS.map(name => h('section', { key: name, className: 'banner' + (at.open === name ? ' open' : '') },
        h('button', { className: 'head', 'aria-expanded': at.open === name, onClick: () => go(H.tapHash(at.open, name)) },
          h('span', { className: 'name' }, TITLE[name]), h('span', { className: 'line ' + line[name].tone }, line[name].text)),
        seen.current[name] && h('div', { className: 'panel', hidden: at.open !== name, ref: name === 'reader' ? readerPanel : undefined }, body[name]()))));
  }

  ReactDOM.createRoot(document.getElementById('root')).render(h(Phone));
})();
