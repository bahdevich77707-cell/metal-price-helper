import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const Q = require('../quote-core.js');
const html = readFileSync(new URL('../helper.html', import.meta.url), 'utf8');

// Объединение одинаковых позиций в КП (Андрей 2026-12-21): клиент заказал, например, лист одного размера и марки
// несколькими строками (разные партии/СП — у них разная цена поставщика), а в КП это одна позиция клиенту.
// Складываем тонны, цену (вход) считаем средней, взвешенной по тоннам каждой строки — так общая стоимость
// до наценки не меняется от того, что было несколько строк; наценку менеджер ставит уже на объединённую позицию.
const row = (id, name, entry, tons, extra = {}) => ({ id, no: id, metal: true, deleted: false, name, key: 'k' + id, grade: null, gost: null,
  lengthText: null, qty: tons, unit: 'т', tons, price: 1, entryPerTon: entry, market: null, expiredNote: null, gradeNote: null, pickNote: null, ...extra });
const build = (rows, quote = {}) => Q.build({ rows, rate: 3.65 }, Object.assign({ markup: '10' }, quote), { client: 'Клиент', today: '2026-12-21',
  settings: { quoteRoundTo: 1, quoteMinMarkupPct: 5 } });

describe('QuoteCore: объединение одинаковых позиций', () => {
  test('без quote.merged — обе строки отдельно, у каждой своя подсказка «можно объединить»', () => {
    const q = build([row(1, 'Лист 6 мм 1,5×3 Ст3сп-5', 1426, 0.212), row(2, 'Лист 6 мм 1,5×3 Ст3сп-5', 1409, 0.095),
      row(3, 'Лист 8 мм 1,5×3 Ст3сп-5', 1426, 0.282)]);
    assert.equal(q.rows.length, 3);
    assert.deepEqual(q.rows[0].mergeCandidate.ids, [1, 2]);
    assert.equal(q.rows[0].mergeCandidate.tons, 0.307);
    assert.deepEqual(q.rows[1].mergeCandidate.ids, [1, 2]);
    assert.equal(q.rows[2].mergeCandidate, null, 'другая толщина — не кандидат');
  });

  test('объединено: тонны сложены, вход — средний взвешенный по тоннам (а не простое среднее)', () => {
    const q = build([row(1, 'Лист 6 мм 1,5×3 Ст3сп-5', 1426, 0.212), row(2, 'Лист 6 мм 1,5×3 Ст3сп-5', 1409, 0.095)],
      { merged: [[1, 2]] });
    assert.equal(q.rows.length, 1);
    const x = q.rows[0];
    assert.equal(x.merged, true);
    assert.deepEqual(x.memberIds, [1, 2]);
    assert.equal(x.mergeCandidate, null);
    assert.equal(x.tons, 0.307);
    // (1426×0,212 + 1409×0,095) / 0,307 = 1420,74…, не (1426+1409)/2 = 1417,5
    assert.equal(x.entry, 1420.74);
    assert.notEqual(x.entry, (1426 + 1409) / 2);
    // Наценка — общая, как у любой новой позиции; применяется к объединённому входу
    assert.equal(x.price, Q.clientPrice(1420.74, 10, 1));
    assert.equal(x.sum, Math.round(x.price * 0.307 * 100) / 100);
    assert.equal(x.id, 'm1,2');
    assert.equal(x.rowNo, '1+2');
  });

  test('у объединённой строки своя наценка, как у обычной (по id «m1,2»)', () => {
    const q = build([row(1, 'Лист 6 мм', 1426, 0.212), row(2, 'Лист 6 мм', 1409, 0.095)],
      { merged: [[1, 2]], rows: { 'm1,2': { markup: '20' } } });
    assert.equal(q.rows[0].markupPct, 20);
    assert.equal(q.rows[0].markupOwn, true);
  });

  test('галочка «в КП» у объединённой строки убирает её целиком', () => {
    const q = build([row(1, 'Лист 6 мм', 1426, 0.212), row(2, 'Лист 6 мм', 1409, 0.095)],
      { merged: [[1, 2]], rows: { 'm1,2': { off: true } } });
    assert.equal(q.rows[0].included, false);
    assert.equal(q.items.length, 0);
  });

  test('три одинаковые строки объединяются разом', () => {
    const q = build([row(1, 'Круг 20 Ст3', 1000, 1), row(2, 'Круг 20 Ст3', 1100, 2), row(3, 'Круг 20 Ст3', 1200, 1)],
      { merged: [[1, 2, 3]] });
    assert.equal(q.rows.length, 1);
    assert.equal(q.rows[0].tons, 4);
    // (1000×1 + 1100×2 + 1200×1) / 4 = 1100
    assert.equal(q.rows[0].entry, 1100);
  });

  test('группа невалидна — не крашит и не объединяет, остаётся как было', () => {
    // Разные названия — хоть и в одной группе quote.merged (повреждённое состояние или правка позиции после объединения)
    const q1 = build([row(1, 'Лист 6 мм', 1426, 0.212), row(2, 'Лист 8 мм', 1409, 0.095)], { merged: [[1, 2]] });
    assert.equal(q1.rows.length, 2);
    // Один из id пропал (строку удалили) — тоже не объединяем
    const q2 = build([row(1, 'Лист 6 мм', 1426, 0.212)], { merged: [[1, 2]] });
    assert.equal(q2.rows.length, 1);
    assert.equal(q2.rows[0].merged, false);
    // Один из членов группы без цены — тоже не объединяем (не с чем усреднять)
    const q3 = build([row(1, 'Лист 6 мм', 1426, 0.212), row(2, 'Лист 6 мм', null, 0.095)], { merged: [[1, 2]] });
    assert.equal(q3.rows.length, 2);
  });

  test('clean(): «merged» — массивы ≥2 уникальных чисел; мусор отбрасывается', () => {
    const c = Q.clean({ merged: [[1, 2], [3], ['x', 4, 4], [5, 5], null, [6, 7], [6, 8]] });
    assert.deepEqual(c.merged, [[1, 2], [6, 7]]);
    assert.deepEqual(Q.clean({}).merged, []);
    assert.deepEqual(Q.clean({ merged: 'x' }).merged, []);
  });

  test('clean(): rows принимает и обычный id, и составной «m1,2»', () => {
    const c = Q.clean({ rows: { 5: { markup: '7' }, 'm1,2': { off: true }, bad: { markup: '1' } } });
    assert.deepEqual(Object.keys(c.rows).sort(), ['5', 'm1,2']);
  });

  test('переразобрали заявку — объединения сбрасываются (id могут указывать на другие строки)', () => {
    const take = html.slice(html.indexOf("$('parse').addEventListener"), html.indexOf("$('parse').addEventListener") + 300);
    assert.match(take, /state\.quote\.merged = \[\]/);
  });

  test('страница: подсказка «Объединить» у кандидатов, «Разъединить» у объединённой', () => {
    const fn = html.slice(html.indexOf('function quoteRowHtml('), html.indexOf('function sheetHtml('));
    assert.match(fn, /data-merge="/);
    assert.match(fn, /data-unmerge="/);
    assert.match(html, /\$\('quote-rows'\)\.addEventListener\('click'/);
  });
});

// Андрей 2026-12-21, по скриншоту: заголовок объединённой строки называл позиции «2+4+5…», а подпись ниже — «№№ 1, 3, 4…»
// (номер строки id на единицу меньше отображаемого номера позиции rowNo) — Андрей принял это расхождение за то, что
// объединились разные позиции. Номер в заголовке и в подписи должен быть один и тот же — отображаемый номер позиции
describe('QuoteCore: номер объединённой строки', () => {
  test('заголовок и подпись называют те же номера, что видны в таблице «Позиции» (rowNo, не id)', () => {
    const fake = (id, no) => row(id, 'Лист 5 мм 1,5×3 09Г2С', 1426, 0.2, { no });
    const q = build([fake(1, 2), fake(3, 4)], { merged: [[1, 3]] });
    const x = q.rows[0];
    assert.equal(x.rowNo, '2+4');
    assert.match(x.qtyText, /№№ 2, 4/);
    assert.doesNotMatch(x.qtyText, /№№ 1, 3\b/);
  });
});
