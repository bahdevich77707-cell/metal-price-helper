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

  test('подпись под позицией (Андрей 2026-12-20: «Сравнить с ПСМ» без прокрутки вправо): цена ПСМ и разница', () => {
    const q = build([row(1, 1900, 1830), row(2, 1860, 1874.68), row(3, 1900, null)]);
    const sp = (s) => s.replace(/\u00a0/g, ' ');
    assert.equal(sp(q.rows[0].marketText), 'ПСМ 1 830 BYN/т · мы ▲ на 3,8 % дороже');
    assert.equal(q.rows[0].marketAbove, true);
    assert.equal(sp(q.rows[1].marketText), 'ПСМ 1 875 BYN/т · мы ▼ на 0,8 % дешевле');
    assert.equal(q.rows[1].marketAbove, false);
    assert.equal(q.rows[2].marketText, 'ПСМ: такой позиции в прайсе нет');
  });

  test('объединённая позиция: надбавка ПСМ — по сумме тонн, а не по тоннам первой строки (Андрей 2026-12-21)', () => {
    const rebar = (id, tons, add) => Object.assign(row(id, 1860, 0), { name: 'Арматура 12', key: 'k', qty: tons, tons,
      market: { price: 1800, surcharge: add, total: 1800 + add, group: 'rebar' } });
    const two = (a, b) => build([a, b], { merged: [[1, 2]] }).rows;
    const big = two(rebar(1, 0.4, 80), rebar(2, 0.8, 50));
    assert.equal(big.length, 1);
    assert.equal(big[0].market, 1800, '1,2 т — без надбавки');
    assert.equal(two(rebar(1, 0.3, 80), rebar(2, 0.4, 80))[0].market, 1850, '0,7 т — надбавка до 1 т');
    assert.equal(build([rebar(1, 0.4, 80), rebar(2, 0.8, 50)]).rows[0].market, 1880, 'не объединены — у каждой своя');
  });

  test('прайс ПСМ не загружен — так и сказано, а не «такой позиции нет»', () => {
    const q = Q.build({ rows: [row(1, 1860, null)], rate: 3.65 }, { markup: '0' }, { client: 'Клиент', today: '2026-12-21', marketLoaded: false });
    assert.equal(q.rows[0].marketText, 'ПСМ: прайс не загружен');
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
  test('галочка «Сравнить с ПСМ» у полей КП, запоминается в браузере; отдельной колонки справа нет', () => {
    assert.match(html, /<input type="checkbox" id="quote-psm"[^>]*>\s*Сравнить с ПСМ/);
    assert.match(html, /metal-price-helper\.quote-psm\.v2/);
    assert.doesNotMatch(html, /<th[^>]*>Промстрой/);
  });
  test('включена по умолчанию (Андрей 2026-12-21: цену рынка важно видеть под каждой позицией); выключает только сам менеджер', () => {
    const fn = /var psmOn = \(function \(\) \{(.*)\}\)\(\);/.exec(html);
    const on = (stored) => new Function('localStorage', 'PSM_KEY', fn[1])({ getItem: () => stored }, 'k');
    assert.equal(on(null), true);
    assert.equal(on('1'), true);
    assert.equal(on('0'), false);
  });
  test('страница сообщает КП, загружен ли прайс ПСМ', () => {
    assert.match(html, /marketLoaded: /);
  });
  test('сравнение — под названием позиции и только при включённой галочке', () => {
    assert.match(html, /psmOn && x\.marketText/);
  });
  test('в печатном листе КП Промстроя нет', () => {
    const sheet = /function sheetHtml\(q\)[\s\S]*?\n  }\n/.exec(html);
    assert.ok(sheet, 'функция печатного листа найдена');
    assert.doesNotMatch(sheet[0], /market|Промстрой/);
  });
  test('в строке позиции — «Беларусь, самовывоз» и кнопка: у ПСМ и Сарыарки можно купить (Андрей 2026-12-21)', () => {
    assert.match(html, /Беларусь, самовывоз/);
    assert.match(html, /pickButton\('pick', rowId, 'Взять в расчёт', m\.id\)/);
  });
});
