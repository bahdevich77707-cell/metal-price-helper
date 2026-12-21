import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const H = require('../helper-core.js');
const Q = require('../quote-core.js');
const V = require('../variants-core.js');

// Андрей 2026-12-21: у Сарыарки и ПСМ можно покупать — цена BYN без НДС, в расчёт только кнопкой
const src = (type, label, fileId, extra = {}) => ({ type, label, date: '2026-12-20', stale: false, fileId, fileName: label, fileUrl: null, ...extra });
const SARY = src('market', 'Сарыарка', 'fs', { date: '2026-12-03', terms: 'самовывоз, Минск; предоплата 100%' });
const PSM = src('market', 'Промстрой', 'fp', { terms: 'самовывоз со склада в Минске' });
const MC = src('mc', 'Прайс МС', 'fm');
const tube = (price, source, fileIdx, extra = {}) => ({ key: 'pipe-prof:80×40×3', kind: 'pipe-prof', name: 'Труба профильная 80×40×3', grade: 'Ст3', variant: 'profile', metal: 'steel',
  special: null, cut: null, price, text: 'Труба профильная 80х40х3', source, fileIdx, group: null, ...extra });
const market = () => [tube(2005, PSM, 0, { group: 'pipe' }), tube(1720, SARY, 0), tube(1650, SARY, 1, { text: 'Трубы ТУ (Ст08): 80х40х3' })];
const run = (text, edits = {}, extra = {}) => H.evaluate({ text, rate: '3,65', today: '2026-12-21', edits, sources: { offers: [], mc: [tube(50000, MC, 0)], ntpz: [], market: market() }, ...extra });
const LINE = 'Труба профильная 80х40х3 Ст3 - 12 т';

describe('поставщики в Беларуси: подбор', () => {
  test('сами в расчёт не идут, даже если дешевле; в списке — своя группа, по ТУ — отдельно', () => {
    const row = run(LINE).rows[0];
    assert.equal(row.priceFrom, 'mc-price');
    assert.deepEqual(row.variants.filter((v) => v.type === 'local').map((v) => [v.label, v.price, v.currency]), [['Сарыарка', 1720, 'BYN/т'], ['Промстрой', 2005, 'BYN/т']]);
    assert.deepEqual(row.variants.filter((v) => v.type === 'local-tu').map((v) => v.price), [1650]);
    assert.equal(row.market.total, 2005);
    assert.equal(row.saryarka.total, 1720);
    const g = V.view(row).groups.find((x) => x.type === 'local');
    assert.match(g.items[0].priceText, /1\s720\sBYN\/т/);
    assert.equal(g.items[0].canPick, true);
  });

  test('взяли в расчёт: вход — цена прайса, без НДС РФ, курса и доставки; прайс от 03.12 не «устарел»', () => {
    const r = run(LINE, { 0: { pick: 'fs:0' } }), row = r.rows[0];
    assert.equal(row.priceFrom, 'local');
    assert.equal(row.entryPerTon, 1720);
    assert.equal(row.sum, 20640);
    assert.equal(row.priceInfo.stale, false);
    assert.match(row.supplierNote, /Сарыарка: самовывоз, Минск; предоплата 100%/);
    assert.ok(!r.warnings.some((w) => /mc\.ru|Доставку уточнить/.test(w)), r.warnings.join('\n'));
    assert.ok(r.warnings.some((w) => /Сарыарка/.test(w)));
    const steps = r.steps.rows[0].lines.join('\n').replace(/\u00a0/g, ' ');
    assert.match(steps, /1 720 BYN\/т без НДС/);
    assert.doesNotMatch(steps, /₽|1,22/);
    assert.match(r.copy.replace(/\u00a0/g, ' '), /Сарыарка, 1720 BYN\/т без НДС/);
  });

  test('без курса рубля белорусский поставщик всё равно считается', () => {
    const r = run(LINE, { 0: { pick: 'fs:0' } }, { rate: '', nbrb: 'failed' });
    assert.equal(r.rows[0].entryPerTon, 1720);
  });

  test('тонны из Минска не входят в тоннаж доставки из РФ', () => {
    const two = LINE + '\nТруба профильная 80х40х3 Ст3 - 6 т';
    assert.equal(run(two).delivery.rate, 80, '18 т из РФ');
    const r = run(two, { 0: { pick: 'fs:0' } });
    assert.equal(r.delivery.rate, 160, 'из РФ едет только 6 т');
    assert.equal(r.totals.tons, 18);
    assert.match(r.steps.tonnage, /6,000 т/);
  });

  test('ПСМ: надбавка за малый объём — во входе', () => {
    const row = run('Труба профильная 80х40х3 Ст3 - 0,1 т', { 0: { pick: 'fp:0' } }).rows[0];
    assert.equal(row.entryPerTon, 2205);
    assert.match(row.supplierNote, /\+200 BYN\/т за объём/);
  });

  test('взяли трубу по ТУ — предупреждение', () => {
    assert.match(run(LINE, { 0: { pick: 'fs:1' } }).rows[0].pickNote, /по ТУ, а не по ГОСТ/);
  });
});

describe('поставщики в Беларуси: КП на экране', () => {
  const quote = (r, opts = {}) => Q.build(r, { markup: '10' }, { client: 'К', today: '2026-12-21', marketLoaded: true, saryarkaLoaded: true, ...opts }).rows[0];
  const sp = (s) => s.replace(/\u00a0/g, ' ');

  test('под трубой — ПСМ и Сарыарка', () => {
    const x = quote(run(LINE));
    assert.match(sp(x.marketText), /^ПСМ 2 005 BYN\/т · мы/);
    assert.match(sp(x.saryarkaText), /^Сарыарка 1 720 BYN\/т · мы/);
  });

  test('взято у Сарыарки — так и написано, без «мы дороже»', () => {
    const x = quote(run(LINE, { 0: { pick: 'fs:0' } }));
    assert.equal(sp(x.saryarkaText), 'Сарыарка 1 720 BYN/т — взята в расчёт');
    assert.equal(x.saryarkaAbove, false);
    assert.match(sp(x.marketText), /^ПСМ 2 005 BYN\/т · мы/);
  });

  test('не труба — строки Сарыарки нет; прайс не загружен — так и сказано', () => {
    const beam = quote(H.evaluate({ text: 'Балка 20Б1 Ст3 - 5 т', rate: '3,65', today: '2026-12-21', sources: { offers: [], mc: [], market: market() } }));
    assert.equal(beam.saryarkaText, null);
    const none = quote(run(LINE, {}, { sources: { offers: [], mc: [tube(50000, MC, 0)], market: [] } }), { saryarkaLoaded: false });
    assert.equal(none.saryarkaText, 'Сарыарка: прайс не загружен');
  });

  test('объединённая позиция — тоже с Сарыаркой', () => {
    const r = run(LINE + '\n' + LINE);
    const q = Q.build(r, { markup: '10', merged: [[0, 1]] }, { client: 'К', marketLoaded: true, saryarkaLoaded: true });
    assert.equal(q.rows.length, 1);
    assert.match(sp(q.rows[0].saryarkaText), /^Сарыарка 1 720/);
  });
});
