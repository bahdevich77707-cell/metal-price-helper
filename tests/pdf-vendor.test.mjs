import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync, existsSync } from 'node:fs';

// PDF открывает pdf.js (Mozilla) со своего сайта: CDN с рабочего компьютера недоступен, и заявка не уходит на чужой сервер.
// Грузится при первом PDF (pdf-reader.js), сборка legacy — для браузеров постарше.
const dir = new URL('../vendor/pdfjs/', import.meta.url);
const FILES = ['pdf.min.mjs', 'pdf.worker.min.mjs', 'LICENSE', 'README.md', 'wasm/jbig2.wasm', 'wasm/openjpeg.wasm',
  'wasm/LICENSE_JBIG2', 'wasm/LICENSE_PDFJS_JBIG2', 'wasm/LICENSE_OPENJPEG', 'wasm/LICENSE_PDFJS_OPENJPEG'];
const reader = readFileSync(new URL('../pdf-reader.js', import.meta.url), 'utf8');

describe('pdf.js в репозитории', () => {
  test('все файлы на месте, лицензия Apache, версия и сборка названы, всего меньше 3 МБ', () => {
    let total = 0;
    for (const f of FILES) {
      assert.ok(existsSync(new URL(f, dir)), 'нет ' + f);
      total += statSync(new URL(f, dir)).size;
    }
    assert.match(readFileSync(new URL('LICENSE', dir), 'utf8'), /Apache License/);
    const readme = readFileSync(new URL('README.md', dir), 'utf8');
    assert.match(readme, /5\.7\.284/);
    assert.match(readme, /legacy/);
    assert.ok(total < 3e6, 'весит ' + total);
  });

  test('лишнего нет: ни карт исходников, ни песочницы скриптов PDF', () => {
    for (const f of ['pdf.min.mjs.map', 'pdf.sandbox.min.mjs', 'wasm/quickjs-eval.wasm']) assert.ok(!existsSync(new URL(f, dir)), f);
  });
});

describe('pdf-reader.js', () => {
  test('только свой сайт: ни одного внешнего адреса', () => {
    assert.ok(!/https?:\/\/|\/\/cdn|jsdelivr|unpkg/.test(reader));
  });

  test('pdf.js грузится по требованию; wasm со своего сайта; скрипты PDF не исполняются', () => {
    assert.match(reader, /BASE = 'vendor\/pdfjs\/'/);
    assert.match(reader, /import\(/);
    assert.match(reader, /wasmUrl:/);
    assert.match(reader, /isEvalSupported: false/);
    assert.match(reader, /workerSrc/);
    assert.match(reader, /new pdfjs.PDFWorker\(\)/, 'один воркер на вкладку');
    assert.match(reader, /worker: worker/);
  });

  test('страница рисуется около 200 dpi, но не больше MAX_PIXELS точек', () => {
    assert.match(reader, /MAX_PIXELS = 9000000/);
    assert.match(reader, /200 \/ 72/);
  });

  test('страница говорит, что на ней нарисовано: картинки и режимы текста (невидимый текст сканера)', () => {
    assert.match(reader, /getOperatorList\(\)/);
    assert.match(reader, /OPS\.setTextRenderingMode/);
    assert.match(reader, /OPS\.paintImageXObject/);
  });

  test('понятные отказы: старый браузер и битый или запароленный PDF', () => {
    assert.match(reader, /PDF не открылся в этом браузере/);
    assert.match(reader, /PDF не открылся: /);
  });
});
