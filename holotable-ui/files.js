// holotable-ui/files.js — files beside the vault, in the Reader.
//
// A stub note names its file in `file_path:` (marlin-adr-010); other notes
// mention files in ~/Documents/vault/ in their text. These helpers find those
// names and turn them into file ids ("images/letter.pdf"). The server decides
// what may be sent (holotable/files.py); nothing here is trusted to.
(function (root) {
  const FILE = '#file/';   // a Reader page, like #browse and #map
  const KINDS = { pdf: 'pdf', png: 'image', jpg: 'image', jpeg: 'image', gif: 'image', webp: 'image', txt: 'text' };

  const filePage = (id) => FILE + id;
  const isFilePage = (note) => typeof note === 'string' && note.startsWith(FILE);
  const fileIdOf = (note) => (isFilePage(note) ? note.slice(FILE.length) : null);
  const fileName = (id) => String(id).split('/').pop();

  function fileKind(id) {
    const m = /\.([A-Za-z0-9]+)$/.exec(id || '');
    return (m && KINDS[m[1].toLowerCase()]) || null;
  }

  const fileUrl = (id) => '/api/files/' + String(id).split('/').map(encodeURIComponent).join('/');

  const HOME = /^(?:~|\/home\/[^/]+)\/Documents\/vault\/(.+)$/;
  const toId = (path) => {
    const m = HOME.exec(path);
    return m && /^(images|emails|packets)\//.test(m[1]) && fileKind(m[1]) ? m[1] : null;
  };

  // Every showable file a note names, in order, once each. The file_path
  // line is taken whole (names can hold spaces); in running text a name ends
  // at a space, quote, bracket or backtick.
  function filesIn(text) {
    const found = [];
    const add = (path) => { const id = toId(path); if (id && !found.includes(id)) found.push(id); };
    const src = String(text || '');
    const front = /^---\r?\n([\s\S]*?)\r?\n---/.exec(src);
    const line = front && /^file_path:[ \t]*(.+?)[ \t]*\r?$/m.exec(front[1]);
    if (line) add(line[1].replace(/^(["'])(.*)\1$/, '$2'));
    const body = front ? src.slice(front[0].length) : src;
    for (const m of body.matchAll(/(?:~|\/home\/[^/\s]+)\/Documents\/vault\/[^\s`"'<>()[\]|]+/g)) add(m[0].replace(/[.,;:*]+$/, ''));
    return found;
  }

  const api = { filePage, isFilePage, fileIdOf, fileName, fileKind, fileUrl, filesIn };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Holo = Object.assign(root.Holo || {}, api);
})(typeof window !== 'undefined' ? window : globalThis);
