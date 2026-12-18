/* Таблица в рамке со скана — по клеткам. Tesseract, читая страницу целиком, смешивает колонки
   («Полоса 40х4 · т · 0,559» → «Полоса 4054 0559»); если вырезать каждую клетку без рамки и распознать отдельно,
   количества читаются (проба 2026-12-17: «Коровник» — тонны 13 из 13). Здесь — только геометрия и решения, без сети
   и без DOM: картинка { width, height, data } (RGBA, как ImageData) → наклон, полосы строк и клетки, шапка, строки заявки.
   Распознаёт клетки страница (scan-reader.js). Работает в браузере (window.ScanTable) и в Node (module.exports). */
(function (root) {
  'use strict';

  var isNode = typeof module !== 'undefined' && module.exports;

  var DARK = 160;           // яркость тёмной точки букв (чернила клетки)
  var LINE_DARK = 200;      // линии рамки светлее: на скриншоте письма они тонкие и серые (НЗТМ, 2026-12-18: 185–190)
  var LINE_GAP = 3;         // разрыв, который линия рамки может иметь на скане; у строки текста разрывы между буквами больше
  var LINE_MIN = 0.15;      // линия рамки — длиннее 15 % ширины листа (рваная линия под частью колонок — «Заявка (4)», 439 точек из 2357)
  var LINE_THICK = 10;      // и не толще 10 точек (строка текста толще)
  var BAND_MIN = 12, BAND_MAX = 250; // полоса строки таблицы; выше — это текст между таблицами
  var SEP_FILL = 0.9;       // вертикальная линия проходит через 90 % высоты полосы
  var INSET = 4;            // клетка — внутри рамки, без линий
  var INK_MIN = 30;         // меньше — клетка пустая

  function darkMap(img, level) {
    var w = img.width, h = img.height, d = new Uint8Array(w * h), px = img.data, lim = level || DARK;
    for (var i = 0, n = w * h; i < n; i++) d[i] = (px[i * 4] * 0.3 + px[i * 4 + 1] * 0.59 + px[i * 4 + 2] * 0.11) < lim ? 1 : 0;
    return { d: d, w: w, h: h };
  }

  /** Наклон в градусах (±2, шаг 0,05): угол, при котором горизонтальная проекция тёмных точек самая острая */
  function skew(img) {
    var m = darkMap(img), pts = [];
    for (var y = 0; y < m.h; y += 2) for (var x = 0; x < m.w; x += 2) if (m.d[y * m.w + x]) pts.push(x, y);
    var best = 0, bestScore = -1;
    for (var k = -40; k <= 40; k++) {
      var a = k * 0.05, t = Math.tan(a * Math.PI / 180), hist = new Float64Array(m.h + 2 * m.w + 2);
      for (var i = 0; i < pts.length; i += 2) {
        var yy = Math.round(pts[i + 1] - pts[i] * t) + m.w;
        if (yy >= 0 && yy < hist.length) hist[yy]++;
      }
      var s = 0;
      for (var j = 0; j < hist.length; j++) s += hist[j] * hist[j];
      if (s > bestScore + 1e-9) { bestScore = s; best = a; }
    }
    return Math.round(best * 100) / 100;
  }

  /** Поворот вокруг центра: линии с наклоном deg становятся горизонтальными; углы — белые */
  function rotate(img, deg) {
    var w = img.width, h = img.height, src = img.data, out = new Uint8ClampedArray(w * h * 4).fill(255);
    var a = deg * Math.PI / 180, cos = Math.cos(a), sin = Math.sin(a), cx = w / 2, cy = h / 2;
    for (var y = 0; y < h; y++) {
      for (var x = 0; x < w; x++) {
        var dx = x - cx, dy = y - cy;
        var sx = Math.round(cx + dx * cos - dy * sin), sy = Math.round(cy + dx * sin + dy * cos);
        if (sx < 0 || sy < 0 || sx >= w || sy >= h) continue;
        var o = (y * w + x) * 4, i = (sy * w + sx) * 4;
        out[o] = src[i]; out[o + 1] = src[i + 1]; out[o + 2] = src[i + 2];
      }
    }
    return { width: w, height: h, data: out };
  }

  function longestRun(get, n, gap) { // → { len, from, to }
    var best = { len: 0, from: -1, to: -1 }, start = -1, last = -1e9;
    for (var i = 0; i < n; i++) {
      if (!get(i)) continue;
      if (i - last > gap + 1) start = i;
      last = i;
      if (i - start + 1 > best.len) best = { len: i - start + 1, from: start, to: i };
    }
    return best;
  }

  function groups(flags, maxThick) { // подряд отмеченные строки/столбцы → одна линия { from, to }
    var out = [], s = -1;
    for (var i = 0; i <= flags.length; i++) {
      if (flags[i] && s < 0) s = i;
      if (!flags[i] && s >= 0) { if (i - s <= maxThick) out.push({ from: s, to: i - 1 }); s = -1; }
    }
    return out;
  }

  /** Таблица в рамке → полосы строк [{ y, h, cells: [{ x, y, w, h, ink }] }] сверху вниз или null */
  function findTable(img) {
    var m = darkMap(img, LINE_DARK), w = m.w, d = m.d, ink = darkMap(img).d, flags = [], runs = [], y, x;
    for (y = 0; y < m.h; y++) {
      var row = y * w;
      runs[y] = longestRun(function (i) { return d[row + i]; }, w, LINE_GAP);
      flags[y] = runs[y].len > w * LINE_MIN;
    }
    var lines = groups(flags, LINE_THICK), bands = [];
    lines.forEach(function (ln) { // где линия начинается и кончается — там край таблицы, даже если скриншот обрезал рамку
      ln.x1 = w; ln.x2 = -1;
      for (var yy = ln.from; yy <= ln.to; yy++) { ln.x1 = Math.min(ln.x1, runs[yy].from); ln.x2 = Math.max(ln.x2, runs[yy].to); }
    });
    // Скриншот обрезал таблицу сверху или снизу (НЗТМ, 6.png: у последней строки нет нижней линии) — край картинки считается
    // линией. Строкой таблицы такая полоса станет, только если её пересекают вертикальные линии (иначе это текст письма)
    if (lines.length) {
      var first = lines[0], last = lines[lines.length - 1];
      lines.unshift({ from: -1, to: -1, x1: first.x1, x2: first.x2 });
      lines.push({ from: m.h, to: m.h, x1: last.x1, x2: last.x2 });
    }
    for (var r = 0; r + 1 < lines.length; r++) {
      var y1 = lines[r].to + 1, y2 = lines[r + 1].from - 1, bh = y2 - y1 + 1;
      if (bh < BAND_MIN || bh > BAND_MAX) continue;
      var cols = [];
      for (x = 0; x < w; x++) {
        var n = 0, x2 = Math.min(w - 1, x + 1);
        for (y = y1; y <= y2; y++) n += d[y * w + x] | d[y * w + x2];
        cols[x] = n > bh * SEP_FILL;
      }
      var seps = groups(cols, LINE_THICK);
      var ex1 = Math.min(lines[r].x1, lines[r + 1].x1), ex2 = Math.max(lines[r].x2, lines[r + 1].x2);
      if (seps.length && seps[0].from - ex1 > LINE_THICK * 2) seps.unshift({ from: ex1, to: ex1 });                         // рамки слева нет
      if (seps.length && ex2 - seps[seps.length - 1].to > LINE_THICK * 2) seps.push({ from: ex2, to: ex2 });            // рамки справа нет
      if (seps.length < 2) continue;
      var cells = [];
      for (var c = 0; c + 1 < seps.length; c++) {
        var cx1 = seps[c].to + 1 + INSET, cx2 = seps[c + 1].from - 1 - INSET, cy1 = y1 + INSET, cy2 = y2 - INSET;
        if (cx2 - cx1 < 6 || cy2 - cy1 < 4) continue;
        var dots = 0;
        for (y = cy1; y <= cy2; y++) for (x = cx1; x <= cx2; x++) dots += ink[y * w + x];
        cells.push({ x: cx1, y: cy1, w: cx2 - cx1 + 1, h: cy2 - cy1 + 1, ink: dots });
      }
      if (cells.length) bands.push({ y: y1, h: bh, cells: cells });
    }
    return bands.length >= 2 ? bands : null;
  }

  var overlap = function (a1, a2, b1, b2) { return Math.max(0, Math.min(a2, b2) - Math.max(a1, b1)); };

  function kindOfTitle(t) {
    if (/изм/i.test(t)) return 'unit';                                   // «Ед. изм.», «Количество / Ед. изм.»
    if (/кол|всего|(^|[^а-яёa-z])(тн|th)([^а-яёa-z]|$)/i.test(t)) return 'qty';   // «Кол-во, ед.» — количество; «вес, TH» — «тн» латиницей со скриншота
    if (/(^|[^а-яё])ед([^а-яё]|$)/i.test(t)) return 'unit';
    return 'text';
  }

  // Слова шапки таблицы заявки: без них полосы над первой строкой — заголовок раздела или обрывок строки со страницы раньше
  var HEADER_WORDS = /наимен|номенкл|№|кол-?во|количеств|изм|всего/i;

  var isRowNo = function (t) { return /^\d{1,3}\.?$/.test(String(t || '').trim()); };

  /**
   * Первая строка данных среди полос с текстом (texts[i][j] — текст клетки j полосы i) или -1: в первой клетке номер строки
   * или в строке есть число, а слов шапки нет (у таблицы бывает и без колонки «№» — письмо НЗТМ: «Двутавр 24М | … | 0,460»).
   * Заголовок на всю ширину (одна клетка) — не строка данных.
   */
  function dataStart(bands, texts) {
    for (var i = 0; i < texts.length; i++) {
      var t = (texts[i] || []).map(function (s) { return String(s || ''); });
      if (!bands[i] || bands[i].cells.length < 2) continue;
      if (isRowNo(t[0])) return i;
      if (t.some(function (s) { return /\d/.test(s); }) && !t.some(function (s) { return HEADER_WORDS.test(s); })) return i;
    }
    return -1;
  }

  /** Шапка: полосы сверху до первой строки данных (dataStart). Нет шапки сверху — null */
  function header(bands, texts) {
    var k = dataStart(bands, texts);
    if (k < 0) k = texts.length;
    if (k === 0) return null;
    var base = 0;
    for (var i = 1; i < k; i++) if (bands[i].cells.length >= bands[base].cells.length) base = i;
    var cols = bands[base].cells.map(function (c) { return { x1: c.x, x2: c.x + c.w, title: '', kind: 'text' }; });
    for (i = 0; i < k; i++) {
      if (bands[i].cells.length === 1) continue; // заголовок на всю ширину («Заявка 03.11.2026 …») — не название колонки
      bands[i].cells.forEach(function (c, j) {
        var t = String((texts[i] || [])[j] || '').trim();
        if (!t) return;
        cols.forEach(function (col) {
          if (overlap(c.x, c.x + c.w, col.x1, col.x2) >= (col.x2 - col.x1) * 0.5) col.title = col.title ? col.title + ' ' + t : t;
        });
      });
    }
    if (!cols.some(function (col) { return HEADER_WORDS.test(col.title); })) return null;
    cols.forEach(function (col) { col.kind = kindOfTitle(col.title); });
    return { cols: cols, rows: k };
  }

  function colOf(hdr, cell) {
    var best = -1, ov = 0;
    hdr.cols.forEach(function (col, i) {
      var o = overlap(cell.x, cell.x + cell.w, col.x1, col.x2);
      if (o > ov) { ov = o; best = i; }
    });
    return best;
  }

  /** Какая колонка у клетки: 'qty' (количество — читать цифрами), 'unit' (единица) или 'text' */
  function kindAt(hdr, cell) {
    if (!hdr) return 'text';
    var i = colOf(hdr, cell);
    return i < 0 ? 'text' : hdr.cols[i].kind;
  }

  function joinCells(cells) {
    while (cells.length && !cells[cells.length - 1]) cells.pop();
    return cells.join('\t');
  }

  /** Строка заявки из полосы: ячейки по колонкам шапки через табуляцию; клетка на всю строку — просто текст */
  function rowText(hdr, band, cellTexts) {
    var texts = cellTexts.map(function (t) { return String(t || '').replace(/\s+/g, ' ').trim(); });
    if (band.cells.length === 1) return texts[0] || '';
    if (!hdr) return joinCells(texts);
    var out = hdr.cols.map(function () { return ''; });
    band.cells.forEach(function (c, j) {
      var i = colOf(hdr, c);
      if (i < 0 || !texts[j]) return;
      out[i] = out[i] ? out[i] + ' ' + texts[j] : texts[j];
    });
    return joinCells(out);
  }

  /** Подходит ли шапка (с прошлой страницы или картинки) к полосе: каждая клетка начинается там же, где колонка шапки */
  function fits(hdr, band) {
    if (!hdr || !band || band.cells.length > hdr.cols.length) return false;
    var tol = Math.max(10, hdr.cols[hdr.cols.length - 1].x2 * 0.02);
    return band.cells.every(function (c) { return hdr.cols.some(function (col) { return Math.abs(col.x1 - c.x) <= tol; }); });
  }

  function headerText(hdr) { return joinCells(hdr.cols.map(function (c) { return c.title; })); }

  var api = { skew: skew, rotate: rotate, findTable: findTable, header: header, kindAt: kindAt, rowText: rowText, headerText: headerText, fits: fits, dataStart: dataStart, INK_MIN: INK_MIN, isRowNo: isRowNo };
  if (isNode) module.exports = api;
  else root.ScanTable = api;
})(this);
