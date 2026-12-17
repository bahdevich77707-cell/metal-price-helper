/* PDF с текстом (выгрузка из 1С, Word, Excel): текст берётся из PDF как есть, без распознавания.
   pdf.js отдаёт куски текста с положением на листе (textContent.items); здесь из них собираются строки заявки:
   сверху вниз, слева направо, большой разрыв внутри строки — табуляция (колонки таблицы становятся ячейками, как у Excel).
   Без сети и без DOM. Работает в браузере (window.PdfCore) и в Node (module.exports). */
(function (root) {
  'use strict';

  var isNode = typeof module !== 'undefined' && module.exports;

  var TEXT_MIN = 20; // меньше непробельных символов — на странице своего текста нет (скан с подписью или номером)

  var X = function (it) { return it.transform[4]; };
  var Y = function (it) { return it.transform[5]; };
  var H = function (it) { return it.height || Math.abs(it.transform[3]) || 10; };
  var charW = function (it) { var n = it.str.length; return n ? it.width / n : H(it) / 2; };

  /** Куски текста страницы → строки заявки */
  function lines(items) {
    var parts = (items || []).filter(function (it) { return it && typeof it.str === 'string' && it.str.trim(); })
      .sort(function (a, b) { return Y(b) - Y(a) || X(a) - X(b); });
    var rows = [];
    parts.forEach(function (it) {
      var row = rows.length ? rows[rows.length - 1] : null;
      if (row && Math.abs(row.y - Y(it)) <= Math.max(H(it), row.h) / 2) row.items.push(it);
      else rows.push({ y: Y(it), h: H(it), items: [it] });
    });
    return rows.map(function (row) {
      var s = '', prev = null;
      row.items.sort(function (a, b) { return X(a) - X(b); }).forEach(function (it) {
        if (prev) {
          var gap = X(it) - (X(prev) + prev.width), cw = charW(prev);
          if (gap > cw * 2) s = s.replace(/\s+$/, '') + '\t';
          else if (gap > cw * 0.15 && !/\s$/.test(s) && !/^\s/.test(it.str)) s += ' ';
        }
        s += it.str;
        prev = it;
      });
      return s.replace(/[  ]+/g, ' ').replace(/ ?\t ?/g, '\t').trim();
    }).filter(Boolean);
  }

  /** Есть ли на странице свой текст (иначе это скан, его надо распознавать) */
  function hasText(items) {
    var n = 0;
    (items || []).forEach(function (it) { n += String(it && it.str || '').replace(/\s/g, '').length; });
    return n >= TEXT_MIN;
  }

  /** Скан с невидимым текстом сканера: на странице есть картинка, а весь текст нарисован невидимым (режим 3 или 7).
      Такой текст разрывает ячейки таблицы на строки — страницу лучше распознать по клеткам. modes — режимы отрисовки текста страницы */
  function hiddenTextScan(page) {
    var modes = (page && page.modes) || [];
    return !!(page && page.images > 0 && modes.length && modes.every(function (m) { return m === 3 || m === 7; }));
  }

  /**
   * Что делать со страницей: 'text' — взять текст как есть, 'scan' — распознать картинкой, 'skip' — пустая.
   * page — { items, images, modes } (pdf-reader: текст и paint()); hasPositions(строки) — есть ли позиции металла.
   * Как у Word: картинки распознаются, если в тексте страницы нет позиций (подпись к скриншотам письма);
   * невидимый текст сканера (режим 3/7, даже рядом с видимым штампом «Вх. №») — всегда скан; без картинок — всегда текст.
   */
  function pageMode(page, hasPositions) {
    var items = page.items || [], chars = 0;
    items.forEach(function (it) { chars += String(it && it.str || '').replace(/\s/g, '').length; });
    if (!(page.images > 0)) return chars ? 'text' : 'skip';
    if ((page.modes || []).some(function (m) { return m === 3 || m === 7; })) return 'scan';
    return chars && hasPositions(lines(items)) ? 'text' : 'scan';
  }

  var api = { lines: lines, hasText: hasText, hiddenTextScan: hiddenTextScan, pageMode: pageMode };
  if (isNode) module.exports = api;
  else root.PdfCore = api;
})(this);
