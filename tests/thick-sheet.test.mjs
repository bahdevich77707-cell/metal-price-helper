import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const P = require('../parse-core.js');
const H = require('../helper-core.js');

// 2026-12-21: «Лист 100 мм 2,45×4,05» читался как лист 2,45 мм: самое малое число принималось за толщину. Так помощник сам
// пишет название листа, поэтому у листа толще 20 мм правка тонн и «В заявку» теряли толщину, вес и выбранное предложение
describe('толстый лист: толщина в мм, раскрой в метрах', () => {
  test('название, которое пишет помощник, читается обратно таким же', () => {
    for (const s of ['100х2450х4050', '60х1500х6000', '25х2000х6000', '4х1500х6000', '1,5х1250х2500']) {
      const p = P.parseLine('Лист ' + s + ' Ст3');
      const again = P.parseLine(p.name + ' Ст3 — 5 т');
      assert.equal(again.key, p.key, s);
      assert.equal(again.name, p.name, s);
    }
    assert.equal(P.parseLine('Лист 100 мм 2,45×4,05').key, 'sheet:100 мм 2,45×4,05');
  });
  test('правка количества у листа 30 мм не меняет толщину и вес штуки', () => {
    const run = (text, edits) => H.evaluate({ text, edits, prices: {}, rate: '3,6', region: 'moscow' }).rows[0];
    const was = run('Лист 30х1500х6000 Ст3 2 шт', {}), now = run('Лист 30х1500х6000 Ст3 2 шт', { 0: { qty: '4' } });
    assert.equal(now.key, was.key);
    assert.ok(Math.abs(now.tons - was.tons * 2) < 0.002, was.tons + ' → ' + now.tons);
  });
  test('раскрой в миллиметрах и толщина не на первом месте — как раньше', () => {
    assert.equal(P.parseLine('Лист 1250х2500х2').key, 'sheet:2 мм 1,25×2,5');
    assert.equal(P.parseLine('Лист 16 мм 1500х3000').key, 'sheet:16 мм 1,5×3');
  });
});
