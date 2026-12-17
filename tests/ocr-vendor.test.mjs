import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync, existsSync } from 'node:fs';

// Распознавание картинок идёт в браузере: Tesseract.js, его ядро и языки лежат на нашем сайте (vendor/tesseract),
// никаких CDN — с рабочего компьютера они недоступны, и заявка клиента не должна уходить на чужой сервер.
const dir = new URL('../vendor/tesseract/', import.meta.url);
const FILES = ['tesseract.min.js', 'worker.min.js', 'tesseract-core-lstm.wasm.js', 'tesseract-core-simd-lstm.wasm.js',
  'rus.traineddata.gz', 'eng.traineddata.gz', 'LICENSE', 'README.md'];
const ocr = readFileSync(new URL('../ocr.js', import.meta.url), 'utf8');

describe('Tesseract в репозитории', () => {
  test('все файлы на месте, лицензия Apache, версия названа, всего меньше 20 МБ', () => {
    let total = 0;
    for (const f of FILES) {
      assert.ok(existsSync(new URL(f, dir)), 'нет ' + f);
      total += statSync(new URL(f, dir)).size;
    }
    assert.match(readFileSync(new URL('LICENSE', dir), 'utf8'), /Apache License/);
    assert.match(readFileSync(new URL('README.md', dir), 'utf8'), /5\.1\.1/);
    assert.ok(total < 20e6, 'весит ' + total);
  });

  test('языки — сжатые данные LSTM (gzip)', () => {
    for (const f of ['rus.traineddata.gz', 'eng.traineddata.gz']) {
      const b = readFileSync(new URL(f, dir));
      assert.deepEqual([b[0], b[1]], [0x1f, 0x8b], f);
    }
  });
});

describe('ocr.js', () => {
  test('только свой сайт: ни одного внешнего адреса', () => {
    assert.ok(!/https?:\/\/|\/\/cdn|jsdelivr|unpkg/.test(ocr));
  });

  test('пути воркера, ядра и языков — от vendor/tesseract/; русский и английский; пробелы между словами сохраняются', () => {
    assert.match(ocr, /BASE = 'vendor\/tesseract\/'/);
    for (const k of ['workerPath', 'corePath', 'langPath']) assert.match(ocr, new RegExp(k + ':'), k);
    assert.match(ocr, /'rus\+eng'/);
    assert.match(ocr, /preserve_interword_spaces: '1'/);
  });

  test('картинка, которая не прочиталась, даёт null, а не обрывает остальные', () => {
    assert.match(ocr, /function \(\) \{ out\.push\(null\); return out; \}/);
  });

  test('у картинки свои настройки распознавания (клетка с белым списком), без них — сброс к обычным', () => {
    assert.match(ocr, /tessedit_pageseg_mode: '6', tessedit_char_whitelist: ''/, 'обычный режим — встроенный в Tesseract.js (SINGLE_BLOCK = 6): письма как есть');
    assert.match(ocr, /im\.params/);
    assert.match(ocr, /setParameters\(/);
    assert.match(ocr, /im\.blob \|\| new Blob\(\[im\.bytes\]\)/);
  });

  test('один воркер на вкладку: создаётся один раз, при отказе загрузки сбрасывается для повтора', () => {
    assert.equal((ocr.match(/createWorker\(/g) || []).length, 1);
    assert.match(ocr, /if \(!workerReady\)/);
    assert.match(ocr, /workerReady = null/);
  });
});
