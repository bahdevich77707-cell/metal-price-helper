import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const Q = require('../quote-core.js');
const html = readFileSync(new URL('../helper.html', import.meta.url), 'utf8');

// КП на экране: наша цена клиенту рядом с Промстроем (Андрей 2026-12-20) — самовывоз, без доставки; в печатное КП не идёт
const row = (id, entry, market) => ({ id, no: id, metal: true, deleted: false, name: 'Позиция ' + id, key: 'k' + id, qty: 5, unit: 'т', tons: 5,
  price: 1, priceFrom: 'mc-price', entryPerTon: entry, market: market === null ? null : { total: market, supplier: 'Промстрой' } });
const build = (rows, quote = {}) => Q.build({ rows, rate: 3.65 }, Object.assign({ markup: '0' }, quote), { client: 'Клиент', today: '2026-12-20',
  settings: { quoteRoundTo: 1 } });

describe('Промстрой в КП на экране', () => {
  test('разница с нашей ценой клиенту, %: дешевле — минус, дороже — плюс; без цены Промстроя — null', () => {
    const q = build([row(1, 1860, 1875), row(2, 1900, 1830), row(3, 1900, null)]);
    assert.equal(q.rows[0].price, 1860);
    assert.equal(q.rows[0].market, 1875);
    assert.equal(q.rows[0].marketDiffPct, -0.8);
    assert.equal(q.rows[1].marketDiffPct, 3.8);
    assert.equal(q.rows[2].market, null);
    assert.equal(q.rows[2].marketDiffPct, null);
    assert.equal(q.totals.marketAbove, 1);
    assert.equal(q.totals.marketCount, 2);
    assert.match(q.marketNote, /самовывоз/);
    assert.match(q.marketNote, /скидк/);
  });

  test('ни одной цены Промстроя — подписи нет', () => {
    const q = build([row(1, 1860, null)]);
    assert.equal(q.marketNote, null);
    assert.equal(q.totals.marketCount, 0);
  });

  test('выключенная из КП строка в «дороже Промстроя» не считается — ни в числителе, ни в знаменателе', () => {
    const q = build([row(1, 1900, 1830), row(2, 1860, 1875)], { rows: { 1: { off: true } } });
    assert.equal(q.totals.marketAbove, 0);
    assert.equal(q.totals.marketCount, 1);
  });
});

describe('Промстрой на странице', () => {
  test('колонка в таблице КП на экране — с подписью «самовывоз»', () => {
    assert.match(html, /<th class="num">Промстрой, BYN\/т<br><small>самовывоз<\/small><\/th>/);
  });
  test('в печатном листе КП Промстроя нет', () => {
    const sheet = /function sheetHtml\(q\)[\s\S]*?\n  }\n/.exec(html);
    assert.ok(sheet, 'функция печатного листа найдена');
    assert.doesNotMatch(sheet[0], /market|Промстрой/);
  });
  test('в строке позиции — «ориентир рынка, самовывоз»', () => {
    assert.match(html, /ориентир рынка, самовывоз/);
  });
});
