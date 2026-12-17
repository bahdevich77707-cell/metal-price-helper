import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const O = require('../offer-core.js');
const Parse = require('../parse-core.js');
const S = require('../helper-settings.js');

// 2026-12-17: Андрей положил в общую папку «счёт Металлоторга» — таблица, распознанная из скана: «Цена без НДС» (НДС 0%),
// «‘» вместо «×», «З» вместо 3, «О» вместо 0, в конце строки «А». Цены и количества ниже выдуманы, названия — как в файле.

const book = (rows) => ({ sheets: [{ name: 'Sheet1', rows }] });
const HEAD = ['Наименование товара', 'Кол-во', 'Ед.изм', 'Цена без НДС', 'Сумма без НДС', 'НДС', 'Сумма НДС', 'Всего с НДС', '~Шт'];
const row = (name, price) => [name, '1.000', 'тн', String(price), String(price), '0%', '0.00', String(price), '1'];
const keysOf = (names) => O.parseOffer(book([HEAD, ['1', 'а', '3', '4', '5', '6', '7', '8', '9'], ...names.map((n) => row(n, 40000))]), 'х.xlsx')
  .items.map((i) => i.key);

describe('«Цена без НДС» → цена с НДС России × делитель, дальше всё по нашей формуле', () => {
  test('цена пересчитывается на НДС, а не отбрасывается', () => {
    const r = O.parseOffer(book([HEAD, row('Труба ВГП 50*3,0 А', 36885.25)]), 'х.xlsx');
    assert.equal(r.items[0].price, Math.round(36885.25 * S.vatDivisor * 100) / 100);
    assert.equal(r.items[0].priceNote, null);
  });

  test('у позиции пометка, что цена пересчитана', () => {
    const r = O.parseOffer(book([HEAD, row('Труба ВГП 50*3,0 А', 36885.25)]), 'х.xlsx');
    assert.match(r.items[0].vatNote, /без НДС/);
    assert.match(r.items[0].vatNote, /1,22/);
  });

  test('вход в РБ: цена × 1,22 / 1,22 — как цена без НДС, до копейки', () => {
    const r = O.parseOffer(book([HEAD, row('Труба ВГП 50*3,0 А', 36885.25)]), 'х.xlsx');
    const H = require('../helper-core.js');
    assert.equal(H.entryByn(r.items[0].price, 3.65, S), Math.round(36885.25 * 3.65) / 100);
  });

  test('есть и «Цена», и «Цена без НДС»: берём «Цену» (с НДС) как есть', () => {
    const r = O.parseOffer(book([
      ['Наименование', 'Цена без НДС', 'Цена с НДС'],
      ['Уголок 50х5 Ст3', 50000, 61000]
    ]), 'х.xlsx');
    assert.equal(r.items[0].price, 61000);
    assert.equal(r.items[0].vatNote || null, null);
  });

  test('колонка «Цена, руб/кг» по-прежнему не берётся', () => {
    const r = O.parseOffer(book([['Наименование', 'Цена, руб/кг'], ['Уголок 50х5 Ст3', 70000]]), 'х.xlsx');
    assert.equal(r.items[0].price, null);
  });
});

describe('счёт из скана: мусор распознавания не портит ключ позиции', () => {
  const cases = [
    ['Арматура А1 14мм. 11.7 А', 'rebar:14'],
    ['Круг Ст40ХН 260мм ТУ 14-1-2118.ГОСТ 4543-16.3ГП А', 'round:260'],
    ['Круг Ст20хнЗа 300 мм ГОСТ 2590-06. 4543-16. 2ГП А', 'round:300'],
    ['Круг Ст40ХН2МА 130мм ГОСТ 2590-06. 4543-16, 2ГП.НД обточка А-', 'round:130'],
    ['Полоса 20‘4 (6м) А', 'strip:20×4'],
    ['Полоса СтЗ 40‘6 (6+нд) А', 'strip:40×6'],
    ['Труба проф 160 ‘120‘4,0 12м+нд А', 'pipe-prof:160×120×4'],
    ['Труба проф 300 *200*8,0 12м+нд А', 'pipe-prof:300×200×8'],
    ['Труба проф стО9Г2С 180 *180*7,0 12м+нд А', 'pipe-prof:180×180×7'],
    ['Труба ВГП 15 *2.8 А', 'vgp:15×2,8'],
    ['Труба ЭС 76 ‘3.5 А', 'pipe:76×3,5'],
    ['Уголок 25‘25‘4 А', 'angle:25×4'],
    ['Уголок СтО9Г2С 40‘40‘4 (12м) А', 'angle:40×4'],
    ['Уголок СтО9Г2С 63*63*5 А', 'angle:63×5'],
    ['Швеллер 24 А', 'channel:24П']
  ];
  cases.forEach(([name, key]) => test(name + ' → ' + key, () => {
    assert.deepEqual(keysOf([name]), [key]);
  }));

  test('марка «СтО9Г2С» читается как 09Г2С, «СтЗ» — как Ст3', () => {
    const r = O.parseOffer(book([HEAD, row('Уголок СтО9Г2С 40‘40‘4 (12м) А', 40000), row('Полоса СтЗ 40‘6 (6+нд) А', 50000)]), 'х.xlsx');
    assert.deepEqual(r.items.map((i) => i.grade), ['09Г2С', 'Ст3']);
  });

  test('чистка — только в таблицах-счетах: в обычном СП «З» и «О» остаются как есть', () => {
    const r = O.parseOffer(book([['Наименование', 'Цена'], ['Уголок 50х5 Ст3 А', 70000]]), 'х.xlsx');
    assert.equal(r.items[0].key, 'angle:50×5');
  });
});

describe('разбор строк заявки и СП: то, что чинилось заодно', () => {
  const p = (s) => Parse.parseLine(s);
  test('«Ст09Г2С» — марка, а не потеря строки', () => {
    assert.equal(p('Уголок Ст09Г2С 40*40*4 5 т').key, 'angle:40×4');
    assert.equal(p('Уголок Ст09Г2С 40*40*4 5 т').grade, '09Г2С');
  });
  test('«Круг Ст40ХН 260мм» — диаметр 260, а не 40 из марки', () => {
    assert.equal(p('Круг Ст40ХН 260мм 2 т').key, 'round:260');
  });
  test('«Арматура А3 12» — класс А3, диаметр 12', () => {
    assert.equal(p('Арматура А3 12 5 т').key, 'rebar:12');
    assert.equal(p('Арматура А3 12 5 т').grade, 'А3');
  });
  test('«Арматура А12» — по-прежнему не класс', () => {
    assert.equal(p('Арматура А12 5 т').key, 'rebar:12');
  });
});

describe('пометка о пересчёте видна менеджеру в списке предложений', () => {
  const H = require('../helper-core.js');
  test('у предложения из файла «без НДС» — предупреждение; у обычного СП его нет', () => {
    const note = 'В файле цена без НДС: пересчитана на НДС России (× 1,22)';
    const src = { type: 'offer', label: 'СП', date: '2026-12-17', stale: false, expired: false, validTo: null, fileId: 'f1', fileName: 'x.xlsx', fileUrl: 'https://drive.google.com/open?id=f1' };
    const mk = (vatNote, i) => ({ key: 'angle:50×5', kind: 'angle', name: 'Уголок 50×5', grade: null, variant: null, metal: 'steel', special: null,
      cut: null, price: 70000, priceNote: null, vatNote, tons: 5, text: 'Уголок 50х5', source: src, fileIdx: i });
    const row = (vatNote) => H.evaluate({ text: 'Уголок 50х5 — 3 т', rate: '3,65', today: '2026-12-17', sources: { offers: [mk(vatNote, 1)], mc: [], list: [] } }).rows[0];
    assert.ok(row(note).variants[0].warnings.includes(note));
    assert.ok(!row(null).variants[0].warnings.some((w) => /без НДС/.test(w)));
  });
});

// 2026-12-17: в «Выгодных СП» у позиций Металлоторга «остаток не указан»: в счёте колонка «Кол-во» (тонны — в колонке «Ед.изм»),
// а ядро искало остаток только в колонках вроде «Остаток, тн». В счёте количество — то, что предложено, оно и есть остаток.
describe('счёт: «Кол-во» с единицей «тн» — остаток в тоннах', () => {
  const rowU = (name, qty, unit) => [name, qty, unit, '40000', '1', '0%', '0.00', '1', '1'];
  const tonsOf = (rows) => O.parseOffer(book([HEAD, ...rows]), 'х.xlsx').items.map((i) => i.tons);

  test('«1.420 тн» → 1,42 т; число строкой с точкой читается', () => {
    assert.deepEqual(tonsOf([rowU('Труба ВГП 50*3,0 А', '1.420', 'тн')]), [1.42]);
  });

  test('единица, испорченная распознаванием («TH», «Til», «т»), — тоже тонны', () => {
    assert.deepEqual(tonsOf([rowU('Труба ВГП 50*3,0 А', '3.328', 'TH'), rowU('Труба ЭС 76 ‘3.5 А', '12.727', 'Til'), rowU('Швеллер 24 А', '0.876', 'т')]), [3.328, 12.727, 0.876]);
  });

  test('единица не тонны (шт, м, кг) — это не остаток в тоннах', () => {
    assert.deepEqual(tonsOf([rowU('Труба ВГП 50*3,0 А', '14', 'шт'), rowU('Труба ВГП 40*3,0 А', '100', 'м'), rowU('Труба ВГП 32*3,2 А', '500', 'кг')]), [null, null, null]);
  });

  test('обычный СП с колонкой «Кол-во» без единицы остаток не берёт — как и раньше', () => {
    const r = O.parseOffer(book([['Наименование', 'Кол-во', 'Цена'], ['Уголок 50х5 Ст3', 5, 70000]]), 'х.xlsx');
    assert.equal(r.items[0].tons, null);
  });

  test('колонка «Остаток, тн» главнее: если она есть, «Кол-во» не трогаем', () => {
    const r = O.parseOffer(book([['Наименование товара', 'Кол-во', 'Ед.изм', 'Цена', 'Сумма', 'Остаток, тн'], ['Уголок 50х5 Ст3', '2.000', 'тн', 70000, 1, 7]]), 'х.xlsx');
    assert.equal(r.items[0].tons, 7);
  });
});
