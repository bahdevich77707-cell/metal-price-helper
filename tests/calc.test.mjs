import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const C = createRequire(import.meta.url)('../calc-core.js');

// Совпадение со справочным значением ГОСТ в пределах 1%
const near = (actual, expected, tol = 0.01) =>
  assert.ok(Math.abs(actual - expected) / expected <= tol, `${actual} ≠ ${expected}`);

describe('табличные сортаменты', () => {
  test('швеллер, балка, арматура — значения из таблиц', () => {
    assert.equal(C.kgPerMeter('channel', { size: '10У' }), 8.59);
    assert.equal(C.kgPerMeter('channel', { size: '20П' }), 18.4);
    assert.equal(C.kgPerMeter('beam', { size: '20' }), 21.0);
    assert.equal(C.kgPerMeter('beam', { size: '30Б1' }), 32.9);
    assert.equal(C.kgPerMeter('rebar', { size: '12' }), 0.888);
  });

  test('уголок равнополочный совпадает с ГОСТ 8509', () => {
    near(C.kgPerMeter('angle', { size: '40×4' }), 2.42);
    near(C.kgPerMeter('angle', { size: '50×5' }), 3.77);
    near(C.kgPerMeter('angle', { size: '63×5' }), 4.81);
    near(C.kgPerMeter('angle', { size: '75×6' }), 6.89);
    near(C.kgPerMeter('angle', { size: '100×8' }), 12.25);
    near(C.kgPerMeter('angle', { size: '200×12' }), 36.97);
  });

  test('уголок неравнополочный совпадает с ГОСТ 8510', () => {
    near(C.kgPerMeter('angle-uneq', { size: '100×63×6' }), 7.53);
  });

  test('неизвестный размер — понятная ошибка', () => {
    assert.throws(() => C.kgPerMeter('channel', { size: '99У' }), /Нет такого размера/);
  });
});

describe('сортаменты по формуле', () => {
  test('труба круглая по ГОСТ 10704', () => {
    near(C.kgPerMeter('pipe', { d: 57, s: 3.5 }), 4.62);
    near(C.kgPerMeter('pipe', { d: 108, s: 4 }), 10.26);
  });

  test('труба ВГП по Ду и серии, ГОСТ 3262', () => {
    near(C.kgPerMeter('vgp', { du: '15', series: 'normal' }), 1.28);
    near(C.kgPerMeter('vgp', { du: '20', series: 'normal' }), 1.66);
    near(C.kgPerMeter('vgp', { du: '50', series: 'light' }), 4.22);
    near(C.kgPerMeter('vgp', { du: '100', series: 'normal' }), 12.15);
    near(C.kgPerMeter('vgp', { du: '150', series: 'heavy' }), 21.63);
  });

  test('оцинкованная ВГП на 3% тяжелее', () => {
    const black = C.kgPerMeter('vgp', { du: '25', series: 'normal' });
    near(C.kgPerMeter('vgp', { du: '25', series: 'normal', zinc: true }), black * 1.03, 0.0001);
  });

  test('ВГП: неизвестный Ду или серия — понятная ошибка', () => {
    assert.throws(() => C.kgPerMeter('vgp', { du: '17', series: 'normal' }), /Нет такого размера/);
    assert.throws(() => C.kgPerMeter('vgp', { du: '15', series: 'x' }), /серия/);
  });

  test('труба профильная по ГОСТ 30245', () => {
    near(C.kgPerMeter('pipe-prof', { a: 40, b: 40, s: 2 }), 2.31);
    near(C.kgPerMeter('pipe-prof', { a: 60, b: 40, s: 3 }), 4.25);
    near(C.kgPerMeter('pipe-prof', { a: 80, b: 80, s: 4 }), 9.22);
  });

  test('круг, квадрат, шестигранник, полоса', () => {
    near(C.kgPerMeter('round', { d: 10 }), 0.617);
    near(C.kgPerMeter('square', { a: 20 }), 3.14);
    near(C.kgPerMeter('hex', { s: 24 }), 3.92);
    near(C.kgPerMeter('strip', { b: 40, t: 4 }), 1.256);
  });

  test('лист 10 мм 1,5×6 м = 706,5 кг', () => {
    near(C.sheetKg(10, 1.5, 6), 706.5, 0.0001);
  });

  test('ошибки ввода', () => {
    assert.throws(() => C.kgPerMeter('pipe', { d: 20, s: 10 }), /толстая/);
    assert.throws(() => C.kgPerMeter('pipe-prof', { a: 20, b: 20, s: 10 }), /толстая/);
    assert.throws(() => C.kgPerMeter('round', { d: 0 }), /Укажите размер/);
    assert.throws(() => C.sheetKg(10, 0, 6), /Укажите размер/);
  });
});

describe('пересчёты', () => {
  test('метры × штуки → кг', () => {
    near(C.massByLength(8.59, 12, 10), 1030.8, 0.0001);
  });

  test('тонны → метры и хлысты', () => {
    const r = C.lengthByMass(8.59, 1, 12);
    near(r.meters, 116.414, 0.0001);
    near(r.pieces, 9.701, 0.0001);
  });
});
