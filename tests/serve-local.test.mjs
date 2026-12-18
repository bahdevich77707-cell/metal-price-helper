import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const require = createRequire(import.meta.url);
const { start } = await import('../tools/serve-local.mjs');
const { makeXlsx } = await import('./helpers/make-xlsx.mjs');
const { makeZip } = await import('./helpers/make-zip.mjs');

// Локальный запуск ветки для просмотра вживую. Он слушает только 127.0.0.1 (в папке с образцами — цены поставщиков),
// отдаёт только файлы проекта и не даёт браузеру кешировать: после правки достаточно обновить страницу.
const get = (srv, path) => fetch(`http://127.0.0.1:${srv.port}${path}`, { redirect: 'manual' });

describe('serve-local: обычный запуск (вход через Google)', () => {
  let srv;
  before(async () => { srv = await start({ port: 0 }); });
  after(() => srv.close());

  test('слушает только 127.0.0.1', () => assert.equal(srv.host, '127.0.0.1'));

  test('helper.html отдаётся, без кеша, с правильным типом; корень ведёт на helper.html', async () => {
    const r = await get(srv, '/helper.html');
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-type'), /text\/html/);
    assert.match(r.headers.get('cache-control'), /no-store/);
    assert.match(await r.text(), /Вход в РБ по заявке клиента/);
    const root = await get(srv, '/');
    assert.equal(root.status, 302);
    assert.equal(root.headers.get('location'), '/helper.html');
  });

  test('скрипты ядер отдаются как JavaScript', async () => {
    const r = await get(srv, '/variants-core.js');
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-type'), /javascript/);
  });

  test('распознавание картинок: файлы Tesseract из vendor/tesseract отдаются, соседние папки — нет', async () => {
    const w = await get(srv, '/vendor/tesseract/worker.min.js');
    assert.equal(w.status, 200);
    assert.match(w.headers.get('content-type'), /javascript/);
    const lang = await get(srv, '/vendor/tesseract/rus.traineddata.gz');
    assert.equal(lang.status, 200);
    assert.ok((await lang.arrayBuffer()).byteLength > 1e6);
    for (const p of ['/vendor/../CLAUDE.md', '/vendor/tesseract/../../CLAUDE.md', '/vendor/x/y.js', '/vendor/tesseract/README.md',
      '/vendor/tesseract/sub/a.js', '/vendor/tesseract/.hidden.js']) {
      const r = await get(srv, p);
      assert.ok([403, 404].includes(r.status), p + ' → ' + r.status);
    }
  });

  test('чтение PDF: файлы pdf.js и его wasm отдаются с правильными типами, соседние пути — нет', async () => {
    const m = await get(srv, '/vendor/pdfjs/pdf.min.mjs');
    assert.equal(m.status, 200);
    assert.match(m.headers.get('content-type'), /javascript/);
    const w = await get(srv, '/vendor/pdfjs/wasm/jbig2.wasm');
    assert.equal(w.status, 200);
    assert.match(w.headers.get('content-type'), /application\/wasm/);
    for (const p of ['/vendor/pdfjs/../CLAUDE.md', '/vendor/pdfjs/x/y.mjs', '/vendor/pdfjs/README.md', '/vendor/pdfjs/wasm/../../../CLAUDE.md',
      '/vendor/pdfjs/wasm/sub/a.wasm', '/vendor/other/a.mjs']) {
      const r = await get(srv, p);
      assert.ok([403, 404].includes(r.status), p + ' → ' + r.status);
    }
  });

  test('в обычном режиме страница не изменяется: ни плашки, ни подмены источников', async () => {
    const html = await (await get(srv, '/helper.html')).text();
    assert.ok(!html.includes('ЛОКАЛЬНЫЙ ЗАПУСК'));
    assert.ok(!html.includes('__samples.js'));
  });

  test('чужое не отдаётся: .git, служебные папки, выход из папки проекта, файлы без списка расширений', async () => {
    for (const p of ['/.git/config', '/.superpowers/x', '/../package.json', '/%2e%2e/%2e%2e/Windows/win.ini',
      '/tools/serve-local.mjs', '/tests/helpers/make-xlsx.mjs', '/CLAUDE.md']) {
      const r = await get(srv, p);
      assert.ok([403, 404].includes(r.status), p + ' → ' + r.status);
    }
  });
});

describe('serve-local: режим образцов (без Google)', () => {
  let srv, dir;
  before(async () => {
    dir = mkdtempSync(join(tmpdir(), 'samples-'));
    mkdirSync(join(dir, 'спецпредложения'));
    mkdirSync(join(dir, 'заявки'));
    writeFileSync(join(dir, 'спецпредложения', 'СП Тест 10.12.2026.xlsx'), makeXlsx({ 'Лист1': [
      ['Период: 10.12.2026'], ['Номенклатура', 'Цена', 'Остаток, тн'], ['Лист г/к 6 мм Ст3 1500х6000', 80000, 20]] }));
    writeFileSync(join(dir, 'metserv.zip'), makeZip({ 'listovojprokat.xlsx': makeXlsx({ 'Лист1': [
      [null, null, null, null, null, 'Прайс-лист   от   10.12.2026   11:04'], ['Листовой прокат'], ['СТАЛЬ ЛИСТОВАЯ Г/К ОБЫЧ КАЧЕСТВА'],
      ['Марка', 'толщина', 'Ед.изм', 'Цена'], ['Ст3 н/обр', 2, 'т', 55990]] }) }));
    writeFileSync(join(dir, 'заявки', 'заявка.xlsx'), makeXlsx({ 'Лист1': [['Лист 6 мм', 1]] })); // заявки в источники не идут
    srv = await start({ port: 0, samples: dir });
  });
  after(() => { srv.close(); rmSync(dir, { recursive: true, force: true }); });

  test('страница получает плашку «ЛОКАЛЬНЫЙ ЗАПУСК» и подключение образцов — чтобы не спутать с рабочей', async () => {
    const html = await (await get(srv, '/helper.html')).text();
    assert.match(html, /ЛОКАЛЬНЫЙ ЗАПУСК/);
    assert.match(html, /<script src="\/__samples\.js"><\/script>/);
    assert.ok(html.indexOf('/__samples.js') < html.indexOf('helper-core.js'), 'подмена — до ядра помощника');
  });

  test('образцы разобраны тем же кодом, что и в странице: СП из файла, заявки не источник', async () => {
    const js = await (await get(srv, '/__samples.js')).text();
    const data = JSON.parse(js.slice(js.indexOf('=') + 1).replace(/;\s*(?:SourcesCore[\s\S]*)?$/, ''));
    assert.equal(data.offers.length, 1);
    assert.equal(data.offers[0].price, 80000);
    assert.equal(data.offers[0].source.fileName, 'СП Тест 10.12.2026.xlsx');
    assert.equal(data.list.length, 2, 'прайс МС и СП; файл из папки «заявки» в источники не попал');
  });

  test('динамика: плашка и архив прайсов МС из образцов', async () => {
    const html = await (await get(srv, '/dynamics.html')).text();
    assert.match(html, /ЛОКАЛЬНЫЙ ЗАПУСК/);
    assert.match(html, /<script src="\/__dynamics\.js"><\/script>/);
    assert.ok(html.indexOf('/__dynamics.js') < html.indexOf('dynamics-core.js'), 'архив — до ядра динамики');
    const js = await (await get(srv, '/__dynamics.js')).text();
    assert.match(js, /^window\.__ARCHIVE=/);
    const archive = JSON.parse(js.slice(js.indexOf('=') + 1).replace(/;\s*$/, ''));
    const recs = Object.values(archive);
    assert.equal(recs.length, 1, 'только прайс МС, без СП');
    assert.equal(recs[0].date, '2026-12-10');
    assert.deepEqual(Object.keys(recs[0].items[0]).sort(), ['cut', 'grade', 'metal', 'price', 'section', 'special', 'text', 'variant']);
  });

  test('образцы отдаются и отдельно от обычных файлов проекта: чужой путь не открывается', async () => {
    const r = await get(srv, '/__samples/../secret');
    assert.ok([403, 404].includes(r.status));
  });
});
