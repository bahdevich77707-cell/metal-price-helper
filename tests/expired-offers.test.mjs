import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const H = require('../helper-core.js');
const P = require('../parse-core.js');
const Q = require('../quote-core.js');

// Решение Андрея 2026-12-16: СП лежит в общей папке — значит действует, сколько бы оно там ни лежало.
// Срок из шапки истёк — цена показана, идёт в расчёт, рядом предупреждение (дословно, как в ТЗ).
const EXPIRED = 'Срок действия, указанный в спецпредложении, истёк. Файл остаётся в общей папке. Необходимо подтвердить актуальность цены у поставщика';

const TODAY = '2026-12-13';
const FRESH_SRC = { type: 'offer', label: 'СП ОВЧМ', date: '2026-12-10', stale: false, expired: false, validTo: null };
const EXPIRED_SRC = { type: 'offer', label: 'СП Северсталь', date: '2026-11-20', stale: false, expired: true, validTo: '2026-11-27' };
const MC_SRC = { type: 'mc', label: 'Прайс МС', date: '2026-12-10', stale: false };

const item = (text, price, source, extra = {}) => {
  const p = P.parseLine(text + ' — 1 т');
  return { key: p.key, kind: p.kind, name: p.name, grade: p.grade, variant: null, metal: 'steel', special: null,
    cut: null, price, priceNote: null, tons: null, text, source, ...extra };
};
const LINE = 'Лист 4 мм — 5 т';
const calc = (sources, extra = {}, text = LINE) =>
  H.evaluate({ text, rate: '3,65', today: TODAY, sources: { offers: [], mc: [], list: [], ...sources }, ...extra });

const sp = (price, source, extra) => item('Лист г/к 4 мм Ст3', price, source, { grade: 'Ст3', cut: '1,5×6', tons: 20, ...extra });
const OLD = sp(60000, EXPIRED_SRC);
const MC = item('Лист г/к 4 мм Ст3', 65000, MC_SRC, { grade: 'Ст3' });

describe('просроченное СП: цена показана и идёт в расчёт', () => {
  test('цена просроченного СП — в расчёте, как у обычного', () => {
    const row = calc({ offers: [OLD] }).rows[0];
    assert.equal(row.priceFrom, 'offer');
    assert.equal(row.price, 60000);
    assert.equal(row.offer.expired, true);
    assert.equal(row.offer.validTo, '2026-11-27');
  });

  test('у строки — предупреждение дословно из ТЗ', () => {
    assert.equal(calc({ offers: [OLD] }).rows[0].expiredNote, EXPIRED);
  });

  test('то же предупреждение — в предупреждениях расчёта, по шагам и в «Скопировать»', () => {
    const r = calc({ offers: [OLD] });
    const line = EXPIRED + ' — у 1 поз.';
    assert.ok(r.warnings.includes(line), r.warnings.join(' | '));
    assert.ok(r.steps.warnings.includes(line));
    assert.ok(r.steps.rows[0].lines.includes(EXPIRED));
    assert.ok(r.copy.includes(EXPIRED));
  });

  test('действующее СП — без предупреждения', () => {
    const r = calc({ offers: [sp(60000, FRESH_SRC)] });
    assert.equal(r.rows[0].expiredNote, null);
    assert.ok(!r.warnings.some((w) => w.includes('Срок действия')));
  });

  test('просроченное дешевле действующего — выигрывает по цене, с предупреждением', () => {
    const r = calc({ offers: [sp(62000, FRESH_SRC), sp(58000, EXPIRED_SRC)] });
    assert.equal(r.rows[0].price, 58000);
    assert.equal(r.rows[0].expiredNote, EXPIRED);
    assert.deepEqual(r.rows[0].offerOthers.map((o) => [o.price, o.expired]), [[62000, false]]);
  });

  test('действующее дешевле просроченного — выигрывает действующее, предупреждения нет', () => {
    const r = calc({ offers: [sp(58000, FRESH_SRC), sp(62000, EXPIRED_SRC)] });
    assert.equal(r.rows[0].price, 58000);
    assert.equal(r.rows[0].expiredNote, null);
    assert.deepEqual(r.rows[0].offerOthers.map((o) => [o.price, o.expired]), [[62000, true]]);
  });

  test('менеджер взял цену МС вместо просроченного СП — предупреждения нет, цена МС', () => {
    const r = calc({ offers: [OLD], mc: [MC] }, { edits: { 0: { priceFrom: 'mc-price' } } });
    assert.equal(r.rows[0].priceFrom, 'mc-price');
    assert.equal(r.rows[0].expiredNote, null);
  });

  test('цена вписана вручную — главнее СП, предупреждения нет', () => {
    const key = calc({ offers: [OLD] }).rows[0].key;
    const r = calc({ offers: [OLD] }, { prices: { [key]: '70000' } });
    assert.equal(r.rows[0].priceFrom, 'mc-manual');
    assert.equal(r.rows[0].expiredNote, null);
  });

  test('КП: цена из просроченного СП — предупреждение в КП', () => {
    const q = Q.build(calc({ offers: [OLD] }), {}, { client: 'Стройтрест', today: TODAY });
    assert.equal(q.items.length, 1);
    assert.ok(q.warnings.includes(EXPIRED + ' — в КП у 1 поз.'), q.warnings.join(' | '));
  });

  test('КП: цена из действующего СП — предупреждения нет', () => {
    const q = Q.build(calc({ offers: [sp(60000, FRESH_SRC)] }), {}, { client: 'Стройтрест', today: TODAY });
    assert.ok(!q.warnings.some((w) => w.includes('Срок действия')));
  });
});

describe('возраст файла СП больше ничего не исключает и не «устаревает»', () => {
  // СП лежит с 20.11, срок в шапке не указан или не истёк — файл в папке, значит действует
  const AGED = sp(60000, { type: 'offer', label: 'СП Северсталь', date: '2026-11-20', stale: false, expired: false, validTo: null });

  test('СП недельной давности и старше — в расчёте, без «цена устарела»', () => {
    const r = calc({ offers: [AGED] });
    const row = r.rows[0];
    assert.equal(row.priceFrom, 'offer');
    assert.equal(row.priceInfo.stale, false);
    assert.equal(row.priceNote, null);
    assert.ok(!r.warnings.some((w) => /устарела/.test(w)));
    assert.equal(row.offer.stale, false);
  });

  test('цена МС той же давности — по-прежнему «цена устарела» (МС не трогаем)', () => {
    const old = item('Лист г/к 4 мм Ст3', 65000, { ...MC_SRC, date: '2026-11-20' }, { grade: 'Ст3' });
    const r = calc({ mc: [old] });
    assert.equal(r.rows[0].priceInfo.stale, true);
    assert.equal(r.rows[0].priceNote, 'цена устарела, проверьте');
    assert.ok(r.warnings.some((w) => /Цена устарела у 1 поз/.test(w)));
  });
});
