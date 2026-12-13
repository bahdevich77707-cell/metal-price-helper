/* Чтение архивов .zip и книг Excel .xlsx своим кодом, без библиотек: в .xlsx приходят
   спецпредложения и заявки, прайс Металл Сервиса — в metserv.zip. Распаковка deflate —
   встроенным DecompressionStream (есть в браузере и в Node 18+). Книга отдаётся в той же форме,
   что у XlsCore.readXls: { sheets: [{ name, rows }] }, rows[r][c] — строка, число или null.
   Работает в браузере (window.ZipCore, рядом нужен xls-core.js) и в Node (module.exports). */
(function (root) {
  'use strict';

  var isNode = typeof module !== 'undefined' && module.exports;
  var Xls = isNode ? require('./xls-core.js') : root.XlsCore;

  var NOT_ZIP = 'Это не архив zip';
  var NOT_XLSX = 'Это не книга Excel (.xlsx)';

  function fail(msg) { throw new Error(msg); }

  // ---------- Архив zip ----------

  // CP866 (старые архиваторы Windows пишут так кириллические имена без флага UTF-8)
  var CP866_HIGH = 'АБВГДЕЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯабвгдежзийклмноп' +
    '░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀' +
    'рстуфхцчшщъыьэюяЁёЄєЇїЎў°∙·√№¤■\u00a0';

  function decodeCp866(bytes) {
    var s = '';
    for (var i = 0; i < bytes.length; i++) s += bytes[i] < 0x80 ? String.fromCharCode(bytes[i]) : CP866_HIGH[bytes[i] - 0x80];
    return s;
  }

  function utf8(bytes) { return new TextDecoder('utf-8').decode(bytes); }

  function inflateRaw(bytes) {
    var stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Response(stream).arrayBuffer().then(function (buf) { return new Uint8Array(buf); });
  }

  /** Архив → Promise<{ путь: Uint8Array }>; папки пропускаются. Методы: 0 (store) и 8 (deflate). */
  function readZip(bytes) {
    return Promise.resolve().then(function () {
      var u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
      var dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
      // Конец центрального каталога ищем с хвоста: после него может идти комментарий до 64 КБ
      var eocd = -1;
      for (var p = u8.length - 22; p >= 0 && p >= u8.length - 22 - 0xffff; p--) {
        if (dv.getUint32(p, true) === 0x06054b50) { eocd = p; break; }
      }
      if (eocd < 0) fail(NOT_ZIP);
      var count = dv.getUint16(eocd + 10, true);
      var at = dv.getUint32(eocd + 16, true);
      if (count === 0xffff || at === 0xffffffff) fail('Архив zip64 не поддерживается: пересохраните архив обычным zip');

      var jobs = [];
      for (var n = 0; n < count; n++) {
        if (at + 46 > u8.length || dv.getUint32(at, true) !== 0x02014b50) fail(NOT_ZIP + ': повреждён каталог');
        var flags = dv.getUint16(at + 8, true), method = dv.getUint16(at + 10, true);
        var packedSize = dv.getUint32(at + 20, true), size = dv.getUint32(at + 24, true);
        var nameLen = dv.getUint16(at + 28, true), extraLen = dv.getUint16(at + 30, true);
        var commentLen = dv.getUint16(at + 32, true), localAt = dv.getUint32(at + 42, true);
        var nameBytes = u8.subarray(at + 46, at + 46 + nameLen);
        var name = flags & 0x0800 ? utf8(nameBytes) : decodeCp866(nameBytes);
        at += 46 + nameLen + extraLen + commentLen;
        if (/\/$/.test(name)) continue;
        if (flags & 1) fail('Архив защищён паролем: ' + name);
        if (localAt + 30 > u8.length || dv.getUint32(localAt, true) !== 0x04034b50) fail(NOT_ZIP + ': повреждён файл ' + name);
        var start = localAt + 30 + dv.getUint16(localAt + 26, true) + dv.getUint16(localAt + 28, true);
        var packed = u8.subarray(start, start + packedSize);
        if (packed.length !== packedSize) fail(NOT_ZIP + ': обрезан файл ' + name);
        if (method === 0) jobs.push([name, Promise.resolve(packed.slice())]);
        else if (method === 8) jobs.push([name, size === 0 ? Promise.resolve(new Uint8Array(0)) : inflateRaw(packed)]);
        else fail('Неизвестный способ сжатия (' + method + ') у файла ' + name);
      }
      return Promise.all(jobs.map(function (j) { return j[1]; })).then(function (datas) {
        var out = {};
        jobs.forEach(function (j, i) { out[j[0]] = datas[i]; });
        return out;
      });
    });
  }

  // ---------- Книга .xlsx ----------

  function unescapeXml(s) {
    return s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, function (m, e) {
      if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
      return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[e.toLowerCase()];
    });
  }

  function attr(tag, name) {
    var m = new RegExp('\\s' + name + '\\s*=\\s*("([^"]*)"|\'([^\']*)\')').exec(tag);
    return m ? unescapeXml(m[2] !== undefined ? m[2] : m[3]) : null;
  }

  /** Текст всех <t> внутри куска XML, кроме фонетических подсказок <rPh>. */
  function textOf(xml) {
    var s = '';
    xml = xml.replace(/<(?:\w+:)?rPh\b[\s\S]*?<\/(?:\w+:)?rPh>/g, '');
    xml.replace(/<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g, function (m, t) { s += unescapeXml(t); return m; });
    return s;
  }

  /** «AB12» → номер колонки с нуля (27) и строки с нуля (11). */
  function cellRef(r) {
    var m = /^([A-Z]+)(\d+)$/i.exec(r || '');
    if (!m) return null;
    var col = 0;
    for (var i = 0; i < m[1].length; i++) col = col * 26 + (m[1].toUpperCase().charCodeAt(i) - 64);
    return { col: col - 1, row: parseInt(m[2], 10) - 1 };
  }

  /** Путь части из workbook.xml.rels: относительный — от xl/, абсолютный — от корня. */
  function partPath(target) {
    if (target[0] === '/') return target.slice(1);
    var parts = ('xl/' + target).split('/'), out = [];
    parts.forEach(function (p) { if (p === '..') out.pop(); else if (p !== '.' && p !== '') out.push(p); });
    return out.join('/');
  }

  function readSheet(xml, shared) {
    var rows = [], rowIdx = -1;
    var rowRe = /<(?:\w+:)?row\b([^>]*?)(\/>|>([\s\S]*?)<\/(?:\w+:)?row>)/g, rm;
    while ((rm = rowRe.exec(xml))) {
      var rAttr = attr(rm[1], 'r');
      rowIdx = rAttr ? parseInt(rAttr, 10) - 1 : rowIdx + 1;
      var row = rows[rowIdx] = rows[rowIdx] || [];
      var colIdx = -1;
      var cellRe = /<(?:\w+:)?c\b([^>]*?)(\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g, cm;
      var body = rm[3] || '';
      while ((cm = cellRe.exec(body))) {
        var ref = cellRef(attr(cm[1], 'r'));
        colIdx = ref ? ref.col : colIdx + 1;
        var inner = cm[3] || '';
        var t = attr(cm[1], 't') || 'n';
        var vm = /<(?:\w+:)?v(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?v>/.exec(inner);
        var v = vm ? unescapeXml(vm[1]) : null, val = null;
        if (t === 'inlineStr') val = textOf(inner);
        else if (v === null || t === 'e') val = null;
        else if (t === 's') val = shared[parseInt(v, 10)];
        else if (t === 'str' || t === 'd') val = v;
        else if (t === 'b') val = v === '1' ? 'ИСТИНА' : 'ЛОЖЬ';
        else { val = parseFloat(v); if (isNaN(val)) val = v; }
        row[colIdx] = val === undefined ? null : val;
      }
    }
    // Разреженные строки → плотные: пропуски — null, пустые строки таблицы — []
    var dense = [];
    for (var r = 0; r < rows.length; r++) {
      var src = rows[r] || [], dst = [];
      for (var c = 0; c < src.length; c++) dst.push(src[c] === undefined ? null : src[c]);
      dense.push(dst);
    }
    return dense;
  }

  /** Книга .xlsx → Promise<{ sheets: [{ name, rows }] }>, листы в порядке книги. */
  function readXlsx(bytes) {
    return readZip(bytes).then(function (files) {
      var wb = files['xl/workbook.xml'];
      if (!wb) fail(NOT_XLSX + ': внутри нет книги');
      var rels = {};
      var relsXml = files['xl/_rels/workbook.xml.rels'] ? utf8(files['xl/_rels/workbook.xml.rels']) : '';
      relsXml.replace(/<(?:\w+:)?Relationship\b[^>]*>/g, function (tag) {
        rels[attr(tag, 'Id')] = partPath(attr(tag, 'Target'));
        return tag;
      });
      var shared = [];
      var sstXml = files['xl/sharedStrings.xml'] ? utf8(files['xl/sharedStrings.xml']) : '';
      sstXml.replace(/<(?:\w+:)?si\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?si>)/g, function (m, inner) {
        shared.push(textOf(inner || ''));
        return m;
      });
      var sheets = [];
      utf8(wb).replace(/<(?:\w+:)?sheet\b[^>]*>/g, function (tag) {
        var path = rels[attr(tag, 'r:id')];
        var data = path && files[path];
        sheets.push({ name: attr(tag, 'name') || '', rows: data ? readSheet(utf8(data), shared) : [] });
        return tag;
      });
      return { sheets: sheets };
    }, function (e) {
      if (e.message.indexOf(NOT_ZIP) === 0) fail(NOT_XLSX);
      throw e;
    });
  }

  /** Книга Excel любого из двух форматов — по первым байтам, а не по расширению. */
  function readWorkbook(bytes, fileName) {
    return Promise.resolve().then(function () {
      var u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
      if (u8[0] === 0xd0 && u8[1] === 0xcf && u8[2] === 0x11 && u8[3] === 0xe0) return Xls.readXls(u8);
      if (u8[0] === 0x50 && u8[1] === 0x4b) {
        return readXlsx(u8).catch(function (e) {
          if (e.message.indexOf(NOT_XLSX) === 0) fail('Не Excel: ' + fileName); // .docx и прочие zip
          throw e;
        });
      }
      fail('Не Excel: ' + fileName);
    });
  }

  var api = { readZip: readZip, readXlsx: readXlsx, readWorkbook: readWorkbook };
  if (isNode) module.exports = api;
  else root.ZipCore = api;
})(this);
