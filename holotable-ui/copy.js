// holotable-ui/copy.js — Reader "Copy to", as plain functions (spec LMF 006).
// The server side is holotable/reader_copy.py. What each destination carries:
//   Clipboard  the note body without frontmatter, or the selection (browser only)
//   Outbox     the same, plus a destination; the server writes a new note
//   Inbox      the operator's words + link (+ the selection, quoted)
//   Map        the operator's words + link, one line in Open; selection ignored
(function (root) {
  const DESTINATIONS = [
    { id: 'clipboard', label: 'Clipboard' },
    { id: 'outbox', label: 'Outbox', field: 'destination', prompt: 'Destination (who or where)' },
    { id: 'map', label: 'Map', field: 'entry', prompt: 'Your words (optional)' },
    { id: 'inbox', label: 'Inbox', field: 'entry', prompt: 'Your words (optional)' },
  ];

  // Same rule as holotable/reader_copy.py strip_frontmatter and markdownBlocks:
  // line one is '---', up to the next '---' line; unclosed means no frontmatter.
  function stripFrontmatter(text) {
    const lines = String(text || '').split('\n');
    if (lines.length && lines[0].replace(/\r$/, '') === '---') {
      for (let i = 1; i < lines.length; i++) {
        if (lines[i].replace(/\r$/, '') === '---') return lines.slice(i + 1).join('\n').replace(/^[\r\n]+/, '');
      }
    }
    return String(text || '');
  }

  // The selected text, only if the whole selection is inside `el` (the Reader).
  // A selection elsewhere on the screen is not the Reader's and is ignored.
  function selectionWithin(sel, el) {
    if (!sel || !el || sel.rangeCount === 0 || sel.isCollapsed) return '';
    for (let i = 0; i < sel.rangeCount; i++) {
      const node = sel.getRangeAt(i).commonAncestorContainer;
      if (!el.contains(node)) return '';
    }
    return String(sel.toString());
  }

  // What the clipboard gets: the selection if there is one, else the body.
  function clipboardText(noteText, selection) {
    return selection && selection.trim() ? selection : stripFrontmatter(noteText);
  }

  // Which map a Map copy goes to, from /api/sessionmaps ({maps, current}).
  // One open map: that one. Several: the operator picks (newest first). None: unavailable.
  function mapChoice(list) {
    const open = ((list && list.maps) || []).filter(m => m.status === 'open').map(m => m.id);
    if (open.length === 0) return { kind: 'none' };
    if (open.length === 1) return { kind: 'one', id: open[0] };
    return { kind: 'pick', ids: open };
  }

  // The POST body for /api/reader/copy. Map ignores the selection (decision 6).
  function copyRequest(to, note, { selection = '', value = '', map = null } = {}) {
    const req = { to, note };
    if (to === 'outbox') { req.destination = value; if (selection) req.selection = selection; }
    if (to === 'inbox') { req.entry = value; if (selection) req.selection = selection; }
    if (to === 'map') { req.entry = value; req.map = map; }
    return req;
  }

  // One line telling the operator what happened. Never claims a write that failed.
  function resultText(to, res) {
    if (!res || !res.ok) return `not sent: ${(res && res.error) || 'no answer'}`;
    if (to === 'clipboard') return 'copied to the clipboard';
    if (to === 'outbox') return `sent to ${res.written}`;
    if (to === 'inbox') return res.payload ? `on the inbox (Inbox/${res.payload})` : 'on the inbox';
    if (to === 'map') return `on map ${res.map} (Open)`;
    return 'done';
  }

  const api = { COPY_DESTINATIONS: DESTINATIONS, stripFrontmatter, selectionWithin, clipboardText,
                mapChoice, copyRequest, resultText };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Holo = Object.assign(root.Holo || {}, api);
})(typeof window !== 'undefined' ? window : globalThis);
