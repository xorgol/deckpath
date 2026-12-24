// node tests/cards.js : checks how pasted text and CSV files are split into cards
const fs = require('fs'), vm = require('vm'), assert = require('assert');
const Cards = vm.runInNewContext(fs.readFileSync(__dirname + '/../docs/cards.js', 'utf8') + ';Cards', { TextDecoder, Blob });
const run = t => { const s = Cards.detect(t); return s && JSON.parse(JSON.stringify(Cards.parse(t, s))); };
const same = (t, rows, more = {}) => { const d = run(t); assert.deepStrictEqual(d?.rows, rows, t); for (const k in more) assert.deepStrictEqual(d[k], more[k], t); };
same('casa\thouse\ncane\tdog\n', [['casa', 'house'], ['cane', 'dog']], { fields: ['Term', 'Definition'] });
same('casa\thouse; home\r\ncane\tdog, hound\r\n', [['casa', 'house; home'], ['cane', 'dog, hound']]);
same('casa\thouse\nor home\n\ncane\tdog', [['casa', 'house\nor home'], ['cane', 'dog']], { joined: 1 });
same('casa\thouse;cane\tdog;', [['casa', 'house'], ['cane', 'dog']]);
same('casa,house;cane,dog', [['casa', 'house'], ['cane', 'dog']]);
same('casa,house\ncane,dog, hound\ngatto,cat', [['casa', 'house'], ['cane', 'dog, hound'], ['gatto', 'cat']]);
same('well-known - noto\nsea - mare, oceano\nsky - cielo', [['well-known', 'noto'], ['sea', 'mare, oceano'], ['sky', 'cielo']]);
same('Front,Back\n"a, b","say ""hi""\nnow"\nc,d', [['a, b', 'say "hi"\nnow'], ['c', 'd']], { fields: ['Front', 'Back'] });
same('"ciao"\t"hello" he said\nx\ty', [['"ciao"', '"hello" he said'], ['x', 'y']]);
same('a;1,5\nb;2,5\nc;3', [['a', '1,5'], ['b', '2,5'], ['c', '3']]);
same('a\tb\tc\t\nd\te\tf\t', [['a', 'b', 'c'], ['d', 'e', 'f']], { fields: ['Term', 'Definition', 'Column 3'] });
same('#separator:tab\n#html:true\n#guid column:1\n#tags column:4\nxx\t<b>a</b>\tb\tt1\nyy\tc\td\tt1', [['<b>a</b>', 'b'], ['c', 'd']], { html: true });
same('only one,card', [['only one', 'card']]);
for (const t of ['', '  \n', 'just some words\nand more words']) assert.equal(run(t), null);
const big = Array.from({ length: 50000 }, (_, i) => `t${i}\t"d${i}`).join('\n'), t0 = Date.now(); assert.equal(run(big).rows.length, 50000); assert(Date.now() - t0 < 3000, 'slow: ' + (Date.now() - t0));
(async () => {
  const p = await Cards.read(Cards.pack('T', { rows: [['a<b', 'x & y\n[sound:z.mp3]'], ['a<b', 'other']], fields: ['Term', 'Definition'] }));
  assert.equal(p.notes[0].fields[1], 'x &amp; y<br>&#91;sound:z.mp3]'); assert.notEqual(p.notes[0].guid, p.notes[1].guid);
  assert.equal(await Cards.decode(new Blob([Buffer.from([0x63, 0xe9])])), 'cé'); assert.equal(await Cards.decode(new Blob([Buffer.from([1, 0, 2])])), null);
  assert.equal(await Cards.decode(new Blob([Buffer.from('\ufeffé\t1', 'utf16le')])), 'é\t1');
  console.log('cards: all passed');
})();
