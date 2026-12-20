import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { makeZip } from './helpers/make-zip.mjs';
const D = createRequire(import.meta.url)('../docx-core.js');

// Word собирается в тесте из XML-частей: чужих файлов в репозитории нет.
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3];
const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ' +
  'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ' +
  'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:v="urn:schemas-microsoft-com:vml"';
const RELS = `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId5" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image1.png"/>
<Relationship Id="rId6" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image3.jpeg"/>
<Relationship Id="rId7" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image2.emf"/>
</Relationships>`;
const p = (...runs) => `<w:p><w:pPr><w:jc w:val="left"/></w:pPr>${runs.join('')}</w:p>`;
const r = (t) => `<w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">${t}</w:t></w:r>`;
const blip = (id) => `<w:r><w:drawing><wp:inline><a:graphic><a:graphicData><pic:pic><pic:blipFill><a:blip r:embed="${id}"/></pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
const tc = (...ps) => `<w:tc><w:tcPr/>${ps.join('')}</w:tc>`;

function docx(body, extra = {}) {
  return makeZip({
    '[Content_Types].xml': '<Types/>',
    'word/document.xml': `<?xml version="1.0" encoding="UTF-8"?><w:document ${NS}><w:body>${body}<w:sectPr/></w:body></w:document>`,
    'word/_rels/document.xml.rels': RELS,
    'word/media/image1.png': PNG,
    'word/media/image3.jpeg': [0xff, 0xd8, 0xff, 0xe0, 9],
    'word/media/image2.emf': [1, 2, 3],
    ...extra,
  });
}

describe('Word → части по порядку документа', () => {
  test('абзацы — строки; табуляция и перенос внутри абзаца; пустой абзац не даёт строки', async () => {
    const { parts } = await D.readDocx(docx(
      p(r('Труба ВГП 40х3,5х12000'), r('   - 5 тонн')) + '<w:p/>' + p(r('')) +
      p(r('Лист'), '<w:r><w:tab/></w:r>', r('3 т')) + p(r('A &amp; B &#1046;'), '<w:r><w:br/></w:r>', r('Уголок 50х5'))));
    assert.deepEqual(parts, [
      { text: 'Труба ВГП 40х3,5х12000   - 5 тонн' },
      { text: 'Лист\t3 т' },
      { text: 'A & B Ж' },
      { text: 'Уголок 50х5' },
    ]);
  });

  test('таблица — строка с ячейками через табуляцию; абзацы ячейки через пробел; пустой хвост срезан', async () => {
    const { parts } = await D.readDocx(docx(
      '<w:tbl><w:tblPr/><w:tblGrid/>' +
      `<w:tr>${tc(p(r('Лист 10')), p(r('ГОСТ 19903')))}${tc(p(r('3')))}${tc(p(r('т')))}${tc('<w:p/>')}</w:tr>` +
      `<w:tr>${tc(p(r('Уголок 50х5')))}${tc(p(r('1')))}${tc(p(r('т')))}</w:tr>` +
      '</w:tbl>' + p(r('Директор'))));
    assert.deepEqual(parts, [
      { text: 'Лист 10 ГОСТ 19903\t3\tт' },
      { text: 'Уголок 50х5\t1\tт' },
      { text: 'Директор' },
    ]);
  });

  test('картинки по порядку документа; VML тоже; EMF и ссылка в никуда пропущены', async () => {
    const { parts } = await D.readDocx(docx(
      p(r('Вот так заявки приходят')) + p(blip('rId5')) + p(r('Ещё заявка')) +
      p('<w:r><w:pict><v:shape><v:imagedata r:id="rId6" o:title=""/></v:shape></w:pict></w:r>') +
      p(blip('rId7')) + p(blip('rId99'))));
    assert.equal(parts.length, 4);
    assert.deepEqual(parts[0], { text: 'Вот так заявки приходят' });
    assert.equal(parts[1].image.name, 'image1.png');
    assert.deepEqual([...parts[1].image.bytes], PNG);
    assert.ok(parts[1].image.bytes instanceof Uint8Array);
    assert.deepEqual(parts[2], { text: 'Ещё заявка' });
    assert.equal(parts[3].image.name, 'image3.jpeg');
  });

  test('текст и картинка в одном абзаце — оба, в своём порядке', async () => {
    const { parts } = await D.readDocx(docx(p(r('До'), blip('rId5'), r('После'))));
    assert.deepEqual(parts.map((x) => x.text || x.image.name), ['До', 'image1.png', 'После']);
  });

  test('символ «×» из шрифта Symbol и неразрывный дефис не склеивают числа', async () => {
    const { parts } = await D.readDocx(docx(
      p(r('Уголок 40'), '<w:r><w:sym w:font="Symbol" w:char="F0B4"/></w:r>', r('4')) +
      p(r('Лист 3'), '<w:r><w:noBreakHyphen/></w:r>', r('5 мм')) +
      p(r('Труба 57'), '<w:r><w:sym w:font="Wingdings" w:char="F0FC"/></w:r>', r('3'))));
    assert.deepEqual(parts.map((x) => x.text), ['Уголок 40×4', 'Лист 3-5 мм', 'Труба 57 3']);
  });

  test('zip без word/document.xml — не Word', async () => {
    await assert.rejects(D.readDocx(makeZip({ 'xl/workbook.xml': '<workbook/>' })), /Не Word/);
  });

  test('fromFiles — по уже распакованному архиву', () => {
    const files = { 'word/document.xml': new TextEncoder().encode(`<w:document ${NS}><w:body>${p(r('Лист 6'))}</w:body></w:document>`) };
    assert.deepEqual(D.fromFiles(files).parts, [{ text: 'Лист 6' }]);
  });

  test('тип картинки — по первым байтам', () => {
    const u = (a) => new Uint8Array(a);
    assert.equal(D.imageType(u(PNG)), 'png');
    assert.equal(D.imageType(u([0xff, 0xd8, 0xff, 0xdb])), 'jpeg');
    // BMP — с размером DIB-заголовка (2026-12-20); одних «BM» мало
    assert.equal(D.imageType(u([0x42, 0x4d, 0, 0])), null);
    assert.equal(D.imageType(u([0x42, 0x4d, 54, 0, 0, 0, 0, 0, 0, 0, 54, 0, 0, 0, 40, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0])), 'bmp');
    assert.equal(D.imageType(u([0x47, 0x49, 0x46, 0x38, 0x39])), 'gif');
    assert.equal(D.imageType(u([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50])), 'webp');
    assert.equal(D.imageType(u([1, 2, 3])), null);
    assert.equal(D.imageType(u([])), null);
  });
});

// Мелочи после ревью (2026-12-17, сделаны 2026-12-20)
describe('Word: картинка в ячейке, BMP', () => {
  test('картинка в ячейке таблицы — после текста своей строки, а не перед ним', async () => {
    const { parts } = await D.readDocx(docx('<w:tbl><w:tblPr/><w:tblGrid/>' +
      `<w:tr>${tc(p(r('Лист 10')))}${tc(p(blip('rId5')))}${tc(p(r('3 т')))}</w:tr>` +
      `<w:tr>${tc(p(r('Уголок 50х5')))}${tc(p(r('1 т')))}</w:tr></w:tbl>`));
    assert.deepEqual(parts.map((x) => x.text || 'IMG'), ['Лист 10\t\t3 т', 'IMG', 'Уголок 50х5\t1 т']);
  });

  test('BMP — по заголовку, а не по двум буквам «BM»', () => {
    const bmp = new Uint8Array(54); bmp.set([0x42, 0x4d]); new DataView(bmp.buffer).setUint32(2, 54, true); new DataView(bmp.buffer).setUint32(14, 40, true);
    assert.equal(D.imageType(bmp), 'bmp');
    assert.equal(D.imageType(new Uint8Array([0x42, 0x4d, 1, 2, 3, 4])), null, 'текст «BM…» — не картинка');
    const bad = bmp.slice(); new DataView(bad.buffer).setUint32(14, 7, true);
    assert.equal(D.imageType(bad), null);
  });
});
