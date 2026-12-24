import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const Q = require('../quote-core.js');
const html = readFileSync(new URL('../helper.html', import.meta.url), 'utf8');
const sp = (s) => s.replace(/\u00a0/g, ' '); // в числах — неразрывный пробел

// КП на экране: биржевая цена БУТБ рядом с ПСМ (Андрей 2026-12-24). Только менеджеру — в печатное КП не идёт.
// Какая цена биржи сравнивается: позиция от 20 т — котировка BM (крупные партии), меньше — итоги (мелкие); оплата — отсрочка
const pay = (payment, from, to = from, extra = {}) => Object.assign({ payment, from, to, count: from === to ? 1 : 2, date: '2026-12-23', old: false }, extra);
const ex = (segs, extra = {}) => Object.assign({ date: '2026-12-23', stale: false, segs }, extra);
const BM = { type: 'bm', label: 'от 20 т' }, RES = { type: 'results', label: 'до 20 т' };
const row = (id, entry, tons, exchange) => ({ id, no: id, metal: true, deleted: false, name: 'Позиция ' + id, key: 'k' + id, qty: tons, unit: 'т', tons,
  price: 1, priceFrom: 'mc-price', entryPerTon: entry, market: null, exchange });
const build = (rows, quote = {}) => Q.build({ rows, rate: 3.65 }, Object.assign({ markup: '0' }, quote), { client: 'Клиент', today: '2026-12-24',
  settings: { quoteRoundTo: 1 } });

describe('биржа БУТБ в КП на экране', () => {
  const both = ex([Object.assign({ pays: [pay('Отсрочка', 1424), pay('Предоплата', 1412.33)] }, BM), Object.assign({ pays: [pay('Отсрочка', 1630, 1690)] }, RES)]);

  test('5 т — мелкие партии (до 20 т), отсрочка; разница с нашей ценой клиенту', () => {
    const x = build([row(1, 1700, 5, both)]).rows[0];
    assert.equal(x.price, 1700);
    assert.equal(x.exchange, 1630);
    assert.equal(x.exchangeDiffPct, 4.3);
    assert.equal(x.exchangeAbove, true);
    assert.equal(sp(x.exchangeText), 'Биржа БУТБ 23.12 (до 20 т, отсрочка) 1 630–1 690 BYN/т · мы ▲ на 4,3 % дороже');
  });

  test('25 т — крупные партии (от 20 т); предоплата — рядом, сравнение — с отсрочкой', () => {
    const x = build([row(1, 1400, 25, both)]).rows[0];
    assert.equal(x.exchange, 1424);
    assert.equal(x.exchangeDiffPct, -1.7);
    assert.equal(x.exchangeAbove, false);
    assert.equal(sp(x.exchangeText), 'Биржа БУТБ 23.12 (от 20 т, отсрочка) 1 424 BYN/т; предоплата 1 412 · мы ▼ на 1,7 % дешевле');
  });

  test('нужного вида торгов нет — берётся другой, и это написано', () => {
    const onlyBm = ex([Object.assign({ pays: [pay('Отсрочка', 1424)] }, BM)]);
    const x = build([row(1, 1500, 5, onlyBm)]).rows[0];
    assert.equal(x.exchange, 1424);
    assert.match(x.exchangeText, /\(от 20 т, отсрочка; до 20 т сделок нет\)/);
  });

  test('отсрочки нет — сравнение с предоплатой; давняя сделка — с её датой', () => {
    const pre = ex([Object.assign({ pays: [pay('Предоплата', 2080, 2080, { old: true, date: '2026-12-17' })] }, RES)]);
    const x = build([row(1, 2000, 3, pre)]).rows[0];
    assert.equal(x.exchange, 2080);
    assert.match(sp(x.exchangeText), /^Биржа БУТБ 17\.12 \(до 20 т, предоплата\) 2 080 BYN\/т · мы ▼ на 3,8 % дешевле$/);
  });

  test('торги устарели — пометка; на бирже позиции нет — строки нет совсем', () => {
    const x = build([row(1, 1500, 25, ex([Object.assign({ pays: [pay('Отсрочка', 1424)] }, BM)], { stale: true })), row(2, 1500, 5, null)]).rows;
    assert.match(x[0].exchangeText, /торги устарели/);
    assert.equal(x[1].exchangeText, null);
    assert.equal(x[1].exchange, null);
  });

  test('объединённая позиция: биржа — по сумме тонн (3 + 20 = 23 т → крупные партии)', () => {
    const rows = [row(1, 1500, 3, both), row(2, 1500, 20, both)];
    rows.forEach((r) => { r.name = 'Арматура 16'; });
    const q = build(rows, { merged: [[1, 2]] });
    const m = q.rows.find((r) => r.merged);
    assert.equal(m.tons, 23);
    assert.equal(m.exchange, 1424);
  });

  test('на экране — под названием позиции той же галочкой, что ПСМ; в печатный лист не идёт', () => {
    assert.match(html, /Сравнить с ПСМ, Сарыаркой и биржей/);
    assert.match(html, /psmOn && x\.exchangeText \? '<span class="src psm exch' \+ \(x\.exchangeAbove \? ' bad' : ''\)/);
    const sheet = html.slice(html.indexOf('function sheetHtml'), html.indexOf('function sheetHtml') + 4000);
    assert.doesNotMatch(sheet, /exchangeText/);
  });
});
