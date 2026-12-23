/* Test helper: opens a deck through the real UI functions and plays lessons by clicking. */
window.T = {
  errs: [], wait: ms => new Promise(r => setTimeout(r, ms)),
  async load(name) { const t0 = performance.now(), b = await (await fetch('test-decks/' + name)).blob(); await open_(b, name); return Math.round(performance.now() - t0); },
  btn: t => [...app.querySelectorAll('button')].find(b => b.textContent === t && !b.disabled),
  play(max = Infinity, mistakes = 0) {
    const kinds = {}, bad = []; let n = 0, wrong = 0;
    for (const l of K.lessons.slice(0, max)) {
      start(l.items, 'lesson', l); let g = 0;
      while (session?.cur && g++ < 300) {
        const c = session.cur, it = c.it; kinds[c.k] = (kinds[c.k] || 0) + 1;
        const miss = mistakes && !c.retry && Math.random() < mistakes;
        try {
          if (c.k === 'intro') { T.btn('Got it').click(); continue; }
          if (c.k === 'flip') { T.btn('Show answer').click(); T.btn(miss ? 'Not yet' : 'Yes').click(); wrong += miss; continue; }
          if (c.k === 'choose' || c.k === 'reverse') { const want = it[c.k === 'choose' ? 'a' : 'q'].text, bs = [...app.querySelectorAll('.opt')], tx = bs.map(b => b.querySelector('span').dataset.t); if (bs.length < 2 || tx.filter(t => fold(t) === fold(want)).length !== 1) bad.push(['options', it.id, tx]); (miss ? bs[tx.findIndex(t => t !== want)] : bs[tx.indexOf(want)]).click(); }
          else if (c.k === 'type') { app.querySelector('.typed').value = miss ? 'zzzz' : it.a.text; app.querySelector('form').requestSubmit(); }
          else if (c.k === 'tiles') { const w = words(it.a.text); for (const t of miss ? w.slice(0, 1) : w) [...app.querySelectorAll('.bank .tile')].find(b => !b.disabled && b.textContent === t).click(); T.btn('Check').click(); }
          else { const [L, R] = app.querySelectorAll('.pairs>div'); for (const x of c.its) { [...L.children].find(b => !b.disabled && b.firstChild.dataset.t === x.q.text).click(); [...R.children].find(b => !b.disabled && b.firstChild.dataset.t === x.a.text).click(); } }
          const f = app.querySelector('.fb'), m = miss && c.k !== 'match'; wrong += m;
          if (!f || f.classList.contains('ok') === m) { bad.push(['graded wrong', c.k, it?.id, it?.a.text]); break; }
          T.btn('Continue').click();
        } catch (e) { bad.push([c.k, it?.id, String(e)]); break; }
      }
      if (session?.cur) { bad.push(['unfinished', l.id]); session = null; }
      n++;
    }
    return { played: n, of: K.lessons.length, done: Object.keys(C.done).length, wrong, kinds, bad: bad.slice(0, 5), nbad: bad.length };
  },
};
addEventListener('error', e => T.errs.push(e.message)); addEventListener('unhandledrejection', e => T.errs.push(String(e.reason)));
