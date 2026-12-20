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

  test('картинки Word, которые не распознавались из-за позиций в тексте, — названы в итоге с подсказкой', async () => {
    const r = await R.read(docx(p('Арматура 12 - 5 т, остальное на скрине') + img('rId1') + img('rId2')), 'письмо.docx');
    assert.equal(r.skipped, 2);
    const done = R.doneText('письмо.docx', 'Арматура 12 - 5 т', 0, { skipped: r.skipped });
    assert.match(done, /Картинки в файле \(2\) не распознавались/);
    assert.match(done, /Ctrl\+V/);
    assert.equal((await R.read(docx(p('Вот так')), 'a.docx')).skipped, 0);
  });

  test('картинка, которая не прочиталась, не губит остальные: в тексте пусто, в итоге — сколько не прочиталось', () => {
    const parts = [{ text: 'Заявка' }, { image: { name: 'a.png' } }, { image: { name: 'b.png' } }];
    assert.equal(R.assemble(parts, [null, 'Лист 6 мм - 2 т']), 'Заявка\nЛист 6 мм - 2 т');
    assert.match(R.doneText('скрины.docx', 'Заявка\nЛист', 2, { failed: 1 }), /Не прочиталась картинка: 1 из 2/);
  });

  test('пустой итог — своя причина: нет строк, нет текста на картинке, картинки не прочитались', () => {
    assert.match(R.emptyText('a.xlsx', 0, 0), /нет ни одной заполненной строки/);
    assert.match(R.emptyText('a.png', 1, 0), /не нашлось текста/);
    assert.match(R.emptyText('a.docx', 2, 2), /не прочитались.*Ctrl\+V/);
  });

  test('картинка узнаётся по первым байтам, а не по имени', async () => {
    const r = await R.read(new Uint8Array(PNG), 'скрин.txt');
    assert.equal(r.kind, 'image');
    assert.equal(R.images(r.parts)[0].name, 'скрин.txt');
    assert.equal(R.assemble(r.parts, ['Лист 6 мм - 2 т']), 'Лист 6 мм - 2 т');
  });

  test('PDF больше не отказ: kind pdf и те же байты — откроет pdf.js (решение Андрея 2026-12-17)', async () => {
    const b = new TextEncoder().encode('%PDF-1.4 ...');
    const r = await R.read(b, 'Заявка.pdf');
    assert.equal(r.kind, 'pdf');
    assert.deepEqual([...r.bytes], [...b]);
    assert.deepEqual(r.parts, []);
  });

  test('ход по страницам PDF: таблица по клеткам и страница целиком', () => {
    assert.equal(R.pageProgress(0, 2, 40, 74), 'Страница 1 из 2: распознаём таблицу, клетка 40 из 74…');
    assert.equal(R.pageProgress(0, 1, 5, 10), 'Распознаём таблицу, клетка 5 из 10…');
    assert.equal(R.pageProgress(1, 2, 0, 0), 'Страница 2 из 2: распознаём текст…');
    assert.equal(R.pageProgress(0, 1, 0, 0), 'Распознаём текст…');
    assert.equal(R.pageProgress(2, 6, 0, 0, 'Картинка'), 'Картинка 3 из 6: распознаём текст…');
  });

  test('старый .doc и непонятный файл — понятный отказ с подсказкой', async () => {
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
    assert.match(R.doneText('заявка.xlsx', 'a\nb\nc', 0), /^Загружено из «заявка\.xlsx»: 3 строки/);
    // Склонения и скриншот из буфера (мелочи 2026-12-20): «1 строка», «5 строк», без «из «скриншота из буфера»»
    assert.match(R.doneText('заявка.xlsx', 'a', 0), /: 1 строка\./);
    assert.match(R.doneText('заявка.xlsx', 'a\nb\nc\nd\ne', 0), /: 5 строк\./);
    assert.match(R.doneText(null, 'a\nb', 1), /^Распознано со скриншота: 2 строки/);
    assert.doesNotMatch(R.doneText(null, 'a', 1), /«/);
    assert.doesNotMatch(R.doneText('заявка.xlsx', 'a', 0), /картин/);
  });
});

import { readFileSync as rf } from 'node:fs';
describe('Ctrl+V и первая загрузка распознавания (мелочи 2026-12-20)', () => {
  const html = rf(new URL('../helper.html', import.meta.url), 'utf8');
  const ocr = rf(new URL('../ocr.js', import.meta.url), 'utf8');
  test('вставка скриншота — по текущему курсору и через insertText (Ctrl+Z работает)', () => {
    const paste = html.slice(html.indexOf("$('text').addEventListener('paste'"), html.indexOf("var dropZone = $('order-card')"));
    assert.match(paste, /document\.execCommand\('insertText', false, ins\)/);
    assert.ok(paste.indexOf('ta.selectionStart') > paste.indexOf('recognizeBytes('), 'курсор берётся в момент вставки, а не до распознавания');
    assert.match(paste, /RF\.doneText\(null, text, 1\)/);
  });
  test('первая картинка — подпись «Загружаем распознавание (один раз…)»', () => {
    assert.match(ocr, /isReady: function \(\) \{ return ready; \}/);
    assert.match(html, /Загружаем распознавание \(один раз, около 5 МБ\)/);
  });
});
