import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const Parse = require('../parse-core.js');

// 2026-12-17: строка из счёта Металлоторга, вставленная как заявка, не читалась вовсе:
//   «Труба проф ст О9Г2С 180 *180*7,0 12м+нд А     0.883       ТН»
//   труба профильная · ст О9Г2С — марка (буква «О» вместо нуля: так пишет скан) · 180*180*7,0 — размерный ряд ·
//   12м+нд — длина хлыста 12 м плюс немерная · 0.883 — тоннаж · ТН — тонны.
// Часть записей мы научились читать, часть — нет: словарь обозначений ниже закреплён тестами.

const p = (s) => Parse.parseLine(s);
const LINE = 'Труба проф ст О9Г2С 180 *180*7,0 12м+нд А     0.883       ТН';

describe('строка Андрея из счёта: каждая часть на своём месте', () => {
  test('труба профильная · размерный ряд 180×180×7 · марка 09Г2С · 12 м · 0,883 т', () => {
    const x = p(LINE);
    assert.equal(x.kind, 'pipe-prof');
    assert.equal(x.key, 'pipe-prof:180×180×7');
    assert.equal(x.grade, '09Г2С');
    assert.equal(x.length, 12);
    assert.equal(x.qty, 0.883);
    assert.equal(x.unit, 'т');
    assert.equal(x.tons, 0.883);
    assert.equal(x.note, null, 'лишних чисел нет: 12м+нд — длина');
  });
});

describe('«О» вместо нуля в марке: «О9Г2С», «стО9Г2С», «ст О9Г2С»', () => {
  ['Уголок О9Г2С 63*63*5 1 т', 'Уголок стО9Г2С 63*63*5 1 т', 'Уголок ст О9Г2С 63*63*5 1 т', 'Уголок Ст О9Г2С 63х63х5 1 т'].forEach((line) => {
    test(line, () => {
      const x = p(line);
      assert.equal(x.key, 'angle:63×5');
      assert.equal(x.grade, '09Г2С');
    });
  });

  test('русская «О» в обычных словах и числах не трогается', () => {
    assert.equal(p('Труба 57х3,5 ООО Опт 2 т').key, 'pipe:57×3,5');
    assert.equal(p('Лист 10 Ст3 Оцинк. 5 т').key, 'sheet-zinc:10 мм');
    assert.equal(p('Уголок 50х5 Ст3 1 т').grade, 'Ст3');
  });
});

describe('«З» вместо тройки и апостроф вместо «×» — и в заявке', () => {
  test('«СтЗ» → Ст3; «20‘4» → 20×4', () => {
    const x = p('Полоса СтЗ 40‘6 (6+нд) 0.378 тн');
    assert.equal(x.key, 'strip:40×6');
    assert.equal(x.grade, 'Ст3');
    assert.equal(x.tons, 0.378);
    assert.equal(p('Полоса 20‘4 (6м) 0.786 тн').key, 'strip:20×4');
  });

  test('«Ст20хнЗа» → 20ХН3А (круг: диаметр 300, а не 20)', () => {
    const x = p('Круг Ст20хнЗа 300 мм 0.586 тн');
    assert.equal(x.key, 'round:300');
    assert.equal(x.grade, '20ХН3А');
  });

  test('обычная запись марки не меняется: «Ст20пс», «ст3сп», «09Г2С»', () => {
    assert.equal(p('Лист 10 Ст20пс 5 т').grade, 'Ст20пс');
    assert.equal(p('Лист 10 ст3сп 5 т').grade, 'ст3сп');
    assert.equal(p('Уголок 50х5 09Г2С 1 т').grade, '09Г2С');
  });
});

describe('длина «12м+нд» (мерная длина плюс немерная)', () => {
  test('«12м+нд» после размера — длина 12 м, а не лишнее число; тоннаж читается без пометки', () => {
    const x = p('Труба проф 160*120*4,0 12м+нд 1.5 тн');
    assert.equal(x.length, 12);
    assert.equal(x.note, null);
    assert.equal(x.tons, 1.5);
  });

  test('«(6+нд)» в скобках — длина 6 м; штуки считаются по ней', () => {
    const x = p('Полоса 40х6 (6+нд) 10 шт');
    assert.equal(x.length, 6);
    assert.ok(x.tons > 0);
  });

  test('просто «30 м» в метрах — по-прежнему метры, а не хлыст', () => {
    const x = p('Арматура 12 А500С 30 м');
    assert.equal(x.unit, 'м');
    assert.equal(x.qty, 30);
  });
});

describe('«Ст» — только начало слова: «Лист ОЦ», «Лист З…» не портятся', () => {
  test('«Лист ОЦ 1 мм» остаётся оцинкованным листом, «Лист» не даёт «Ст»', () => {
    assert.equal(p('Лист ОЦ 1 мм — 5 т').key, 'sheet-zinc:1 мм');
    assert.equal(Parse.scanNoise('Лист ОЦ 1 мм'), 'Лист ОЦ 1 мм');
    assert.equal(Parse.scanNoise('Холодный лист З 2 мм'), 'Холодный лист З 2 мм');
  });
  test('scanNoise: «Ст О9Г2С» → «Ст 09Г2С», «СтЗ» → «Ст3»', () => {
    assert.equal(Parse.scanNoise('Труба ст О9Г2С'), 'Труба ст 09Г2С');
    assert.equal(Parse.scanNoise('Полоса СтЗ 40'), 'Полоса Ст3 40');
  });
});

// Строки, скопированные из счёта как есть: колонки разделены несколькими пробелами, единица — латиницей («TH», «Til»),
// в конце названия — отметка склада «А»
describe('строка из счёта целиком: «название  А   тонны   ЕД»', () => {
  test('единица латиницей «TH» и «Til» — тонны', () => {
    const a = p('Труба ВГП 50*3,0 А     3.328       TH');
    assert.equal(a.tons, 3.328);
    assert.equal(a.unit, 'т');
    const b = p('Труба ЭС 76 ‘3.5 А     12.727       Til');
    assert.equal(b.key, 'pipe:76×3,5');
    assert.equal(b.tons, 12.727);
  });

  test('«А» отдельной колонкой перед тоннами — отметка склада: «Швеллер 24 А» — это швеллер 24П, а не «24а»', () => {
    const x = p('Швеллер 24 А     0.876       тн');
    assert.equal(x.key, 'channel:24П');
    assert.equal(x.tons, 0.876);
    assert.ok(!/такого швеллера нет/.test(x.note || ''));
    assert.equal(p('Швеллер 24 А\t0.876\tтн').key, 'channel:24П');
  });

  test('одиночный пробел — это не отметка: «Арматура 12 А 500С 5 т» — класс арматуры', () => {
    const x = p('Арматура 12 А 500С 5 т');
    assert.equal(x.key, 'rebar:12');
    assert.match(x.grade, /^А\s?500С$/);
  });

  test('«TIL» заглавными (скан в верхнем регистре) — тоже тонны', () => {
    assert.equal(p('Труба ЭС 76 ‘3.5 А     12.727       TIL').tons, 12.727);
  });

  test('«TH» не в роли единицы остаётся как есть', () => {
    assert.equal(Parse.scanNoise('Труба THERM 57х3 2 т'), 'Труба THERM 57х3 2 т');
  });
});
