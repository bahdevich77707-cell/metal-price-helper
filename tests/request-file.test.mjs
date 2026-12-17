import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { makeZip } from './helpers/make-zip.mjs';
import { makeXlsx } from './helpers/make-xlsx.mjs';
const R = createRequire(import.meta.url)('../request-file-core.js');

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 7];
const NS = 'xmlns:w="w" xmlns:r="r" xmlns:a="a"';
const RELS = `<Relationships><Relationship Id="rId1" Target="media/image1.png"/><Relationship Id="rId2" Target="media/image2.png"/></Relationships>`;
const p = (t) => `<w:p><w:r><w:t>${t}</w:t></w:r></w:p>`;
const img = (id) => `<w:p><w:r><w:drawing><a:blip r:embed="${id}"/></w:drawing></w:r></w:p>`;
const docx = (body) => makeZip({
  'word/document.xml': `<w:document ${NS}><w:body>${body}</w:body></w:document>`,
  'word/_rels/document.xml.rels': RELS,
  'word/media/image1.png': PNG,
  'word/media/image2.png': PNG,
});

describe('заявка файлом: что за файл и что из него распознавать', () => {
  test('Excel — как раньше: строки таблицы через табуляцию, картинок нет', async () => {
    const r = await R.read(makeXlsx({ 'Лист1': [['Лист 6 мм', 1]] }), 'заявка.xlsx');
    assert.equal(r.kind, 'excel');
    assert.equal(R.images(r.parts).length, 0);
    assert.equal(R.assemble(r.parts, []), 'Лист 6 мм\t1');
  });

  test('Word с позициями в тексте — картинки (логотип в шапке) не распознаются', async () => {
    const r = await R.read(docx(img('rId1') + p('ООО «Ромашка» просит выставить счёт') + p('Труба ВГП 40х3,5х12000 - 5 тонн')), 'ТРУБА.docx');
    assert.equal(r.kind, 'word');
    assert.equal(R.images(r.parts).length, 0);
    assert.equal(R.assemble(r.parts, []), 'ООО «Ромашка» просит выставить счёт\nТруба ВГП 40х3,5х12000 - 5 тонн');
  });

  test('Word без позиций (скриншоты писем) — картинки идут на распознавание и встают на свои места', async () => {
    const r = await R.read(docx(p('Вот так заявки приходят в почту') + img('rId1') + p('Ещё заявка с почты') + img('rId2')), 'скрины.docx');
    assert.equal(r.kind, 'word');
    const ims = R.images(r.parts);
    assert.deepEqual(ims.map((x) => x.name), ['image1.png', 'image2.png']);
    assert.equal(R.assemble(r.parts, ['Добрый день!\n\n  Лист 10 мм - 3 т  ', 'Уголок 50х5 - 1 т']),
      'Вот так заявки приходят в почту\nДобрый день!\nЛист 10 мм - 3 т\nЕщё заявка с почты\nУголок 50х5 - 1 т');
  });

  test('картинка узнаётся по первым байтам, а не по имени', async () => {
    const r = await R.read(new Uint8Array(PNG), 'скрин.txt');
    assert.equal(r.kind, 'image');
    assert.equal(R.images(r.parts)[0].name, 'скрин.txt');
    assert.equal(R.assemble(r.parts, ['Лист 6 мм - 2 т']), 'Лист 6 мм - 2 т');
  });

  test('PDF, старый .doc и непонятный файл — понятный отказ с подсказкой', async () => {
    await assert.rejects(R.read(new TextEncoder().encode('%PDF-1.4 ...'), 'Заявка.pdf'), /PDF пока не читаем.*Ctrl\+V/);
    const ole = new Uint8Array(1024); ole.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
    await assert.rejects(R.read(ole, 'заявка.doc'), /\.doc.*\.docx/);
    await assert.rejects(R.read(new Uint8Array([1, 2, 3]), 'что-то.bin'), /Читаем Excel.*Word \(\.docx\)/);
    await assert.rejects(R.read(makeZip({ 'a.txt': 'x' }), 'архив.zip'), /Читаем Excel.*Word \(\.docx\)/);
  });

  test('пустой результат — пустая строка (страница скажет «нет текста»)', () => {
    assert.equal(R.assemble([{ text: '  ' }], []), '');
    assert.equal(R.assemble([{ image: { name: 'a.png', bytes: new Uint8Array(PNG) } }], ['\n \n']), '');
    assert.equal(R.assemble([{ image: { name: 'a.png', bytes: new Uint8Array(PNG) } }], [undefined]), '');
  });

  test('есть ли в тексте позиции металла', () => {
    assert.equal(R.hasPositions(['Вот так заявки приходят в почту', 'Директор\tА.В.Скорина']), false);
    assert.equal(R.hasPositions(['Добрый день', 'Лист 10 мм - 3 т']), true);
    assert.equal(R.hasPositions([]), false);
  });

  test('подписи хода и итога', () => {
    assert.equal(R.progressText(0, 6), 'Распознаём картинку 1 из 6…');
    assert.equal(R.progressText(0, 1), 'Распознаём картинку…');
    const one = R.doneText('скрин.png', 'Лист\nУголок', 1);
    assert.match(one, /с картинки/);
    assert.match(one, /2 строк/);
    assert.match(one, /проверьте количества и размеры/);
    assert.match(R.doneText('скрины.docx', 'a', 6), /с картинок \(6\)/);
    assert.match(R.doneText('заявка.xlsx', 'a\nb\nc', 0), /^Загружено из «заявка\.xlsx»: 3 строк/);
    assert.doesNotMatch(R.doneText('заявка.xlsx', 'a', 0), /картин/);
  });
});
