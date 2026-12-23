import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const H = require('../helper-core.js');
const Q = require('../quote-core.js');

// Андрей 2026-12-23: взят другой раскрой из СП — в КП позиция называется по СП («Лист 6 мм 2×6»), а не как в заявке;
// одна позиция собирается из нескольких партий СП со своими тоннами (edits[id].lots)
const TODAY = '2026-12-23';
const SRC = { type: 'offer', label: 'СП ММК', date: '2026-12-21', stale: false, expired: false, validTo: null,
  fileId: 'fm', fileName: 'СП ММК.xlsx', fileUrl: 'https://drive.google.com/open?id=fm' };
const sheet = (t, cut, price, tons, idx) => ({ key: 'sheet:' + t + ' мм', kind: 'sheet', name: 'Лист ' + t + ' мм', grade: 'Ст3', variant: null,
  metal: 'steel', special: null, cut, price, priceNote: null, tons, text: 'Лист г/к ' + t + ' мм Ст3 ' + cut, source: SRC, fileIdx: idx });

const run = (text, offers, edits = {}) =>
  H.evaluate({ text, rate: '3,65', today: TODAY, sources: { offers, mc: [], list: [] }, edits });
const idByCut = (row, cut) => row.variants.find((v) => v.cut === cut).id;

describe('название из СП при другом раскрое', () => {
  const LINE = 'Лист 6 мм 1,5×6 Ст3 — 2,125 т';
  const offers = () => [sheet(6, '2×6', 39888, 20, 0)];

  test('выбран альтернативный раскрой — offerName по СП, поле позиции прежнее', () => {
    const pick = idByCut(run(LINE, offers()).rows[0], '2×6');
    const r = run(LINE, offers(), { 0: { pick } });
    const row = r.rows[0];
    assert.equal(row.offerName, 'Лист 6 мм 2×6');
    assert.equal(row.name, 'Лист 6 мм 1,5×6');
    assert.match(r.copy, /Лист 6 мм 2×6/);
    assert.doesNotMatch(r.copy.split('\n')[1], /1,5×6/);
    const q = Q.build(r, {}, { today: TODAY });
    assert.match(q.rows[0].name, /^Лист 6 мм 2×6 Ст3/);
  });

  test('без выбора offerName нет', () => {
    assert.equal(run(LINE, offers()).rows[0].offerName, null);
  });

  test('в заявке раскрой не указан — раскрой СП дописывается', () => {
    const L = 'Лист 6 мм Ст3 — 2 т';
    const row0 = run(L, offers()).rows[0];
    const v = row0.variants.find((x) => x.cut === '2×6');
    if (v.type !== 'alt-cut') return; // нестандартный раскрой без запроса — другой тип; название не меняем
    const row = run(L, offers(), { 0: { pick: v.id } }).rows[0];
    assert.equal(row.offerName, 'Лист 6 мм 2×6');
  });
});

describe('партии внутри позиции', () => {
  const LINE = 'Лист 8 мм 1,5×6 Ст3 — 3,955 т';
  const offers = () => [sheet(8, '1,5×3', 43000, 0.77, 0), sheet(8, '2×3', 43500, 2, 1), sheet(8, '2×6', 43713, 1.25, 2)];
  const lotsOf = (tons = ['0,77', '2', '1,25']) => {
    const row = run(LINE, offers()).rows[0];
    return ['1,5×3', '2×3', '2×6'].map((cut, k) => ({ n: k + 1, pick: idByCut(row, cut), tons: tons[k] }));
  };

  test('партии — строки сразу после позиции, со своими id, номерами, ценами и названиями', () => {
    const r = run(LINE, offers(), { 0: { lots: lotsOf() } });
    assert.deepEqual(r.rows.map((x) => x.id), [0, '0.1', '0.2', '0.3']);
    assert.deepEqual(r.rows.slice(1).map((x) => x.no), ['1.1', '1.2', '1.3']);
    assert.deepEqual(r.rows.slice(1).map((x) => x.price), [43000, 43500, 43713]);
    assert.deepEqual(r.rows.slice(1).map((x) => x.offerName), ['Лист 8 мм 1,5×3', 'Лист 8 мм 2×3', 'Лист 8 мм 2×6']);
    assert.deepEqual(r.rows.slice(1).map((x) => x.lotOf), [0, 0, 0]);
    assert.equal(r.rows[0].lotsParent, true);
  });

  test('тоннаж и сумма — по партиям, позиция сама в расчёт не идёт', () => {
    const r = run(LINE, offers(), { 0: { lots: lotsOf() } });
    assert.equal(r.totals.tons, 4.02);
    const lotSum = r.rows.slice(1).reduce((s, x) => s + x.sum, 0);
    assert.ok(Math.abs(r.totals.sum - lotSum) <= 2);
    assert.equal(r.rows[0].sum ?? null, null);
    assert.equal(r.steps.rows.length, 3);
    assert.match(r.copy, /Лист 8 мм 2×3/);
  });

  test('набрано против заявки — подпись и предупреждение только при расхождении', () => {
    const more = run(LINE, offers(), { 0: { lots: lotsOf() } });
    assert.equal(more.rows[0].lotsTons, 4.02);
    assert.equal(more.rows[0].lotsNote, 'Набрано 4,02 т из 3,955 т — больше на 0,065 т');
    assert.ok(more.warnings.some((w) => /Партии набраны не на заявленный тоннаж у 1 поз\./.test(w)));
    const less = run(LINE, offers(), { 0: { lots: lotsOf(['0,77', '2', '1']) } });
    assert.equal(less.rows[0].lotsNote, 'Набрано 3,77 т из 3,955 т — меньше на 0,185 т');
    const same = run(LINE, offers(), { 0: { lots: lotsOf(['0,77', '2', '1,185']) } });
    assert.equal(same.rows[0].lotsNote, 'Набрано 3,955 т — как в заявке');
    assert.ok(!same.warnings.some((w) => /Партии набраны/.test(w)));
  });

  test('предложения партии нет в источниках — партия без цены, pickMissing', () => {
    const lots = lotsOf(); lots[1].pick = 'fx:99';
    const r = run(LINE, offers(), { 0: { lots } });
    const lot = r.rows.find((x) => x.id === '0.2');
    assert.equal(lot.pickMissing, true);
    assert.equal(lot.price, null);
    assert.equal(r.rows.find((x) => x.id === '0.1').price, 43000);
  });

  test('тонны партии неверные — партия без веса, остальные в тоннаже', () => {
    const r = run(LINE, offers(), { 0: { lots: lotsOf(['0,77', 'абв', '1,25']) } });
    assert.equal(r.rows.find((x) => x.id === '0.2').tons, null);
    assert.equal(r.totals.tons, 2.02);
  });

  test('удалили среднюю партию — id остальных не сдвигаются', () => {
    const lots = lotsOf().filter((l) => l.n !== 2);
    const r = run(LINE, offers(), { 0: { lots } });
    assert.deepEqual(r.rows.map((x) => x.id), [0, '0.1', '0.3']);
    assert.deepEqual(r.rows.slice(1).map((x) => x.no), ['1.1', '1.2']);
  });

  test('позиция удалена — партии тоже не в расчёте', () => {
    const r = run(LINE, offers(), { 0: { lots: lotsOf(), deleted: true } });
    assert.equal(r.totals.tons, 0);
    assert.ok(r.rows.slice(1).every((x) => x.deleted));
  });

  test('КП: каждая партия отдельной строкой, позиции нет; наценка держится за свою партию', () => {
    const lots = lotsOf().filter((l) => l.n !== 2);
    const r = run(LINE, offers(), { 0: { lots } });
    const q = Q.build(r, { rows: { '0.3': { markup: '10' } } }, { today: TODAY });
    assert.deepEqual(q.rows.map((x) => x.id), ['0.1', '0.3']);
    assert.equal(q.rows[1].markupPct, 10);
    assert.match(q.rows[1].name, /^Лист 8 мм 2×6/);
    assert.equal(Q.clean({ rows: { '0.3': { markup: '10' } } }).rows['0.3'].markup, '10');
  });

  test('списки СП отмечают взятыми предложения всех партий, позиция ничего не занимает', () => {
    const C = require('../catalog-core.js');
    const lots = lotsOf();
    const t = C.taken(run(LINE, offers(), { 0: { lots } }).rows);
    assert.deepEqual(Object.keys(t).sort(), lots.map((l) => l.pick).sort());
    assert.deepEqual(lots.map((l) => t[l.pick][0].id), ['0.1', '0.2', '0.3']);
  });
});

describe('заголовок списка предложений у позиции с партиями', () => {
  test('говорит о партиях, а не «в расчёте ничего»', () => {
    const V = require('../variants-core.js');
    const v = V.view({ lotsParent: true, lots: [{}, {}], pickId: null, variants: [{ id: 'f:0', type: 'alt-cut', kind: 'offer', label: 'СП', price: 1, warnings: [], inCalc: false, count: 1 }] });
    assert.equal(v.state, 'picked');
    assert.equal(v.summaryStatus, 'в расчёте партии из СП: 2');
  });
});

describe('ревью партий', () => {
  const LINE = 'Лист 8 мм 1,5×6 Ст3 — 3,955 т';
  const exact = () => [sheet(8, '1,5×6', 41000, 5, 9), sheet(8, '2×3', 43500, 2, 1), sheet(8, '2×3', 43600, 2, 3)];

  test('предложения партии нет, а точное есть — партия без цены, точное не занято', () => {
    const r = run(LINE, exact(), { 0: { lots: [{ n: 1, pick: 'fm:99', tons: '1' }] } });
    const lot = r.rows.find((x) => x.id === '0.1');
    assert.equal(lot.price, null);
    assert.equal(lot.usedId, null);
    assert.equal(lot.pickMissing, true);
    assert.match(lot.pickNote, /партии не найдено/);
    assert.ok(r.warnings.some((w) => /Предложение партии не найдено у 1 поз\./.test(w)));
    assert.ok(!r.warnings.some((w) => /автоматическому подбору/.test(w)));
  });

  test('полоска заявки считает партии, а не позицию с партиями', () => {
    const C = require('../catalog-core.js');
    const r = run(LINE, exact(), { 0: { lots: [{ n: 1, pick: 'fm:1', tons: '1' }, { n: 2, pick: 'fm:3', tons: '1' }] } });
    assert.equal(C.summary(r).count, 2);
  });

  test('КП не предлагает объединять партии', () => {
    const r = run(LINE, exact(), { 0: { lots: [{ n: 1, pick: 'fm:1', tons: '1' }, { n: 2, pick: 'fm:3', tons: '1' }] } });
    const q = Q.build(r, {}, { today: TODAY });
    assert.ok(q.rows.every((x) => !x.mergeCandidate));
  });
});

describe('партии: одно предложение — одна партия, индикатор набора (Андрей 2026-12-23)', () => {
  const LINE = 'Лист 8 мм 1,5×6 Ст3 — 5 т';
  const offers = () => [sheet(8, '2×3', 43500, 2, 1), sheet(8, '2×6', 43713, 1.25, 2)];

  test('одно и то же предложение несколько раз — в расчёте одна партия (первая)', () => {
    const lots = [{ n: 1, pick: 'fm:1', tons: '2' }, { n: 2, pick: 'fm:1', tons: '' }, { n: 3, pick: 'fm:1', tons: '' }, { n: 4, pick: 'fm:2', tons: '1' }];
    const r = run(LINE, offers(), { 0: { lots } });
    assert.deepEqual(r.rows.map((x) => x.id), [0, '0.1', '0.4']);
    assert.deepEqual(r.rows.slice(1).map((x) => x.no), ['1.1', '1.2']);
    assert.equal(r.rows[0].lots.length, 2);
  });

  test('номер партии — только целый и без повторов', () => {
    const lots = [{ n: 1, pick: 'fm:1', tons: '1' }, { n: 1, pick: 'fm:2', tons: '1' }, { n: 1.5, pick: 'fm:2', tons: '1' }];
    const r = run(LINE, offers(), { 0: { lots } });
    assert.deepEqual(r.rows.map((x) => x.id), [0, '0.1']);
  });

  test('lotsLeft — сколько не хватает до заявки (минус — набрано больше)', () => {
    const lots = [{ n: 1, pick: 'fm:1', tons: '2' }, { n: 2, pick: 'fm:2', tons: '1,25' }];
    assert.equal(run(LINE, offers(), { 0: { lots } }).rows[0].lotsLeft, 1.75);
    lots[1].tons = '3,1';
    assert.equal(run(LINE, offers(), { 0: { lots } }).rows[0].lotsLeft, -0.1);
    lots[1].tons = '3';
    assert.equal(run(LINE, offers(), { 0: { lots } }).rows[0].lotsLeft, 0);
  });
});
