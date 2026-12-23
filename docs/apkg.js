'use strict';
/* Reads .apkg / .colpkg files entirely in the browser.
   Field HTML is never inserted in the page: it is reduced to text, image names and sound names. */
const Apkg = (() => {
  class DeckError extends Error {}
  const utf8 = new TextDecoder();

  // ---------- zip (entries are read lazily, so large media stays on disk) ----------
  async function openZip(blob) {
    const bytes = async (a, b) => new Uint8Array(await blob.slice(a, b).arrayBuffer());
    const tail = await bytes(Math.max(0, blob.size - 65557), blob.size), dv = new DataView(tail.buffer);
    let e = tail.length - 22;
    while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw new DeckError('This is not an Anki deck. Choose a file ending in .apkg or .colpkg.');
    const size = dv.getUint32(e + 12, true), off = dv.getUint32(e + 16, true);
    if (off === 0xffffffff) throw new DeckError('This file is too large to open here (over 4 GB).');
    const cd = await bytes(off, off + size), cv = new DataView(cd.buffer), entries = new Map();
    for (let p = 0; p + 46 <= cd.length && cv.getUint32(p, true) === 0x02014b50;) {
      const n = cv.getUint16(p + 28, true);
      entries.set(utf8.decode(cd.subarray(p + 46, p + 46 + n)), { method: cv.getUint16(p + 10, true), csize: cv.getUint32(p + 20, true), off: cv.getUint32(p + 42, true) });
      p += 46 + n + cv.getUint16(p + 30, true) + cv.getUint16(p + 32, true);
    }
    return {
      has: n => entries.has(n),
      async read(name) {
        const x = entries.get(name); if (!x) return null;
        const lh = new DataView((await bytes(x.off, x.off + 30)).buffer), start = x.off + 30 + lh.getUint16(26, true) + lh.getUint16(28, true);
        const raw = blob.slice(start, start + x.csize);
        if (x.method === 0) return new Uint8Array(await raw.arrayBuffer());
        if (x.method !== 8) throw new DeckError('This file uses a compression method that is not supported.');
        return new Uint8Array(await new Response(raw.stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
      },
    };
  }
  const isZstd = b => b.length > 4 && b[0] === 0x28 && b[1] === 0xb5 && b[2] === 0x2f && b[3] === 0xfd;
  const unzstd = b => isZstd(b) ? fzstd.decompress(b) : b;

  // ---------- just enough protobuf for Anki's current format ----------
  function proto(b) {
    const out = {}; let p = 0;
    const varint = () => { let r = 0, m = 1, c; do { c = b[p++]; r += (c & 127) * m; m *= 128; } while (c & 128 && p < b.length); return r; };
    while (p < b.length) {
      const k = varint(), f = Math.floor(k / 8), w = k & 7; let v;
      if (w === 0) v = varint(); else if (w === 2) { const n = varint(); v = b.subarray(p, p += n); } else if (w === 5) { p += 4; } else if (w === 1) { p += 8; } else break;
      (out[f] ||= []).push(v);
    }
    return out;
  }
  const str = v => v ? utf8.decode(v) : '';

  // ---------- collection ----------
  let sqlReady;
  async function read(blob) {
    const zip = await openZip(blob);
    const name = ['collection.anki21b', 'collection.anki21', 'collection.anki2'].find(zip.has);
    if (!name) throw new DeckError('There is no Anki collection inside this file.');
    const SQL = await (sqlReady ||= initSqlJs({ locateFile: f => 'vendor/' + f }));
    const db = new SQL.Database(unzstd(await zip.read(name)));
    try {
      const all = q => db.exec(q)[0]?.values || [];
      // Anki declares a collation ("unicase") that only exists inside Anki; use a built-in one in this in-memory copy.
      db.run("pragma writable_schema=on; update sqlite_master set sql=replace(sql,'unicase','nocase') where sql like '%unicase%'; pragma writable_schema=reset;");
      const types = new Map(), decks = new Map();
      if (all("select 1 from sqlite_master where name='notetypes'").length) {
        for (const [id, n, cfg] of all('select cast(id as text), name, config from notetypes')) types.set(id, { id, name: n, cloze: (proto(cfg)[1]?.[0] ?? 0) === 1, fields: [], tmpls: [] });
        for (const [id, ord, n] of all('select cast(ntid as text), ord, name from fields')) if (types.has(id)) types.get(id).fields[ord] = n;
        for (const [id, ord, n, cfg] of all('select cast(ntid as text), ord, name, config from templates')) { const c = proto(cfg); if (types.has(id)) types.get(id).tmpls[ord] = { q: str(c[1]?.[0]), a: str(c[2]?.[0]) }; }
        for (const [id, n] of all('select cast(id as text), name from decks')) decks.set(id, n.split('\x1f'));
      } else {
        const [[models, dk]] = all('select models, decks from col');
        for (const [id, m] of Object.entries(JSON.parse(models))) types.set(id, { id, name: m.name, cloze: m.type === 1, fields: m.flds.map(f => f.name), tmpls: m.tmpls.map(t => ({ q: t.qfmt, a: t.afmt })) });
        for (const [id, d] of Object.entries(JSON.parse(dk))) decks.set(id, d.name.split('::'));
      }
      const notes = all(`select n.guid, cast(n.mid as text), n.flds, cast(case when c.odid then c.odid else c.did end as text), min(c.ord), min(case when c.type=0 then c.due else 1e9 end) d
        from notes n join cards c on c.nid=n.id group by n.id order by d, n.id`)
        .filter(r => types.has(r[1])).map(([guid, mid, flds, did]) => ({ guid: String(guid), mid, fields: String(flds).split('\x1f'), did }));
      if (!notes.length) throw new DeckError('This deck has no notes in it.');
      const used = new Set(notes.map(n => n.did)), paths = [...used].map(d => decks.get(d) || ['Deck']);
      for (const t of types.values()) t.io = occlusionKind(t, notes);
      const math = notes.some(n => n.fields.some(f => /\\[([]|\[latex\]|\[\$/i.test(f)));
      let depth = 0; while (paths.every(p => p.length > depth && p[depth] === paths[0][depth])) depth++;
      const title = paths[0].slice(0, depth).pop() || '';
      const deckName = d => { const p = decks.get(d) || ['Deck']; return p.slice(depth).join(' · ') || p[p.length - 1]; };
      return { title: title === 'Default' ? '' : title, types: [...types.values()].filter(t => notes.some(n => n.mid === t.id)),
        decks: new Map([...used].sort((a, b) => deckName(a).localeCompare(deckName(b), undefined, { numeric: true })).map(d => [d, deckName(d)])), notes, math, media: await mediaIndex(zip) };
    } finally { db.close(); }
  }
  async function mediaIndex(zip) {
    const names = new Map(), cache = new Map(); let raw = await zip.read('media');
    if (raw) {
      const modern = isZstd(raw); raw = unzstd(raw);
      if (!modern && raw[0] === 0x7b) for (const [k, v] of Object.entries(JSON.parse(utf8.decode(raw)))) names.set(v.normalize('NFC'), k);
      else (proto(raw)[1] || []).forEach((m, i) => { const e = proto(m); names.set(str(e[1]?.[0]).normalize('NFC'), String(e[255]?.[0] ?? i)); });
    }
    const MIME = { svg: 'image/svg+xml', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', mp3: 'audio/mpeg', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', wav: 'audio/wav', m4a: 'audio/mp4', aac: 'audio/aac', flac: 'audio/flac' };
    return {
      has: n => names.has(n.normalize('NFC')),
      url(n) {                                  // Promise of a blob: URL, or null
        n = n.normalize('NFC');
        if (!cache.has(n)) cache.set(n, (async () => { const z = names.get(n), type = MIME[n.split('.').pop().toLowerCase()]; const b = z != null && type ? await zip.read(z) : null; return b && URL.createObjectURL(new Blob([unzstd(b)], { type })); })().catch(() => null));
        return cache.get(n);
      },
    };
  }

  // ---------- formulas: every Anki notation becomes \( \) or \[ \] ----------
  const MATH = /\\\(([\s\S]+?)\\\)|\\\[([\s\S]+?)\\\]/g;
  function latexDoc(src) {
    const t = src.trim().replace(/^\\begin\{(displaymath|math)\}([\s\S]*)\\end\{\1\}$/, '$$$$$2$$$$'), one = t.match(/^(\$\$?)([^$]+)\1$/);
    if (one) return one[1] === '$$' ? `\\[${one[2]}\\]` : `\\(${one[2]}\\)`;
    if (t.includes('$')) return t.replace(/\$\$([^$]+)\$\$/g, '\\[$1\\]').replace(/\$([^$]+)\$/g, '\\($1\\)');
    return /[\\^_]/.test(t) && !/\\[([]/.test(t) ? `\\[${t}\\]` : t;
  }
  const normMath = t => t.replace(/\[\$\$\]([\s\S]*?)\[\/\$\$\]/g, '\\[$1\\]').replace(/\[\$\]([\s\S]*?)\[\/\$\]/g, '\\($1\\)').replace(/\[latex\]([\s\S]*?)\[\/latex\]/gi, (_, x) => latexDoc(x));
  const hasMath = t => /\\\([\s\S]+?\\\)|\\\[[\s\S]+?\\\]/.test(t);

  // ---------- image occlusion ----------
  const OCC = /\{\{c([\d,]+)::image-occlusion:([\s\S]*?)\}\}/g, has = (list, n) => list.split(',').includes(n);
  function shapes(text) {
    return [...text.matchAll(OCC)].map(([, ords, body]) => {
      const [kind, ...props] = body.match(/(?:\\[\s\S]|[^\\:])+/g) || [], o = { ords, kind };
      for (const p of props) { const i = p.indexOf('='); if (i > 0) o[p.slice(0, i)] = p.slice(i + 1).replace(/\\([\\:])/g, '$1'); }
      return o;
    });
  }
  /* 'native' = Anki's own note type, 'addon' = the Image Occlusion Enhanced add-on (masks are separate pictures) */
  function occlusionKind(type, notes) {
    if (['Image', 'Question Mask', 'Answer Mask'].every(f => type.fields.includes(f))) return 'addon';
    return type.cloze && notes.some(n => n.mid === type.id && n.fields.some(f => f.includes('::image-occlusion:'))) ? 'native' : null;
  }
  function occlusionItems(type, n) {
    const f = n.fields.map(x => parse(x || '')), by = name => f[type.fields.indexOf(name)] || { text: '', imgs: [], sounds: [] }, out = [];
    const card = (id, img, q, a, header, extra) => out.push({ id, q: { ...header, imgs: [img], io: { img, ...q } }, a: { text: '', imgs: [img], sounds: [], io: { img, ...a } }, extra: extra.map(x => x.text).filter(Boolean).slice(0, 2), sounds: extra.flatMap(x => x.sounds) });
    if (type.io === 'addon') {
      const img = by('Image').imgs[0], q = by('Question Mask').imgs[0];
      if (img && q) card(n.guid, img, { mask: q }, { mask: by('Answer Mask').imgs[0] }, by('Header'), [by('Footer'), by('Remarks')]);
      return out;
    }
    const oi = f.findIndex(x => x.text.includes('::image-occlusion:')), ii = f.findIndex((x, i) => i !== oi && x.imgs.length);
    if (oi < 0 || ii < 0) return out;
    const all = shapes(f[oi].text), others = f.filter((_, i) => i !== oi && i !== ii);
    for (const num of new Set(all.flatMap(s => s.ords.split(',')))) {
      if (num === '0') continue;
      const marks = all.filter(s => s.kind !== 'text' || !has(s.ords, num)).map(s => ({ s, active: has(s.ords, num) })).filter(m => m.active || m.s.oi === '1' || m.s.kind === 'text');
      card(`${n.guid}:c${num}`, f[ii].imgs[0], { marks, side: 'q' }, { marks, side: 'a' }, others[0] || { text: '', sounds: [] }, others.slice(1));
    }
    return out;
  }

  // ---------- fields ----------
  const BLOCK = /^(BR|DIV|P|LI|TR|UL|OL|H[1-6]|BLOCKQUOTE|TABLE)$/, SKIP = /^(SCRIPT|STYLE|TEMPLATE|IFRAME|OBJECT|NOSCRIPT)$/;
  const tidy = t => t.replace(/[\u200b\ufeff]/g, '').replace(/[ \t\u00a0]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{2,}/g, '\n').trim();
  function parse(html) {
    const sounds = [], imgs = []; let text = '';
    html = html.replace(/\[sound:([^\]]+)\]/g, (_, s) => { sounds.push(s.replace(/&amp;/g, '&')); return ' '; }).replace(/\[anki:[^\]]*\][\s\S]*?\[\/anki:[^\]]*\]/g, ' ');
    if (!/[<&]/.test(html)) return { text: normMath(tidy(html)), imgs, sounds };
    const walk = n => { for (const c of n.childNodes) {
      if (c.nodeType === 3) text += c.data.replace(/\n/g, ' ');
      else if (c.nodeType === 1 && !SKIP.test(c.tagName.toUpperCase())) {
        const T = c.tagName.toUpperCase();
        if (T === 'IMG') { let s = c.getAttribute('src') || ''; try { s = decodeURIComponent(s); } catch { /* keep as is */ } if (s) imgs.push(s); continue; }
        if (T === 'RP') continue;
        if (BLOCK.test(T)) text += '\n';
        if (T === 'RT') text += '('; walk(c); if (T === 'RT') text += ')';
        if (BLOCK.test(T) && T !== 'BR') text += '\n';
      }
    } };
    walk(new DOMParser().parseFromString(html, 'text/html').body);
    return { text: normMath(tidy(text)), imgs, sounds };
  }
  const refs = t => [...t.matchAll(/\{\{([^{}]+)\}\}/g)].map(m => m[1].trim()).filter(x => !/^[/!]/.test(x)).map(x => x.replace(/^[#^]/, '').split(':').pop().trim());

  /* Guess which fields hold the question and the answer, from the card template and the content. */
  function guess(type, notes) {
    if (type.io) return { on: true, q: 0, a: -1 };
    const sample = notes.filter(n => n.mid === type.id).slice(0, 60);
    const stat = type.fields.map((_, i) => { const p = sample.map(n => parse(n.fields[i] || '')); return { text: p.filter(x => x.text).length / sample.length, any: p.filter(x => x.text || x.imgs.length).length / sample.length }; });
    const ix = l => [...new Set(l.map(n => type.fields.indexOf(n)).filter(i => i >= 0))], rest = type.fields.map((_, i) => i);
    const front = ix(refs(type.tmpls.find(Boolean)?.q || '')), back = ix(refs(type.tmpls.find(Boolean)?.a || '')).filter(i => !front.includes(i));
    const q = [...front, ...rest].find(i => stat[i].any >= .5) ?? 0;
    if (type.cloze) return { on: true, q, a: -1 };
    const pool = [...back, ...rest].filter(i => i !== q);
    const a = pool.find(i => stat[i].text >= .5) ?? pool.find(i => stat[i].any > 0) ?? (q ? 0 : 1);
    return { on: type.fields.length > 1, q, a };
  }

  const CLOZE = /\{\{c([\d,]+)::([\s\S]*?)(?:::([^}]*?))?\}\}/g;
  function items(pkg, cfg) {
    const out = [], seen = new Set();
    for (const n of pkg.notes) {
      const c = cfg[n.mid]; if (!c?.on) continue;
      const type = pkg.types.find(t => t.id === n.mid);
      if (type.io) { for (const it of occlusionItems(type, n)) out.push({ ...it, did: n.did, mid: n.mid }); continue; }
      const get = i => parse(n.fields[i] || '');
      const others = n.fields.map((_, i) => i).filter(i => i !== c.q && i !== c.a).map(get);
      const extra = others.map(x => x.text).filter(t => t && t.length < 240 && !/^\d+$/.test(t)).slice(0, 2), sounds = others.flatMap(x => x.sounds);
      const push = it => { const k = JSON.stringify([it.q.text, it.q.imgs, it.q.sounds, it.a.text, it.a.imgs]); if (seen.has(k) || !(it.q.text || it.q.imgs.length || it.q.sounds.length) || !(it.a.text || it.a.imgs.length)) return; seen.add(k); out.push({ ...it, extra, sounds, did: n.did, mid: n.mid }); };
      if (type.cloze) {
        const f = get(c.q);
        for (const num of new Set([...f.text.matchAll(CLOZE)].flatMap(m => m[1].split(',')).filter(k => k !== '0'))) {
          const ans = [], text = f.text.replace(CLOZE, (_, k, t, hint, at) => {
            if (!has(k, num)) return t;
            const before = f.text.slice(0, at), inMath = ['()', '[]'].some(([o, c]) => before.lastIndexOf('\\' + o) > before.lastIndexOf('\\' + c));
            ans.push(inMath ? `\\(${t}\\)` : t);
            return inMath ? `\\boxed{${hint ? `\\text{${hint}}` : '\\,?\\,'}}` : hint ? `____ (${hint})` : '____';
          });
          push({ id: `${n.guid}:c${num}`, cloze: true, q: { ...f, text }, a: { text: [...new Set(ans)].join(', '), imgs: [], sounds: [] } });
        }
      } else push({ id: n.guid, q: get(c.q), a: get(c.a) });
    }
    return out;
  }
  return { read, guess, items, parse, hasMath, MATH, DeckError };
})();
