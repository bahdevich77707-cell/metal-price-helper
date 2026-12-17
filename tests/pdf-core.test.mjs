import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const P = createRequire(import.meta.url)('../pdf-core.js');

// Кусок текста pdf.js (textContent.items): строка, положение (transform[4] — x, transform[5] — y снизу листа), ширина, высота.
// Ширина — 6 точек на символ, как у шрифта 11 pt.
const it = (str, x, y, h = 11) => ({ str, transform: [h, 0, 0, h, x, y], width: str.length * 6, height: h });

describe('текстовый PDF → строки заявки', () => {
  test('строки сверху вниз, даже если в PDF они записаны в другом порядке', () => {
    assert.deepEqual(P.lines([it('Уголок 50х5 - 1 т', 50, 700), it('Лист 10 мм - 3 т', 50, 720)]),
      ['Лист 10 мм - 3 т', 'Уголок 50х5 - 1 т']);
  });

  test('таблица: далёкие куски одной строки — ячейки через табуляцию', () => {
    assert.deepEqual(P.lines([it('0,559', 480, 500), it('Полоса 40х4', 50, 500), it('т', 400, 500)]), ['Полоса 40х4\tт\t0,559']);
  });

  test('куски через обычный пробел — одна ячейка', () => {
    assert.deepEqual(P.lines([it('Труба', 50, 500), it('ВГП', 86, 500), it('40х3,5', 110, 500)]), ['Труба ВГП 40х3,5']);
  });

  test('кусок вплотную (без пробела) склеивается без пробела', () => {
    assert.deepEqual(P.lines([it('Труба ВГП 40х', 50, 500), it('3,5', 50 + 13 * 6, 500)]), ['Труба ВГП 40х3,5']);
  });

  test('y отличается на точку — та же строка; пустые куски и строки пропускаются', () => {
    assert.deepEqual(P.lines([it('Лист 6', 50, 500), it('2 т', 400, 501), it('  ', 50, 450), it('', 50, 430)]), ['Лист 6\t2 т']);
  });

  test('есть ли на странице свой текст (иначе это скан)', () => {
    assert.equal(P.hasText([]), false);
    assert.equal(P.hasText([it('Директор', 50, 100), it('   ', 50, 90)]), false);
    assert.equal(P.hasText([it('Труба ВГП 40х3,5х12000 - 5 тонн', 50, 500)]), true);
  });
});

// «Заявка (4).pdf»: скан, к которому сканер приложил невидимый распознанный текст (режим отрисовки 3). Слова в нём есть,
// но ячейки с переносами разорваны на строки — 4 позиции, ни одной с тоннами. Такая страница — скан: таблица по клеткам.
describe('скан с невидимым текстом сканера', () => {
  test('картинка и только невидимый текст (режим 3 или 7) — скан', () => {
    assert.equal(P.hiddenTextScan({ images: 4, modes: [3] }), true);
    assert.equal(P.hiddenTextScan({ images: 1, modes: [7, 3] }), true);
  });
  test('видимый текст (режим 0, 1, 2 или не задан) — текстовый PDF, берётся как есть', () => {
    assert.equal(P.hiddenTextScan({ images: 1, modes: [] }), false);
    assert.equal(P.hiddenTextScan({ images: 1, modes: [3, 0] }), false);
    assert.equal(P.hiddenTextScan({ images: 0, modes: [3] }), false, 'без картинки невидимому тексту не на чем лежать');
  });
});
