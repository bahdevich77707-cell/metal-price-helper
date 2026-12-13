import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { makeXlsx } from './helpers/make-xlsx.mjs';
const require = createRequire(import.meta.url);
const H = require('../helper-core.js');
const Z = require('../zip-core.js');

// Заявка клиента в Excel — по образцу «Заявка … арматура» (реквизиты заменены)
const REQUEST = [
  ['Заявка на основные материалы, конструкции, оборудование'],
  [null, null, 'Дата заявки', 8, 'декабря', 2026],
  [null, null, 'Объект', 'Объект, д. 9'],
  [],
  [' Перечень необходимых материалов', null, null, null, null, 'Сроки поставки\r\n(недели месяца)', null, null, null, 'Раздел,\r\nлист проекта', '№\r\nиз ведомости', 'Примечания'],
  ['№\r\nп/п', 'Наименование продукции', 'Характеристики, тип, марка и т.д.', 'Ед.\r\nизм.', 'Кол-во', 1, 2, 3, 4],
  [1, 'Арматура ф10 s500', null, 'кг', 13000, 13000, null, null, null, 'КЖ0', null, 'фундаменты+ стены цоколя'],
  [2, 'Арматура ф12 s500', null, 'кг', 5000, 5000, null, null, null, 'КЖ0', null, 'фундаменты+ стены цоколя'],
  [3, 'Арматура ф6 s500', null, 'кг', 2000, 2000, null, null, null, 'КЖ0', null, 'фундаменты+ стены цоколя'],
  [4],
  [null, 'Мат.отв.лицо', 'Иванов И.И.'],
  [null, 'номер телефона', '375 (44) 000-00-00 Иванов', null, '375 (29) 000-00-00 - Петров', null, null, null, null, null, 'прораб'],
  [],
  []
];
const book = (rows) => ({ sheets: [{ name: 'Лист1', rows }] });

describe('заявка файлом Excel → текст заявки', () => {
  test('пустые ячейки — пустые поля: колонки не съезжают; хвост пустых ячеек и пустые строки отброшены', () => {
    const text = H.bookToText(book([[1, 'Арматура ф10 s500', null, 'кг', 13000, null, null], [], [null, null], ['x']]));
    assert.equal(text, '1\tАрматура ф10 s500\t\tкг\t13000\nx');
  });

  test('числа — с запятой и без разрядов, без хвоста вычислений', () => {
    assert.equal(H.bookToText(book([['Лист', 3.5, 1500, 562.98800000000006, 0.1 + 0.2]])), 'Лист\t3,5\t1500\t562,988\t0,3');
  });

  test('перенос строки и табуляция внутри ячейки не ломают строку и колонки', () => {
    assert.equal(H.bookToText(book([['№\r\nп/п', 'Кол-во,\n  тн', 'а\tб']])), '№ п/п\tКол-во, тн\tа б');
  });

  test('все листы — друг за другом', () => {
    const text = H.bookToText({ sheets: [{ name: 'A', rows: [['Лист 4 мм', 5, 'т']] }, { name: 'B', rows: [['Труба 57×3', 3, 'т']] }] });
    assert.equal(text, 'Лист 4 мм\t5\tт\nТруба 57×3\t3\tт');
  });

  test('книга без листов, без строк или не книга → пустой текст', () => {
    assert.equal(H.bookToText({ sheets: [] }), '');
    assert.equal(H.bookToText(book([[], [null]])), '');
    assert.equal(H.bookToText(null), '');
  });

  test('пример из образца: арматура ф10/ф12/ф6 s500 → «Арматура 10», S500, 13 т; подпись и телефоны — не металл', () => {
    const r = H.evaluate({ text: H.bookToText(book(REQUEST)) });
    const metal = r.rows.filter((x) => x.metal);
    assert.deepEqual(metal.map((x) => [x.name, x.grade, x.tons]), [
      ['Арматура 10', 'S500', 13], ['Арматура 12', 'S500', 5], ['Арматура 6', 'S500', 2]]);
    assert.equal(r.totals.tons, 20);
    for (const x of r.rows.filter((x) => !x.metal)) assert.equal(x.tons, null, x.source);
  });

  test('настоящий .xlsx из байтов → readWorkbook → bookToText → расчёт (путь страницы)', async () => {
    const bytes = makeXlsx({ 'Заявка': REQUEST });
    const text = H.bookToText(await Z.readWorkbook(bytes, 'Заявка.xlsx'));
    assert.equal(H.evaluate({ text }).totals.tons, 20);
  });

  test('шапка таблицы остаётся в тексте: тонны в колонке «Кол-во, тн» читаются подсказкой заголовка', () => {
    const text = H.bookToText(book([['№', 'Наименование', 'Кол-во, тн'], [1, 'Лист г/к 4 мм', 5], [2, 'Труба 57×3', 3]]));
    assert.ok(text.startsWith('№\tНаименование\tКол-во, тн\n'));
    assert.deepEqual(H.evaluate({ text }).rows.filter((x) => x.metal).map((x) => x.tons), [5, 3]);
  });
});
