/* Заявка файлом: что за файл (по первым байтам, а не по имени) и какой текст из него получится.
   Excel → строки таблицы; Word → абзацы и строки таблиц, а картинки внутри Word (скриншоты писем) — на
   распознавание, если в тексте Word нет ни одной позиции (иначе это логотип в шапке); картинка → на
   распознавание; PDF → kind 'pdf' (его открывает страница через pdf.js). Распознаёт страница (scan-reader.js), здесь —
   только решения и тексты сообщений, без сети.
   Работает в браузере (window.RequestFile; нужны zip-core, docx-core, helper-core) и в Node (module.exports). */
(function (root) {
  'use strict';

  var isNode = typeof module !== 'undefined' && module.exports;
  var Zip = isNode ? require('./zip-core.js') : root.ZipCore;
  var Docx = isNode ? require('./docx-core.js') : root.DocxCore;
  var Helper = isNode ? require('./helper-core.js') : root.HelperCore;

  var DOC = 'Старый формат Word (.doc) — откройте его в Word и сохраните как .docx.';
  var OTHER = 'Читаем Excel (.xlsx, .xls), Word (.docx), PDF и картинки (.png, .jpg).';

  function fail(msg) { throw new Error(msg); }
  var linesOf = function (text) { return text ? text.split('\n').map(function (t) { return { text: t }; }) : []; };
  var textLines = function (parts) { return parts.filter(function (p) { return p.text !== undefined; }).map(function (p) { return p.text; }); };

  /** Есть ли среди строк хоть одна позиция металла — тем же разбором, что у заявки */
  function hasPositions(lines) {
    if (!lines.length) return false;
    return Helper.evaluate({ text: lines.join('\n') }).rows.some(function (r) { return r.metal; });
  }

  /** Байты файла → Promise<{ kind: 'excel'|'word'|'image', parts }>; не читается — Error с текстом для менеджера */
  function read(bytes, name) {
    return Promise.resolve().then(function () {
      var u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
      if (Docx.imageType(u8)) return { kind: 'image', parts: [{ image: { name: name, bytes: u8 } }] };
      if (u8[0] === 0x25 && u8[1] === 0x50 && u8[2] === 0x44 && u8[3] === 0x46) return { kind: 'pdf', bytes: u8, parts: [] }; // %PDF — откроет pdf.js
      if (u8[0] === 0xd0 && u8[1] === 0xcf && u8[2] === 0x11 && u8[3] === 0xe0) {        // OLE: .xls или старый .doc
        return Zip.readWorkbook(u8, name).then(excel, function (e) { fail(/\.doc$/i.test(name) ? DOC : e.message); });
      }
      if (u8[0] === 0x50 && u8[1] === 0x4b) {
        return Zip.readZip(u8).then(function (files) {
          if (files['word/document.xml']) return word(Docx.fromFiles(files).parts);
          if (files['xl/workbook.xml']) return Zip.readWorkbook(u8, name).then(excel);
          fail(OTHER);
        });
      }
      fail(OTHER);
    });
  }

  function excel(book) { return { kind: 'excel', parts: linesOf(Helper.bookToText(book)) }; }

  function word(parts) {
    var skipped = 0;
    if (hasPositions(textLines(parts))) {
      skipped = images(parts).length;
      parts = parts.filter(function (p) { return p.text !== undefined; });
    }
    return { kind: 'word', parts: parts, skipped: skipped };
  }

  /** Картинки для распознавания по порядку: [{ name, bytes }] */
  function images(parts) {
    return parts.filter(function (p) { return p.image; }).map(function (p) { return p.image; });
  }

  /** Текст заявки: строки частей, вместо каждой картинки — её распознанный текст; пустые строки убраны */
  function assemble(parts, recognized) {
    var out = [], k = 0;
    parts.forEach(function (p) {
      var t = p.image ? (recognized[k++] || '') : p.text;
      t.split('\n').forEach(function (s) { s = s.trim(); if (s) out.push(s); });
    });
    return out.join('\n');
  }

  function progressText(i, n) {
    return n > 1 ? 'Распознаём картинку ' + (i + 1) + ' из ' + n + '…' : 'Распознаём картинку…';
  }

  /** Итог загрузки. extra: { skipped — картинки Word, не распознанные из-за позиций в тексте; failed — не прочитавшиеся картинки } */
  /** Ход распознавания страницы: total клеток — таблица по клеткам, 0 — страница целиком */
  function pageProgress(page, pages, done, total, noun) {
    var what = total ? 'распознаём таблицу, клетка ' + done + ' из ' + total + '…' : 'распознаём текст…';
    return pages > 1 ? (noun || 'Страница') + ' ' + (page + 1) + ' из ' + pages + ': ' + what : what[0].toUpperCase() + what.slice(1);
  }

  // «1 строка», «3 строки», «5 строк»
  function lines(n) {
    var d = n % 10, h = n % 100;
    return n + ' ' + (d === 1 && h !== 11 ? 'строка' : d >= 2 && d <= 4 && (h < 12 || h > 14) ? 'строки' : 'строк');
  }

  /** name — имя файла; null — скриншот из буфера (Ctrl+V): «Распознано со скриншота» */
  function doneText(name, text, imagesCount, extra) {
    extra = extra || {};
    var n = text.split('\n').length, out;
    if (!imagesCount) out = 'Загружено из «' + name + '»: ' + lines(n) + '. Проверьте разбор: шапка и подписи не металл, они не считаются.';
    else out = 'Распознано ' + (name === null ? 'со скриншота' : (imagesCount > 1 ? 'с картинок (' + imagesCount + ')' : 'с картинки') + ' из «' + name + '»') + ': ' + lines(n) +
      ' — проверьте количества и размеры: распознавание путает похожие буквы и цифры.';
    if (extra.failed) out += ' Не прочиталась картинка: ' + extra.failed + ' из ' + imagesCount + ' — сделайте её скриншот (Win+Shift+S) и вставьте в поле (Ctrl+V).';
    if (extra.skipped) out += ' Картинки в файле (' + extra.skipped + ') не распознавались: в тексте уже есть позиции. Если на картинках тоже позиции — скопируйте картинку и вставьте в поле (Ctrl+V).';
    return out;
  }

  /** Почему из файла ничего не вышло */
  function emptyText(name, imagesCount, failed) {
    if (imagesCount && failed >= imagesCount) return 'Картинки в «' + name + '» не прочитались — сделайте скриншот (Win+Shift+S) и вставьте его в поле заявки (Ctrl+V).';
    if (imagesCount) return 'На картинке в «' + name + '» не нашлось текста.';
    return 'В «' + name + '» нет ни одной заполненной строки.';
  }

  var api = { read: read, hasPositions: hasPositions, images: images, assemble: assemble, progressText: progressText, pageProgress: pageProgress, doneText: doneText, emptyText: emptyText };
  if (isNode) module.exports = api;
  else root.RequestFile = api;
})(this);
