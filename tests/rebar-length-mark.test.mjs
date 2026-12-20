import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const P = createRequire(import.meta.url)('../parse-core.js');
const pick = (t) => { const p = P.parseLine(t); return { key: p.key, qty: p.qty, unit: p.unit, length: p.length, note: p.note }; };

// СП Металлоторга 17.12 (мелочи из списка, 2026-12-20): «Арматура А1 14мм. 11.7 А 1,420 тн» — 11.7 это длина прута,
// «А» — отметка склада; раньше читалось «лишнее число», а «А 1,420» — класс А1 и 420 т
describe('арматура: длина после «мм.», отметка склада «А» перед тоннами', () => {
  test('«14мм. 11.7» — длина 11,7 м, без пометки «лишние числа»', () => {
    const r = pick('Арматура А1 14мм. 11.7 — 2 т');
    assert.equal(r.key, 'rebar:14');
    assert.equal(r.length, 11.7);
    assert.equal(r.qty, 2);
    assert.equal(r.note, null);
  });

  test('«12мм 11,7м» — длина с единицей', () => {
    const r = pick('Арматура А500С 12мм 11,7м 2 т');
    assert.deepEqual([r.key, r.length, r.qty, r.unit, r.note], ['rebar:12', 11.7, 2, 'т', null]);
  });

  test('«А 1,420 тн» — 1,42 т, а не 420', () => {
    const r = pick('Арматура А1 14мм. 11.7 А 1,420 тн');
    assert.equal(r.qty, 1.42);
    assert.equal(r.unit, 'т');
    assert.equal(r.length, 11.7);
  });

  test('не ломает: количество сразу после «мм», класс «А1» и «А 500»', () => {
    assert.deepEqual([pick('Арматура 12мм 3 т').qty, pick('Арматура 12мм 3 т').length], [3, null]);
    assert.equal(pick('Арматура А1 10 — 5 т').qty, 5);
    assert.equal(pick('Швеллер 24 А    0.876   тн').qty, 0.876);
  });
});
