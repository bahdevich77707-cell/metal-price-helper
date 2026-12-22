import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const P = require('../parse-core.js');

// Андрей, 2026-12-22: заявка «САП-ТехСтрой» — «Труба 80*80*5 с 245 120 м п» и «Труба 40*20*1,5 215 м п»
// помощник не перевёл в тонны («вес не определён, лишние числа»), хотя метраж написан.
const p = (line) => P.parseLine(line);

describe('количество через пробел после размера с несколькими числами', () => {
  test('«Труба 80*80*5 120 м п» — 120 м, а не 5 120 м', () => {
    const x = p('Труба 80*80*5 120 м п');
    assert.equal(x.qty, 120); assert.equal(x.unit, 'м'); assert.equal(x.note, null);
    assert.ok(x.tons > 1.3 && x.tons < 1.4, 'тонны: ' + x.tons); // 80×80×5: 11,26 кг/м × 120 м
  });
  test('десятичная стенка: «Труба 40*20*1,5 215 м п»', () => {
    const x = p('Труба 40*20*1,5 215 м п');
    assert.equal(x.qty, 215); assert.equal(x.note, null); assert.ok(x.tons > 0);
  });
  test('два числа размера: «Труба 108*4 100 м»', () => {
    const x = p('Труба 108*4 100 м');
    assert.equal(x.qty, 100); assert.equal(x.note, null);
  });
  test('одно число размера по-прежнему неясно: «Арматура 12 100 м» — не выбираем', () => {
    assert.equal(p('Арматура 12 100 м').tons, null);
  });
});

describe('«с 245» — сталь С245', () => {
  test('строчная «с» и пробел: марка С245, а не лишнее число', () => {
    for (const line of ['Труба 80*80*5 с 245 120 м п', 'Труба 80*80*5 с 245 - 120 м п', 'Труба 80*80*5 с245 120 м п']) {
      const x = p(line);
      assert.equal(x.grade, 'С245', line); assert.equal(x.qty, 120, line); assert.equal(x.note, null, line); assert.ok(x.tons > 0, line);
    }
  });
  test('«с 245» не марка, если число не из ряда сталей: «с 100», «с 240»', () => {
    assert.equal(p('Труба 80*80*5 с 100 120 м').grade, null);
  });
});

describe('две позиции в одной строке', () => {
  const H = require('../helper-core.js');
  test('«Труба 80*80*5 с 245- 50 м п полоса 80*5- 6 м п» — труба и полоса отдельными позициями', () => {
    const r = H.evaluate({ text: 'Уголок 50*50*5  15 м п\nТруба 80*80*5 с 245- 50 м п полоса 80*5- 6 м п\nТруба 40*40*2 24 м п', rate: '3,65' });
    assert.deepEqual(r.rows.map((x) => x.name), ['Уголок 50×5', 'Труба профильная 80×80×5', 'Полоса 80×5', 'Труба профильная 40×40×2']);
    assert.deepEqual(r.rows.map((x) => x.no), [1, 2, 3, 4]);
    assert.equal(new Set(r.rows.map((x) => x.id)).size, 4, 'id строк разные');
    assert.ok(r.rows.every((x) => x.tons > 0));
    assert.equal(r.rows[3].id, 2, 'id следующей строки письма не сдвинулся');
  });
  test('обычная строка с одной позицией не делится', () => {
    for (const line of ['Лист 10 09Г2С 1500х6000 - 2 т', 'Труба профильная 80х80х4 Ст3 ГОСТ 30245 - 3 т', 'Арматура 12 А500С 11,7м - 3 т']) {
      assert.equal(H.evaluate({ text: line }).rows.length, 1, line);
    }
  });
});
