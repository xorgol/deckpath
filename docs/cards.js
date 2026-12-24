'use strict';
/* Turns plain text (copied from Quizlet or a spreadsheet, or a .txt / .csv / .tsv file) into the same kind of deck that apkg.js returns. */
const Cards = (() => {
  const TYPE = 'application/x-deckpath-cards', COLS = ['\t', ' - ', ' – ', ' — ', ';', ',', '|', ' = ', '=', ': ', ':'];

  /* Splits into rows of cells. A cell in "quotes" may contain separators, unless the quotes are part of the text. */
  function split(text, col, row) {
    const rows = [], end = text.length; let cur = [], i = 0, c = -2, r = -2;
    const next = (sep, at) => { const p = text.indexOf(sep, at); return p < 0 ? end : p; };
    for (;;) {
      let cell = null;
      if (text[i] === '"') {
        let j = i + 1; while ((j = text.indexOf('"', j)) >= 0 && text[j + 1] === '"') j += 2;
        if (j > 0 && (j + 1 === end || text.startsWith(col, j + 1) || text.startsWith(row, j + 1))) {
          const inner = text.slice(i + 1, j);
          if (col !== '\t' || /["\n\t]/.test(inner)) { cell = inner.replace(/""/g, '"'); i = j + 1; }
        }
      }
      if (c < i) c = next(col, i);
      if (r < i) r = next(row, i);
      const stop = Math.min(c, r);
      if (cell === null) cell = text.slice(i, stop);
      cur.push(cell);
      if (stop === end) { rows.push(cur); return rows; }
      if (r <= c) { rows.push(cur); cur = []; i = r + row.length; } else i = c + col.length;
    }
  }
  const filled = r => r.some(x => x.trim());
  const mode = l => { const n = new Map(); for (const x of l) n.set(x, (n.get(x) || 0) + 1); return [...n].sort((a, b) => b[1] - a[1])[0] || [0, 0]; };

  /* Anki's own text exports start with lines such as "#separator:tab". */
  function header(text) {
    const info = {}; let m;
    while ((m = text.match(/^#([a-z ]+):([^\n]*)(?:\n|$)/))) { info[m[1]] = m[2].trim(); text = text.slice(m[0].length); }
    const sep = { tab: '\t', comma: ',', semicolon: ';', pipe: '|', colon: ':', space: ' ' }[info.separator?.toLowerCase()] || info.separator;
    return { text, col: sep, html: info.html === 'true', drop: Object.keys(info).filter(k => k.endsWith(' column')).map(k => +info[k] - 1) };
  }
  const clean = t => t.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n');

  /* Finds what separates the two sides and the cards, or null. */
  function detect(raw) {
    const h = header(clean(raw)); if (h.col) return { col: h.col, row: '\n' };
    const all = h.text.trim(), text = all.length > 40000 ? all.slice(0, all.lastIndexOf('\n', 40000) + 1 || 40000) : all; if (!text) return null;
    if (!text.includes('\n')) for (const col of ['\t', ',']) {
      const rows = split(text, col, ';').filter(filled); if (rows.length > 1 && rows.every(r => r.length === 2)) return { col, row: ';' };
    }
    let best = null, top = .6;
    for (const col of COLS) {
      if (!text.includes(col)) continue;
      const rows = split(text, col, '\n').filter(filled), good = rows.filter(r => r.length > 1);
      if (col === '\t' && good.length / rows.length >= .25) return { col, row: '\n' };         // definitions may run over several lines
      const score = good.length / rows.length * mode(good.map(r => r.length))[1] / (good.length || 1);
      if (score > top) { top = score; best = { col, row: '\n' }; }
    }
    return best;
  }

  const NAMES = /^(terms?|definitions?|front|back|questions?|answers?|words?|translations?|meanings?|phrases?|notes?|examples?|text|extra|tags?)$/i;
  function parse(raw, { col, row }) {
    const h = header(clean(raw)), rows = []; let joined = 0;
    for (const r of split(h.text, col, row)) {
      if (!filled(r)) continue;
      if (r.length > 1) rows.push(r);
      else if (rows.length) { const last = rows[rows.length - 1]; last[last.length - 1] += '\n' + r[0].trim(); joined++; }   // a definition that runs over several lines
    }
    const width = mode(rows.map(r => r.length))[0];
    let cells = rows.map(r => r.length > width ? [...r.slice(0, width - 1), r.slice(width - 1).join(col).replace(/\t+$/, '')] : [...r, ...Array(width - r.length).fill('')]).map(r => r.map(x => x.trim()));
    const keep = Array.from({ length: width }, (_, i) => i).filter(i => !h.drop.includes(i) && cells.some(r => r[i]));
    cells = cells.map(r => keep.map(i => r[i]));
    const named = cells.length > 1 && keep.length > 1 && cells[0].every(x => !x || NAMES.test(x)) && cells[0].filter(Boolean).length > 1;
    const head = named ? cells.shift() : [];
    cells = cells.filter(r => r.filter(Boolean).length > 1);
    return { fields: keep.map((_, i) => head[i] || ['Term', 'Definition'][i] || `Column ${i + 1}`), rows: cells, html: h.html, joined };
  }

  const hash = s => { let a = 0xdeadbeef, b = 0x41c6ce57; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); } return (a >>> 0).toString(36) + (b >>> 0).toString(36); };
  const literal = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\[(?=sound:|anki:)/g, '&#91;').replace(/\n/g, '<br>');

  const pack = (title, { fields, rows, html }) => new Blob([JSON.stringify({ title, fields, rows, html })], { type: TYPE });
  async function read(blob) {
    const { title, fields, rows, html } = JSON.parse(await blob.text()), seen = new Map();
    const notes = rows.map(r => {              // the id comes from the term, so progress survives when a set is edited and pasted again
      const k = r[0] || r.join('\t'), n = (seen.get(k) || 0) + 1; seen.set(k, n);
      return { guid: hash(k) + (n > 1 ? `-${n}` : ''), mid: 'text', did: 'text', fields: html ? r : r.map(literal) };
    });
    return { title, text: true, types: [{ id: 'text', name: 'Cards', cloze: false, io: null, fields, tmpls: [] }], decks: new Map([['text', title]]), notes,
      math: rows.some(r => r.some(f => /\\[([]|\[latex\]|\[\$/i.test(f))), media: { has: () => false, url: async () => null } };
  }

  /* The text of a file, or null if it is not a text file. */
  async function decode(blob) {
    const b = new Uint8Array(await blob.arrayBuffer()), utf16 = b[0] === 0xff && b[1] === 0xfe ? 'utf-16le' : b[0] === 0xfe && b[1] === 0xff ? 'utf-16be' : null;
    let t; try { t = new TextDecoder(utf16 || 'utf-8', { fatal: true }).decode(b); } catch { t = new TextDecoder('windows-1252').decode(b); }
    return t.includes('\0') || /^\s*<(!doctype|html)/i.test(t) ? null : t;
  }
  return { TYPE, detect, parse, pack, read, decode };
})();
