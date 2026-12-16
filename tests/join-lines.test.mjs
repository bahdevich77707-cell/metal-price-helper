import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const J = require('../join-core.js');
const P = require('../parse-core.js');
const H = require('../helper-core.js');

// Заявка, где название и характеристики стоят на одной строке, а количество — на следующей (этап 6, ТЗ п. 5).
// Тоннаж не терять, не переносить на соседнюю позицию, не создавать дубли; неоднозначное — помечать, а не угадывать.
const T = '\t';
const POS = (t, grade = '09Г2С') => `Лист ${t} ГОСТ 19903-2015${T}${T}${grade}  ГОСТ 19281-2014 -`;
// Заявка Андрея (скрин с сайта 2026-12-16): тоннаж на следующей строке у каждой позиции
const ANDREI = [
  POS('10×2000×6000'), '3,0 т', POS('14×2000×6000'), '56,0 т', POS('20×2000×6000'), '200,0 т', POS('30×2000×6000'), '110,0 т',
  POS('36×2000×6000'), '175,0 т', POS('70×1500×6000'), '11,0 т', POS('80×1500×6000'), '11,0 т'
];
const ev = (lines, extra = {}) => H.evaluate({ text: lines.join('\n'), rate: '3,65', today: '2026-12-16', ...extra });

describe('ParseCore.startsWithKind', () => {
  test('начало позиции — слово сортамента; номер и маркер списка не мешают', () => {
    for (const l of ['Лист горячекатаный', '1. Швеллер 16П', '- Труба профильная', 'Арматура 12', 'Сетка 100х100'])
      assert.equal(P.startsWithKind(l), true, l);
  });
  test('не начало: количество, марка, итого, пусто', () => {
    for (const l of ['3,0 т', 'Ст3 6 мм 1500х6000', 'Итого: 300 т', '']) assert.equal(P.startsWithKind(l), false, l);
  });
});

describe('JoinCore.group: количество на следующей строке', () => {
  test('заявка Андрея: семь позиций, у каждой тоннаж склеен; номер — первой строки позиции', () => {
    const g = J.group(ANDREI);
    assert.equal(g.length, 7);
    assert.deepEqual(g.map((x) => x.id), [0, 2, 4, 6, 8, 10, 12]);
    assert.deepEqual(g.map((x) => x.parts), [[0, 1], [2, 3], [4, 5], [6, 7], [8, 9], [10, 11], [12, 13]]);
    assert.equal(g[0].text, POS('10×2000×6000') + ' 3,0 т');
    assert.ok(g.every((x) => !x.orphanQty && !x.ambiguous));
  });

  test('через ядро помощника: тоннаж 3 / 56 / 200 / 110 / 175 / 11 / 11, все строки в порядке, итого 566 т', () => {
    const r = ev(ANDREI);
    assert.equal(r.rows.length, 7);
    assert.deepEqual(r.rows.map((x) => x.tons), [3, 56, 200, 110, 175, 11, 11]);
    assert.ok(r.rows.every((x) => x.status === 'ok'), r.rows.map((x) => x.status).join());
    assert.deepEqual(r.rows.map((x) => x.key), ['sheet:10 мм 2×6', 'sheet:14 мм 2×6', 'sheet:20 мм 2×6', 'sheet:30 мм 2×6',
      'sheet:36 мм 2×6', 'sheet:70 мм 1,5×6', 'sheet:80 мм 1,5×6']);
    assert.equal(r.totals.tons, 566);
    assert.ok(r.rows.every((x) => x.grade === '09Г2С'));
  });

  test('id строки — номер первой строки позиции, поэтому сохранённые правки не сдвигаются; показываемый номер — по порядку', () => {
    const r = ev(ANDREI);
    assert.deepEqual(r.rows.map((x) => x.id), [0, 2, 4, 6, 8, 10, 12]);
    assert.deepEqual(r.rows.map((x) => x.no), [1, 2, 3, 4, 5, 6, 7]);
    assert.deepEqual(r.rows.map((x) => x.joined), [2, 2, 2, 2, 2, 2, 2]);
    // правка второй позиции по её прежнему id (2) работает на склеенной строке: количество 5 т вместо 56
    const edited = ev(ANDREI, { edits: { 2: { qty: '5', unit: 'т' } } });
    assert.equal(edited.rows[1].tons, 5);
    assert.equal(edited.rows[0].tons, 3, 'соседние не задеты');
    assert.equal(edited.totals.tons, 566 - 56 + 5);
  });

  test('номера в расчёте по шагам — по порядку позиций, без дыр', () => {
    const r = ev(ANDREI);
    assert.deepEqual(r.steps.rows.map((x) => x.title.split('.')[0]), ['1', '2', '3', '4', '5', '6', '7']);
  });

  test('количество в разных видах: единицы, «- », «Количество:», точка в конце', () => {
    for (const q of ['3,0 т', '- 3,0 т', 'Количество: 3 тонн', 'кол-во 3 т.', '12 шт', '12 штук', '5 листов', '100 кг', '20 м.п.', '1 000 т']) {
      const g = J.group(['Лист 6 мм 1500х6000 Ст3', q]);
      assert.equal(g.length, 1, q);
      assert.deepEqual(g[0].parts, [0, 1], q);
    }
  });

  test('просто «6 м» — не количество: это может быть длина, не склеиваем', () => {
    const g = J.group(['Труба 57х3 Ст3', '6 м']);
    assert.equal(g.length, 2);
  });
});

describe('JoinCore.group: название, характеристики и количество на разных строках', () => {
  test('«Лист горячекатаный» / «Ст3 6 мм 1500х6000» / «10 т» — одна позиция из трёх строк', () => {
    const g = J.group(['Лист горячекатаный', 'Ст3 6 мм 1500х6000', '10 т']);
    assert.equal(g.length, 1);
    assert.deepEqual(g[0].parts, [0, 1, 2]);
    const r = ev(['Лист горячекатаный', 'Ст3 6 мм 1500х6000', '10 т']);
    assert.equal(r.rows.length, 1);
    assert.equal(r.rows[0].tons, 10);
    assert.equal(r.rows[0].key, 'sheet:6 мм 1,5×6');
  });

  test('характеристика и количество в одной строке продолжения', () => {
    const g = J.group(['Лист горячекатаный', 'Ст3 6 мм 1500х6000 — 10 т']);
    assert.equal(g.length, 1);
  });
});

describe('JoinCore.group: не склеиваем и не угадываем', () => {
  test('у позиции уже есть количество, следующая строка — тоже количество: не переносим, лишнее помечено', () => {
    const g = J.group(['Лист 6 мм 1500х6000 Ст3 — 10 т', '5 т']);
    assert.equal(g.length, 2);
    assert.equal(g[0].text, 'Лист 6 мм 1500х6000 Ст3 — 10 т');
    assert.equal(g[1].orphanQty, true);
    const r = ev(['Лист 6 мм 1500х6000 Ст3 — 10 т', '5 т']);
    assert.equal(r.rows[0].tons, 10, 'тоннаж позиции не тронут');
    assert.equal(r.totals.tons, 10, 'лишние 5 т в расчёт не попали');
    assert.match(r.rows[1].note, /количество.*неясно/i);
  });

  test('два количества подряд после позиции: первое к позиции, второе — помечено', () => {
    const g = J.group(['Лист 6 мм 1500х6000 Ст3', '10 т', '5 т']);
    assert.deepEqual(g.map((x) => [x.parts.length, !!x.orphanQty]), [[2, false], [1, true]]);
  });

  test('количество стоит ПЕРЕД позицией («5 т / Лист А / 7 т / Лист Б»): ничего не склеиваем, всё помечено', () => {
    const lines = ['5 т', 'Лист 6 мм 1500х6000 Ст3', '7 т', 'Лист 8 мм 1500х6000 Ст3'];
    const g = J.group(lines);
    assert.equal(g.length, 4, 'каждая строка сама по себе');
    assert.deepEqual(g.map((x) => !!x.orphanQty), [true, false, true, false]);
    assert.deepEqual(g.filter((x) => x.ambiguous).map((x) => x.id), [1, 3], 'позиции помечены: чьё количество — неясно');
    const r = ev(lines);
    assert.equal(r.totals.tons, 0, 'тоннаж не приписан ни одной позиции');
    assert.match(r.rows[1].note, /количество.*неясно/i);
  });

  test('«Итого: 300 т» не прилипает к позиции без количества', () => {
    const g = J.group(['Лист 6 мм 1500х6000 Ст3', 'Итого: 300 т']);
    assert.equal(g.length, 2);
    assert.ok(!g[1].orphanQty);
  });

  test('следующая строка — другая позиция: не склеиваем', () => {
    assert.equal(J.group(['Лист 6 мм 1500х6000 Ст3', 'Лист 8 мм 1500х6000 Ст3 — 5 т']).length, 2);
    assert.equal(J.group(['Лист 6 мм 1500х6000 Ст3', 'Лист 8 мм 1500х6000 Ст3', '5 т']).length, 2, 'количество — второй позиции');
  });

  test('не металл и его «количество» (м3) не трогаем', () => {
    const g = J.group(['Бетон В25', '10 м3']);
    assert.equal(g.length, 2);
  });

  test('внутри таблицы с шапкой строки не склеиваются — их читает таблица', () => {
    const g = J.group(['Наименование\tКол-во, т', 'Лист 6 мм 1500х6000 Ст3', '3 т']);
    assert.equal(g.length, 3);
  });

  test('позиция без количества в конце письма — остаётся как есть', () => {
    assert.equal(J.group(['Лист 6 мм 1500х6000 Ст3']).length, 1);
    assert.equal(J.group([]).length, 0);
  });

  test('обычная заявка в одну строку на позицию — без изменений: те же id и тот же результат', () => {
    const lines = ['Лист 6 мм 1500х6000 Ст3 — 10 т', 'Швеллер 16П — 5 т', 'Двутавр 20Б1 — 12 м'];
    const g = J.group(lines);
    assert.deepEqual(g.map((x) => [x.id, x.parts.length, x.text]), lines.map((l, i) => [i, 1, l]));
  });
});
