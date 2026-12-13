/* Чтение Excel 97–2003 (.xls) своим кодом, без библиотек: в этом формате прайсы Металл Сервиса
   и часть спецпредложений. Файл — контейнер OLE2 (CFB) с потоком Workbook, внутри записи BIFF8.
   Отдаёт только значения ячеек: строки и числа, без форматов и формул. Работает в браузере
   (window.XlsCore) и в Node (module.exports) для тестов. */
(function (root) {
  'use strict';

  var isNode = typeof module !== 'undefined' && module.exports;

  var END_OF_CHAIN = 0xfffffffe;
  var NOT_XLS = 'Это не файл Excel 97–2003 (.xls)';

  function fail(msg) { throw new Error(msg); }

  // ---------- Контейнер OLE2 (Compound File Binary) ----------

  /** Байты потока с одним из имён names, или null, если такого потока нет. */
  function readCfbStream(u8, names) {
    if (u8.length < 512 || u8[0] !== 0xd0 || u8[1] !== 0xcf || u8[2] !== 0x11 || u8[3] !== 0xe0) fail(NOT_XLS);
    var dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    var u32 = function (off) { return dv.getUint32(off, true); };
    var secSize = 1 << dv.getUint16(0x1e, true);
    var miniSize = 1 << dv.getUint16(0x20, true);
    var nFat = u32(0x2c), dirStart = u32(0x30), cutoff = u32(0x38);
    var miniFatStart = u32(0x3c), difatStart = u32(0x44);
    var perSector = secSize / 4;
    var maxSectors = Math.ceil(u8.length / secSize); // защита от зацикленных цепочек

    function sectorOffset(s) { return (s + 1) * secSize; }

    // Где лежит таблица FAT: первые 109 секторов — в заголовке, дальше — цепочка DIFAT
    var fatSectors = [];
    for (var i = 0; i < 109 && fatSectors.length < nFat; i++) fatSectors.push(u32(0x4c + 4 * i));
    for (var d = difatStart, guard = 0; fatSectors.length < nFat && d < 0xfffffffa && guard < maxSectors; guard++) {
      for (var j = 0; j < perSector - 1 && fatSectors.length < nFat; j++) fatSectors.push(u32(sectorOffset(d) + 4 * j));
      d = u32(sectorOffset(d) + 4 * (perSector - 1));
    }
    var fat = [];
    fatSectors.forEach(function (s) {
      for (var k = 0; k < perSector; k++) fat.push(u32(sectorOffset(s) + 4 * k));
    });

    /** Склеивает цепочку блоков: next — таблица переходов, read(i) — байты блока i. */
    function readChain(start, next, size, read) {
      var parts = [], total = 0;
      for (var s = start, n = 0; s < 0xfffffffa; s = next[s], n++) {
        if (s >= next.length || n > next.length) fail(NOT_XLS + ': повреждена таблица секторов');
        var b = read(s);
        parts.push(b);
        total += b.length;
      }
      var out = new Uint8Array(total), at = 0;
      parts.forEach(function (p) { out.set(p, at); at += p.length; });
      return out;
    }
    function readSector(s) {
      var off = sectorOffset(s);
      return u8.subarray(off, Math.min(off + secSize, u8.length));
    }

    var dir = readChain(dirStart, fat, 0, readSector);
    var ddv = new DataView(dir.buffer, dir.byteOffset, dir.byteLength);
    var entries = [];
    for (var e = 0; e + 128 <= dir.length; e += 128) {
      var nameLen = ddv.getUint16(e + 0x40, true);
      var name = '';
      for (var c = 0; c + 2 < nameLen; c += 2) name += String.fromCharCode(ddv.getUint16(e + c, true));
      entries.push({ name: name, type: dir[e + 0x42], start: ddv.getUint32(e + 0x74, true), size: ddv.getUint32(e + 0x78, true) });
    }
    var found = entries.filter(function (en) { return en.type === 2 && names.indexOf(en.name) >= 0; })[0];
    if (!found) return null;

    if (found.size >= cutoff) return readChain(found.start, fat, found.size, readSector).subarray(0, found.size);

    // Маленький поток: секторы по 64 байта внутри мини-потока корневой записи
    var miniStream = readChain(entries[0].start, fat, 0, readSector);
    var miniFatBytes = miniFatStart < 0xfffffffa ? readChain(miniFatStart, fat, 0, readSector) : new Uint8Array(0);
    var mdv = new DataView(miniFatBytes.buffer, miniFatBytes.byteOffset, miniFatBytes.byteLength);
    var miniFat = [];
    for (var m = 0; m + 4 <= miniFatBytes.length; m += 4) miniFat.push(mdv.getUint32(m, true));
    return readChain(found.start, miniFat, found.size, function (s) {
      return miniStream.subarray(s * miniSize, (s + 1) * miniSize);
    }).subarray(0, found.size);
  }

  // ---------- Записи BIFF8 ----------

  var BOF = 0x0809, EOF = 0x000a, SST = 0x00fc, CONTINUE = 0x003c, BOUNDSHEET = 0x0085, FILEPASS = 0x002f;
  var LABELSST = 0x00fd, LABEL = 0x0204, RSTRING = 0x00d6, NUMBER = 0x0203, RK = 0x027e, MULRK = 0x00bd;
  var FORMULA = 0x0006, STRING = 0x0207;

  /** Число RK: 30 старших бит целого или старшие биты double, флаг «поделить на 100». */
  function decodeRk(dv, off) {
    var raw = dv.getUint32(off, true);
    var v;
    if (raw & 2) {
      v = dv.getInt32(off, true) >> 2;
    } else {
      var t = new DataView(new ArrayBuffer(8));
      t.setUint32(4, raw & 0xfffffffc, true);
      v = t.getFloat64(0, true);
    }
    if (raw & 1) v = parseFloat((v / 100).toPrecision(15));
    return v;
  }

  /** Символы строки BIFF8: flags & 1 — по два байта (UTF-16), иначе по одному. */
  function chars(u8, off, cch, high) {
    var s = '';
    for (var i = 0; i < cch; i++) s += String.fromCharCode(high ? u8[off + 2 * i] | (u8[off + 2 * i + 1] << 8) : u8[off + i]);
    return s;
  }

  /** XLUnicodeString: cch(2) flags(1) символы — в записях LABEL и STRING. */
  function unicodeString(u8, off) {
    var cch = u8[off] | (u8[off + 1] << 8);
    return chars(u8, off + 3, cch, u8[off + 2] & 1);
  }

  /** Таблица общих строк. Строка может разрываться на CONTINUE: тогда новый кусок
      начинается с байта flags, и ширина символов может смениться. */
  function parseSst(chunks) {
    var ci = 0, p = 8, out = [];
    var unique = new DataView(chunks[0].buffer, chunks[0].byteOffset, chunks[0].byteLength).getUint32(4, true);
    function byte() {
      while (ci < chunks.length && p >= chunks[ci].length) { ci++; p = 0; }
      if (ci >= chunks.length) fail(NOT_XLS + ': оборвана таблица строк');
      return chunks[ci][p++];
    }
    function u16() { return byte() | (byte() << 8); }
    function u32() { return (u16() + u16() * 65536) >>> 0; }
    for (var n = 0; n < unique; n++) {
      var cch = u16(), flags = byte();
      var high = flags & 1;
      var runs = flags & 8 ? u16() : 0;
      var ext = flags & 4 ? u32() : 0;
      var s = '';
      for (var left = cch; left > 0; left--) {
        if (p >= chunks[ci].length) { ci++; p = 0; high = chunks[ci][p++] & 1; } // продолжение в CONTINUE
        s += String.fromCharCode(high ? byte() | (byte() << 8) : byte());
      }
      for (var skip = 4 * runs + ext; skip > 0; skip--) byte(); // форматирование и фонетика нам не нужны
      out.push(s);
    }
    return out;
  }

  /** Книга .xls → { sheets: [{ name, rows }] }; rows[r][c] — строка, число или null. */
  function readXls(bytes) {
    var u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    var wb = readCfbStream(u8, ['Workbook', 'Book']);
    if (!wb) fail(NOT_XLS + ': внутри нет книги Excel');
    var dv = new DataView(wb.buffer, wb.byteOffset, wb.byteLength);

    var sst = [], sheets = [], byPos = {}, cur = null, pendingString = null;

    function put(row, col, v) {
      if (!cur) return;
      var r = cur.rows[row] || (cur.rows[row] = []);
      r[col] = v;
    }

    for (var pos = 0; pos + 4 <= wb.length;) {
      var type = dv.getUint16(pos, true), len = dv.getUint16(pos + 2, true), d = pos + 4;
      var next = d + len;
      if (next > wb.length) break;

      if (type === BOF) {
        var ver = dv.getUint16(d, true), dt = dv.getUint16(d + 2, true);
        if (ver !== 0x0600) fail('Старый формат Excel 5/95 не поддерживается: пересохраните файл в Excel');
        cur = dt === 0x0010 ? byPos[pos] || null : null;
      } else if (type === FILEPASS) {
        fail('Файл защищён паролем: снимите защиту и сохраните заново');
      } else if (type === EOF) {
        cur = null;
      } else if (type === BOUNDSHEET) {
        var sh = { name: '', rows: [] };
        var cch = wb[d + 6];
        sh.name = chars(wb, d + 8, cch, wb[d + 7] & 1);
        byPos[dv.getUint32(d, true)] = sh;
        sheets.push(sh);
      } else if (type === SST) {
        var chunks = [wb.subarray(d, next)];
        while (next + 4 <= wb.length && dv.getUint16(next, true) === CONTINUE) {
          var cl = dv.getUint16(next + 2, true);
          chunks.push(wb.subarray(next + 4, next + 4 + cl));
          next += 4 + cl;
        }
        sst = parseSst(chunks);
      } else if (type === LABELSST) {
        put(dv.getUint16(d, true), dv.getUint16(d + 2, true), sst[dv.getUint32(d + 6, true)]);
      } else if (type === LABEL || type === RSTRING) {
        put(dv.getUint16(d, true), dv.getUint16(d + 2, true), unicodeString(wb, d + 6));
      } else if (type === NUMBER) {
        put(dv.getUint16(d, true), dv.getUint16(d + 2, true), dv.getFloat64(d + 6, true));
      } else if (type === RK) {
        put(dv.getUint16(d, true), dv.getUint16(d + 2, true), decodeRk(dv, d + 6));
      } else if (type === MULRK) {
        var row = dv.getUint16(d, true), col = dv.getUint16(d + 2, true);
        for (var k = d + 4; k + 6 <= next - 2; k += 6, col++) put(row, col, decodeRk(dv, k + 2));
      } else if (type === FORMULA) {
        var fr = dv.getUint16(d, true), fc = dv.getUint16(d + 2, true);
        if (dv.getUint16(d + 12, true) !== 0xffff) put(fr, fc, dv.getFloat64(d + 6, true));
        else if (wb[d + 6] === 0) pendingString = [fr, fc]; // текст результата — в следующей записи STRING
      } else if (type === STRING && pendingString) {
        put(pendingString[0], pendingString[1], unicodeString(wb, d));
        pendingString = null;
      }
      pos = next;
    }

    // Разреженные строки → плотные: пропуски — null, пустые строки таблицы — []
    sheets.forEach(function (sh) {
      var rows = [];
      for (var r = 0; r < sh.rows.length; r++) {
        var src = sh.rows[r] || [], dst = [];
        for (var c = 0; c < src.length; c++) dst.push(src[c] === undefined ? null : src[c]);
        rows.push(dst);
      }
      sh.rows = rows;
    });
    return { sheets: sheets };
  }

  var api = { readXls: readXls };
  if (isNode) module.exports = api;
  else root.XlsCore = api;
})(this);
