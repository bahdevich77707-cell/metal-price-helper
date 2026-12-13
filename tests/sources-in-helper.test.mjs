import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const H = require('../helper-core.js');
const P = require('../parse-core.js');

const TODAY = '2026-12-13';
const OFFER_SRC = { type: 'offer', label: 'СП ОВЧМ', date: '2026-12-10', stale: false };
const MC_SRC = { type: 'mc', label: 'Прайс МС', date: '2026-12-10', stale: false };

// Позиция СП или прайса, как её отдаёт SourcesCore.summary: ключ как у строки заявки, но без раскроя листа
const item = (text, price, source, extra = {}) => {
  const p = P.parseLine(text + ' — 1 т');
  return { key: p.key, kind: p.kind, name: p.name, grade: p.grade, variant: null, metal: 'steel', special: null,
    cut: null, price, priceNote: null, tons: null, text, source, ...extra };
};
const offer = (text, price, extra) => item(text, price, OFFER_SRC, extra);
const mc = (text, price, extra) => item(text, price, MC_SRC, extra);

const LINE = 'Лист 4 мм — 5 т';
const calc = (sources, extra = {}, text = LINE) =>
  H.evaluate({ text, rate: '3,65', today: TODAY, sources: { offers: [], mc: [], list: [], ...sources }, ...extra });

const SP = offer('Лист г/к 4 мм Ст3сп5', 60000, { grade: 'Ст3сп5', cut: '1,5×6', tons: 20 });
const MC = mc('Лист г/к 4 мм Ст3', 65000, { grade: 'Ст3' });

describe('СП и прайс МС в строке заявки', () => {
  test('есть и СП, и МС → в расчёт идёт СП, МС рядом; вход считается как у вписанной цены', () => {
    const row = calc({ offers: [SP], mc: [MC] }).rows[0];
    assert.equal(row.price, 60000);
    assert.equal(row.priceFrom, 'offer');
    assert.equal(row.priceInfo.source, 'offer');
    assert.equal(row.priceInfo.sourceLabel, 'СП ОВЧМ');
    assert.equal(row.priceInfo.dateText, '10.12');
    assert.equal(row.offer.price, 60000);
    assert.equal(row.mcPrice.price, 65000);
    // 60 000 / 1,22 = 49 180,33; × 3,65 / 100 = 1 795,08; доставка 160 (5 т) → 1 955,08
    assert.equal(row.entryPerTon, 1955);
    assert.equal(row.priceNote, null);
  });

  test('менеджер выбрал «взять цену МС» → в расчёте цена МС', () => {
    const row = calc({ offers: [SP], mc: [MC] }, { edits: { 0: { priceFrom: 'mc-price' } } }).rows[0];
    assert.equal(row.price, 65000);
    assert.equal(row.priceFrom, 'mc-price');
    assert.equal(row.priceInfo.sourceLabel, 'Прайс МС');
    assert.equal(row.offer.price, 60000, 'СП остаётся на виду — можно вернуться');
  });

  test('только МС → цена МС подставлена автоматически', () => {
    const row = calc({ mc: [MC] }).rows[0];
    assert.equal(row.price, 65000);
    assert.equal(row.priceFrom, 'mc-price');
    assert.equal(row.offer, null);
  });

  test('ничего не нашлось → как раньше: цены нет, источник не назван', () => {
    const row = calc({}).rows[0];
    assert.equal(row.price, null);
    assert.equal(row.priceFrom, null);
    assert.equal(row.priceNote, 'нет цены');
    assert.deepEqual(row.similar, []);
  });

  test('только похожее (марка 09Г2С вместо рядовой Ст3) → цены нет, подсказка с отличием', () => {
    const similar = offer('Лист г/к 4 мм 09Г2С', 70000, { grade: '09Г2С', cut: '1,5×6' });
    const row = calc({ offers: [similar] }).rows[0];
    assert.equal(row.price, null);
    assert.equal(row.priceFrom, null);
    assert.equal(row.similar.length, 1);
    assert.deepEqual(row.similar[0].diffs, ['марка 09Г2С вместо Ст3']);
    assert.equal(row.similar[0].label, 'СП ОВЧМ');
    assert.equal(row.similar[0].price, 70000);
  });

  test('другая марка в заявке — не совпадение: Ст3 в прайсе не подставляется под 09Г2С', () => {
    const row = calc({ mc: [MC] }, {}, 'Лист 4 мм 09Г2С — 5 т').rows[0];
    assert.equal(row.price, null);
    assert.equal(row.priceFrom, null);
    assert.deepEqual(row.similar.map((s) => s.diffs), [['марка Ст3 вместо 09Г2С']]);
  });

  test('цена, вписанная вручную, главнее СП и МС; они остаются на виду', () => {
    const key = H.evaluate({ text: LINE }).rows[0].key;
    const row = calc({ offers: [SP], mc: [MC] }, { prices: { [key]: '70 000' } }).rows[0];
    assert.equal(row.price, 70000);
    assert.equal(row.priceFrom, 'mc-manual');
    assert.equal(row.offer.price, 60000);
    assert.equal(row.mcPrice.price, 65000);
  });

  test('марка в заявке не указана → совпадение с подсказкой «уточните у клиента; взята Ст3»', () => {
    const row = calc({ mc: [MC] }).rows[0];
    assert.equal(row.matchHint, 'Марка в заявке не указана — уточните у клиента; взята Ст3');
    const withGrade = calc({ mc: [MC] }, {}, 'Лист 4 мм Ст3 — 5 т').rows[0];
    assert.equal(withGrade.price, 65000);
    assert.equal(withGrade.matchHint, null);
  });

  test('остаток СП меньше тоннажа строки → «в СП только 1 т»', () => {
    const small = offer('Лист г/к 4 мм Ст3сп5', 60000, { grade: 'Ст3сп5', cut: '1,5×6', tons: 1 });
    const row = calc({ offers: [small] }).rows[0];
    assert.equal(row.priceFrom, 'offer');
    assert.equal(row.stockNote, 'в СП только 1 т');
    assert.equal(calc({ offers: [SP] }).rows[0].stockNote, null, 'остатка хватает');
  });

  test('остатка СП не хватает → предупреждение в итоге', () => {
    const small = offer('Лист г/к 4 мм Ст3сп5', 60000, { grade: 'Ст3сп5', cut: '1,5×6', tons: 1 });
    assert.ok(calc({ offers: [small] }).warnings.some((w) => /Остатка СП не хватает у 1 поз/.test(w)));
    assert.ok(!calc({ offers: [SP] }).warnings.some((w) => /Остатка СП/.test(w)));
  });

  test('два СП → в расчёте дешёвое, второе в offerOthers', () => {
    const dear = offer('Лист г/к 4 мм Ст3', 62000, { grade: 'Ст3', cut: '1,5×6', source: { ...OFFER_SRC, label: 'СП ММК' } });
    const row = calc({ offers: [dear, SP] }).rows[0];
    assert.equal(row.price, 60000);
    assert.deepEqual(row.offerOthers.map((o) => [o.label, o.price]), [['СП ММК', 62000]]);
  });

  test('устаревшее СП в расчёт не идёт — только похожее с пометкой, цена МС', () => {
    const old = { ...SP, source: { ...OFFER_SRC, stale: true } };
    const row = calc({ offers: [old], mc: [MC] }).rows[0];
    assert.equal(row.priceFrom, 'mc-price');
    assert.ok(row.similar[0].diffs.includes('СП устарело'));
  });

  test('неконд по 9000 в прайсе — не цена: только похожее', () => {
    const bad = mc('Лист г/к 4 мм Ст3 неконд', 9000, { grade: 'Ст3', special: 'неконд' });
    const row = calc({ mc: [bad, MC] }).rows[0];
    assert.equal(row.price, 65000);
    assert.ok(row.similar.some((s) => s.diffs.includes('неконд')));
  });

  test('бесшовная труба в заявке не получает цену электросварной; «труба» без вида — получает, с подсказкой', () => {
    const es = mc('Труба 57х3', 59000, { grade: null, variant: 'es' });
    const seamless = H.evaluate({ text: 'Труба бесшовная 57×3 — 3 т', rate: '3,65', today: TODAY,
      sources: { offers: [], mc: [es], list: [] } }).rows[0];
    assert.equal(seamless.price, null);
    assert.equal(seamless.similar.length, 1);
    const plain = H.evaluate({ text: 'Труба 57×3 — 3 т', rate: '3,65', today: TODAY,
      sources: { offers: [], mc: [es], list: [] } }).rows[0];
    assert.equal(plain.price, 59000);
    assert.match(plain.matchHint, /Вид трубы в заявке не указан/);
  });

  test('цена прайса старше priceStaleDays → «цена устарела» и предупреждение', () => {
    const old = { ...MC, source: { ...MC_SRC, date: '2026-11-20' } };
    const r = calc({ mc: [old] });
    assert.equal(r.rows[0].priceInfo.stale, true);
    assert.equal(r.rows[0].priceNote, 'цена устарела, проверьте');
    assert.ok(r.warnings.some((w) => /устарела у 1 поз/.test(w)));
  });

  test('цена из источника не попадает в память и в сохранённую заявку', () => {
    const r = calc({ offers: [SP], mc: [MC] });
    assert.deepEqual(r.memory, {});
    assert.deepEqual(r.orderPrices, {});
  });

  test('строка не металл или «прочее» — без подбора', () => {
    const r = calc({ mc: [MC] }, {}, 'Бетон В25 — 10 м3\nПроволока вязальная — 100 кг');
    assert.ok(r.rows.every((x) => x.price === null && x.priceFrom === null));
  });

  test('расчёт по шагам и «Скопировать» называют источник цены', () => {
    const r = calc({ offers: [SP], mc: [MC] });
    const lines = r.steps.rows[0].lines;
    assert.ok(lines.some((l) => /Цена: 60\s000 ₽\/т с НДС/.test(l) && l.includes('СП ОВЧМ')), lines.join(' | '));
    assert.ok(!lines.some((l) => l.includes('вписана')), 'автоцена не «вписана»');
    assert.match(r.copy, /Источник цены/);
    assert.match(r.copy, /СП ОВЧМ, 10\.12/);
    const manual = calc({}, { prices: { [r.rows[0].key]: '70000' } });
    assert.match(manual.copy, /mc\.ru вручную/);
  });

  test('подсказка про марку попадает в шаги строки', () => {
    const r = calc({ mc: [MC] });
    assert.ok(r.steps.rows[0].lines.some((l) => l.includes('Марка в заявке не указана')));
  });

  test('правка позиции пересобирает подбор: «Лист 4 мм» → «Лист 6 мм» → цены МС для 4 мм нет', () => {
    const row = calc({ mc: [MC] }, { edits: { 0: { name: 'Лист 6 мм' } } }).rows[0];
    assert.equal(row.price, null);
  });
});
