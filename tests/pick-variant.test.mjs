import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const H = require('../helper-core.js');
const Q = require('../quote-core.js');

// Этап 4 (решение Андрея 2026-12-16): альтернативный раскрой, ценовой ориентир и прочее сами в расчёт не идут и позицию
// не подменяют. Менеджер выбирает вариант сам: edits[id].pick = id варианта. Выбор главнее автоматического подбора,
// но слабее цены, вписанной руками; в расчёте у такого выбора — предупреждение.
const REF = 'В прайсе не указан раскрой. Цена предоставлена как ориентир. Формат листа требует уточнения';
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

const LINE = 'Лист 6 мм 2000х6000 Ст3 — 10 т';
const run = (offers, mc = [], extra = {}, text = LINE) =>
  H.evaluate({ text, rate: '3,65', today: TODAY, sources: { offers, mc, list: [] }, ...extra });
// Как делает страница: менеджер нажимает «Взять в расчёт» у варианта — в правках появляется его id
const idOf = (offers, mc, pred, text = LINE) => run(offers, mc, {}, text).rows[0].variants.find(pred).id;
const pickRow = (offers, mc, pred, extra = {}, text = LINE) => {
  const pick = idOf(offers, mc, pred, text);
  const { edits = {}, ...rest } = extra;
  // Правки строки 0 складываются: выбор плюс то, что передал тест (например priceFrom)
  return { pick, result: run(offers, mc, { ...rest, edits: { ...edits, 0: { ...edits[0], pick } } }, text) };
};
const isType = (type) => (v) => v.type === type;

describe('выбор варианта менеджером', () => {
  const offers = () => [item('2×6', 82000, A), item('1,5×6', 80000, A), item(null, 79000, B)];

  test('без выбора в расчёте точное, альтернатива и ориентир цену не подменяют', () => {
    const row = run(offers()).rows[0];
    assert.equal(row.price, 82000);
    assert.equal(row.pickId, null);
    assert.equal(row.pickNote, null);
  });

  test('выбран альтернативный раскрой — его цена в расчёте, вариант отмечен inCalc', () => {
    const { pick, result } = pickRow(offers(), [], isType('alt-cut'));
    const row = result.rows[0];
    assert.equal(row.price, 80000);
    assert.equal(row.priceFrom, 'offer');
    assert.equal(row.pickId, pick);
    assert.equal(row.picked.type, 'alt-cut');
    assert.deepEqual(row.variants.filter((v) => v.inCalc).map((v) => v.id), [pick]);
    assert.ok(row.entryPerTon > 0);
  });

  test('предупреждение о выборе — у строки, в предупреждениях расчёта, по шагам и в «Скопировать»', () => {
    const { result } = pickRow(offers(), [], isType('alt-cut'));
    const row = result.rows[0];
    assert.match(row.pickNote, /Выбран альтернативный раскрой вместо запрошенного \(лист 1,5×6 вместо 2×6\)/);
    assert.ok(result.warnings.some((w) => /Выбраны вручную предложения, отличающиеся от заявки.* у 1 поз/.test(w)), result.warnings.join(' | '));
    assert.ok(result.steps.rows[0].lines.includes(row.pickNote));
    assert.ok(result.copy.includes('Выбраны вручную предложения'));
  });

  test('выбран ценовой ориентир — в расчёте, с текстом ТЗ в предупреждении', () => {
    const { result } = pickRow(offers(), [], isType('reference'));
    const row = result.rows[0];
    assert.equal(row.price, 79000);
    assert.ok(row.pickNote.includes(REF), row.pickNote);
  });

  test('выбрано предложение другой марки — в расчёте, с причиной отличия', () => {
    const other = item('2×6', 90000, A, { grade: '09Г2С', text: 'Лист г/к 6 мм 09Г2С 2×6' });
    const { result } = pickRow([...offers(), other], [], isType('other'));
    assert.equal(result.rows[0].price, 90000);
    assert.match(result.rows[0].pickNote, /марка 09Г2С вместо Ст3/);
  });

  test('выбрана не самая дешёвая точная цена — идёт в расчёт, предупреждения о выборе нет', () => {
    const list = [item('2×6', 82000, A), item('2×6', 85000, B)];
    const { result } = pickRow(list, [], (v) => v.price === 85000);
    assert.equal(result.rows[0].price, 85000);
    assert.equal(result.rows[0].pickNote, null);
    assert.equal(result.rows[0].picked.type, 'exact');
  });

  test('выбрана цена МС при наличии точного СП — priceFrom «прайс МС», СП не в расчёте', () => {
    const mc = [item(null, 65000, MC_SRC, { tons: null })];
    const line = 'Лист 6 мм 1500х6000 Ст3 — 10 т';
    const o = [item('1,5×6', 80000, A)];
    assert.equal(run(o, mc, {}, line).rows[0].priceFrom, 'offer', 'без выбора берётся СП');
    const { result } = pickRow(o, mc, (v) => v.kind === 'mc', {}, line);
    assert.equal(result.rows[0].priceFrom, 'mc-price');
    assert.equal(result.rows[0].price, 65000);
    assert.equal(result.rows[0].variants.filter((v) => v.inCalc).length, 1);
  });

  test('цена, вписанная руками, главнее выбора', () => {
    const row0 = run(offers()).rows[0];
    const pick = row0.variants.find(isType('alt-cut')).id;
    const r = run(offers(), [], { edits: { 0: { pick } }, prices: { [row0.key]: '70000' } });
    assert.equal(r.rows[0].priceFrom, 'mc-manual');
    assert.equal(r.rows[0].price, 70000);
    assert.equal(r.rows[0].pickNote, null);
  });

  test('выбор главнее «взять цену МС вместо СП»', () => {
    const mc = [item(null, 65000, MC_SRC, { tons: null })];
    const o = [item('1,5×6', 80000, A), item('2×6', 82000, A)];
    // Для заявки 2×6 лист МС стандартного формата (1,5×6) — тоже альтернативный раскрой, поэтому берём именно СП
    const { result } = pickRow(o, mc, (v) => v.type === 'alt-cut' && v.kind === 'offer', { edits: { 0: { priceFrom: 'mc-price' } } });
    assert.equal(result.rows[0].price, 80000);
    assert.equal(result.rows[0].priceFrom, 'offer');
  });

  test('остаток и срок считаются по выбранному предложению, а не по автоматическому', () => {
    const old = src('fe', 'СП Старое', { expired: true, validTo: '2026-11-27' });
    const list = [item('2×6', 82000, A, { tons: 100 }), item('1,5×6', 80000, old, { tons: 1 })];
    const { result } = pickRow(list, [], isType('alt-cut'));
    const row = result.rows[0];
    assert.equal(row.stockNote, 'в СП только 1 т');
    assert.match(row.expiredNote, /Срок действия, указанный в спецпредложении, истёк/);
  });

  test('лист в штуках и другой раскрой — предупреждение, что вес и количество листов считались по запрошенному формату', () => {
    const { result } = pickRow(offers(), [], isType('alt-cut'), {}, 'Лист 6 мм 2000х6000 Ст3 — 10 шт');
    assert.match(result.rows[0].pickNote, /количество листов/);
    const tonsLine = pickRow(offers(), [], isType('alt-cut'), {}, LINE).result.rows[0].pickNote;
    assert.ok(!/количество листов/.test(tonsLine), 'в тоннах пересчёт листов не нужен');
  });
});

describe('выбранного предложения больше нет', () => {
  const offers = () => [item('2×6', 82000, A), item('1,5×6', 80000, A)];

  test('такого id нет в источниках — расчёт автоматический, строка и расчёт говорят об этом', () => {
    const r = run(offers(), [], { edits: { 0: { pick: 'fx:99' } } });
    const row = r.rows[0];
    assert.equal(row.price, 82000);
    assert.equal(row.pickId, null);
    assert.equal(row.pickMissing, true);
    assert.match(row.pickNote, /Выбранное вами предложение не найдено в источниках/);
    assert.ok(r.warnings.some((w) => /Выбранное предложение не найдено в источниках у 1 поз/.test(w)), r.warnings.join(' | '));
  });

  test('у выбранного предложения нет цены за тонну — тоже как «не найдено», цена не ломается', () => {
    const noPrice = item('1,5×6', null, A, { priceNote: 'цена за кг' });
    const id = 'fa:' + noPrice.fileIdx;
    const r = run([item('2×6', 82000, A), noPrice], [], { edits: { 0: { pick: id } } });
    assert.equal(r.rows[0].price, 82000);
    assert.equal(r.rows[0].pickMissing, true);
  });
});

describe('КП и выбранные вручную предложения', () => {
  const offers = () => [item('2×6', 82000, A), item('1,5×6', 80000, A)];

  test('КП: цена из вручную выбранного предложения с отличиями — предупреждение', () => {
    const { result } = pickRow(offers(), [], isType('alt-cut'));
    const q = Q.build(result, {}, { client: 'Стройтрест', today: TODAY });
    assert.equal(q.items.length, 1);
    assert.ok(q.warnings.some((w) => /вручную выбранного предложения, отличающегося от заявки.* в КП у 1 поз/.test(w)), q.warnings.join(' | '));
  });

  test('КП: автоматическая цена — предупреждения о выборе нет', () => {
    const q = Q.build(run(offers()), {}, { client: 'Стройтрест', today: TODAY });
    assert.ok(!q.warnings.some((w) => /выбранного/.test(w)));
  });
});

// Андрей 2026-12-19 (скриншот): одинаковые строки СП (тот же лист и цена, разные остатки) склеены в один вариант «таких строк: N»;
// «В заявку» у второй карточки выбирал первую — отметка «в заявке» и остаток уходили на верхнюю. Выбрана строка — она и в расчёте
describe('выбор одной из одинаковых строк СП', () => {
  const twin = () => [item('1,4×2,5', 58565, A, { tons: 0.065 }), item('1,4×2,5', 58565, A, { tons: 0.205 }), item('1,4×2,5', 58565, A, { tons: 0.09 })];
  const L = 'Лист 6 мм 1,4×2,5 Ст3 — 0,205 т';
  test('pick = вторая строка → pickId и остаток именно её', () => {
    const offers = twin();
    const second = offers[1].source.fileId + ':' + offers[1].fileIdx;
    const row = run(offers, [], { edits: { 0: { pick: second } } }, L).rows[0];
    assert.equal(row.pickId, second);
    assert.equal(row.price, 58565);
    assert.equal(row.stockNote, null, 'остаток 0,205 т — хватает, «в СП только 0,065 т» не пишется');
  });
});
