/* Спецпредложение или счёт поставщика, присланное PDF-СКАНОМ (картинка страницы, текста в файле нет): Металлоторг, «Лобня.pdf»
   (Андрей, 2026-12-23). Каждая страница рисуется pdf.js, таблицу в рамке читает ScanReader (по клеткам, Tesseract со своего сайта),
   склеенный текст «строки — перевод строки, ячейки — табуляция» отдаётся SourcesCore.parseFile → OfferCore.bookFromScanText.
   Берётся ТОЛЬКО табличная часть: страница без таблицы в рамке (подписи, печать, условия) не распознаётся вовсе — это и быстрее,
   и в разбор не попадает мусор. Только браузер (window.OfferScan); решений о цене и позициях здесь нет. */
(function (root) {
  'use strict';

  var MAX_PAGES = 10; // счёт — одна-две страницы; длинный скан не должен держать обновление папки минутами

  /** Байты PDF → Promise<текст таблицы всех страниц>; ошибка распознавания — отказ (parseFile покажет её у файла) */
  function read(bytes) {
    if (!root.PdfReader || !root.ScanReader) return Promise.reject(new Error('распознавание сканов не подключено на этой странице'));
    return root.PdfReader.open(bytes).then(function (doc) {
      var state = { tableOnly: true }, texts = [], pages = [];
      for (var i = 0; i < Math.min(doc.count, MAX_PAGES); i++) pages.push(i);
      return pages.reduce(function (p, i) {
        return p.then(function () {
          return doc.page(i).then(function (page) { return page.image(); })
            .then(function (img) { return root.ScanReader.read(img, state); })
            .then(function (r) { if (r.text) texts.push(r.text); });
        });
      }, Promise.resolve()).then(function () { doc.close(); return texts.join('\n'); }, function (e) { doc.close(); throw e; });
    });
  }

  root.OfferScan = { read: read, MAX_PAGES: MAX_PAGES };
})(this);
