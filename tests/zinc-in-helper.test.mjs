import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const H = createRequire(import.meta.url)('../helper-core.js');

// Оцинкованный лист 1 мм в прайсе МС: названия — как в настоящем прайсе, цены разные, покрытие — в названии
const src = { type: 'mc', label: 'Прайс МС', date: '2026-12-10', stale: false };
const zn = (text, price) => ({ key: 'sheet-zinc:1 мм', kind: 'sheet', name: 'Лист оцинкованный 1 мм', grade: null, variant: null,
  metal: 'steel', cut: null, special: null, price, unit: 'т', text: 'СТАЛЬ ЛИСТОВАЯ ОЦИНКОВАННАЯ Х/К: ' + text + ' 1', source: src });
const mc = [zn('н/обр ТУ Zn 140 М пас', 60690), zn('н/обр Zn140 М пас', 86790), zn('н/обр М пас Zn275', 95790)];
const rowFor = (text) => H.evaluate({ text, today: '2026-12-15', sources: { offers: [], mc, list: [] } }).rows[0];

describe('заявка: оцинкованный лист и покрытие цинка', () => {
  test('без покрытия цены нет, вилка цен и «уточните у клиента» — в подсказке строки', () => {
    const row = rowFor('Лист оцинкованный 1 мм — 5 т');
    assert.equal(row.priceFrom, null);
    assert.equal(row.price, null);
    assert.equal(row.similar.length, 3);
    assert.match(row.matchHint, /Покрытие цинка в заявке не указано — уточните у клиента; в прайсе МС цены от 60 690 до 95 790 ₽\/т/);
  });

  test('покрытие названо — цена той позиции, у которой оно такое же', () => {
    const row = rowFor('Лист оцинкованный 1 мм Zn275 — 5 т');
    assert.equal(row.priceFrom, 'mc-price');
    assert.equal(row.price, 95790);
  });

  test('покрытия в прайсе нет → цены нет, а не цена другого покрытия', () => {
    const row = rowFor('Лист оцинкованный 1 мм Zn100 — 5 т');
    assert.equal(row.price, null);
    assert.ok(row.similar.every((s) => s.diffs.some((d) => /покрытие Zn\d+ вместо Zn100/.test(d))));
  });
});
