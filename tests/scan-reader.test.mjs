import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// scan-reader.js — браузерная связка (canvas, Tesseract), в Node её не запустить: решения проверяются в scan-table-core,
// здесь — что связка берёт их оттуда и распознаёт клетки так, как показала проба 2026-12-17. Живая проверка — в Chrome.
const src = readFileSync(new URL('../scan-reader.js', import.meta.url), 'utf8');

describe('scan-reader.js', () => {
  test('ничего не уходит наружу', () => assert.ok(!/https?:\/\//.test(src)));

  test('таблицу ищет и раскладывает ядро: наклон, клетки, шапка, колонки, строки', () => {
    for (const f of ['ScanTable.skew', 'ScanTable.rotate', 'ScanTable.findTable', 'ScanTable.header', 'ScanTable.kindAt',
      'ScanTable.rowText', 'ScanTable.headerText', 'ScanTable.dataStart']) assert.ok(src.includes(f), f);
  });

  test('клетка: ×2, белые поля 20, режим блока 6; количество и единица — белыми списками', () => {
    assert.match(src, /SCALE = 2/);
    assert.match(src, /PAD = 20/);
    assert.match(src, /tessedit_pageseg_mode: '6'/);
    assert.match(src, /'0123456789,\.мтшкгп²'/);
    assert.match(src, /'мтшкгпл\.²'/);
  });

  test('без таблицы в рамке — страница целиком, как письма; шапка файла живёт в state', () => {
    assert.match(src, /state\.header/);
    assert.match(src, /table: false/);
  });

  test('клетка с чернилами, а текста нет (одиночная «1» в колонке номера) — второй раз одной строкой, номер — цифрами', () => {
    assert.match(src, /tessedit_pageseg_mode: '7'/);
    assert.match(src, /ROW_NO = '0123456789\.'/);
  });

  test('клетка увеличивается без сглаживания «high»: с ним одиночная «1» читалась как «|» (06-3341, Chrome 2026-12-17)', () => {
    assert.ok(!/imageSmoothingQuality\s*=\s*'high'/.test(src));
  });

  test('шапка прошлой страницы — только если колонки совпадают; заголовок раздела (одна клетка) — как текст', () => {
    assert.match(src, /ScanTable\.fits\(/);
    assert.match(src, /cells\.length === 1 \? 'text'/);
  });

  test('клетка, прочитанная для поиска шапки как текст, в колонке количества читается заново цифрами', () => {
    assert.match(src, /readAs\[bi\]\[ci\] === kind/);
  });

  test('пустые клетки не распознаются', () => assert.match(src, /ink < ScanTable\.INK_MIN/));
});
