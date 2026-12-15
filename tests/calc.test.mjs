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
    assert.equal(C.kgPerMeter('beam', { size: '30Б1', gost: 'ГОСТ 26020-83' }), 32.9);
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

  // Масса 1 м — из таблицы 1 ГОСТ 8509-93
  test('уголок равнополочный: весь ряд ГОСТ 8509, включая крупные и редкие размеры', () => {
    near(C.kgPerMeter('angle', { size: '30×3' }), 1.36);
    near(C.kgPerMeter('angle', { size: '70×4.5' }), 4.87);
    near(C.kgPerMeter('angle', { size: '125×9' }), 17.30);
    near(C.kgPerMeter('angle', { size: '140×9' }), 19.41);
    near(C.kgPerMeter('angle', { size: '160×11' }), 27.02);
    near(C.kgPerMeter('angle', { size: '160×14' }), 34.20);
    near(C.kgPerMeter('angle', { size: '200×13' }), 39.92);
    near(C.kgPerMeter('angle', { size: '220×14' }), 47.40);
    near(C.kgPerMeter('angle', { size: '250×16' }), 61.55);
    near(C.kgPerMeter('angle', { size: '250×35' }), 128.51);
  });

  test('уголок неравнополочный совпадает с ГОСТ 8510', () => {
    near(C.kgPerMeter('angle-uneq', { size: '100×63×6' }), 7.53);
  });

  // Масса 1 м — из таблицы 1 ГОСТ 8510-86
  test('уголок неравнополочный: весь ряд ГОСТ 8510, от 25×16 до 200×125', () => {
    near(C.kgPerMeter('angle-uneq', { size: '25×16×3' }), 0.91);
    near(C.kgPerMeter('angle-uneq', { size: '45×28×3' }), 1.68);
    near(C.kgPerMeter('angle-uneq', { size: '75×50×5' }), 4.79);
    near(C.kgPerMeter('angle-uneq', { size: '90×56×5.5' }), 6.17);
    near(C.kgPerMeter('angle-uneq', { size: '110×70×6.5' }), 8.98);
    near(C.kgPerMeter('angle-uneq', { size: '125×80×7' }), 11.04);
    near(C.kgPerMeter('angle-uneq', { size: '160×100×9' }), 17.96);
    near(C.kgPerMeter('angle-uneq', { size: '160×100×14' }), 27.26);
    near(C.kgPerMeter('angle-uneq', { size: '180×110×10' }), 22.20);
    near(C.kgPerMeter('angle-uneq', { size: '200×125×16' }), 39.07);
  });

  test('неизвестный размер — понятная ошибка', () => {
    assert.throws(() => C.kgPerMeter('channel', { size: '99У' }), /Нет такого размера/);
    // Швеллер бывает только П или У: «16аУ», «18аУ» в торговле нет (Андрей, 2026-12-15)
    ['16аУ', '18аУ'].forEach((s) => assert.throws(() => C.kgPerMeter('channel', { size: s }), /Нет такого размера/, s));
  });
});

describe('двутавры: полный ряд', () => {
  const R = 'ГОСТ Р 57837-2017', OLD = 'ГОСТ 26020-83';
  const beams = C.TYPES.find((t) => t.id === 'beam').sizes;

  test('одно обозначение в двух ГОСТах: масса по выбранному ГОСТу, без ГОСТа — ГОСТ Р 57837', () => {
    near(C.kgPerMeter('beam', { size: '40Ш1', gost: R }), 88.6);
    near(C.kgPerMeter('beam', { size: '40Ш1', gost: OLD }), 96.1);
    near(C.kgPerMeter('beam', { size: '40Ш1' }), 88.6);
    near(C.kgPerMeter('beam', { size: '30Б2' }), 36.7);
  });

  // Контрольные массы — из второго источника, не из ГОСТа, по которому строилась таблица:
  // metcalc.ru (ГОСТ 8239-89, 26020-83, Р 57837-2017 — все серии, включая С и ДК),
  // 24-kran.ru и m-investspb.ru (ГОСТ 19425-74)
  const CONTROL = {
    'ГОСТ Р 57837-2017': { Б: { '20Б1': 21.3, '30Б2': 36.7, '40Б2': 66.0 }, Ш: { '20Ш0': 24.4, '40Ш1': 88.6, '50Ш4': 173.8 },
      К: { '15К1': 26.8, '35К1,5': 122.8, '40К11': 542.6 }, С: { '13С1': 24.74, '30С2': 105.8, '40С3': 196.8 },
      ДБ: { '20ДБ1': 26.6, '35ДБ10': 121.9, '45ДБ11': 105.8 }, ДК: { '10ДК0': 12.2, '16ДК3': 76.2, '25ДК8': 167.0 } },
    'ГОСТ 8239-89': { '': { '10': 9.46, '30': 36.5, '60': 108 } }, // с уклоном полок: буквы серии нет
    'ГОСТ 26020-83': { Б: { '10Б1': 8.1, '40Б2': 54.7, '100Б4': 314.5 }, Ш: { '20Ш1': 30.6, '40Ш1': 96.1, '70Ш5': 305.9 },
      К: { '20К1': 41.5, '30К1': 84.8, '40К5': 291.2 }, ДБ: { '24ДБ1': 27.8, '36ДБ1': 49.1, '45ДБ2': 65.0 },
      ДШ: { '30ДШ1': 72.7, '40ДШ1': 124.0, '50ДШ1': 155 } },
    'ГОСТ 19425-74': { М: { '18М': 25.8, '30М': 50.2, '45М': 77.6 } }
  };

  for (const [gost, series] of Object.entries(CONTROL)) for (const [id, sizes] of Object.entries(series)) {
    test(`${gost}, серия ${id || 'с уклоном полок'}: масса 1 м совпадает со вторым источником (1%)`, () => {
      for (const [size, kg] of Object.entries(sizes)) {
        const s = beams.find((x) => x.size === size && x.gost === gost);
        assert.ok(s, `${size} нет в ${gost}`);
        assert.equal(s.series, id);
        near(C.kgPerMeter('beam', { size, gost }), kg);
      }
    });
  }

  test('полный ряд: все номера всех ГОСТов, у каждого серия с названием и ГОСТ', () => {
    const count = (g) => beams.filter((x) => x.gost === g).length;
    assert.equal(count('ГОСТ Р 57837-2017'), 340); // таблица 1 с поправкой и Изменением № 1
    assert.equal(count('ГОСТ 8239-89'), 17);
    assert.equal(count('ГОСТ 26020-83'), 91);
    assert.equal(count('ГОСТ 19425-74'), 5);       // только серия М
    for (const s of beams) assert.ok(typeof s.series === 'string' && s.seriesName && s.gost && s.kg > 0, JSON.stringify(s));
  });

  test('номер только из другого ГОСТа считается и без ГОСТа', () => {
    near(C.kgPerMeter('beam', { size: '20' }), 21.0);   // ГОСТ 8239-89
    near(C.kgPerMeter('beam', { size: '23Б1' }), 25.8); // ГОСТ 26020-83
    near(C.kgPerMeter('beam', { size: '36М' }), 57.9);  // ГОСТ 19425-74
  });

  test('номера нет в выбранном ГОСТе — понятная ошибка с ГОСТом', () => {
    assert.throws(() => C.kgPerMeter('beam', { size: '23Б1', gost: R }), /Нет такого размера: 23Б1 \(ГОСТ Р 57837-2017\)/);
    assert.throws(() => C.kgPerMeter('beam', { size: '99Б9' }), /Нет такого размера: 99Б9$/);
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
