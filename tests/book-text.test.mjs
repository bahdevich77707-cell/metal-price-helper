import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const H = createRequire(import.meta.url)('../helper-core.js');

// Таблица как в образце «Заявка … арматура» (перепечатана без реквизитов): шапка, позиции, подпись
const BOOK = { sheets: [{ name: 'Заявка', rows: [
  ['Заявка на основные материалы', null, null, null, null],
  [],
  ['№\r\nп/п', 'Наименование продукции', 'Характеристики, тип, марка и т.д.', 'Ед.\r\nизм.', 'Кол-во'],
  [1, 'Арматура ф10 s500', null, 'кг', 13000],
  [2, 'Арматура ф12 s500', null, 'кг', 5000],
  [3, 'Лист 4 мм', null, 'т', 2.5],
  [4, null, null, null, null],
  [null, 'Мат.отв.лицо', 'Иванов И.И.', null, null],
  [null, 'номер телефона', '375 (44) 000-00-00', null, null]
] }] };

describe('заявка файлом Excel → текст заявки', () => {
  test('непустые строки через табуляцию, пустые ячейки — пустые поля, пустые строки пропущены', () => {
    const lines = H.bookToText(BOOK).split('\n');
    assert.equal(lines[0], 'Заявка на основные материалы');
    assert.equal(lines[2], '1\tАрматура ф10 s500\t\tкг\t13000');
    assert.equal(lines.length, 8);
  });

  test('числа с запятой и без разрядов, шум чисел с плавающей точкой убран', () => {
    const text = H.bookToText({ sheets: [{ name: 'a', rows: [['Лист', 2.5, 562.98800000000006, 13000]] }] });
    assert.equal(text, 'Лист\t2,5\t562,988\t13000');
  });

  test('переводы строки внутри ячейки не рвут строку таблицы (шапка остаётся одной строкой)', () => {
    const head = H.bookToText(BOOK).split('\n')[1];
    assert.equal(head, '№ п/п\tНаименование продукции\tХарактеристики, тип, марка и т.д.\tЕд. изм.\tКол-во');
  });

  test('несколько листов — подряд; пустая книга — пустой текст', () => {
    const two = H.bookToText({ sheets: [{ name: 'a', rows: [['Лист 4 мм']] }, { name: 'b', rows: [[], ['Круг 20']] }] });
    assert.equal(two, 'Лист 4 мм\nКруг 20');
    assert.equal(H.bookToText({ sheets: [{ name: 'a', rows: [[], [null, null]] }] }), '');
  });

  test('как вставленный текст: «Арматура 10», S500, 13 т; подпись и телефоны — не металл', () => {
    const r = H.evaluate({ text: H.bookToText(BOOK) });
    const metal = r.rows.filter((x) => x.metal);
    assert.deepEqual(metal.map((x) => [x.name, x.tons]), [['Арматура 10', 13], ['Арматура 12', 5], ['Лист 4 мм', 2.5]]);
    assert.equal(metal[0].grade, 'S500');
    assert.equal(r.totals.tons, 20.5);
    for (const x of r.rows.filter((x) => /Мат\.отв|телефон|Заявка на/.test(x.source))) assert.equal(x.metal, false, x.source);
  });
});
