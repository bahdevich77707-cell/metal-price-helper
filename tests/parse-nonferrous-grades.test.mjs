import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const P = require('../parse-core.js');

// Марки нержавейки и цветных сплавов — это марка, а не размер. Раньше «AISI 304» читалось как лист толщиной 304 мм,
// «Д16Т» — 16 мм, а «08Х18Н10» не читалось вовсе: запросы на нержавейку и дюраль не находили свою категорию.
const parse = (l) => P.parseLine(l);

describe('нержавейка: марка не становится размером', () => {
  const cases = [
    ['Лист нержавеющий AISI 304 2 мм — 1 т', 'sheet:2 мм', 'AISI 304'],
    ['Лист нержавеющий 2 мм AISI 304 — 1 т', 'sheet:2 мм', 'AISI 304'],
    ['Лист нерж. AISI 304 2х1250х2500 — 1 т', 'sheet:2 мм 1,25×2,5', 'AISI 304'],
    ['Лист нержавеющий 2х1250х2500 AISI 304 — 1 т', 'sheet:2 мм 1,25×2,5', 'AISI 304'],
    ['Лист нержавеющий AISI 316L 4 мм — 1 т', 'sheet:4 мм', 'AISI 316L'],
    ['Лист нерж. AISI 430 1,5 мм — 1 т', 'sheet:1,5 мм', 'AISI 430'],
    ['Лист AISI 304 2 мм — 1 т', 'sheet:2 мм', 'AISI 304'],
    ['Лист нержавеющий 1,5×1250×2500 AISI 321 — 1 т', 'sheet:1,5 мм 1,25×2,5', 'AISI 321'],
    ['Лист нержавеющий 08Х18Н10 2 мм — 1 т', 'sheet:2 мм', '08Х18Н10'],
    ['Лист нержавеющий 12Х18Н10Т 3 мм — 1 т', 'sheet:3 мм', '12Х18Н10Т'],
    ['Лист нержавеющий 10Х17Н13М2Т 3 мм — 1 т', 'sheet:3 мм', '10Х17Н13М2Т'],
    ['Лист нержавеющий 3 мм 08X18H10 — 1 т', 'sheet:3 мм', '08X18H10']
  ];
  for (const [line, key, grade] of cases) {
    test(line, () => {
      const p = parse(line);
      assert.ok(p && !p.nonMetal, 'позиция распознана');
      assert.equal(p.key, key);
      assert.equal(p.grade, grade);
    });
  }

  test('труба из нержавейки: марка тоже не размер', () => {
    const p = parse('Труба нерж AISI 304 57х3 — 5 м');
    assert.equal(p.key, 'pipe:57×3');
    assert.equal(p.grade, 'AISI 304');
  });
});

describe('цветные сплавы: марка не становится размером', () => {
  for (const [line, key, grade] of [
    ['Лист дюралевый Д16Т 2 мм — 1 т', 'sheet:2 мм', 'Д16Т'],
    ['Лист дюралевый 2 мм Д16 — 1 т', 'sheet:2 мм', 'Д16'],
    ['Лист алюминиевый АМг3 3 мм — 1 т', 'sheet:3 мм', 'АМг3'],
    ['Лист алюминиевый 1,5×1200×3000 АМг6 — 1 т', 'sheet:1,5 мм 1,2×3', 'АМг6'],
    ['Лист алюминиевый АД31 4 мм — 1 т', 'sheet:4 мм', 'АД31']
  ]) {
    test(line, () => {
      const p = parse(line);
      assert.equal(p.key, key);
      assert.equal(p.grade, grade);
    });
  }
});

describe('обратная ошибка: размеры и диаметры не становятся маркой', () => {
  test('профильная труба с большими буквами «Х» в размере — размер, не нержавейка', () => {
    const p = parse('Труба профильная 40Х40Х2 — 5 т');
    assert.equal(p.grade, null);
    assert.match(p.key, /^pipe-prof/);
  });
  test('«Д57х3» — диаметр трубы, не сплав Д57; сталь 09Г2С и 10ХСНД читаются как раньше', () => {
    assert.equal(parse('Труба Д57х3 Ст3 — 5 м').grade, 'Ст3');
    assert.equal(parse('Лист 10 мм 09Г2С — 5 т').grade, '09Г2С');
    assert.equal(parse('Лист 10 мм 10ХСНД — 5 т').grade, '10ХСНД');
  });
  test('чёрный лист и его размер без изменений', () => {
    for (const [l, k] of [['Лист 6 мм 1500х6000 Ст3 — 10 т', 'sheet:6 мм 1,5×6'], ['Лист 3 мм — 2 т', 'sheet:3 мм'], ['Лист 4х1500х3000 — 1 т', 'sheet:4 мм 1,5×3']])
      assert.equal(parse(l).key, k, l);
  });
});
