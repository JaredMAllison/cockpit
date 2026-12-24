// holotable-ui/phone.js — the phone page's logic, as plain functions.
// Four banners, one open at a time; each closed banner still says one line.
// Plain JS, no DOM: unit-tested with `node --test tests-js/`.
(function (root) {
  const node = typeof module !== 'undefined' && module.exports;
  const H = node ? Object.assign({}, require('./model.js'), require('./filters.js')) : root.Holo;
  const BANNERS = ['map', 'engagement', 'battle', 'reader'];

  // Where you are lives in the address (#engagement, #reader/n/Tasks/x), so the
  // phone's own back button works, and a widget can link to one banner.
  const enc = (id) => String(id).split('/').map(encodeURIComponent).join('/');
  function parseHash(hash) {
    const m = /^#?([a-z]+)(?:\/([nf])\/(.+))?$/.exec(hash || '');
    if (!m || !BANNERS.includes(m[1])) return { open: null, note: null, file: null };
    let id = null;
    if (m[1] === 'reader' && m[3]) { try { id = decodeURIComponent(m[3]); } catch { id = null; } }
    return { open: m[1], note: m[2] === 'n' ? id : null, file: m[2] === 'f' ? id : null };
  }
  const noteHash = (id) => '#reader/n/' + enc(id);
  const fileHash = (id) => '#reader/f/' + enc(id);
  // Tapping the open banner closes it; tapping another opens that one instead.
  const tapHash = (open, name) => (open === name ? '#' : '#' + name);

  // Bold, struck, code and italic marks off; the words stay.
  const unmark = (text) => String(text).replace(/\*\*|~~|`/g, '').replace(/(^|[\s(])\*(?=\S)([^*]*[^*\s])\*(?=$|[\s).,;:])/g, '$1$2');

  // Vault text as a person would read it: no link brackets, bold marks or anchors.
  function plain(text) {
    return unmark(String(text || '')
      .replace(/!?\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, t, a) => a || t.split('/').pop())
      .replace(/\s*\((?:by|since) \d{4}-\d{2}-\d{2}\)/g, '').replace(/\s*\(chase \d+d\)/g, '')).trim();
  }

  const two = (n) => String(n).padStart(2, '0');
  const dayOf = (now) => `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
  const clockOf = (now) => `${two(now.getHours())}:${two(now.getMinutes())}`;
  function clock12(hhmm) {
    const [h, m] = hhmm.split(':').map(Number);
    return `${h % 12 || 12}:${two(m)} ${h < 12 ? 'AM' : 'PM'}`;
  }
  const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  function dayWord(date, now) {
    const [y, m, d] = date.split('-').map(Number);
    const days = Math.round((Date.UTC(y, m - 1, d) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 864e5);
    if (days === 0) return 'today';
    if (days === 1) return 'tomorrow';
    const wd = DAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
    return days > 0 && days < 7 ? wd : `${wd} ${m}-${d}`;
  }

  // Today: timed things in order, then the untimed; and the next dated thing
  // after today. Anything locked is left out: nothing to do about it yet.
  // A timed entry that has passed stays, marked, until the next one passes.
  function dayPlan(payload, now) {
    const today = dayOf(now), at = clockOf(now);
    const live = ((payload && payload.contacts) || []).filter(c => c.date && c.layer !== 'locked' && c.layer !== 'derelict');
    const key = (c) => `${c.date} ${c.start_time || '99:99'} ${c.label}`;
    const byWhen = (a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0);
    const mine = live.filter(c => c.date === today).sort(byWhen);
    const timed = mine.filter(c => c.start_time).map(c => ({ ...c, passed: c.start_time <= at }));
    return { timed, untimed: mine.filter(c => !c.start_time), later: live.filter(c => c.date > today).sort(byWhen)[0] || null };
  }

  function mapLine(payload, now) {
    if (!payload) return { text: 'reading…', tone: 'dim' };
    const p = dayPlan(payload, now);
    const next = p.timed.find(c => !c.passed);
    if (next) return { text: `${clock12(next.start_time)} · ${plain(next.label)}`, tone: '' };
    const last = p.timed[p.timed.length - 1];
    if (last) return { text: `since ${clock12(last.start_time)} · ${plain(last.label)}`, tone: 'dim' };
    if (p.untimed.length) return { text: `${p.untimed.length} today, no set time · ${plain(p.untimed[0].label)}`, tone: '' };
    if (p.later) return { text: `${dayWord(p.later.date, now)}${p.later.start_time ? ' ' + clock12(p.later.start_time) : ''} · ${plain(p.later.label)}`, tone: '' };
    return { text: 'nothing dated', tone: 'dim' };
  }

  // Red counts every hostile task, dated or not, as the Holotable paints them.
  function engagementLine(payload) {
    if (!payload || !payload.forecast) return { text: 'reading…', tone: 'dim' };
    const n = (layer) => payload.contacts.filter(c => c.layer === layer).length;
    const red = n('hostile'), due = n('due'), f = payload.forecast;
    const parts = [red ? `${red} red` : 'nothing red'];
    if (due) parts.push(`${due} due today`);
    parts.push(`${f.on_track} of ${f.in_range} on track`);
    return { text: parts.join(' · '), tone: red ? 'red' : due ? 'due' : 'ok' };
  }

  // Every red or due task, then the week's other targets, each once.
  const GROUPS = [['red', 'RED'], ['due', 'DUE TODAY'], ['uncertain', 'NOT BROKEN DOWN'], ['wait', "WAITING, CAN'T ACT YET"], ['ok', 'ON TRACK THIS WEEK']];
  function engagementGroups(payload) {
    if (!payload || !payload.forecast) return [];
    const status = new Map((payload.forecast.targets || []).map(t => [t.id, t.status]));
    const reasons = new Map(H.targetRows(payload).map(r => [r.id, r]));
    const of = (c) => (c.layer === 'hostile' ? 'red' : c.layer === 'due' ? 'due' : c.layer === 'locked' ? 'wait'
      : status.get(c.id) === 'uncertain' ? 'uncertain' : status.get(c.id) === 'on' ? 'ok' : status.get(c.id) === 'off' ? 'red' : null);
    const when = (c) => `${c.date || '9999'} ${c.start_time || '99:99'} ${c.label}`;
    const rows = payload.contacts.map(c => ({ c, group: of(c), reason: (reasons.get(c.id) || {}).reason || H.targetReason(c.why) })).filter(r => r.group)
      .sort((a, b) => (when(a.c) < when(b.c) ? -1 : when(a.c) > when(b.c) ? 1 : 0));
    return GROUPS.map(([id, title]) => ({ id, title, rows: rows.filter(r => r.group === id) })).filter(g => g.rows.length);
  }

  // Projects with open tasks, by priority, then by how much is live in them.
  const RANK = { hostile: 0, due: 1, move: 2, body: 3, blip: 3, locked: 4, unplotted: 5, derelict: 6 };
  function battleRows(payload) {
    if (!payload) return [];
    const prio = new Map((payload.projects || []).map(p => [String(p.name), p.priority]));
    const low = (s) => String(s || '').trim().toLowerCase();
    const num = (p) => (typeof p === 'number' ? p : 99);
    return H.projectRows(payload.projects, payload.contacts).filter(r => r.total > 0).map(r => ({
      key: r.key, label: r.label, live: r.live, total: r.total, priority: prio.get(r.key) ?? null,
      tasks: payload.contacts.filter(c => (c.project ? low(c.project) === low(r.key) || low(c.project) === low(r.label) : r.label === '(no project)'))
        .sort((a, b) => (RANK[a.layer] ?? 5) - (RANK[b.layer] ?? 5) || (a.date || '9999').localeCompare(b.date || '9999') || String(a.label).localeCompare(String(b.label))),
    })).sort((a, b) => (a.label === '(no project)') - (b.label === '(no project)') || num(a.priority) - num(b.priority)
      || b.live - a.live || b.total - a.total || a.label.localeCompare(b.label));
  }
  function battleLine(payload) {
    if (!payload) return { text: 'reading…', tone: 'dim' };
    const rows = battleRows(payload), top = rows[0];
    if (!top) return { text: 'no projects with open tasks', tone: 'dim' };
    return { text: `${top.priority ? `P${top.priority} · ` : ''}${top.label} · ${rows.length} projects`, tone: '' };
  }

  // Name matches across notes and files, for the Reader's one search box.
  function nameHits(tree, files, query, limit = 30) {
    const q = String(query || '').trim().toLowerCase();
    if (q.length < 2) return [];
    const words = q.split(/\s+/);
    const hit = (id) => { const s = id.toLowerCase().replace(/[-_]/g, ' '); return words.every(w => s.includes(w.replace(/[-_]/g, ' '))); };
    const notes = ((tree && tree.folders) || []).flatMap(f => f.notes).filter(n => hit(n.id)).map(n => ({ kind: 'note', id: n.id, name: n.name }));
    const more = ((files && files.folders) || []).flatMap(f => f.files).filter(n => hit(n.id)).map(n => ({ kind: 'file', id: n.id, name: n.name }));
    return [...notes, ...more].slice(0, limit);
  }

  // Folders by their first part, so 40 application folders are one row.
  function topFolders(tree) {
    const out = new Map();
    for (const f of (tree && tree.folders) || []) {
      const name = String(f.path || f.name).split('/')[0] || f.name;
      if (!out.has(name)) out.set(name, []);
      out.get(name).push(...f.notes);
    }
    return [...out].map(([name, notes]) => ({ name, notes }));
  }

  // A wikilink's note id, from the note's resolved outgoing links.
  function linkId(target, out) {
    const t = String(target).split('#')[0].trim().toLowerCase(), ids = (out || []).filter(id => !id.startsWith('?'));
    return ids.find(id => id.toLowerCase() === t) || ids.find(id => id.split('/').pop().toLowerCase() === t.split('/').pop()) || null;
  }

  // A note's own title, from its frontmatter, or null.
  function titleOf(text) {
    const front = /^---\r?\n([\s\S]*?)\r?\n---/.exec(String(text || ''));
    const m = front && /^title:[ \t]*(.+?)[ \t]*$/m.exec(front[1]);
    return m ? m[1].replace(/^(["'])(.*)\1$/, '$2').replace(/\\"/g, '"') : null;
  }

  const api = { BANNERS, parseHash, noteHash, fileHash, tapHash, plain, unmark, titleOf, clock12, dayWord, dayPlan, mapLine,
                engagementLine, engagementGroups, battleRows, battleLine, nameHits, topFolders, linkId };
  if (node) module.exports = api;
  else root.Holo = Object.assign(root.Holo || {}, api);
})(typeof window !== 'undefined' ? window : globalThis);
