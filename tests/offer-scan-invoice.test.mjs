import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const O = require('../offer-core.js');
const S = require('../helper-settings.js');

// 2026-12-23: Андрей положил в общую папку «Металлоторг спецпредложение Лобня.pdf» — СКАН счёта (две картинки, текста в PDF нет),
// помощник писал «не разобран, пришлите образец». Ниже — то, что Tesseract вернул по клеткам таблицы (ScanReader, Chrome),
// как есть: «НЛС» вместо «НДС», потерянные единицы «тн», «бм+нд» вместо «6м+нд», латинские A/K/m. Берём только табличную часть.
const OCR = [
  'Наименование товара\tКол-во\tЕд.изм\tЦена без НЛС\tСумма без НЛС\tHAC\tСумма НЛС\tВсего с НЛС',
  '1\t2\t\t4\t5\t6\t7\t8',
  'Балка 50Ш2 A\t1.661\t\t40409.84\t67120.74\t0%\t\t67120.74',
  'Балка сварная Ст09Г2С 30K3 A\t2.684\t\t52868.85\t141899.99\t0%\t\t141899.99',
  'Полоса 20*4 (6m) A\t0.802\t\t40983.62\t32868.86\t0%\t\t32868.86',
  'Труба проф 60*40*2,0 бм+нд A\t0.160\tт\t40983.62\t6557.38\t0%\t0.00\t6557.38',
  'Труба ВГП 15 *2,8 А\t0.210\t\t36885.24\t7745.90\t0%\t0.00\t7745.90',
  'Труба ВГП 20 *2,8 А\t0.360\tт\t36885.25\t13278.69\t0%\t0.00\t13278.69',
  'Труба ЭС 57 *3,5 А\t9.827\tт\t36885.25\t362471.35\t0%\t0.00\t362471.35',
  'Труба ЭС 76 *3,0 A\t3.038\tт\t36885.25\t112057.39\t0%\t0.00\t112057.39',
  'Труба ЭС 76 *3,5 A\t0.767\tт\t36885.25\t28290.99\t0%\t0.00\t28290.99',
  'Труба ЭС 89 *3,0 A\t0.525\t\t36885.26\t19364.76\t0%\t\t19364.76',
  'Труба ЭС 89 *4,0 А\t0.390\t\t36885.26\t14385.25\t0%\t\t14385.25',
  'Труба ЭС 102*4,0 А\t0.956\tт\t36885.25\t35262.30\t0%\t0.00\t35262.30',
  'Труба ЭС 108*4,0 A\t0.692\tт\t36885.25\t25524.59\t0%\t0.00\t25524.59',
  'Уголок 90*90*8 A\t0.255\tт\t40983.61\t10450.82\t0%\t0.00\t10450.82',
  'ИТОГО\t22.327\t\t\t877279.01\t\t\t877279.01',
  'Генеральный директор\t\t\t\t__ Жадников M.B./',
  'Наличие металла Ha складах и цены вы можете посмотреть на нашем сайте',
  '-портальная плазменная резка'
].join('\n');

const parse = (text) => O.parseOffer(O.bookFromScanText(text), 'Металлоторг спецпредложение Лобня.pdf');
const withVat = (p) => Math.round(p * S.vatDivisor * 100) / 100;

describe('счёт Металлоторга из скана PDF → спецпредложение', () => {
  const r = parse(OCR);

  test('разобран: 14 позиций таблицы, поставщик — Металлоторг', () => {
    assert.equal(r.parsed, true);
    assert.equal(r.items.length, 14);
    assert.match(r.supplier, /Металлоторг/i);
  });

  test('«Цена без НЛС» (так прочитан заголовок) — это «без НДС»: цена пересчитывается на НДС России', () => {
    const it = r.items.find((x) => x.key === 'angle:90×8') || r.items[13];
    assert.equal(it.price, withVat(40983.61));
    assert.match(it.vatNote, /без НДС/);
  });

  test('все цены пересчитаны, ни одна не пропала', () => {
    assert.ok(r.items.every((x) => x.price > 0 && x.vatNote), JSON.stringify(r.items.filter((x) => !(x.price > 0))));
  });

  test('тонны берутся и там, где распознавание потеряло «тн», — цена × количество сошлась с суммой', () => {
    const tons = r.items.map((x) => x.tons);
    assert.deepEqual(tons, [1.661, 2.684, 0.802, 0.16, 0.21, 0.36, 9.827, 3.038, 0.767, 0.525, 0.39, 0.956, 0.692, 0.255]);
  });

  test('шапка, итог и подпись под таблицей позициями не становятся', () => {
    assert.ok(!r.items.some((x) => /итого|директор|плазм|наличие/i.test(x.text)));
    assert.equal(r.skipped, 0);
  });

  test('ключи позиций: балка, полоса, трубы, уголок', () => {
    const keys = r.items.map((x) => x.key);
    assert.ok(keys.some((k) => /^pipe-prof:60×40×2/.test(k)), keys.join(' | '));
    assert.ok(keys.some((k) => /^strip:20×4/.test(k)), keys.join(' | '));
    assert.ok(keys.some((k) => /^angle:90×8/.test(k)), keys.join(' | '));
    assert.ok(keys.some((k) => /^beam/.test(k)), keys.join(' | '));
  });
});

describe('сверка «цена × количество = сумма»: ошибка распознавания не доходит до расчёта', () => {
  test('цена прочитана с ошибкой (цифра потеряна) — позиция без цены и с пометкой, остальные целы', () => {
    const bad = OCR.replace('40983.61\t10450.82', '4098.61\t10450.82');
    const r = parse(bad);
    const it = r.items.find((x) => /Уголок/.test(x.text));
    assert.equal(it.price, null);
    assert.match(it.priceNote, /не сошлась с суммой/);
    assert.equal(r.items.filter((x) => x.price > 0).length, 13);
  });

  test('единицы нет и сумма не сходится — тонны не берём (это могут быть штуки)', () => {
    const bad = OCR.replace('1.661\t\t40409.84\t67120.74\t0%\t\t67120.74', '1.661\t\t40409.84\t99999.99\t0%\t\t99999.99');
    const it = parse(bad).items[0];
    assert.equal(it.tons, null);
  });

  test('Excel-счёт, где цена с НДС, а сумма «с НДС» тоже есть, не страдает: подходит любая денежная колонка строки', () => {
    const book = { sheets: [{ name: 's', rows: [
      ['Наименование товара', 'Кол-во', 'Ед.изм', 'Цена', 'Сумма'],
      ['Уголок 50х5 Ст3', '2.000', 'тн', '50000', '100000']
    ] }] };
    const r = O.parseOffer(book, 'х.xlsx');
    assert.equal(r.items[0].price, 50000);
    assert.equal(r.items[0].tons, 2);
  });
});

describe('bookFromScanText', () => {
  test('строки — по переводу строки, ячейки — по табуляции', () => {
    const b = O.bookFromScanText('а\tб\n\nв');
    assert.deepEqual(b.sheets[0].rows, [['а', 'б'], ['в']]);
  });

  test('«НЛС», «HAC» исправляются только в шапке: в названии позиции текст не трогаем', () => {
    const b = O.bookFromScanText('Наименование товара\tЦена без НЛС\tСумма с HAC\nТруба НЛС 20\t1');
    assert.deepEqual(b.sheets[0].rows[0], ['Наименование товара', 'Цена без НДС', 'Сумма с НДС']);
    assert.equal(b.sheets[0].rows[1][0], 'Труба НЛС 20');
  });

  test('пустой или не текст — книга без строк', () => {
    assert.deepEqual(O.bookFromScanText('').sheets[0].rows, []);
    assert.deepEqual(O.bookFromScanText(null).sheets[0].rows, []);
  });
});

// Связка: PDF без текста → распознавание (в браузере OfferScan, здесь подставное) → СП в списке источников
import { readFileSync } from 'node:fs';
const SC = require('../sources-core.js');
const NAME = 'Металлоторг спецпредложение Лобня.pdf';
const NO_TEXT = () => Promise.resolve([]); // pdf.js у скана текста не находит
const TEXT = Array.from({ length: 30 }, (_, i) => ({ str: 'Слово' + i, transform: [1, 0, 0, 1, 0, 0], width: 10, height: 10 }));

describe('SourcesCore.parseFile: PDF-скан', () => {
  test('скан без текста идёт в распознавание, результат — спецпредложение с позициями', async () => {
    let got = null;
    const r = await SC.parseFile(NAME, new Uint8Array([1]), { readPdf: NO_TEXT, scanPdf: (u8) => { got = u8; return Promise.resolve(OCR); } });
    assert.ok(got);
    assert.equal(r.kind, 'offer');
    assert.equal(r.error, null);
    assert.equal(r.result.items.length, 14);
  });

  test('распознавание не нашло таблицу (пустой текст) — «не разобран», а не ошибка страницы', async () => {
    const r = await SC.parseFile(NAME, new Uint8Array([1]), { readPdf: NO_TEXT, scanPdf: () => Promise.resolve('') });
    assert.equal(r.kind, 'offer');
    assert.match(r.error, /не разобран/);
  });

  test('распознавание упало — файл не разобран, причина видна, остальные файлы папки не страдают', async () => {
    const r = await SC.parseFile(NAME, new Uint8Array([1]), { readPdf: NO_TEXT, scanPdf: () => Promise.reject(new Error('Tesseract не загрузился')) });
    assert.match(r.error, /не разобран.*Tesseract не загрузился/);
  });

  test('на странице без распознавания — «не разобран», как раньше', async () => {
    const r = await SC.parseFile(NAME, new Uint8Array([1]), { readPdf: NO_TEXT });
    assert.equal(r.kind, 'skip');
    assert.match(r.error, /не разобран/);
  });

  test('PDF с текстом распознавание не вызывает: прайсы НТПЗ и Сарыарки читаются как раньше', async () => {
    let called = false;
    const r = await SC.parseFile('чужой.pdf', new Uint8Array([1]), { readPdf: () => Promise.resolve(TEXT), scanPdf: () => { called = true; return Promise.resolve(OCR); } });
    assert.equal(called, false);
    assert.equal(r.kind, 'skip');
  });

  test('версия разбора поднята: файл, разобранный раньше как «не разобран», перечитается', () => {
    assert.ok(SC.PARSER_VERSION >= 21);
  });
});

describe('страницы: распознавание скана подключено везде, где читается папка', () => {
  const page = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
  for (const f of ['helper.html', 'suppliers.html']) {
    test(f + ': offer-scan.js, scan-reader.js, ocr.js, pdf-reader.js, pdf-core.js, scan-table-core.js', () => {
      const html = page(f);
      for (const s of ['offer-scan.js', 'scan-reader.js', 'ocr.js', 'pdf-reader.js', 'pdf-core.js', 'scan-table-core.js']) {
        assert.ok(html.includes('src="' + s), s);
      }
    });
  }
  test('в скане СП читается только таблица: страница без таблицы не распознаётся (подписи, печать, условия)', () => {
    assert.match(page('scan-reader.js'), /state\.tableOnly/);
    assert.match(page('offer-scan.js'), /tableOnly: true/);
  });
});
