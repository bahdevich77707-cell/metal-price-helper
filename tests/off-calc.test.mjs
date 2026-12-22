import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const H = require('../helper-core.js');
const Q = require('../quote-core.js');

// Андрей, 2026-12-22: заглушки, саморезы и всё, чего нет в калькуляторе веса или что не металл, — отдельным списком «вне расчёта»;
// расчёт и КП без них, чтобы заявку можно было закрыть.
const TEXT = `Труба 80*80*2 9 м п
Заглушка на столб 60*60 мм пластик 42 шт
Саморез кровельный по металлу 4,8*19 мм для штакетника цвет 7024
Бетон М300 — 5 м3
Труба 40*40*2 24 м п`;
const ev = (extra) => H.evaluate(Object.assign({ text: TEXT, rate: '3,65', prices: {} }, extra));

describe('позиции вне расчёта', () => {
  test('заглушка, саморез и бетон — «вне расчёта»: не нумеруются, не металл, в тоннаж и предупреждения о весе не идут', () => {
    const r = ev();
    assert.deepEqual(r.rows.map((x) => x.status), ['ok', 'extra', 'extra', 'nonMetal', 'ok']);
    assert.deepEqual(r.rows.map((x) => x.no), [1, null, null, null, 2]);
    assert.deepEqual(r.rows.map((x) => x.metal), [true, false, false, false, true]);
    assert.equal(r.rows[1].statusText, 'вне расчёта');
    assert.ok(r.rows[1].offReason && r.rows[3].offReason);
    assert.ok(!r.warnings.some((w) => /Тоннаж неполный/.test(w)), r.warnings.join(' | '));
  });
  test('в предупреждениях сказано, сколько позиций вне расчёта', () => {
    assert.ok(ev().warnings.some((w) => /Вне расчёта: 3 поз/.test(w)), ev().warnings.join(' | '));
    assert.ok(!H.evaluate({ text: 'Труба 40*40*2 24 м п', rate: '3,65' }).warnings.some((w) => /Вне расчёта/.test(w)));
  });
  test('«Вернуть в расчёт» (edits.keep) — строка снова позиция без веса, её можно досчитать вручную', () => {
    const r = ev({ edits: { 1: { keep: '1' } } });
    assert.equal(r.rows[1].status, 'noWeight');
    assert.equal(r.rows[1].metal, true);
    assert.equal(r.rows[1].no, 2);
  });
  test('металл не из калькулятора, но с тоннами в письме (проволока 2 т) остаётся в расчёте', () => {
    const r = H.evaluate({ text: 'Проволока вязальная 1,2 мм — 2 т', rate: '3,65' });
    assert.notEqual(r.rows[0].status, 'extra');
    assert.equal(r.rows[0].tons, 2);
  });
  test('в КП позиций вне расчёта нет', () => {
    const r = ev({ prices: {} });
    const q = Q.build(r, {}, { client: 'Тест', today: '2026-12-22' });
    assert.ok(q.rows.every((x) => !/Заглушка|Саморез|Бетон/.test(x.name)));
  });
});
