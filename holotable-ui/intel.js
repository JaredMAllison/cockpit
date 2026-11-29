// holotable-ui/intel.js — intel brief and Reader helpers.
//
// Security: note text is untrusted input (titles, steps, unknowns, links and
// whole note bodies). Nothing here produces HTML. Every function returns plain
// strings in plain objects, and the shell renders them as React text children,
// which React escapes. Markup inside a note therefore arrives on screen as the
// literal characters "<script>…", never as an element (OWASP A03, injection).
(function (root) {
  // Build an endpoint URL for a note id, encoding each path segment so spaces,
  // em dashes, "?" and "#" can't change the URL's meaning, while "/" still
  // separates folders. Unresolved link targets ("?raw") have no note: null.
  function noteUrl(base, id, suffix = '') {
    if (!id || String(id).startsWith('?')) return null;
    return base + '/' + String(id).split('/').map(encodeURIComponent).join('/') + suffix;
  }

  // The intel brief as an ordered list of lines: the brief-first view.
  function briefLines(intel) {
    if (!intel) return [];
    const b = intel.brief || {};
    const lines = [{ kind: 'title', text: intel.title || intel.id || '' }];
    if (b.layer) lines.push({ kind: 'layer', text: b.layer });
    if (b.move) lines.push({ kind: 'move', text: b.move });
    for (const u of b.unknowns || []) lines.push({ kind: 'unknown', text: u });
    for (const l of b.links || []) lines.push({ kind: 'link', text: l, id: l });
    return lines;
  }

  const WIKILINK = /\[\[([^\]|#]+)(?:[#|][^\]]*)?\]\]/g;
  const linksIn = (text) => [...text.matchAll(WIKILINK)].map(m => m[1].trim());

  // A minimal Markdown reader: headings, checklist steps, bullets, fenced code
  // and paragraphs. One pass over the lines, O(n). Text only, by construction.
  function markdownBlocks(md) {
    const lines = String(md || '').split('\n');
    let i = 0;
    if (lines[0] === '---') {               // YAML frontmatter
      const end = lines.indexOf('---', 1);
      if (end > 0) i = end + 1;
    }
    const blocks = [];
    let para = null, code = null;
    const flush = () => { if (para) { blocks.push({ type: 'p', text: para.join('\n'), links: linksIn(para.join('\n')) }); para = null; } };

    for (; i < lines.length; i++) {
      const line = lines[i];
      if (code) {
        if (/^\s*(```|~~~)/.test(line)) { blocks.push({ type: 'code', text: code.join('\n'), links: [] }); code = null; }
        else code.push(line);
        continue;
      }
      if (/^\s*(```|~~~)/.test(line)) { flush(); code = []; continue; }
      let m;
      if ((m = line.match(/^(#{1,6})\s+(.*)$/))) { flush(); blocks.push({ type: 'h', level: m[1].length, text: m[2], links: linksIn(m[2]) }); continue; }
      if ((m = line.match(/^\s*[-*] \[( |x|X)\] (.*)$/))) { flush(); blocks.push({ type: 'step', done: m[1] !== ' ', text: m[2], links: linksIn(m[2]) }); continue; }
      if ((m = line.match(/^\s*[-*] (.*)$/))) { flush(); blocks.push({ type: 'bullet', text: m[1], links: linksIn(m[1]) }); continue; }
      if (!line.trim()) { flush(); continue; }
      (para = para || []).push(line);
    }
    if (code) blocks.push({ type: 'code', text: code.join('\n'), links: [] });
    flush();
    return blocks;
  }

  // The line the Scan button copies. Spellbook is a bash shell that may not
  // have Claude running, so the line may be pasted straight into bash: only
  // a plain task id (letters, digits, '-', '_') gets one, never a path, a
  // space or a shell character.
  const SCANNABLE = /^Tasks\/[A-Za-z0-9_-]+$/;
  function scanCommand(id) {
    return typeof id === 'string' && SCANNABLE.test(id) ? `/marlin-scan ${id}.md` : null;
  }

  const api = { noteUrl, briefLines, markdownBlocks, scanCommand };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Holo = Object.assign(root.Holo || {}, api);
})(typeof window !== 'undefined' ? window : globalThis);
