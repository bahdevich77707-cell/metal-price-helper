import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const X = createRequire(import.meta.url)('../xls-core.js');

import { workbook, cfbRegular, cfbMini } from './helpers/make-xls.mjs';

function checkBook(book) {
  assert.deepEqual(book.sheets.map((s) => s.name), ['Лист1', 'Второй']);
  const r = book.sheets[0].rows;
  assert.deepEqual(r[0], ['Наименование']);
  assert.deepEqual(r[1], ['Ст3 н/обр 1,5х3', 0.45, 12, 123.45]);
  assert.deepEqual(r[2], [null, null, null, null, 5, 6, 7]);
  assert.deepEqual(r[3], ['лист', 'Труба профильная 40х20х2 Ст3сп', 98500, 'т']);
  assert.deepEqual(r[4], [-3]);
  assert.deepEqual(book.sheets[1].rows, [['Lat']]);
}

describe('чтение .xls (Excel 97–2003)', () => {
  test('поток Workbook в обычных секторах', () => {
    const wb = workbook({ pad: 5000 });
    assert.ok(wb.length >= 4096);
    checkBook(X.readXls(cfbRegular(wb)));
  });

  test('маленький поток Workbook в мини-потоке', () => {
    const wb = workbook();
    assert.ok(wb.length < 4096);
    checkBook(X.readXls(cfbMini(wb)));
  });

  test('не .xls — понятная ошибка, а не мусор', () => {
    assert.throws(() => X.readXls(Uint8Array.from([0x50, 0x4b, 3, 4, 0, 0, 0, 0])), /не файл Excel 97–2003/i);
  });
});
