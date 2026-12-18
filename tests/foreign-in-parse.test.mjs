import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const P = require('../parse-core.js');
const G = require('../grades-core.js');

// Пример Андрея (2026-12-18): «Труба квадратная бесшовная HS 90 x 90 x 10 mm Q355D L=6m x 20 pcs.»
describe('иностранная марка в строке заявки', () => {
  test('пример Андрея: труба квадратная 90×90×10, марка Q355D как в заявке, 6 м, 20 шт, без «лишних чисел»', () => {
    const x = P.parseLine('Труба квадратная бесшовная HS 90 x 90 x 10 mm Q355D L=6m x 20 pcs.');
    assert.equal(x.kind, 'pipe-prof');
    assert.equal(x.key, 'pipe-prof:90×90×10');
    assert.equal(x.grade, 'Q355D');
    assert.equal(x.length, 6);
    assert.equal(x.qty, 20);
    assert.equal(x.unit, 'шт');
    assert.doesNotMatch(String(x.note || ''), /лишние числа/);
  });

  for (const [line, grade, key] of [
    ['Лист 10 мм S355J2 - 3 т', 'S355J2', 'sheet:10 мм'],
    ['Уголок 50х5 Q235B - 1 т', 'Q235B', 'angle:50×5'],
    ['Лист 12 мм S235JR - 2 т', 'S235JR', 'sheet:12 мм'],
    ['Двутавр 30Б1 S355J2 - 1 т', 'S355J2', 'beam:30Б1'],
    ['Лист 20 мм A572 Gr.50 - 4 т', 'A572 Gr.50', 'sheet:20 мм'],
    ['Лист 12 мм 1.0577 - 2 т', '1.0577', 'sheet:12 мм'],
    ['Лист 20 Q345R - 1 т', 'Q345R', 'sheet:20 мм'],
  ]) {
    test(line + ' → марка ' + grade, () => {
      const x = P.parseLine(line);
      assert.equal(x.grade, grade);
      assert.equal(x.key, key);
      assert.doesNotMatch(String(x.note || ''), /лишние числа/);
    });
  }

  test('«20 pcs», «20 pc», «x 20 pcs.» — штуки', () => {
    for (const s of ['Уголок 50х5 - 20 pcs', 'Уголок 50х5 - 20 pc', 'Уголок 50х5 x 20 pcs.']) {
      const x = P.parseLine(s);
      assert.equal(x.qty, 20, s);
      assert.equal(x.unit, 'шт', s);
    }
  });

  test('русские марки и классы арматуры не задеты', () => {
    assert.equal(P.parseLine('Лист 10 мм 09Г2С - 2 т').grade, '09Г2С');
    assert.equal(P.parseLine('Арматура 12 S500 - 3 т').grade, 'S500');
    assert.equal(P.parseLine('Лист 10 мм С345 - 2 т').grade, 'С345');
  });

  test('справочник сообщает, где марка в строке', () => {
    const f = G.find('Лист 10 мм S355J2 - 3 т');
    assert.equal('Лист 10 мм S355J2 - 3 т'.slice(f.at, f.at + f.length), 'S355J2');
  });
});
