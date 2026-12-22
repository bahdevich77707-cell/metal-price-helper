import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const H = require('../helper-core.js');

// Андрей, 2026-12-22: «Добрый день!», просьбы и подпись письма пропускать — брать в заявку только позиции
// и табличную часть, то, что подлежит расчёту.
const ev = (text) => H.evaluate({ text, rate: '3,65' });
const status = (line) => ev(line).rows[0].status;

describe('текст письма — не позиция', () => {
  test('приветствие, просьба, срок, подпись, телефон — «текст письма», а не «не распознано»', () => {
    for (const line of ['Добрый день!', 'Просим выставить счёт на следующее:', 'Прошу ответить сегодня.', 'С уважением,',
      'Иван Петров', 'Тел. +375 29 123-45-67', 'Срок поставки — до 20 декабря', 'Доставка до Минска.',
      'Цель приобретения - для строительства под', '125 Постановление', 'ivan@firma.by', '== — ~~']) {
      assert.equal(status(line), 'text', line);
    }
  });

  test('такие строки не нумеруются, не металл и не идут в расчёт; позиции нумеруются с 1', () => {
    const r = ev('Добрый день!\nПросим счёт:\nАрматура 12 А500С 11,7м - 3 т\nЛист 10 09Г2С 1500х6000 - 2 т\nС уважением,\nИван');
    assert.deepEqual(r.rows.map((x) => x.no), [null, null, 1, 2, null, null]);
    assert.deepEqual(r.rows.map((x) => x.metal), [false, false, true, true, false, false]);
    assert.equal(r.rows[0].statusText, 'текст письма');
  });

  test('строка, где может быть позиция, остаётся «не распознано»: число с единицей, число в ячейке таблицы, начало названия металла', () => {
    assert.equal(status('Изделие по чертежу КМ-12 лист 3 — 4 шт'), 'unrecognized');
    assert.equal(status('Добрый день! Прошу рассчитать 5 т арматуры'), 'unrecognized');
    assert.equal(status('Деталь по чертежу\t12\tГОСТ'), 'unrecognized');
    assert.equal(status('Арматура Ф'), 'unrecognized');
  });

  test('шапка таблицы остаётся «шапкой», а не текстом', () => {
    assert.equal(ev('Наименование\tГОСТ\tВес, тн').rows[0].status, 'header');
  });
});
