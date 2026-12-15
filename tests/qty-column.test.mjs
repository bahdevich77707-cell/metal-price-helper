import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const H = createRequire(import.meta.url)('../helper-core.js');

const rowsOf = (lines) => H.evaluate({ text: lines.join('\n') }).rows;

// Колонка «Кол-во» без единицы: всё, что в шапке названо, остаётся в строке (марка, единица, длина),
// а колонки без названия и сроки по неделям — нет
describe('таблица с колонкой «Кол-во» без единицы в шапке', () => {
  test('марка правее количества не теряется: 09Г2С остаётся маркой, а не «не указана»', () => {
    const [, row] = rowsOf(['Наименование\tКол-во\tМарка', 'Лист 4 мм\t5 т\t09Г2С']);
    assert.equal(row.grade, '09Г2С');
    assert.equal(row.tons, 5);
  });

  test('единица правее количества («Ед. изм.» после «Кол-во») остаётся: вес считается', () => {
    const [, row] = rowsOf(['Наименование\tКол-во\tЕд. изм.', 'Лист 4 мм\t5\tт']);
    assert.equal(row.status, 'ok');
    assert.equal(row.tons, 5);
  });

  test('марка не теряется и тогда, когда рядом голое число из колонки «Длина, м»: вес не угадывается, строка помечена', () => {
    const [, row] = rowsOf(['Наименование\tКол-во\tДлина, м\tМарка стали', 'Уголок 50×5\t3 т\t6\t09Г2С']);
    assert.equal(row.grade, '09Г2С');
    assert.equal(row.status, 'noWeight');
    assert.equal(row.tons, null);
  });

  test('сроки по неделям (1, 2, 3, 4), колонки без названия и примечания отбрасываются', () => {
    const [, row] = rowsOf(['№\tНаименование\tЕд. изм.\tКол-во\t1\t2\t3\t4\tПримечания',
      '1\tАрматура ф10 s500\tкг\t13000\t13000\t\t\t\tКЖ0\tфундаменты+ стены цоколя']);
    assert.equal(row.name, 'Арматура 10');
    assert.equal(row.grade, 'S500');
    assert.equal(row.tons, 13);
  });

  test('другая таблица после текстовой строки читается целиком, по своей шапке, а не по колонкам прежней', () => {
    const rows = rowsOf(['Наименование\tКол-во\tПримечания', 'Лист 4 мм\t5 т', 'Дополнительно:',
      'Позиция\tРазмер\tМарка\tТонн', 'Круг 20\t6 м\t09Г2С\t2 т']);
    assert.equal(rows[4].grade, '09Г2С');
  });
});
