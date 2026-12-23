/* Распознавание картинки заявки (страница PDF-скана, картинка из Word, скриншот): таблица в рамке — по клеткам,
   иначе — лист целиком, как письма (решение Андрея 2026-12-17). Геометрия и решения — в scan-table-core.js,
   распознавание — ocr.js (Tesseract со своего сайта). Здесь только связка: canvas, вырезка клеток, порядок распознавания.
   Шапка таблицы живёт в state файла: на следующих страницах таблица продолжается без шапки. Только браузер (window.ScanReader). */
(function (root) {
  'use strict';

  var ScanTable = root.ScanTable;
  var SCALE = 2;     // клетка увеличивается вдвое…
  var PAD = 20;      // …и получает белые поля: Tesseract плохо читает текст вплотную к краю
  var HEAD_MAX = 6;  // шапку ищем в первых полосах таблицы
  var MAX_PIXELS = 9000000;
  var CELL = { tessedit_pageseg_mode: '6' };
  var LINE = { tessedit_pageseg_mode: '7' }; // второй заход для клетки, где чернила есть, а текста нет: одиночную «1» блок не видит
  var ROW_NO = '0123456789.';
  var LISTS = { qty: '0123456789,.мтшкгп²', unit: 'мтшкгпл.²' }; // колонки количества и единицы — без латиницы «m», «T», «wT»

  function canvasOf(w, h) {
    var c = root.document.createElement('canvas');
    c.width = w; c.height = h;
    return c;
  }

  function toBlob(canvas) {
    return new Promise(function (ok, fail) {
      canvas.toBlob(function (b) { if (b) ok(b); else fail(new Error('картинка не собралась')); }, 'image/png');
    });
  }

  /** Байты картинки (PNG, JPEG…) → ImageData; огромное фото уменьшается до MAX_PIXELS */
  function fromBytes(bytes) {
    return root.createImageBitmap(new Blob([bytes])).then(function (bmp) {
      var k = Math.min(1, Math.sqrt(MAX_PIXELS / (bmp.width * bmp.height)));
      var c = canvasOf(Math.round(bmp.width * k), Math.round(bmp.height * k)), ctx = c.getContext('2d', { willReadFrequently: true });
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(bmp, 0, 0, c.width, c.height);
      return ctx.getImageData(0, 0, c.width, c.height);
    });
  }

  function source(img) {
    var c = canvasOf(img.width, img.height);
    c.getContext('2d').putImageData(img instanceof ImageData ? img : new ImageData(img.data, img.width, img.height), 0, 0);
    return c;
  }

  function cellBlob(src, cell) {
    var c = canvasOf(cell.w * SCALE + PAD * 2, cell.h * SCALE + PAD * 2), ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    // сглаживание обычное: с качеством сглаживания «high» одиночная «1» в клетке номера читалась как «|»
    ctx.drawImage(src, cell.x, cell.y, cell.w, cell.h, PAD, PAD, cell.w * SCALE, cell.h * SCALE);
    return toBlob(c);
  }

  var clean = function (t) { return String(t || '').replace(/\s*\n\s*/g, ' ').replace(/^[|[\]\s]+|[|[\]\s]+$/g, '').trim(); };

  /**
   * Картинка (ImageData) → Promise<{ table, text, failed }>. state — общий для файла ({ header }); onProgress(готово, всего клеток).
   */
  function read(imageData, state, onProgress) {
    var img = imageData, a = ScanTable.skew(img);
    if (a) img = ScanTable.rotate(img, a);
    var bands = ScanTable.findTable(img);
    var src = source(img);
    if (!bands) {
      if (onProgress) onProgress(0, 0);
      // Только таблица (скан СП поставщика, offer-scan.js): страница без таблицы в рамке — подписи, печать, условия — не нужна
      if (state && state.tableOnly) return Promise.resolve({ table: false, text: '', failed: 0 });
      return toBlob(src).then(function (blob) { return root.Ocr.recognize([{ blob: blob }]); }).then(function (t) {
        return { table: false, text: t[0] || '', failed: t[0] === null ? 1 : 0 };
      });
    }
    var texts = bands.map(function (b) { return b.cells.map(function () { return null; }); });
    var readAs = bands.map(function (b) { return b.cells.map(function () { return null; }); }); // каким списком символов прочитана клетка
    var total = 0, done = 0, failed = 0;
    bands.forEach(function (b) { b.cells.forEach(function (c) { if (c.ink >= ScanTable.INK_MIN) total++; }); });

    function ocr(bi, ci, kind) {
      // уже прочитана тем же способом — не читаем; прочитана для поиска шапки как текст, а это колонка количества — заново цифрами
      if (texts[bi][ci] !== null && (kind === 'text' || readAs[bi][ci] === kind)) return Promise.resolve(texts[bi][ci]);
      var again0 = texts[bi][ci] !== null;
      var cell = bands[bi].cells[ci];
      if (cell.ink < ScanTable.INK_MIN) { texts[bi][ci] = ''; return Promise.resolve(''); }
      var list = LISTS[kind] ? { tessedit_char_whitelist: LISTS[kind] } : {};
      return cellBlob(src, cell).then(function (blob) {
        return root.Ocr.recognize([{ blob: blob, params: Object.assign({}, CELL, list) }]).then(function (t) {
          if (t[0] === null || clean(t[0])) return t;
          var again = Object.assign({}, LINE, ci === 0 && kind === 'text' ? { tessedit_char_whitelist: ROW_NO } : list);
          return root.Ocr.recognize([{ blob: blob, params: again }]);
        });
      }).then(function (t) {
        if (t[0] === null && !again0) failed++;
        texts[bi][ci] = clean(t[0]);
        readAs[bi][ci] = kind;
        if (!again0) done++;
        if (onProgress) onProgress(done, total);
        return texts[bi][ci];
      });
    }
    function seq(list, fn) { return list.reduce(function (p, x) { return p.then(function () { return fn(x); }); }, Promise.resolve()); }

    // 1. Шапка: полосы сверху целиком, пока не встретится строка данных (ScanTable.dataStart: номер строки или числа без слов
    //    шапки — у таблицы бывает и без колонки «№»); полосы над ней — шапка
    var first = -1, k = 0;
    function findFirst() {
      if (k >= bands.length || k >= HEAD_MAX) return Promise.resolve();
      return seq(range(bands[k].cells.length), function (ci) { return ocr(k, ci, 'text'); }).then(function () {
        var ds = ScanTable.dataStart(bands, texts.slice(0, k + 1));
        if (ds >= 0) { first = ds; return; }
        k++;
        return findFirst();
      });
    }
    var lines = [], hdr = null, start = 0;
    return findFirst().then(function () {
      var top = first > 0 ? first : 0;
      return seq(range(top), function (bi) { return seq(range(bands[bi].cells.length), function (ci) { return ocr(bi, ci, 'text'); }); }).then(function () {
        if (first > 0) hdr = ScanTable.header(bands, texts.slice(0, first + 1));
        if (hdr) {
          state.header = hdr;
          start = first;
          for (var bi = 0; bi < first; bi++) if (bands[bi].cells.length === 1 && texts[bi][0]) lines.push(texts[bi][0]); // заголовок над таблицей
          lines.push(ScanTable.headerText(hdr));
        } else {
          // продолжение таблицы со следующей страницы — шапка прошлой, если колонки на тех же местах (иначе это другая таблица)
          var probe = bands.filter(function (b) { return b.cells.length > 1; })[0];
          hdr = ScanTable.fits(state.header, probe) ? state.header : null;
        }
        // 2. Строки: каждая клетка — по своей колонке шапки (количество и единица — белыми списками)
        return seq(range(bands.length).slice(start), function (bi) {
          return seq(range(bands[bi].cells.length), function (ci) { return ocr(bi, ci, bands[bi].cells.length === 1 ? 'text' : ScanTable.kindAt(hdr, bands[bi].cells[ci])); }).then(function () {
            var line = ScanTable.rowText(hdr, bands[bi], texts[bi]);
            if (line) lines.push(line);
          });
        });
      });
    }).then(function () { return { table: true, text: lines.join('\n'), failed: failed }; });
  }

  function range(n) { var a = []; for (var i = 0; i < n; i++) a.push(i); return a; }

  root.ScanReader = { read: read, fromBytes: fromBytes };
})(this);
