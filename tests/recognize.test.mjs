import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const req = createRequire(import.meta.url);
const P = req('../parse-core.js');
const H = req('../helper-core.js');

// Строки из реальных заявок и спецпредложений (2026-11/12), замер в #15, правки в #16.
// Реквизиты клиентов и поставщиков убраны, позиции — как написаны.
const parse = (line) => P.parseLine(line);
const pick = (pos, ...f) => Object.fromEntries(f.map((k) => [k, pos[k]]));

describe('начало строки: «*», «- », «1)»', () => {
  test('звёздочка перед сортаментом (спецпредложение)', () => {
    const p = parse('*Лист г/к   2,00х1250х 2500 Ст3сп ГОСТ 16523-97     ');
    assert.deepEqual(pick(p, 'name', 'grade', 'gost'), { name: 'Лист 2 мм 1,25×2,5', grade: 'Ст3сп', gost: 'ГОСТ 16523-97' });
  });
  test('дефис-маркер списка и «г/д»', () => {
    const p = parse('- труба бесшовная г/д 63*5 — 80 м.');
    assert.deepEqual(pick(p, 'name', 'qty', 'unit'), { name: 'Труба 63×5', qty: 80, unit: 'м' });
  });
});

describe('приписка завода после количества', () => {
  for (const [line, tons] of [
    ['Труба стальная электросварная прямошовная D219х6мм ст3пс - 0,536 т -ВМЗ', 0.536],
    ['Труба стальная электросварная D159х4,5мм ст3сп2 - 0,36 тВМЗ', 0.36],
  ]) {
    test(line, () => {
      const p = parse(line);
      assert.equal(p.tons, tons);
      assert.equal(p.note, null);
    });
  }
  test('«- 14 мп - ВМЗ» — это количество, а не длина хлыста', () => {
    const p = parse('Труба стальная электросварная прямошовная D108х4мм Ст3 - 14 мп - ВМЗ');
    assert.deepEqual(pick(p, 'qty', 'unit', 'length'), { qty: 14, unit: 'м', length: null });
    assert.ok(p.tons > 0);
  });
  test('«- 9 метров ВМЗ»', () => {
    assert.deepEqual(pick(parse('Труба ВГП 15*2,8 ст 2пс - 9 метров ВМЗ'), 'qty', 'unit'), { qty: 9, unit: 'м' });
  });
});

describe('килограммы', () => {
  test('«570 кг» → 0,57 т', () => {
    const p = parse('Уголок 40х40х4 (6м) ст3пс - 570 кг');
    assert.deepEqual(pick(p, 'qty', 'unit', 'tons', 'length'), { qty: 0.57, unit: 'т', tons: 0.57, length: 6 });
  });
  test('колонка «кг» в таблице', () => {
    const p = parse('Арматура ф10 s500\t\tкг\t13000');
    assert.deepEqual(pick(p, 'name', 'grade', 'tons'), { name: 'Арматура 10', grade: 'S500', tons: 13 });
  });
});

describe('классы арматуры S500, S240 (СТБ)', () => {
  test('класс перед диаметром не становится размером', () => {
    const p = parse('Арматура S500 d12мм рифленая - 6,3 т');
    assert.deepEqual(pick(p, 'name', 'grade', 'tons', 'note'), { name: 'Арматура 12', grade: 'S500', tons: 6.3, note: null });
  });
  test('S240 и «d6мм»', () => {
    assert.deepEqual(pick(parse('Арматура S240 d6мм гладкая - 0,800 т'), 'name', 'grade'), { name: 'Арматура 6', grade: 'S240' });
  });
  test('«Ø12 S500» и метры в колонке', () => {
    const p = parse('Арматура Ø12 S500\t1032м');
    assert.deepEqual(pick(p, 'name', 'grade', 'qty', 'unit', 'note'), { name: 'Арматура 12', grade: 'S500', qty: 1032, unit: 'м', note: null });
    assert.ok(p.tons > 0);
  });
});

describe('сортаменты и обозначения', () => {
  test('«Труба Ду20х2.8» — это ВГП', () => {
    const p = parse('Труба Ду20х2.8');
    assert.deepEqual(pick(p, 'kind', 'name'), { kind: 'vgp', name: 'Труба ВГП 20×2,8' });
  });
  test('«Труба стальная Э/С д76» без стенки — труба с пометкой, а не «не распознано»', () => {
    const p = parse('Труба стальная Э/С д76\t241\tм');
    assert.deepEqual(pick(p, 'kind', 'name', 'qty', 'tons'), { kind: 'pipe', name: 'Труба 76', qty: 241, tons: null });
    assert.match(p.note, /стенк/);
  });
  test('«Труба Пр Уг 15*15*1.5*6000» — профильная, длина в мм четвёртым числом', () => {
    const p = parse('1) Труба Пр Уг 15*15*1.5*6000 -  1152шт,');
    assert.deepEqual(pick(p, 'name', 'qty', 'unit', 'length'), { name: 'Труба профильная 15×15×1,5', qty: 1152, unit: 'шт', length: 6 });
    assert.ok(p.tons > 0);
  });
  test('«Труба ВГП 40х3,5х12000» — длина хлыста третьим числом', () => {
    const p = parse('Труба ВГП 40х3,5х12000   - 5 тонн');
    assert.deepEqual(pick(p, 'name', 'qty', 'unit', 'length', 'tons'), { name: 'Труба ВГП 40×3,5', qty: 5, unit: 'т', length: 12, tons: 5 });
  });
  test('«Полоса г/к 5*40*6000-МД» из счёта поставщика', () => {
    const p = parse('Полоса г/к 5*40*6000-МД ГОСТ 103-2006/Ст3пс ГОСТ 535-2005\tт\t4,770');
    assert.deepEqual(pick(p, 'name', 'length', 'tons', 'grade'), { name: 'Полоса 40×5', length: 6, tons: 4.77, grade: 'Ст3пс' });
  });
});

describe('двутавр: размер не выдумываем', () => {
  test('«Двутавр 18У» — не «Двутавр 4»', () => {
    const p = parse('Двутавр 18У\tГОСТ 35087-2024\tС255-4');
    assert.equal(p.name, 'Двутавр 18У');
    assert.equal(p.tons, null);
    assert.ok(p.note);
  });
});

describe('оцинкованный лист ММК', () => {
  test('Zn120 — класс покрытия, толщина — в скобках, размер — «1400-2500»', () => {
    const p = parse('Лист ГЦ Zn120 СТО ММК-7-006-2013 (0,65)\t1400-2500 08пс СТО ММК-7-006-2013 (ММК-Профиль-Москва)');
    assert.deepEqual(pick(p, 'name', 'grade'), { name: 'Лист оцинкованный 0,65 мм 1,4×2,5', grade: '08пс' });
  });
  test('Zn2 и непонятный размер — толщина 0,85, а не «2 мм»', () => {
    const p = parse('Лист ГЦ Zn2 СТО ММК-7-006-2013 (0,85)\t01, Гл, 2 500, 1 400');
    assert.match(p.name, /^Лист оцинкованный 0,85 мм/);
  });
});

describe('марки стали', () => {
  for (const [line, grade] of [
    ['Уголок 63*63*5 ст3сп/пс5 - 0,14 т', 'ст3сп/пс5'],
    ['Лист г/к 3х1250х2500 ст3 пс 5 - 0,731т', 'ст3 пс 5'],
  ]) {
    test(line, () => {
      const p = parse(line);
      assert.equal(p.grade, grade);
      assert.equal(p.note, null);
      assert.ok(p.tons > 0);
    });
  }
  test('марка в колонке не съедает ноль от «0,056» в соседней колонке (было 56 т)', () => {
    const rows = H.evaluate({ text: 'Наименование\tГОСТ\tМарка стали\tГабарит\tДефицит\nвес, тн\nТруба ТЭ20х1.2\tГОСТ 10704-91\tСт3сп\t\t0,056' }).rows;
    assert.deepEqual(pick(rows[2], 'name', 'grade', 'tons'), { name: 'Труба 20×1,2', grade: 'Ст3сп', tons: 0.056 });
    assert.equal(parse('Лист г/к 3х1250х2500 ст3сп 0,5 т').tons, 0.5);
  });
  test('класс прочности «ОК370В» — не лишнее число', () => {
    const p = parse('Лист г/к ГОСТ 16523-97,ГОСТ 19903-2015 (1,9)\tБ-ПН-НО-IV-1,9*1250*2500 ГОСТ 19903-2015/ОК370В-Ст3сп-5-IV ГОСТ 16523-97 (ММК)');
    assert.deepEqual(pick(p, 'name', 'note'), { name: 'Лист 1,9 мм 1,25×2,5', note: 'не указано количество' });
  });
  test('ММК: «345-15-09Г2С-КП-ГС» → 09Г2С, лишних чисел нет', () => {
    const p = parse('Лист г/к ГОСТ 19281-2014,ГОСТ 19903-2015 (12-09Г2С)\tБ-ПН-НО-12*1600*3000 ГОСТ 19903-2015/345-15-09Г2С-КП-ГС ГОСТ 19281-2014 (ММК)');
    assert.deepEqual(pick(p, 'name', 'grade', 'note'), { name: 'Лист 12 мм 1,6×3', grade: '09Г2С', note: 'не указано количество' });
  });
  test('ММК: «Ст3сп-5-СВ»', () => {
    const p = parse('Лист г/к ГОСТ 14637-89,ГОСТ 19903-2015 (12)\tБ-ПН-НО-12*1500*9495 ГОСТ 19903-2015/Ст3сп-5-СВ ГОСТ 14637-89 (ДМЦ)');
    assert.equal(p.name, 'Лист 12 мм 1,5×9,495');
    assert.match(p.grade, /^Ст3сп/);
    assert.equal(p.note, 'не указано количество');
  });
  test('«С255-4» — марка с категорией, не лишнее число', () => {
    const p = parse('Двутавр 20Б1 ГОСТ 35087-2024 С255-4 — 3,236 т');
    assert.deepEqual(pick(p, 'name', 'tons', 'note'), { name: 'Двутавр 20Б1', tons: 3.236, note: null });
    assert.match(p.grade, /^С255/);
  });
});

describe('ключ сопоставления', () => {
  test('размер листа в одном порядке: 6000×1500 и 1500×6000 — одна позиция', () => {
    const a = parse('Лист гладкий 6000х1500х4мм, ст3сп5 - 0,562 т');
    const b = parse('Лист 4х1500х6000 — 1 т');
    assert.equal(a.name, 'Лист 4 мм 1,5×6');
    assert.equal(a.key, b.key);
    assert.equal(parse('Лист 4х2500х1250').name, 'Лист 4 мм 1,25×2,5');
  });
  test('х/к и г/к — разные позиции', () => {
    const cold = parse('Лист х/к 1х1250х2500 — 1 т');
    const hot = parse('Лист г/к 1х1250х2500 — 1 т');
    assert.notEqual(cold.key, hot.key);
    assert.equal(cold.name, 'Лист х/к 1 мм 1,25×2,5');
  });
});

describe('таблицы: тоннаж в последней колонке по заголовку', () => {
  test('заголовок «Всего, тн.»: тонны — из последней колонки, ГОСТ — из колонки ГОСТ', () => {
    const text = ['№\tНаименование\tГОСТ\tКол-во, м.п., м²\tВсего, тн.\tПримечания',
      '1\tТруба ВГП Ф50х3,5\t3262-75\t2892\t14,11',
      '3\tЛист 4х2500х1250\t19903-74\t12,5 м² (4 листа)\t0,39'].join('\n');
    const rows = H.evaluate({ text }).rows;
    assert.deepEqual(pick(rows[1], 'name', 'tons', 'gost', 'status'), { name: 'Труба ВГП 50×3,5', tons: 14.11, gost: 'ГОСТ 3262-75', status: 'ok' });
    assert.deepEqual(pick(rows[2], 'name', 'tons', 'status'), { name: 'Лист 4 мм 1,25×2,5', tons: 0.39, status: 'ok' });
    assert.equal(rows[1].source, '1\tТруба ВГП Ф50х3,5\t3262-75\t2892\t14,11');
  });
  test('заголовок в две строки («вес, тн» отдельной строкой), лишняя колонка «Габарит»', () => {
    const text = ['Наименование\tГОСТ\tМарка стали\tГабарит\tДефицит', 'вес, тн',
      'Труба Ду20х2.8\tГОСТ 3262-75\tСт20\t10\t1,750',
      'арматура 12\t\tА240\t\t2,566'].join('\n');
    const rows = H.evaluate({ text }).rows;
    assert.deepEqual(pick(rows[2], 'name', 'tons', 'grade'), { name: 'Труба ВГП 20×2,8', tons: 1.75, grade: 'Ст20' });
    assert.deepEqual(pick(rows[3], 'name', 'tons', 'grade'), { name: 'Арматура 12', tons: 2.566, grade: 'А240' });
  });
  test('без заголовка про тонны число без единицы не угадываем', () => {
    const rows = H.evaluate({ text: 'Наименование\tКоличество\nШвеллер 12У\t68,2' }).rows;
    assert.equal(rows[1].tons, null);
  });
});
