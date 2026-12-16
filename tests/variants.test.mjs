import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const H = require('../helper-core.js');

// Модель вариантов (этап 3, решения Андрея 2026-12-16): для строки заявки — ВСЕ найденные предложения, без лимита,
// разделённые по типу: exact (точное), expired (точное из СП с истёкшим сроком), alt-cut (другой раскрой),
// reference (раскрой не указан — ценовой ориентир), other (другая марка, вид, покрытие, неконд…).
// В расчёт сами идут только exact и expired; альтернативы и ориентиры выбирает менеджер.
const REF = 'В прайсе не указан раскрой. Цена предоставлена как ориентир. Формат листа требует уточнения';
const EXPIRED = 'Срок действия, указанный в спецпредложении, истёк. Файл остаётся в общей папке. Необходимо подтвердить актуальность цены у поставщика';
const TODAY = '2026-12-16';

const src = (id, label, extra = {}) => ({ type: 'offer', label, date: '2026-12-10', stale: false, expired: false, validTo: null,
  fileId: id, fileName: label + '.xlsx', fileUrl: 'https://drive.google.com/open?id=' + id, ...extra });
const A = src('fa', 'СП А'), B = src('fb', 'СП Б');
const MC_SRC = { type: 'mc', label: 'Прайс МС', date: '2026-12-10', stale: false, fileId: 'fm', fileName: 'metserv.zip',
  fileUrl: 'https://drive.google.com/open?id=fm' };

let idx = 0;
const item = (cut, price, source, extra = {}) => ({ key: 'sheet:6 мм', kind: 'sheet', name: 'Лист 6 мм', grade: 'Ст3', variant: null,
  metal: 'steel', special: null, cut, price, priceNote: null, tons: 20,
  text: 'Лист г/к 6 мм Ст3' + (cut ? ' ' + cut : ''), source, fileIdx: idx++, ...extra });
const mcItem = (price, extra) => item(null, price, MC_SRC, { tons: null, ...extra });

const LINE_15x6 = 'Лист 6 мм 1500х6000 Ст3 — 10 т';
const LINE_2x6 = 'Лист 6 мм 2000х6000 Ст3 — 10 т';
const rowOf = (text, offers, mc = []) =>
  H.evaluate({ text, rate: '3,65', today: TODAY, sources: { offers, mc, list: [] } }).rows[0];
const prices = (row, type) => row.variants.filter((v) => v.type === type).map((v) => v.price);

describe('варианты: типы разделены, ничего не теряется', () => {
  const offers = () => [
    item('1,5×6', 80000, A), item('1,5×6', 78500, B), item('2×6', 82000, A), item('1,5×3', 83000, A),
    item(null, 79000, A),
    item('1,5×6', 77000, src('fe', 'СП Старое', { expired: true, validTo: '2026-11-27' }))
  ];

  test('заявка 1500×6000: точные, просроченное, альтернативные раскрои, ориентир — каждое в своём типе', () => {
    const row = rowOf(LINE_15x6, offers(), [mcItem(65000)]);
    assert.deepEqual(prices(row, 'exact'), [65000, 78500, 80000]);
    assert.deepEqual(prices(row, 'expired'), [77000]);
    assert.deepEqual(prices(row, 'alt-cut'), [82000, 83000]);
    assert.deepEqual(prices(row, 'reference'), [79000]);
    assert.deepEqual(prices(row, 'other'), []);
    assert.equal(row.variants.length, 7);
  });

  test('в расчёте — самая дешёвая из точных и просроченных, то есть из СП, а не из альтернатив и ориентира', () => {
    const row = rowOf(LINE_15x6, offers(), [mcItem(65000)]);
    assert.equal(row.priceFrom, 'offer');
    assert.equal(row.price, 77000);
    assert.equal(row.variants.filter((v) => v.inCalc).length, 1);
    assert.equal(row.variants.find((v) => v.inCalc).price, 77000);
  });

  test('самая выгодная цена отмечена внутри каждого типа', () => {
    const row = rowOf(LINE_15x6, offers(), [mcItem(65000)]);
    const cheapest = (type) => row.variants.filter((v) => v.type === type && v.cheapest).map((v) => v.price);
    assert.deepEqual(cheapest('exact'), [65000]);
    assert.deepEqual(cheapest('alt-cut'), [82000]);
    assert.deepEqual(cheapest('reference'), [79000]);
  });
});

describe('ориентир: раскрой в СП не указан', () => {
  test('цена показана, предупреждение — дословно из ТЗ, тип reference', () => {
    const row = rowOf(LINE_15x6, [item(null, 79000, A)]);
    assert.equal(row.variants.length, 1);
    const v = row.variants[0];
    assert.equal(v.type, 'reference');
    assert.equal(v.price, 79000);
    assert.ok(v.warnings.includes(REF), v.warnings.join(' | '));
  });

  test('сам в расчёт не идёт и цену не подменяет: цены в расчёте нет', () => {
    const row = rowOf(LINE_15x6, [item(null, 79000, A)]);
    assert.equal(row.price, null);
    assert.equal(row.priceFrom, null);
    assert.equal(row.variants[0].inCalc, false);
  });

  test('стандартный раскрой в заявке не делает СП без раскроя «точным» (решение 2026-12-16 отменяет 2026-12-15)', () => {
    for (const line of ['Лист 6 мм Ст3 — 10 т', LINE_15x6]) {
      const row = rowOf(line, [item(null, 79000, A)]);
      assert.equal(row.price, null, line);
      assert.deepEqual(prices(row, 'reference'), [79000], line);
    }
  });

  test('есть цена МС — ориентир её не вытесняет', () => {
    const row = rowOf(LINE_15x6, [item(null, 60000, A)], [mcItem(65000)]);
    assert.equal(row.priceFrom, 'mc-price');
    assert.equal(row.price, 65000);
    assert.deepEqual(prices(row, 'reference'), [60000]);
  });

  test('МС без раскроя — по-прежнему точное совпадение со стандартным форматом и идёт в расчёт', () => {
    const row = rowOf(LINE_15x6, [], [mcItem(65000)]);
    assert.equal(row.priceFrom, 'mc-price');
    assert.equal(row.price, 65000);
    assert.deepEqual(prices(row, 'exact'), [65000]);
    assert.deepEqual(prices(row, 'reference'), []);
  });
});

describe('альтернативный раскрой: показан, но исходную позицию не подменяет', () => {
  test('заявка 2000×6000: лист 1500×6000 — альтернатива с пометкой, в расчёте цена 2×6', () => {
    const row = rowOf(LINE_2x6, [item('1,5×6', 80000, A), item('2×6', 82000, A)]);
    assert.deepEqual(prices(row, 'exact'), [82000]);
    assert.deepEqual(prices(row, 'alt-cut'), [80000]);
    assert.ok(row.variants.find((v) => v.type === 'alt-cut').warnings.some((w) => /лист 1,5×6 вместо 2×6/.test(w)));
    assert.equal(row.price, 82000);
  });

  test('есть только альтернатива — цены в расчёте нет, выбор за менеджером', () => {
    const row = rowOf(LINE_2x6, [item('1,5×6', 80000, A)]);
    assert.equal(row.price, null);
    assert.equal(row.priceFrom, null);
    assert.deepEqual(prices(row, 'alt-cut'), [80000]);
  });

  test('просроченное СП с другим раскроем — в своём типе, предупреждение о сроке тоже есть', () => {
    const old = src('fe', 'СП Старое', { expired: true, validTo: '2026-11-27' });
    const v = rowOf(LINE_2x6, [item('1,5×6', 80000, old)]).variants[0];
    assert.equal(v.type, 'alt-cut');
    assert.equal(v.expired, true);
    assert.ok(v.warnings.includes(EXPIRED));
  });

  test('просроченное точное — тип expired с предупреждением о сроке', () => {
    const old = src('fe', 'СП Старое', { expired: true, validTo: '2026-11-27' });
    const v = rowOf(LINE_15x6, [item('1,5×6', 80000, old)]).variants[0];
    assert.equal(v.type, 'expired');
    assert.equal(v.validTo, '2026-11-27');
    assert.ok(v.warnings.includes(EXPIRED));
    assert.equal(v.inCalc, true);
  });
});

describe('показываются все предложения, без лимита', () => {
  test('шесть альтернативных раскроев — все шесть в вариантах', () => {
    const cuts = ['1,5×3', '2×6', '2×3', '1,25×2,5', '1,5×8', '1,5×12'];
    const row = rowOf(LINE_15x6, cuts.map((c, i) => item(c, 80000 + i * 100, A)));
    assert.equal(prices(row, 'alt-cut').length, 6);
    assert.equal(row.variants.length, 6);
  });

  test('одинаковые строки одного файла (один товар, разные склады) — один вариант со счётчиком', () => {
    const row = rowOf(LINE_15x6, [item('1,5×6', 80000, A), item('1,5×6', 80000, A), item('1,5×6', 80000, A), item('1,5×6', 80000, A)]);
    assert.equal(row.variants.length, 1);
    assert.equal(row.variants[0].count, 4);
  });

  test('одинаковый текст, но другая цена или другой файл — не схлопываются', () => {
    const row = rowOf(LINE_15x6, [item('1,5×6', 80000, A), item('1,5×6', 81000, A), item('1,5×6', 80000, B)]);
    assert.equal(row.variants.length, 3);
  });
});

describe('другая марка и прочее — тип other', () => {
  test('09Г2С вместо Ст3 — other с причиной, в расчёт не идёт', () => {
    const row = rowOf(LINE_15x6, [item('1,5×6', 90000, A, { grade: '09Г2С', text: 'Лист г/к 6 мм 09Г2С 1,5×6' })]);
    assert.equal(row.variants.length, 1);
    assert.equal(row.variants[0].type, 'other');
    assert.ok(row.variants[0].warnings.some((w) => /марка 09Г2С вместо Ст3/.test(w)));
    assert.equal(row.price, null);
  });

  test('МС: строка дороже группы больше чем на 10% — «другой товар», other, в расчёт не идёт; средняя прежняя', () => {
    const row = rowOf(LINE_15x6, [], [mcItem(50000), mcItem(52000), mcItem(70000)]);
    assert.deepEqual(prices(row, 'exact'), [50000, 52000]);
    assert.deepEqual(prices(row, 'other'), [70000]);
    assert.equal(row.price, 52000);
  });
});

describe('откуда предложение: файл и прямая ссылка', () => {
  test('у варианта — название файла, ссылка, дата, поставщик, остаток, марка, формат', () => {
    const v = rowOf(LINE_15x6, [item('1,5×6', 80000, A)]).variants[0];
    assert.equal(v.label, 'СП А');
    assert.equal(v.fileName, 'СП А.xlsx');
    assert.equal(v.fileUrl, 'https://drive.google.com/open?id=fa');
    assert.equal(v.dateText, '10.12');
    assert.equal(v.tons, 20);
    assert.equal(v.grade, 'Ст3');
    assert.equal(v.cut, '1,5×6');
    assert.equal(v.size, '6 мм');
    assert.equal(v.price, 80000);
    assert.equal(v.currency, '₽/т');
  });

  test('у МС — тоже файл и ссылка; идентификатор варианта стабилен и различает строки файла', () => {
    const row = rowOf(LINE_15x6, [item('1,5×6', 80000, A), item('1,5×6', 81000, A)], [mcItem(65000)]);
    const ids = row.variants.map((v) => v.id);
    assert.equal(new Set(ids).size, ids.length);
    assert.ok(ids.every((id) => /^f[abm]:\d+$/.test(id)), ids.join());
    const mc = row.variants.find((v) => v.label === 'Прайс МС');
    assert.equal(mc.fileName, 'metserv.zip');
    assert.equal(mc.fileUrl, 'https://drive.google.com/open?id=fm');
  });

  test('источник без файла (вписанная вручную цена, тесты) — вариантов нет, ничего не ломается', () => {
    const row = rowOf(LINE_15x6, []);
    assert.deepEqual(row.variants, []);
  });
});
