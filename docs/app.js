'use strict';
const EXAMPLE = 'https://raw.githubusercontent.com/xorgol/pramsan/main/parmigiano.apkg';
const DAYS = [0, 1, 3, 7, 14, 30, 60], PER_LESSON = 7, PER_UNIT = 5, HUES = [264, 300, 350, 30, 75, 150, 195];
const $ = s => document.querySelector(s), app = $('#app'), dlg = $('#dlg');

// ---------- helpers ----------
function h(tag, props, ...kids) {
  const [name, ...cls] = tag.split('.'), el = document.createElement(name || 'div');
  if (cls.length) el.className = cls.join(' ');
  for (const [k, v] of Object.entries(props || {})) { if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else if (v === true) el.setAttribute(k, ''); else if (v !== false && v != null) el.setAttribute(k, v); }
  el.append(...kids.flat(3).filter(k => k != null && k !== false && k !== '')); return el;
}
const btn = (t, fn, ghost) => h(ghost ? 'button.btn.ghost' : 'button.btn', { type: 'button', onclick: fn }, t);
const shuffle = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };
const plain = s => s.normalize('NFKC').toLowerCase().replace(/[’`´]/g, "'").replace(/\s+/g, ' ').trim();
const fold = s => {
  if (Apkg.hasMath(s)) return plain(s);
  if (/\d/.test(s)) return plain(s).replace(/[−–]/g, '-').replace(/\s+/g, '').replace(/[.,;:!?]+$/, '');   // keep signs and decimals: -1 is not 1
  return foldWords(s);
};
const foldWords = s => plain(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').normalize('NFC').replace(/[^\p{L}\p{N}\p{M}]/gu, '') || plain(s);
const dayKey = (n = 0) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString('sv'); };
const count = (n, one, many = one + 's') => `${n.toLocaleString('en')} ${n === 1 ? one : many}`;
const show = (...kids) => { app.replaceChildren(...kids.flat().filter(Boolean)); window.scrollTo(0, 0); };
function ask(title, text, ...buttons) { dlg.replaceChildren(h('h2', null, title), h('p', null, text), h('div.row', null, buttons.map(([t, fn, g]) => btn(t, () => { dlg.close(); fn?.(); }, g)))); dlg.showModal(); }

// ---------- storage: decks and progress stay in this browser ----------
const dbp = new Promise((ok, no) => { const r = indexedDB.open('deckpath', 1); r.onupgradeneeded = () => { r.result.createObjectStore('courses', { keyPath: 'id' }); r.result.createObjectStore('files'); }; r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const store = async (name, mode, fn) => { const db = await dbp; return new Promise((ok, no) => { const t = db.transaction(name, mode), r = fn(t.objectStore(name)); t.oncomplete = () => ok(r?.result); t.onerror = t.onabort = () => no(t.error); }); };
const saveCourse = () => store('courses', 'readwrite', s => s.put(C)).catch(() => {});

// ---------- content ----------
const loadImg = (pkg, el, n) => { pkg.media.url(n).then(u => { if (u) el.src = u; else el.replaceWith(h('span.note', null, '[image missing]')); }); return el; };
let audio;
async function play(pkg, n) { const u = await pkg.media.url(n); if (!u) return; audio?.pause(); audio = new Audio(u); audio.play().catch(() => {}); }
const playBtn = (pkg, sounds) => sounds.filter(pkg.media.has).slice(0, 2).map(s => h('button.play', { type: 'button', onclick: e => { e.stopPropagation(); play(pkg, s); } }, '▶ Listen'));
/* Text with its formulas rendered. Falls back to the source if KaTeX is unavailable or rejects it. */
function rt(text) {
  if (!Apkg.hasMath(text)) return text;
  const out = h('span.tex'); let at = 0;
  for (const m of text.matchAll(Apkg.MATH)) {
    out.append(text.slice(at, m.index)); at = m.index + m[0].length; const el = h('span');
    try { katex.render(m[1] ?? m[2], el, { displayMode: m[2] != null, throwOnError: true, strict: 'ignore', trust: false, maxSize: 20, maxExpand: 500 }); } catch { el.textContent = m[0]; }
    out.append(el);
  }
  out.append(text.slice(at)); return out;
}
let mathReady;
const needMath = () => mathReady ||= new Promise(ok => {
  document.head.append(h('link', { rel: 'stylesheet', href: 'vendor/katex/katex.min.css' }));
  const load = src => new Promise((y, n) => document.head.append(h('script', { src, onload: y, onerror: n })));
  load('vendor/katex/katex.min.js').then(() => load('vendor/katex/mhchem.min.js')).then(ok, ok);
});
async function readDeck(blob) { const pkg = await (blob.type === Cards.TYPE ? Cards : Apkg).read(blob); if (pkg.math) await needMath(); return pkg; }

/* A picture with its occlusion shapes (or the add-on's mask picture) laid over it. */
function occluded(pkg, io) {
  const img = loadImg(pkg, h('img', { alt: 'Picture with a hidden area' }), io.img), box = h('div.occ', null, img);
  if (io.mask) box.append(loadImg(pkg, h('img.mask', { alt: '' }), io.mask));
  if (io.marks) img.addEventListener('load', () => {
    const W = img.naturalWidth || 1000, H = img.naturalHeight || 1000, n = v => { const x = parseFloat(v); return Number.isFinite(x) ? x : 0; };
    const el = (t, a) => { const e = document.createElementNS('http://www.w3.org/2000/svg', t); for (const [k, v] of Object.entries(a)) e.setAttribute(k, v); return e; };
    const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', 'aria-hidden': 'true' });
    for (const { s, active } of [...io.marks].sort((a, b) => a.active - b.active)) {
      const x = n(s.left) * W, y = n(s.top) * H, common = { class: active ? io.side === 'q' ? 'hide' : 'shown' : 'other', transform: `rotate(${n(s.angle) / 10000 * 360} ${x} ${y})` };
      if (s.kind === 'rect') svg.append(el('rect', { x, y, width: Math.max(0, n(s.width) * W), height: Math.max(0, n(s.height) * H), ...common }));
      else if (s.kind === 'ellipse') svg.append(el('ellipse', { cx: x + n(s.rx) * W, cy: y + n(s.ry) * H, rx: Math.max(0, n(s.rx) * W), ry: Math.max(0, n(s.ry) * H), ...common }));
      else if (s.kind === 'polygon') svg.append(el('polygon', { points: (s.points || '').split(' ').map(p => { const [a, b] = p.split(','); return `${n(a) * W},${n(b) * H}`; }).join(' '), ...common }));
      else if (s.kind === 'text') { const size = (n(s.fs) || .05) * (n(s.scale) || 1) * H, t = el('text', { x, y, 'font-size': size, 'dominant-baseline': 'hanging', ...common, class: 'label' }); t.textContent = s.text || ''; svg.append(t); }
    }
    box.append(svg);
  }, { once: true });
  return box;
}
const rich = (pkg, f, cls = '') => h('div.rich' + cls, null, rt(f.text), f.io ? occluded(pkg, f.io) : f.imgs.slice(0, 3).map(n => loadImg(pkg, h('img', { alt: '' }), n)), playBtn(pkg, f.sounds));
const prompt_ = f => rich(K.pkg, f, '.prompt' + (f.text.length > 90 ? '.long' : ''));

// ---------- start screen ----------
let C = null, K = null, session = null;           // C: saved course record, K: parsed deck in memory
const setHue = v => document.documentElement.style.setProperty('--h', v);
function chrome(tab) {
  session = null; document.body.classList.remove('in-session'); if (dlg.open) dlg.close();
  $('#brand').textContent = C ? C.title : 'Deckpath'; document.title = C ? `${C.title} – Deckpath` : 'Deckpath – turn your flashcards into a course'; setHue(C?.hue ?? 264);
  $('#nav').replaceChildren(...(C && tab ? [['learn', 'Learn', learn], ['review', 'Review', review], ['settings', 'Settings', () => setup(K.pkg)]].map(([k, t, fn]) => h('a', { href: '#', 'aria-current': k === tab ? 'page' : null, onclick: e => { e.preventDefault(); e.stopPropagation(); fn(); } }, t)) : []));
  const n = C ? streak() : 0; $('#stats').textContent = C && tab ? `${count(n, 'day')} · ${C.xp} XP` : '';
}
$('.brand').addEventListener('click', e => { e.preventDefault(); history.replaceState(null, '', location.pathname); home(); });

async function home(error) {
  C = K = null; chrome();
  const list = (await store('courses', 'readonly', s => s.getAll()).catch(() => [])) || [];
  const file = h('input', { type: 'file', accept: '.apkg,.colpkg,.txt,.csv,.tsv', onchange: e => e.target.files[0] && fromFile(e.target.files[0]) });
  const drop = h('label.drop', { ondragover: e => { e.preventDefault(); drop.classList.add('over'); }, ondragleave: () => drop.classList.remove('over'), ondrop: e => { e.preventDefault(); drop.classList.remove('over'); const f = e.dataTransfer.files[0]; if (f) fromFile(f); } }, file, h('b', null, 'Choose a deck'), h('span.note', null, 'Anki (.apkg), text or CSV. You can also drop the file here.'));
  const link = h('input.field', { type: 'url', placeholder: 'https://…/deck.apkg', 'aria-label': 'Link to a deck', required: true });
  show(h('h1', null, 'Turn your flashcards into a course'), h('p', null, 'Open an Anki deck or paste a Quizlet set, and learn it as a path of short lessons. Your cards are read in your browser and never uploaded.'),
    error && h('p.err', { role: 'alert' }, error), drop,
    h('form.link', { onsubmit: e => { e.preventDefault(); fromLink(link.value); } }, link, h('button.btn', null, 'Open link')),
    h('div', { style: 'margin-top:14px' }, btn('Paste from Quizlet or a list', () => paste(), true)),
    h('p.note', null, 'No deck at hand? ', h('a', { href: '#', onclick: e => { e.preventDefault(); fromLink(EXAMPLE); } }, 'Try a Parmesan dialect deck'), ' or find one on ', h('a', { href: 'https://ankiweb.net/shared/decks', target: '_blank', rel: 'noopener' }, 'AnkiWeb'), '.'),
    list.length ? [h('h2', null, 'Your courses'), ...list.sort((a, b) => b.used - a.used).map(c => h('div.course', null,
      h('a', { href: '#', onclick: e => { e.preventDefault(); openCourse(c); } }, c.title, h('span', null, `${count(Object.keys(c.done).length, 'lesson')} done of ${c.lessons}`)),
      h('button.del', { onclick: () => ask('Delete this course?', `“${c.title}” and your progress in it will be removed from this browser.`, ['Delete', async () => { await store('courses', 'readwrite', s => s.delete(c.id)); await store('files', 'readwrite', s => s.delete(c.id)); home(); }], ['Cancel', null, true]) }, 'Delete')))] : null);
}
const busy = t => { show(h('p.note', { role: 'status' }, t)); return new Promise(r => setTimeout(r, 30)); };
const explain = e => e instanceof Apkg.DeckError ? e.message : 'This deck could not be read. It may be damaged: try exporting it from Anki again.';

function directLink(raw) {
  let u; try { u = new URL(raw.trim()); } catch { throw new Apkg.DeckError('That does not look like a link.'); }
  if (u.protocol !== 'https:' && u.origin !== location.origin) throw new Apkg.DeckError('Only https links can be opened.');
  const m = u.hostname === 'github.com' && u.pathname.match(/^\/([^/]+\/[^/]+)\/(?:raw|blob)\/(.+)$/);
  return m ? new URL(`https://raw.githubusercontent.com/${m[1]}/${m[2]}`) : u;
}
async function fromLink(raw, preset) {
  let u; try { u = directLink(raw); } catch (e) { return home(e.message); }
  if (/(^|\.)ankiweb\.net$/.test(u.hostname)) {
    return show(h('h1', null, 'AnkiWeb decks need one extra step'), h('p', null, 'AnkiWeb does not let other sites fetch its decks. Download it there, then open the file here.'),
      h('ol', null, h('li', null, h('a', { href: u.href, target: '_blank', rel: 'noopener' }, 'Open the deck on AnkiWeb'), ' and press Download.'), h('li', null, 'Come back and choose the downloaded .apkg file.')), h('div.row', null, btn('Choose the file', () => home())));
  }
  if (/(^|\.)quizlet\.com$/.test(u.hostname)) return paste({ quizlet: true });
  await busy(`Downloading from ${u.hostname}…`);
  let blob;
  try { const r = await fetch(u, { credentials: 'omit', referrerPolicy: 'no-referrer' }); if (!r.ok) return home(`${u.hostname} answered with an error (${r.status}). Check the link.`); blob = await r.blob(); }
  catch { return home(`${u.hostname} does not allow other sites to read its files, or you are offline. Download the deck and choose the file instead.`); }
  open_(blob, decodeURIComponent(u.pathname.split('/').pop()), u.href, preset);
}
const fromFile = f => open_(f, f.name);
async function open_(blob, filename, url, preset) {
  await busy('Reading the deck…');
  try {
    if (blob.type !== Cards.TYPE && !/\.(apkg|colpkg)$/i.test(filename) && new TextDecoder().decode(await blob.slice(0, 2).arrayBuffer()) !== 'PK') {
      const text = await Cards.decode(blob), title = filename.replace(/\.\w+$/, '').replace(/_/g, ' '), seps = text && Cards.detect(text);
      if (text === null) throw new Apkg.DeckError('This is not a deck. Choose an Anki deck (.apkg), or a text or CSV file.');
      if (!url) return paste({ text, title });
      if (!seps) throw new Apkg.DeckError('No cards were found in this file. Each line needs a term and a definition, separated by a tab or a comma.');
      blob = Cards.pack(title || 'My cards', Cards.parse(text, seps));
    }
    const pkg = await readDeck(blob), base = filename.replace(/\.(apkg|colpkg)$/i, '').replace(/_/g, ' ') || 'My deck';
    const id = `${pkg.title || base}|${pkg.types.map(t => t.id).sort().join()}`, old = await store('courses', 'readonly', s => s.get(id)).catch(() => null);
    const cfg = Object.fromEntries(pkg.types.map(t => [t.id, Apkg.guess(t, pkg.notes)]));
    C = old || { id, title: preset?.title || pkg.title || base, hue: preset?.hue ?? 264, cfg, done: {}, srs: {}, xp: 0, streak: 0, last: '', lessons: 0 };
    for (const [k, v] of Object.entries(cfg)) if (!C.cfg[k] || pkg.text && Math.max(C.cfg[k].q, C.cfg[k].a) >= pkg.types[0].fields.length) C.cfg[k] = v;
    if (!old && preset?.f) for (const [m, q, a] of preset.f) { const t = pkg.types.find(x => x.id === m); if (t) C.cfg[m] = q === '' ? { ...cfg[m], on: false } : t.fields[+q] != null && (t.cloze || t.fields[+a] != null) ? { on: true, q: +q, a: t.cloze ? -1 : +a } : cfg[m]; }
    C.url = url || C.url; C.used = Date.now(); K = { pkg };
    try { await store('files', 'readwrite', s => s.put(blob, C.id)); K.kept = true; } catch { K.kept = false; }
    setup(pkg);
  } catch (e) { console.error(e); home(explain(e)); }
}
async function openCourse(c) {
  await busy('Opening your course…');
  try { const blob = await store('files', 'readonly', s => s.get(c.id)); if (!blob) return home('The file of this course is no longer in this browser. Open the deck again: your progress is kept.'); C = c; C.used = Date.now(); K = { pkg: await readDeck(blob), kept: true }; build(); saveCourse(); learn(); }
  catch (e) { console.error(e); home(explain(e)); }
}

// ---------- pasted text ----------
let draft = null;                                 // what was pasted last, to go back and correct it
const unescape_ = s => s.replace(/\\t/g, '\t').replace(/\\n/g, '\n');
const quizletSteps = () => h('ol', null, h('li', null, 'Open your set on Quizlet.'), h('li', null, 'In the ⋯ menu, choose Export.'), h('li', null, 'Press Copy text, then paste it here.'));
function paste({ text = '', title = '', col = '', row = '', quizlet } = {}) {
  C = K = null; chrome();
  const area = h('textarea.field', { rows: 9, 'aria-label': 'Your cards', placeholder: 'casa\thouse\ncane\tdog', spellcheck: 'false' }), name = h('input.field', { value: title, maxlength: 80, placeholder: 'My cards' });
  area.value = text;
  const out = h('div', { role: 'status' }), msg = h('p.err', { role: 'alert' }), go = h('button.btn', null, 'Continue'); let found = null, timer;
  const choice_ = (label, value, opts) => {       // a menu of separators with a free field for any other
    const known = !value || opts.some(o => o[0] === value), other = h('input.field', { 'aria-label': `${label}: other`, value: known ? '' : value.replace(/\t/g, '\\t').replace(/\n/g, '\\n'), hidden: known, oninput: () => draw() });
    const sel = h('select', { onchange: () => { other.hidden = sel.value !== 'other'; if (!other.hidden) other.focus(); draw(); } }, [['', 'Detect'], ...opts, ['other', 'Other…']].map(([v, t]) => h('option', { value: v, selected: v === (known ? value : 'other') }, t)));
    return { el: h('div', null, h('label.f', null, label, sel), other), get: () => sel.value === 'other' ? unescape_(other.value) : sel.value };
  };
  const cs = choice_('Between term and definition', col, [['\t', 'Tab'], [',', 'Comma'], [';', 'Semicolon'], [' - ', 'Dash']]), rs = choice_('Between cards', row, [['\n', 'New line'], [';', 'Semicolon']]);
  function draw() {
    found = null; msg.textContent = ''; const t = area.value;
    if (!t.trim()) return out.replaceChildren();
    if (/^\s*(https?:\/\/)?(www\.)?quizlet\.com\/\S*\s*$/i.test(t)) return out.replaceChildren(h('p.err', null, 'That is a link. Quizlet does not let other sites read its sets, so copy the text of the set instead.'));
    const auto = Cards.detect(t), seps = { col: cs.get() || auto?.col, row: rs.get() || auto?.row || '\n' };
    const d = seps.col && seps.col !== seps.row ? Cards.parse(t, seps) : null;
    if (!d?.rows.length) return out.replaceChildren(h('p.err', null, 'No cards found yet. Check what separates the term from the definition.'));
    found = d;
    out.replaceChildren(h('p', null, h('b', null, `${count(d.rows.length, 'card')} found`), d.joined ? `. ${count(d.joined, 'line')} without a separator ${d.joined === 1 ? 'was' : 'were'} added to the card before.` : ''),
      ...d.rows.slice(0, 3).map(r => h('div.ex', null, h('div', null, r[0]), h('div', null, r.slice(1).filter(Boolean).join(' · ')))));
  }
  area.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(draw, 150); });
  const submit = async e => {
    e.preventDefault(); clearTimeout(timer); draw();
    if (!found) { if (!area.value.trim()) msg.textContent = 'Paste your cards first.'; return; }
    draft = { text: area.value, title: name.value, col: cs.get(), row: rs.get() };
    const base = name.value.trim() || 'My cards', ids = async b => new Set((await Cards.read(b)).notes.map(n => n.guid)); let blob = Cards.pack(base, found), n = 1;
    const mine = await ids(blob), title = () => n > 1 ? `${base} ${n}` : base;
    for (;; n++) {                                // the same name updates a course, unless its cards are all different
      const old = await store('files', 'readonly', s => s.get(`${title()}|text`)).catch(() => null);
      if (!old || [...await ids(old)].some(x => mine.has(x))) break;
    }
    if (n > 1) blob = Cards.pack(title(), found);
    open_(blob, title());
  };
  show(h('h1', null, 'Paste your cards'), quizlet && h('p', null, 'Quizlet does not let other sites read its sets, but you can copy the text of a set you created.'),
    h('details', { open: !!quizlet }, h('summary', null, 'How to copy a set from Quizlet'), quizletSteps(), h('p.note', null, 'Quizlet only exports sets you created, without their pictures.')),
    h('p.note', null, 'Lists and spreadsheet cells work too: one card per line, term first.'),
    h('form', { onsubmit: submit }, area, h('div.two', null, cs.el, rs.el), out, h('label.f', null, 'Course name', name), h('p.note', null, 'To update a set you already added, use the same name. Your progress is kept.'), msg, h('div.row', { style: 'margin-top:20px' }, go, btn('Cancel', () => home(), true))));
  draw(); if (!text) area.focus({ preventScroll: true });
}

// ---------- setup ----------
function setup(pkg) {
  chrome(K.units ? 'settings' : null); $('#brand').textContent = C.title;
  const cfg = structuredClone(C.cfg); let hue = C.hue;
  const title = h('input.field', { value: C.title, maxlength: 80 }), msg = h('p.err', { role: 'alert' });
  const blocks = pkg.types.map(t => {
    const c = cfg[t.id], notes = pkg.notes.filter(n => n.mid === t.id), ex = h('div');
    const draw = () => ex.replaceChildren(...(c.on ? Apkg.items({ ...pkg, notes: notes.slice(0, 40) }, cfg).slice(0, 3).map(i => h('div.ex', null, rich(pkg, i.q), rich(pkg, i.a))) : []));
    const sel = key => { const s = h('select', { onchange: e => { c[key] = +e.target.value; draw(); } }, t.fields.map((f, i) => h('option', { value: i, selected: c[key] === i }, f))); return s; };
    const q = sel('q'), a = t.cloze ? null : sel('a');
    const body = t.io ? h('div', { hidden: !c.on }, h('p.note', null, 'Picture cards: name the covered area, then reveal it.'), ex) : h('div', { hidden: !c.on }, h('div.two', null, h('label.f', null, t.cloze ? 'Text with blanks' : 'Question', q), a && h('label.f', null, 'Answer', a)),
      a && h('button.play', { type: 'button', onclick: () => { [c.q, c.a] = [c.a, c.q]; q.value = c.q; a.value = c.a; draw(); } }, 'Swap question and answer'), ex);
    const on = h('input', { type: 'checkbox', checked: c.on, onchange: e => { c.on = e.target.checked; body.hidden = !c.on; draw(); } });
    draw();
    return h('fieldset', null, h('legend', null, h('label', null, on, ` ${t.name} (${count(notes.length, 'note')})`)), body);
  });
  const hues = h('div.hues', { role: 'group', 'aria-label': 'Colour' }, HUES.map((v, i) => h('button', { type: 'button', style: `--s:${v}`, 'aria-label': ['Blue', 'Purple', 'Pink', 'Orange', 'Gold', 'Green', 'Teal'][i], 'aria-pressed': String(v === hue), onclick: e => { hue = v; setHue(v); [...hues.children].forEach(b => b.setAttribute('aria-pressed', String(b === e.currentTarget))); } })));
  const go = () => {
    const before = C.cfg, was = [C.title, C.hue]; C.cfg = cfg; C.title = title.value.trim() || C.title; C.hue = hue; build();
    if (!K.items.length) { C.cfg = before; [C.title, C.hue] = was; if (K.units) build(); msg.textContent = 'With these choices no card has both a question and an answer. Pick other fields.'; return; }
    C.lessons = K.lessons.length; saveCourse(); learn();
  };
  show(h('h1', null, K.units ? 'Course settings' : 'Check how your cards will be used'), h('p.note', null, `${count(pkg.notes.length, 'note')} found. The examples show what you will be asked and the expected answer.`),
    blocks, h('label.f', null, 'Course name', title), h('div', null, h('b', null, 'Colour'), hues), msg,
    h('div.row', { style: 'margin-top:26px' }, btn(K.units ? 'Save changes' : 'Create my course', go), K.units ? btn('Cancel', learn, true) : pkg.text && draft ? btn('Back to the text', () => paste(draft), true) : btn('Choose another deck', () => home(), true)),
    K.units && C.url && h('div', { style: 'margin-top:34px' }, h('h2', null, 'Share this course'), h('p.note', null, 'Anyone with this link gets the same deck, name, colour and settings. Progress is not shared.'), h('input.field', { readonly: true, value: shareLink(), 'aria-label': 'Course link', onfocus: e => e.target.select() })));
}
function shareLink() {
  const p = new URLSearchParams({ deck: C.url, title: C.title, hue: C.hue });
  for (const [m, c] of Object.entries(C.cfg)) p.append('f', [m, c.on ? c.q : '', c.a].join('.'));
  return `${location.origin}${location.pathname}?${p}`;
}

// ---------- course ----------
function build() {
  const all = Apkg.items(K.pkg, C.cfg), by = new Map(), ids = new Set();
  K.items = []; for (const it of all) { if (ids.has(it.id)) continue; ids.add(it.id); K.items.push(it); if (!by.has(it.did)) by.set(it.did, []); by.get(it.did).push(it); }
  K.byId = new Map(K.items.map(i => [i.id, i])); K.same = new Map(); K.pool = new Map(); K.units = []; K.lessons = [];
  for (const i of K.items) { if (i.q.text && !i.q.imgs.length && !i.q.sounds.length) { const k = fold(i.q.text); (K.same.get(k) || K.same.set(k, []).get(k)).push(i.a.text); } const pk = i.mid + !!i.cloze; (K.pool.get(pk) || K.pool.set(pk, []).get(pk)).push(i); }
  for (const [did, name] of K.pkg.decks) {
    const its = by.get(did); if (!its) continue;
    const n = Math.max(1, Math.round(its.length / PER_LESSON)), ls = Array.from({ length: n }, (_, i) => ({ id: `${did}/${its[Math.floor(i * its.length / n)].id}`, items: its.slice(Math.floor(i * its.length / n), Math.floor((i + 1) * its.length / n)), n: i % PER_UNIT + 1 }));
    for (let i = 0; i < n; i += PER_UNIT) K.units.push({ name: n > PER_UNIT ? `${name} ${i / PER_UNIT + 1}` : name, lessons: ls.slice(i, i + PER_UNIT) });
    K.lessons.push(...ls);
  }
}
const streak = () => (C.last === dayKey() || C.last === dayKey(-1)) ? C.streak : 0;
const due = () => Object.keys(C.srs).filter(id => K.byId.has(id) && C.srs[id][1] <= dayKey()).sort((a, b) => C.srs[a][0] - C.srs[b][0]);
function learn(all = false) {
  chrome('learn');
  const next = K.lessons.find(l => !C.done[l.id]), at = Math.max(0, K.units.findIndex(u => u.lessons.includes(next)));
  const from = all === true ? 0 : Math.max(0, at - 2), upto = Math.min(K.units.length, at + 8); let k = 0, target;
  show(!K.kept && h('p.err', null, 'This browser could not store the deck, so you will need to open the file again next time.'), !next && h('p', null, 'You finished every lesson. Keep it fresh in Review.'),
    from > 0 && btn(`Show ${count(from, 'earlier unit')}`, () => learn(true), true),
    K.units.slice(from, upto).map(u => h('section.unit', { style: 'margin-top:16px' }, h('header', null, h('h2', null, u.name), h('span', null, `${u.lessons.filter(l => C.done[l.id]).length} / ${u.lessons.length}`)),
      h('ol.path', null, u.lessons.map(l => { const st = C.done[l.id] ? 'done' : l === next ? 'next' : 'ahead';
        const b = h(`button.node.${st}`, { 'aria-label': `${u.name}, lesson ${l.n}, ${{ done: 'completed', next: 'up next', ahead: 'not started' }[st]}`, onclick: () => st === 'ahead' ? ask('Jump ahead?', 'You have not finished the lessons before this one. You can start here anyway.', ['Start here', () => start(l.items, 'lesson', l)], ['Cancel', null, true]) : start(l.items, 'lesson', l) }, st === 'done' ? '✓' : String(l.n));
        if (st === 'next') target = b; return h('li', { style: `--x:${Math.sin(k++ * Math.PI / 3).toFixed(2)}` }, b); })))),
    upto < K.units.length && h('p.note', null, `${count(K.units.length - upto, 'more unit')} will appear as you go.`));
  if (Object.keys(C.done).length) target?.scrollIntoView({ block: 'center' });
}
function review() {
  chrome('review'); const d = due(), seen = Object.keys(C.srs).filter(id => K.byId.has(id)), get = l => l.map(id => K.byId.get(id));
  show(h('h1', null, 'Review'), !seen.length ? [h('p', null, 'Cards you have met come back here just before you would forget them. Finish a lesson to begin.'), btn('Go to lessons', learn)]
    : d.length ? [h('p', null, `${count(d.length, 'card')} to review today.`), btn('Start review', () => start(get(d.slice(0, 12)), 'review'))]
      : [h('p', null, 'You are up to date. You can still practise.'), btn('Practise anyway', () => start(get(shuffle(seen).slice(0, 12)), 'practice'))]);
}

// ---------- exercises ----------
const words = t => t.split(/\s+/).filter(Boolean);
const textOnly = f => f.text && !f.imgs.length;
function distractors(it, side) {
  const other = side === 'a' ? 'q' : 'a', pool = K.pool.get(it.mid + !!it.cloze), at = pool.indexOf(it), near = pool.slice(Math.max(0, at - 25), at + 25), cand = new Set(near);
  for (let i = 0; i < 80; i++) cand.add(pool[Math.random() * pool.length | 0]);
  const seen = new Set([fold(it[side].text)]), me = fold(it[other].text), out = [];
  const list = shuffle(cand).map(o => [o, Math.abs(o[side].text.length - it[side].text.length) + Math.random() * 6 + (Apkg.hasMath(o[side].text) !== Apkg.hasMath(it[side].text) ? 200 : 0)]).sort((a, b) => a[1] - b[1]);
  for (const [o] of list) { const f = fold(o[side].text); if (!textOnly(o[side]) || o[side].text.length > 120 || seen.has(f) || (me && fold(o[other].text) === me)) continue; seen.add(f); out.push(o); if (out.length === 3) break; }
  return out;
}
const canChoose = it => textOnly(it.a) && it.a.text.length <= 120 && distractors(it, 'a').length > 0;
const canReverse = it => !it.cloze && textOnly(it.a) && textOnly(it.q) && it.q.text.length <= 90 && it.a.text.length <= 120 && distractors(it, 'q').length > 0;
const canType = it => textOnly(it.a) && !Apkg.hasMath(it.a.text) && it.a.text.length <= 26 && words(it.a.text).length <= 3;
const canTile = it => textOnly(it.a) && !Apkg.hasMath(it.a.text) && it.a.text.length <= 80 && words(it.a.text).length >= 3 && words(it.a.text).length <= 10;
const first = it => ({ k: canChoose(it) ? 'choose' : 'flip', it });
function recall(it) { const ks = [canReverse(it) && 'reverse', canType(it) && 'type', canTile(it) && 'tiles'].filter(Boolean); return ks.length ? { k: ks[Math.random() * ks.length | 0], it } : first(it); }
function accepted(it) {
  const src = [it.a.text, ...(it.q.text && !it.q.imgs.length && !it.q.sounds.length ? K.same.get(fold(it.q.text)) || [] : [])], out = new Set();
  for (const s of src) for (const v of [s, s.replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')]) for (const p of [v, ...v.split(/(?<!\d)[,/]|[,/](?!\d)|[;\n]|\s+or\s+/)]) { if (!p.trim()) continue; out.add(p); out.add(p.trim().replace(/^(to|the|an?)\s+/i, '')); }
  return [...out].filter(x => x.trim());
}
function start(items, mode, lesson) {
  const q = [];
  if (mode === 'lesson') {
    for (let i = 0; i < items.length; i += 3) { const g = items.slice(i, i + 3); q.push(...g.filter(x => !C.srs[x.id]).map(it => ({ k: 'intro', it })), ...shuffle(g).map(first)); }
    const seen = new Set(), m = shuffle(items).filter(i => textOnly(i.a) && textOnly(i.q) && !i.cloze && i.a.text.length <= 45 && i.q.text.length <= 45 && ![`q${fold(i.q.text)}`, `a${fold(i.a.text)}`].some(x => seen.has(x) || !seen.add(x))).slice(0, 5);
    if (m.length >= 3) q.push({ k: 'match', its: m });
    q.push(...shuffle(items).map(recall));
  } else q.push(...items.map(it => (C.srs[it.id]?.[0] ?? 0) < 2 && Math.random() < .5 ? first(it) : recall(it)));
  session = { q, mode, lesson, total: q.length, ok: 0, errors: 0, marks: new Map() }; document.body.classList.add('in-session'); step();
}
function step() {
  const s = session; if (!s) return; if (!s.q.length) return finish();
  s.cur = s.q.shift(); s.locked = false; audio?.pause(); const pct = Math.round(s.ok / s.total * 100);
  show(h('div.session', null, h('div.bar', null, h('button', { 'aria-label': 'Leave lesson', onclick: () => s.ok ? ask('Leave this lesson?', 'Your progress in it will be lost.', ['Keep going'], ['Leave', learn, true]) : learn() }, '×'),
    h('div.track', { role: 'progressbar', 'aria-label': 'Progress', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': pct }, h('i', { style: `width:${pct}%` }))), kinds[s.cur.k](s.cur)));
  (app.querySelector('.typed, .main') || app).focus({ preventScroll: true });
  const it = s.cur.it; if (it && s.cur.k !== 'reverse' && it.q.sounds[0]) play(K.pkg, it.q.sounds[0]);
}
function answer(ok, note) {
  const s = session, c = s.cur; if (s.locked) return; s.locked = true; const it = c.it;
  if (it && !c.retry) s.marks.set(it.id, (s.marks.get(it.id) ?? true) && ok);
  if (ok) s.ok++; else { s.errors++; s.q.push({ ...c, retry: true }); }
  if (c.k === 'flip') return step();
  const go = btn('Continue', step), snd = it ? [...it.a.sounds, ...it.sounds] : [];
  app.append(h(`div.fb.${ok ? 'ok' : 'no'}`, { role: 'status' }, h('div', null, h('div', null, h('h2', null, ok ? 'Correct' : 'Not quite'), it && (!ok || note) && h('p.more', null, note ? note + ' ' : 'Answer: ', h('b', null, rt(c.k === 'reverse' ? it.q.text : it.a.text))), it?.extra.map(t => h('p.more', null, rt(t))), playBtn(K.pkg, snd)), go)));
  if (snd[0]) play(K.pkg, snd[0]); go.focus({ preventScroll: true });
}
function finish() {
  const s = session, xp = 10 + (s.errors ? 0 : 5);
  s.marks.forEach((ok, id) => { if (s.mode === 'practice' && ok) return; const b = ok ? Math.min((C.srs[id]?.[0] ?? 0) + 1, DAYS.length - 1) : 0; C.srs[id] = [b, dayKey(DAYS[b])]; });
  if (s.lesson) C.done[s.lesson.id] = 1;
  C.streak = C.last === dayKey() ? C.streak : streak() + 1; C.last = dayKey(); C.xp += xp; saveCourse(); s.cur = null;
  const next = s.lesson && K.lessons.find(l => !C.done[l.id]), main = next ? btn('Next lesson', () => start(next.items, 'lesson', next)) : btn('Continue', learn);
  show(h('div.end', null, h('h1', null, s.lesson ? 'Lesson complete' : 'Review complete'), h('p', null, `You earned ${xp} XP${s.errors ? '' : ' with no mistakes'}. ${C.streak > 1 ? `That is ${C.streak} days in a row.` : 'Come back tomorrow to start a streak.'}`), h('div.row', null, main, next && btn('Back to the path', learn, true)))); main.focus();
}
function choice(it, side, title) {
  const opts = shuffle([it, ...distractors(it, side)]), bs = opts.map((o, i) => h('button.opt', { onclick: e => { if (session.locked) return; bs.forEach((b, j) => { b.disabled = true; if (opts[j] === it) b.classList.add('ok'); }); if (o !== it) e.currentTarget.classList.add('no'); answer(o === it); } }, h('kbd', { 'aria-hidden': 'true' }, String(i + 1)), h('span', { 'data-t': o[side].text }, rt(o[side].text))));
  return h('div', null, h('p.ask', null, title), prompt_(side === 'a' ? it.q : { ...it.a, sounds: [] }), h('div.opts', null, bs));
}
const kinds = {
  intro: ({ it }) => { const b = btn('Got it', () => { if (session.locked) return; session.locked = true; session.ok++; step(); }); b.classList.add('main'); return h('div', null, h('p.ask', null, 'New card'), h('div.intro', null, it.q.io ? it.q.text && prompt_({ text: it.q.text, imgs: [], sounds: it.q.sounds }) : prompt_(it.q), rich(K.pkg, it.a, '.answer'), it.extra.map(t => h('p.more.note', null, rt(t))), playBtn(K.pkg, it.sounds)), b); },
  choose: ({ it }) => choice(it, 'a', it.cloze ? 'Fill in the blank' : 'Choose the answer'),
  reverse: ({ it }) => choice(it, 'q', 'Which one matches?'),
  flip: ({ it }) => { const box = h('div'), b = btn('Show answer', () => { box.replaceChildren(h('div.intro', null, rich(K.pkg, it.a, '.answer'), it.extra.map(t => h('p.more.note', null, rt(t)))), h('p.ask', null, 'Did you know it?'), h('div.row', null, btn('Yes', () => answer(true)), btn('Not yet', () => answer(false), true))); box.querySelector('.btn').focus(); }); b.classList.add('main'); box.append(b); return h('div', null, h('p.ask', null, it.q.io ? 'What is under the red shape?' : 'Recall the answer'), prompt_(it.q), box); },
  type: ({ it }) => { const inp = h('input.field.typed', { 'aria-label': 'Your answer', autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false' });
    return h('form', { onsubmit: e => { e.preventDefault(); if (session.locked || !inp.value.trim()) return; const ok = accepted(it), v = inp.value, hit = ok.some(x => fold(x) === fold(v)); inp.disabled = true; answer(hit, hit && !ok.some(x => plain(x) === plain(v)) ? 'Mind the spelling:' : ''); } }, h('p.ask', null, it.cloze ? 'Type the missing word' : 'Type the answer'), prompt_(it.q), inp, h('div.row', null, h('button.btn', null, 'Check'), btn("I don't know", () => { inp.disabled = true; answer(false); }, true))); },
  tiles: ({ it }) => { const right = words(it.a.text), have = new Set(right.map(fold)), wrong = [...new Set(distractors(it, 'a').flatMap(o => words(o.a.text)))].filter(w => !have.has(fold(w))).slice(0, 3), picked = [], slot = h('div.slot.tiles', { role: 'group', 'aria-label': 'Your answer' });
    const check = btn('Check', () => { if (session.locked) return; const got = picked.map(b => b.textContent).join(' '); app.querySelectorAll('.tile').forEach(b => { b.disabled = true; }); check.disabled = true; answer(fold(got) === fold(it.a.text)); }); check.disabled = true;
    const draw = () => { slot.replaceChildren(...picked.map((b, i) => h('button.tile', { 'aria-label': `Remove ${b.textContent}`, onclick: () => { picked.splice(i, 1); b.disabled = false; draw(); } }, b.textContent))); check.disabled = !picked.length; };
    const bank = h('div.tiles.bank', { style: 'margin-bottom:24px' }, shuffle([...right, ...wrong]).map(t => { const b = h('button.tile', { onclick: () => { picked.push(b); b.disabled = true; draw(); } }, t); return b; }));
    return h('div', null, h('p.ask', null, 'Build the answer'), prompt_(it.q), slot, bank, check); },
  match: ({ its }) => { let sel = null, left = its.length; const mk = (it, side) => { const b = h('button.opt', { onclick: () => { if (session.locked) return; if (!sel || sel.side === side) { sel?.b.classList.remove('sel'); sel = sel?.b === b ? null : { b, it, side }; sel?.b.classList.add('sel'); return; }
      const o = sel; sel = null; o.b.classList.remove('sel'); if (o.it === it) { [b, o.b].forEach(x => { x.disabled = true; x.classList.add('ok', 'gone'); }); if (!--left) answer(true); } else [b, o.b].forEach(x => { x.classList.add('no'); setTimeout(() => x.classList.remove('no'), 500); }); } }, h('span', { 'data-t': it[side].text }, rt(it[side].text))); return b; };
    return h('div', null, h('p.ask', null, 'Match the pairs'), h('div.pairs', null, h('div', null, shuffle(its).map(i => mk(i, 'q'))), h('div', null, shuffle(its).map(i => mk(i, 'a'))))); },
};
document.addEventListener('keydown', e => { if (!session?.cur || session.locked || dlg.open || e.ctrlKey || e.metaKey || e.altKey || !['choose', 'reverse'].includes(session.cur.k)) return; if (/^[1-4]$/.test(e.key)) app.querySelectorAll('.opts .opt')[e.key - 1]?.click(); });
for (const ev of ['dragover', 'drop']) window.addEventListener(ev, e => e.preventDefault());

// ---------- shared links ----------
(async () => {
  const p = new URLSearchParams(location.search), deck = p.get('deck'); if (!deck) return home();
  let u; try { u = directLink(deck); } catch (e) { return home(e.message); }
  const hue = +p.get('hue'), preset = { title: (p.get('title') || '').slice(0, 80), hue: p.has('hue') && hue >= 0 && hue <= 360 ? hue : 264, f: p.getAll('f').map(x => x.split('.')) };
  chrome(); setHue(preset.hue);
  show(h('h1', null, preset.title || 'A shared course'), h('p', null, 'This course uses a deck stored on ', h('b', null, u.hostname), '. It will be downloaded to your browser.'), h('div.row', null, btn('Open the course', () => { history.replaceState(null, '', location.pathname); fromLink(deck, preset); }), btn('Choose my own deck', () => { history.replaceState(null, '', location.pathname); home(); }, true)));
})();
