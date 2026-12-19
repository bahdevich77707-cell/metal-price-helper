import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const G = createRequire(import.meta.url)('../grades-core.js');

// Иностранные марки стали (задача Андрея, 2026-12-18): узнать марку, назвать стандарт и аналоги со степенью соответствия,
// исходную марку не подменять, данных мало — так и сказать. Справочник — спека docs/superpowers/specs/2026-12-18-foreign-steel-grades-design.md
describe('справочник: марка находится в строке', () => {
  const cases = [
    ['Труба квадратная бесшовная HS 90 x 90 x 10 mm Q355D L=6m x 20 pcs.', 'Q355D', 'GB/T 1591-2018'],
    ['лист q355d 10 мм', 'Q355D', 'GB/T 1591-2018'],
    ['Лист 10 мм S355J2 - 3 т', 'S355J2', 'EN 10025-2'],
    ['Труба профильная 100х100х5 S355J2H', 'S355J2H', 'EN 10210 / EN 10219'],
    ['Лист 12 мм 1.0577', '1.0577', 'EN 10025-2'],
    ['Лист 20 мм A572 Gr.50', 'A572 Gr.50', 'ASTM A572'],
    ['Лист 20 мм A572 Gr 50', 'A572 Gr.50', 'ASTM A572'],
    ['Лист 8 мм St52-3', 'St52-3', 'DIN 17100 (устарел)'],
    ['Лист 8 мм SS400', 'SS400', 'JIS G3101'],
    ['Двутавр 30Б1 SM490B', 'SM490B', 'JIS G3106'],
    ['Уголок 50х5 Q235B', 'Q235B', 'GB/T 700'],
    ['Лист 10 S235JR', 'S235JR', 'EN 10025-2'],
    ['Лист 16 A36', 'A36', 'ASTM A36'],
  ];
  for (const [line, grade, standard] of cases) {
    test(line, () => {
      const f = G.find(line);
      assert.ok(f, 'не найдено');
      assert.equal(f.grade, grade);
      assert.equal(f.standard, standard);
      assert.equal(f.known, true);
    });
  }

  test('похожа на иностранную, но нет в справочнике — known: false, стандарт не выдумывается', () => {
    for (const [line, grade] of [['Лист 20 Q345R', 'Q345R'], ['Лист 20 S460M', 'S460M']]) {
      const f = G.find(line);
      assert.equal(f.grade, grade);
      assert.equal(f.known, false);
      assert.equal(f.standard, null);
    }
  });

  test('русские марки латиницей, класс арматуры, ГОСТ и размеры — не иностранные марки', () => {
    for (const line of ['Лист 10 C245', 'Лист 10 09G2S', 'Арматура A3 12', 'Арматура А500С 12', 'Труба 57х3,5 ГОСТ 8732',
      'Лист 10 Ст3сп', 'Двутавр 30Б1', 'Лист AISI 304 2 мм', 'Швеллер 16П', 'Лист 10х1500х6000', 'Арматура S500 12']) {
      assert.equal(G.find(line), null, line);
    }
  });
});

describe('справочник: аналоги', () => {
  const deg = (from, to) => (G.analogs(from).find((a) => a.grade === to) || {}).degree;

  test('Q355D: близкие — S355J2 и 09Г2С, условный — С345; прямого нет', () => {
    assert.equal(deg('Q355D', 'S355J2'), 'close');
    assert.equal(deg('Q355D', '09Г2С'), 'close');
    assert.equal(deg('Q355D', 'С345'), 'conditional');
    assert.ok(!G.analogs('Q355D').some((a) => a.degree === 'direct'));
  });

  test('S355J2: прямое — 1.0577 и St52-3; близкие — Q355D, 09Г2С', () => {
    assert.equal(deg('S355J2', '1.0577'), 'direct');
    assert.equal(deg('S355J2', 'St52-3'), 'direct');
    assert.equal(deg('S355J2', 'Q355D'), 'close');
    assert.equal(deg('S355J2', '09Г2С'), 'close');
  });

  test('у каждой пары есть причина; пары симметричны (кроме марок без класса качества — к ним обратной связи нет)', () => {
    assert.ok(!G.analogs('Q355D').some((a) => a.grade === 'Q355'), 'полной марке не предлагаем неполную');
    for (const g of G.GRADES.map((x) => x.grade)) {
      for (const a of G.analogs(g)) {
        assert.ok(a.why && a.why.length > 10, g + ' → ' + a.grade + ': нет причины');
        if (G.info(a.grade) && !G.info(g).incomplete && !G.info(g).now) assert.ok(G.analogs(a.grade).some((b) => b.grade === g && b.degree === a.degree), g + ' ↔ ' + a.grade + ' не симметрична');
      }
    }
  });

  test('Q420 — аналогов нет: данных мало, не подбираем', () => {
    assert.deepEqual(G.analogs('Q420'), []);
  });

  test('написание марки не важно для аналогов: «q355d», «S355 J2»', () => {
    assert.equal(G.analogs('q355d').length, G.analogs('Q355D').length);
  });

  test('isForeign: иностранные — да, русские — нет', () => {
    assert.equal(G.isForeign('Q355D'), true);
    assert.equal(G.isForeign('Q345R'), true);
    assert.equal(G.isForeign('09Г2С'), false);
    assert.equal(G.isForeign('С345'), false);
    assert.equal(G.isForeign('А500С'), false);
    assert.equal(G.isForeign(null), false);
  });
});

// Андрей, 2026-12-19: старые обозначения EN 10025 (до 2004) — добавить. Та же сталь под старым именем — прямое соответствие;
// остальные аналоги — как у нового имени. G3 — поставка в нормализованном состоянии (+N), G4 — на выбор изготовителя
describe('старые обозначения EN 10025:1993', () => {
  for (const [old, now] of [['S235JRG2', 'S235JR'], ['S235J2G3', 'S235J2'], ['S355J2G3', 'S355J2'], ['S355J2G4', 'S355J2']]) {
    test(old + ' = ' + now + ': марка известна, прямое соответствие в обе стороны, аналоги нового имени', () => {
      const f = G.find('Лист 10 мм ' + old + ' - 2 т');
      assert.equal(f.grade, old);
      assert.equal(f.known, true);
      assert.match(f.standard, /EN 10025/);
      assert.equal((G.analogs(old).find((a) => a.grade === now) || {}).degree, 'direct');
      assert.equal((G.analogs(now).find((a) => a.grade === old) || {}).degree, 'direct');
      for (const a of G.analogs(now)) if (a.grade !== old) assert.ok(G.analogs(old).some((b) => b.grade === a.grade && b.degree === a.degree), old + ' нет аналога ' + a.grade);
    });
  }
  test('«S355J2G3» в строке не режется на S355J2 + «G3»', () => assert.equal(G.find('Лист S355J2G3').grade, 'S355J2G3'));
});
