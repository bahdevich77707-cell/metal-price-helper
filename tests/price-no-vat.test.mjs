import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const H = require('../helper-core.js');
const V = require('../variants-core.js');

// Цена поставщика без НДС рядом с ценой с НДС (Андрей 2026-12-26): снабжение вносит в 1С цены без НДС —
// под полем цены и у каждого предложения в ₽ видно «без НДС» = цена ÷ 1,22 до копеек. Белорусские цены и так без НДС — им не нужно.
const NBSP = '\u00a0';
const TODAY = '2026-12-23';
const MC_SRC = { type: 'mc', label: 'Прайс МС', date: '2026-12-23', stale: false, fileId: 'fm', fileName: 'metserv.zip' };
const PSM_SRC = { type: 'market', label: 'Промстрой', date: '2026-12-23', stale: false, fileId: 'fp', fileName: 'psm.xlsx' };
const strip = (key, price, source) => ({ key, kind: 'strip', name: 'Полоса 60×6', grade: 'Ст3', variant: null, metal: 'steel',
  special: null, cut: null, price, priceNote: null, tons: null, text: 'ПОЛОСА Г/К: Ст3 60 6', source, fileIdx: 1 });

describe('цена без НДС', () => {
  const text = 'полоса 60*6 = 2т';
  const key = H.evaluate({ text }).rows[0].key;

  test('цена из прайса МС: у строки priceNoVat = цена ÷ 1,22 до копеек, и без курса', () => {
    const row = H.evaluate({ text, today: TODAY, sources: { mc: [strip(key, 67490, MC_SRC)], offers: [], list: [] } }).rows[0];
    assert.equal(row.price, 67490);
    assert.equal(row.priceNoVat, 55319.67);
  });

  test('цена, вписанная вручную (с НДС, как на mc.ru), — тоже с ценой без НДС', () => {
    const row = H.evaluate({ text, today: TODAY, prices: { [key]: '61 000' } }).rows[0];
    assert.equal(row.priceNoVat, 50000);
  });

  test('цены нет — и без НДС нет', () => {
    assert.equal(H.evaluate({ text }).rows[0].priceNoVat, null);
  });

  test('предложение в ₽/т — noVatText «без НДС 55 319,67 ₽/т»; в BYN без НДС — нет', () => {
    const row = H.evaluate({ text, today: TODAY,
      sources: { mc: [strip(key, 67490, MC_SRC)], offers: [], list: [], market: [strip(key, 2189, PSM_SRC)] } }).rows[0];
    const items = V.view(row).groups.flatMap((g) => g.items);
    const mc = items.find((it) => it.kind === 'mc');
    assert.equal(mc.noVatText, 'без НДС 55' + NBSP + '319,67' + NBSP + '₽/т');
    const byn = items.filter((x) => x.kind === 'market');
    assert.ok(byn.length, 'предложение Промстроя в списке');
    for (const it of byn) assert.equal(it.noVatText, null);
  });
});
