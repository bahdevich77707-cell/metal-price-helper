/* Чтение заявки из Word (.docx) своим кодом, без библиотек. Word — архив zip, как .xlsx: текст лежит
   в word/document.xml, картинки — в word/media. Результат — части по порядку документа:
   { text } — строка (абзац; строка таблицы — ячейки через табуляцию, как у таблиц Excel и письма)
   и { image: { name, bytes } } — картинка (скриншот письма), её распознаёт страница.
   Работает в браузере (window.DocxCore, рядом нужен zip-core.js) и в Node (module.exports). */
(function (root) {
  'use strict';

  var isNode = typeof module !== 'undefined' && module.exports;
  var Zip = isNode ? require('./zip-core.js') : root.ZipCore;

  var NOT_WORD = 'Не Word: нет word/document.xml';

  function utf8(bytes) { return new TextDecoder('utf-8').decode(bytes); }

  function unescapeXml(s) {
    return s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, function (m, e) {
      var k = e.toLowerCase();
      if (k[0] === '#') return String.fromCodePoint(k[1] === 'x' ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10));
      return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[k];
    });
  }

  function attr(tag, name) {
    var m = new RegExp('\\s' + name + '="([^"]*)"').exec(tag);
    return m ? m[1] : null;
  }

  /** Тип картинки по первым байтам; распознаются только эти — EMF/WMF и прочее → null */
  function imageType(b) {
    if (!b || b.length < 4) return null;
    if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'png';
    if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg';
    if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38) return 'gif';
    if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b.length >= 12 &&
      b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'webp';
    // BMP — не только «BM»: ещё размер DIB-заголовка (12, 40, 52, 56, 108 или 124), иначе текст «BM…» сочли бы картинкой
    if (b[0] === 0x42 && b[1] === 0x4d && b.length >= 26 && [12, 40, 52, 56, 108, 124].indexOf(b[14] | b[15] << 8 | b[16] << 16 | b[17] << 24) >= 0) return 'bmp';
    return null;
  }

  /** Связи документа: rId → путь в архиве (Target относительно word/) */
  function readRels(files) {
    var rels = {};
    var xml = files['word/_rels/document.xml.rels'];
    if (!xml) return rels;
    utf8(xml).replace(/<(?:\w+:)?Relationship\b[^>]*>/g, function (tag) {
      var id = attr(tag, 'Id'), target = attr(tag, 'Target');
      if (!id || !target || attr(tag, 'TargetMode') === 'External') return tag;
      var parts = target[0] === '/' ? [] : ['word'];
      target.split('/').forEach(function (p) { if (p === '..') parts.pop(); else if (p && p !== '.') parts.push(p); });
      rels[id] = parts.join('/');
      return tag;
    });
    return rels;
  }

  // Токены документа: текст <w:t>, абзац, таблица/строка/ячейка, табуляция и перенос, картинка (DrawingML и VML)
  var TOKEN = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<(\/?)w:(p|tbl|tr|tc)\b[^>]*?(\/?)>|<w:(tab|br|cr|noBreakHyphen|softHyphen|sym)\b[^>]*\/>|<(?:a:blip|v:imagedata)\b[^>]*>/g;

  // Символы, которые Word хранит не текстом: «×» из шрифта Symbol (Вставка → Символ), неразрывный и мягкий дефис.
  // Без них «40×4» стало бы «404». Прочие символы шрифтов — пробел, чтобы числа не склеились.
  var SYMBOL = { noBreakHyphen: '-', softHyphen: '' };
  var SYM_CHAR = { F0B4: '×', F0D7: '×', '00D7': '×', F02D: '-', '002D': '-' };

  /** Распакованный архив → { parts } */
  function fromFiles(files) {
    if (!files['word/document.xml']) throw new Error(NOT_WORD);
    var rels = readRels(files);
    var xml = utf8(files['word/document.xml'])
      .replace(/<w:pPr\b[^>]*\/>|<w:pPr\b[\s\S]*?<\/w:pPr>/g, '')      // позиции табуляции в свойствах абзаца — не текст
      .replace(/<mc:Fallback\b[\s\S]*?<\/mc:Fallback>/g, '');         // запасная копия рисунка — иначе картинка дважды
    var parts = [];
    var line = '';            // абзац вне таблицы
    var depth = 0;            // вложенность таблиц
    var cells = [], cell = ''; // строка внешней таблицы
    var rowImages = [];        // картинки из ячеек строки — после её текста (ревью 2026-12-17: раньше вставали перед строкой)
    var put = function (s) { if (depth) cell += s; else line += s; };
    var flush = function () { var t = line.trim(); if (t) parts.push({ text: t }); line = ''; };
    var image = function (tag) {
      var path = rels[attr(tag, 'r:embed') || attr(tag, 'r:id')];
      var bytes = path && files[path];
      if (!bytes || !imageType(bytes)) return;
      var img = { image: { name: path.split('/').pop(), bytes: bytes } };
      if (depth) { rowImages.push(img); return; }
      flush();
      parts.push(img);
    };
    var m;
    TOKEN.lastIndex = 0;
    while ((m = TOKEN.exec(xml))) {
      if (m[1] !== undefined) { put(unescapeXml(m[1])); continue; }
      if (m[5]) { // в ячейке таблицы табуляция и перенос — пробел (табуляция делит ячейки)
        var ch = SYMBOL[m[5]] !== undefined ? SYMBOL[m[5]] : m[5] === 'sym' ? (SYM_CHAR[(attr(m[0], 'w:char') || '').toUpperCase()] || ' ') : null;
        if (ch !== null) put(ch);
        else if (depth) cell += ' ';
        else if (m[5] === 'tab') line += '\t';
        else flush();
        continue;
      }
      if (!m[3]) { image(m[0]); continue; }
      var close = m[2] === '/', empty = m[4] === '/', el = m[3];
      if (empty) continue;
      if (el === 'p') { if (close) { if (depth) cell += ' '; else flush(); } continue; }
      if (el === 'tbl') { if (close) { depth--; if (!depth) { parts.push.apply(parts, rowImages); rowImages = []; } } else { if (!depth) flush(); depth++; } continue; }
      if (depth > 1) { if (close) cell += ' '; continue; }
      if (el === 'tc' && close) { cells.push(cell.replace(/\s+/g, ' ').trim()); cell = ''; }
      else if (el === 'tr' && !close) { cells = []; cell = ''; }
      else if (el === 'tr' && close) {
        while (cells.length && !cells[cells.length - 1]) cells.pop();
        if (cells.length) parts.push({ text: cells.join('\t') });
        parts.push.apply(parts, rowImages);
        cells = []; rowImages = [];
      }
    }
    flush();
    return { parts: parts };
  }

  /** Байты .docx → Promise<{ parts }> */
  function readDocx(bytes) {
    return Zip.readZip(bytes).then(fromFiles);
  }

  var api = { readDocx: readDocx, fromFiles: fromFiles, imageType: imageType, NOT_WORD: NOT_WORD };
  if (isNode) module.exports = api;
  else root.DocxCore = api;
})(this);
