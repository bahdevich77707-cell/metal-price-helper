import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { makeZip } from './helpers/make-zip.mjs';
import { workbook, cfbMini } from './helpers/make-xls.mjs';
const Z = createRequire(import.meta.url)('../zip-core.js');

const text = (u8) => new TextDecoder().decode(u8);

// Книга .xlsx собирается в тесте из XML-частей: так в репозитории нет чужих файлов.
const WB = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheets><sheet name="Акция" sheetId="1" r:id="rId1"/><sheet name="Склад &amp; цех" sheetId="2" r:id="rId2"/></sheets></workbook>`;
const RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="/xl/worksheets/sheet2.xml"/>
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>
</Relationships>`;
const SST = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="3" uniqueCount="3">
<si><t>Лист г/к 3х1500х6000 Ст3сп</t></si>
<si><r><rPr><b/></rPr><t xml:space="preserve">ТД ММК_</t></r><r><t>Москва</t></r><rPh sb="0" eb="1"><t>фонетика</t></rPh></si>
<si><t>A &lt; B &amp; &#1046;</t></si>
</sst>`;
const SHEET1 = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>
<row r="1"><c r="A1" t="s"><v>0</v></c><c r="D1" s="2"><v>562.98800000000006</v></c></row>
<row r="3"><c r="B3" t="s"><v>1</v></c><c r="C3" t="inlineStr"><is><t>в строке</t></is></c></row>
<row r="4"><c r="A4" t="str"><f>A1&amp;""</f><v>формула</v></c><c r="B4" t="b"><v>1</v></c><c r="C4" t="s"><v>2</v></c><c r="D4" s="1"/><c r="E4"><v>-1.5E3</v></c></row>
</sheetData></worksheet>`;
const SHEET2 = `<x:worksheet xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><x:sheetData>
<x:row><x:c><x:v>1</x:v></x:c><x:c t="b"><x:v>0</x:v></x:c></x:row>
<x:row/>
<x:row><x:c r="B3" t="e"><x:v>#N/A</x:v></x:c><x:c><x:v>7</x:v></x:c></x:row>
</x:sheetData></x:worksheet>`;

function xlsx(opts) {
  return makeZip({
    '[Content_Types].xml': '<Types/>',
    'xl/workbook.xml': WB,
    'xl/_rels/workbook.xml.rels': RELS,
    'xl/sharedStrings.xml': SST,
    'xl/worksheets/sheet1.xml': SHEET1,
    'xl/worksheets/sheet2.xml': SHEET2,
  }, opts);
}

describe('чтение .zip', () => {
  test('распаковывает store и deflate', async () => {
    for (const method of ['store', 'deflate']) {
      const big = 'Труба 57х3 '.repeat(500);
      const files = await Z.readZip(makeZip({ 'a.txt': 'привет', 'dir/b.txt': big, 'c.bin': [0, 255, 7] }, { method }));
      assert.deepEqual(Object.keys(files).sort(), ['a.txt', 'c.bin', 'dir/b.txt'], method);
      assert.equal(text(files['a.txt']), 'привет');
      assert.equal(text(files['dir/b.txt']), big);
      assert.deepEqual([...files['c.bin']], [0, 255, 7]);
      assert.ok(files['a.txt'] instanceof Uint8Array);
    }
  });

  test('кириллическое имя: UTF-8 с флагом и CP866 без флага', async () => {
    const utf = await Z.readZip(makeZip({ 'Прайс/листовой прокат Ёж.xls': 'x' }));
    assert.deepEqual(Object.keys(utf), ['Прайс/листовой прокат Ёж.xls']);
    const dos = await Z.readZip(makeZip({ 'Прайс/листовой прокат Ёж.xls': 'x' }, { utf8: false }));
    assert.deepEqual(Object.keys(dos), ['Прайс/листовой прокат Ёж.xls']);
  });

  test('не zip — понятная ошибка', async () => {
    await assert.rejects(Z.readZip(new TextEncoder().encode('просто текст, не архив')), /не архив zip/i);
  });
});

describe('чтение .xlsx', () => {
  test('листы по порядку книги, с именами', async () => {
    const book = await Z.readXlsx(xlsx());
    assert.deepEqual(book.sheets.map((s) => s.name), ['Акция', 'Склад & цех']);
  });

  test('ячейки по адресу: строки shared/inline/формула, числа числами, пропуски null', async () => {
    const r = (await Z.readXlsx(xlsx())).sheets[0].rows;
    assert.deepEqual(r[0], ['Лист г/к 3х1500х6000 Ст3сп', null, null, 562.98800000000006]);
    assert.equal(typeof r[0][3], 'number');
    assert.deepEqual(r[1], []);
    assert.deepEqual(r[2], [null, 'ТД ММК_Москва', 'в строке']);
    assert.deepEqual(r[3], ['формула', 'ИСТИНА', 'A < B & Ж', null, -1500]);
  });

  test('без адресов ячейки и строки идут по порядку; ошибки — null', async () => {
    const r = (await Z.readXlsx(xlsx({ method: 'store' }))).sheets[1].rows;
    assert.deepEqual(r, [[1, 'ЛОЖЬ'], [], [null, null, 7]]);
  });

  test('zip без книги — понятная ошибка', async () => {
    await assert.rejects(Z.readXlsx(makeZip({ 'a.txt': 'x' })), /не книга Excel/i);
  });
});

describe('readWorkbook: формат по сигнатуре', () => {
  test('.xls → readXls', async () => {
    const book = await Z.readWorkbook(cfbMini(workbook()), 'прайс.xls');
    assert.deepEqual(book.sheets.map((s) => s.name), ['Лист1', 'Второй']);
    assert.deepEqual(book.sheets[1].rows, [['Lat']]);
  });

  test('.xlsx → readXlsx, даже если расширение врёт', async () => {
    const book = await Z.readWorkbook(xlsx(), 'СП ММК.xls');
    assert.equal(book.sheets[0].name, 'Акция');
  });

  test('мусор → отказ с именем файла', async () => {
    await assert.rejects(Z.readWorkbook(Uint8Array.from([0x25, 0x50, 0x44, 0x46, 1, 2]), 'скан.pdf'),
      { message: 'Не Excel: скан.pdf' });
  });

  test('zip, но не книга (например .docx) → тот же отказ с именем файла', async () => {
    await assert.rejects(Z.readWorkbook(makeZip({ 'word/document.xml': '<w/>' }), 'письмо.docx'),
      { message: 'Не Excel: письмо.docx' });
  });
});
