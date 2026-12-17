import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const Parse = require('../parse-core.js');
const H = require('../helper-core.js');

// Заявка клиента 2026-12-17: тоннаж в строке прописан («т 0.226»), а в колонке «Тонны» пусто — «в строке лишние числа».
// Причина 1: «дл12м», «дл 12м», «дл.12000» — «дл» (длина) не узнавалась, и «12м» оставалось лишним числом.
// Причина 2: «ГОСТ 35087/Р 57837» — второй ГОСТ через «/» не вырезался, его номер читался как размер балки.

const parse = (line) => Parse.parseLine(line);

describe('«дл» — длина хлыста', () => {
  test('«дл12м» слитно: длина 12 м, тонны из письма не теряются', () => {
    const p = parse('балки двутавровые ГОСТ Р 57837-2017 (АСЧМ 20-93) С255 18Б2 дл12м т      0.226');
    assert.equal(p.tons, 0.226);
    assert.equal(p.note, null);
    assert.equal(p.length, 12);
  });

  test('«дл 12м» с пробелом', () => {
    const p = parse('балка 18Б2 дл 12м т 0.226');
    assert.equal(p.tons, 0.226);
    assert.equal(p.length, 12);
  });

  test('«дл.12000» в миллиметрах у трубы', () => {
    const p = parse('труба электросварные квадрат 70х6 дл.12000 ГОСТ 13663-86  т      0.139');
    assert.equal(p.tons, 0.139);
    assert.equal(p.note, null);
    assert.equal(p.length, 12);
    assert.equal(p.key, 'pipe:70×6');
  });

  test('«дл» внутри слова — не длина', () => {
    const p = parse('Труба 57х3,5 длинномер 2 т');
    assert.equal(p.tons, 2);
  });
});

describe('несколько ГОСТ через «/»', () => {
  test('«ГОСТ 35087/Р 57837»: размер 40Ш1, а не 57837', () => {
    const p = parse('балки двутавровые ГОСТ 35087/Р 57837 (АСЧМ 20-93) С355 40Ш1 дл 12м     т      6.380');
    assert.equal(p.key, 'beam:40Ш1');
    assert.equal(p.tons, 6.38);
    assert.equal(p.note, null);
    assert.match(p.gost, /35087/);
    assert.match(p.gost, /57837/);
  });

  test('обычный ГОСТ с годом не меняется', () => {
    const p = parse('Двутавр 20Б1 ГОСТ 35087-2024 С255-4 — 3,236 т');
    assert.equal(p.gost, 'ГОСТ 35087-2024');
  });
});

describe('в расчёте страницы', () => {
  test('все три строки заявки получают тонны', () => {
    const text = [
      'балки двутавровые ГОСТ Р 57837-2017 (АСЧМ 20-93) С255 18Б2 дл12м т      0.226',
      'балки двутавровые ГОСТ 35087/Р 57837 (АСЧМ 20-93) С355 40Ш1 дл 12м     т      6.380',
      'труба электросварные квадрат 70х6 дл.12000 ГОСТ 13663-86  т      0.139',
    ].join('\n');
    const r = H.evaluate({ text, rate: '3,65' });
    assert.deepEqual(r.rows.map((row) => row.tons), [0.226, 6.38, 0.139]);
  });
});

describe('латинская P вместо русской Р в ГОСТ (Word и письма их не различают)', () => {
  test('«ГОСТ P 57837-2017» (латинская P): тонны и размер 18Б2 на месте', () => {
    const p = parse('балки двутавровые ГОСТ P 57837-2017 (АСЧМ 20-93) С255 18Б2 дл12м т      0.226');
    assert.equal(p.key, 'beam:18Б2');
    assert.equal(p.tons, 0.226);
    assert.equal(p.note, null);
    assert.equal(p.gost, 'ГОСТ Р 57837-2017');
  });

  test('«ГОСТ 35087/P 57837» (латинская P после «/»)', () => {
    const p = parse('балки двутавровые ГОСТ 35087/P 57837 (АСЧМ 20-93) С355 40Ш1 дл 12м     т      6.380');
    assert.equal(p.key, 'beam:40Ш1');
    assert.equal(p.tons, 6.38);
    assert.match(p.gost, /35087/);
  });

  test('«ГОСТ P 8509-93» у уголка не мешает разбору', () => {
    const p = parse('Уголок 50х5 ГОСТ P 8509-93 т 1,2');
    assert.equal(p.tons, 1.2);
  });
});

describe('тонны в заявке — всегда в колонке «Тонны», даже если в строке остались лишние числа', () => {
  test('«18Б2 12м 0.226 т»: тонны 0,226, но строка помечена на проверку размера', () => {
    const p = parse('балка 18Б2 12м 0.226 т');
    assert.equal(p.tons, 0.226);
    assert.match(p.note, /лишние числа/);
    const row = H.evaluate({ text: 'балка 18Б2 12м 0.226 т', rate: '3,65' }).rows[0];
    assert.equal(row.tons, 0.226);
    assert.equal(row.status, 'unsure');
  });

  test('метры и штуки с лишним числом тонн не получают: вес не угадываем', () => {
    const p = parse('балка 18Б2 12м 7 шт 3 ящика');
    assert.equal(p.tons, null);
  });

  test('количество неясно (unsure): тонны не берём', () => {
    const p = parse('Арматура 12 100 т');
    assert.notEqual(p && p.note, null);
  });
});
