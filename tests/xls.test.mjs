import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const X = createRequire(import.meta.url)('../xls-core.js');

// Файл Excel 97–2003 (.xls) собираем прямо в тесте: контейнер OLE2 (CFB) с потоком Workbook,
// внутри записи BIFF8. Так в репозитории нет чужих файлов, а покрыты все пути чтения.

const u16 = (v) => [v & 0xff, (v >> 8) & 0xff];
const u32 = (v) => [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff];
const f64 = (v) => { const b = Buffer.alloc(8); b.writeDoubleLE(v); return [...b]; };
const utf16 = (s) => [...s].flatMap((c) => u16(c.charCodeAt(0)));
const rec = (type, data) => [...u16(type), ...u16(data.length), ...data];
// Строка Unicode: flags 1 — двухбайтовые символы, 0 — однобайтовые (латиница)
const chars = (s) => (/^[\x00-\xff]*$/.test(s) ? [0, ...[...s].map((c) => c.charCodeAt(0))] : [1, ...utf16(s)]);

const BOF = (dt) => rec(0x0809, [...u16(0x0600), ...u16(dt), ...u16(0), ...u16(0), ...u32(0), ...u32(0)]);
const EOF = rec(0x000a, []);
const rk = (row, col, v) => rec(0x027e, [...u16(row), ...u16(col), ...u16(0), ...u32(v)]);

/** Поток Workbook: глобальная часть (SST с разрывом на CONTINUE посреди строки) и два листа. */
function workbook({ pad = 0 } = {}) {
  // Длинная кириллическая строка, которую разрежем записью CONTINUE
  const long = 'Труба профильная 40х20х2 Ст3сп';
  const sst = ['Наименование', 'Ст3 н/обр 1,5х3', 'Lat', long];
  const head = [...u32(sst.length + 3), ...u32(sst.length)];
  const body = sst.flatMap((s) => [...u16(s.length), ...chars(s)]);
  // Режем внутри символов последней строки: в CONTINUE первым байтом снова идут flags
  const cut = body.length - 20; // 10 символов UTF-16 уйдут в CONTINUE
  const sstRec = rec(0x00fc, [...head, ...body.slice(0, cut)]);
  const contRec = rec(0x003c, [1, ...body.slice(cut)]);

  const sheetRecs = (cells) => [...BOF(0x0010), ...cells, ...EOF];
  const sheet1 = sheetRecs([
    ...rec(0x00fd, [...u16(0), ...u16(0), ...u16(0), ...u32(0)]), // A1 = «Наименование» из SST
    ...rec(0x00fd, [...u16(1), ...u16(0), ...u16(0), ...u32(1)]), // A2 = «Ст3 н/обр 1,5х3»
    ...rec(0x0203, [...u16(1), ...u16(1), ...u16(0), ...f64(0.45)]), // B2 = 0.45 (NUMBER)
    ...rk(1, 2, (12 << 2) | 2), // C2 = 12 (RK, целое)
    ...rk(1, 3, ((12345 << 2) | 2) | 1), // D2 = 123.45 (RK, целое / 100)
    // E3..G3 = 5, 6, 7 (MULRK)
    ...rec(0x00bd, [...u16(2), ...u16(4), ...[5, 6, 7].flatMap((n) => [...u16(0), ...u32((n << 2) | 2)]), ...u16(6)]),
    ...rec(0x0204, [...u16(3), ...u16(0), ...u16(0), ...u16(4), ...chars('лист')]), // A4 = LABEL
    ...rec(0x00fd, [...u16(3), ...u16(1), ...u16(0), ...u32(3)]), // B4 = длинная строка через CONTINUE
    // C4 = формула с числовым результатом 98500
    ...rec(0x0006, [...u16(3), ...u16(2), ...u16(0), ...f64(98500), ...u16(0), ...u32(0), ...u16(0)]),
    // D4 = формула со строковым результатом: значение в следующей записи STRING
    ...rec(0x0006, [...u16(3), ...u16(3), ...u16(0), 0, 0, 0, 0, 0, 0, 0xff, 0xff, ...u16(0), ...u32(0), ...u16(0)]),
    ...rec(0x0207, [...u16(1), ...chars('т')]),
    ...rk(4, 0, (((-3 << 2) | 2) >>> 0)), // A5 = -3 (RK, отрицательное целое)
  ]);
  const sheet2 = sheetRecs([...rec(0x00fd, [...u16(0), ...u16(0), ...u16(0), ...u32(2)])]); // A1 = «Lat»

  const boundsheet = (name, pos) => rec(0x0085, [...u32(pos), 0, 0, name.length, ...chars(name)]);
  const padRec = pad ? rec(0x00e1, new Array(pad).fill(0)) : []; // INTERFACEHDR как заполнитель
  const globalsWithout = (p1, p2) => [...BOF(0x0005), ...padRec, ...sstRec, ...contRec,
    ...boundsheet('Лист1', p1), ...boundsheet('Второй', p2), ...EOF];
  const g0 = globalsWithout(0, 0);
  const p1 = g0.length;
  const p2 = p1 + sheet1.length;
  return Uint8Array.from([...globalsWithout(p1, p2), ...sheet1, ...sheet2]);
}

const END = 0xfffffffe, FREE = 0xffffffff, FATSECT = 0xfffffffd;
const sectorPad = (arr, size) => [...arr, ...new Array((size - (arr.length % size)) % size).fill(0)];
function dirEntry(name, type, start, size, child = FREE) {
  const e = new Array(128).fill(0);
  const n = utf16(name + '\0');
  n.forEach((b, i) => { e[i] = b; });
  e.splice(0x40, 2, ...u16(n.length));
  e[0x42] = type;
  e.splice(0x44, 12, ...u32(FREE), ...u32(FREE), ...u32(child)); // left, right, child
  e.splice(0x74, 8, ...u32(start), ...u32(size));
  return e;
}
function header({ dirStart, fatSector, miniFatStart = END, nMiniFat = 0 }) {
  const h = new Array(512).fill(0);
  [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1].forEach((b, i) => { h[i] = b; });
  h.splice(0x18, 8, ...u16(0x3e), ...u16(3), ...u16(0xfffe), ...u16(9));
  h.splice(0x20, 2, ...u16(6));
  h.splice(0x2c, 8, ...u32(1), ...u32(dirStart));
  h.splice(0x38, 20, ...u32(4096), ...u32(miniFatStart), ...u32(nMiniFat), ...u32(END), ...u32(0));
  for (let i = 0; i < 109; i++) h.splice(0x4c + 4 * i, 4, ...u32(i === 0 ? fatSector : FREE));
  return h;
}
function fatSectorOf(entries) {
  const out = [];
  for (let i = 0; i < 128; i++) out.push(...u32(i < entries.length ? entries[i] : FREE));
  return out;
}
const chain = (from, n) => Array.from({ length: n }, (_, i) => (i === n - 1 ? END : from + i + 1));

/** Поток ≥ 4096 байт: лежит в обычных секторах по 512. */
function cfbRegular(stream) {
  const data = sectorPad([...stream], 512);
  const k = data.length / 512;
  const dir = sectorPad([...dirEntry('Root Entry', 5, END, 0, 1), ...dirEntry('Workbook', 2, 0, stream.length)], 512);
  const fat = fatSectorOf([...chain(0, k), END, FATSECT]);
  return Uint8Array.from([...header({ dirStart: k, fatSector: k + 1 }), ...data, ...dir, ...fat]);
}

/** Поток < 4096 байт: лежит в мини-потоке секторами по 64, их цепочки — в MiniFAT. */
function cfbMini(stream) {
  const mini = sectorPad([...stream], 64);
  const nMini = mini.length / 64;
  const container = sectorPad(mini, 512);
  const m = container.length / 512;
  const miniFat = fatSectorOf(chain(0, nMini));
  const dir = sectorPad([...dirEntry('Root Entry', 5, 0, mini.length, 1), ...dirEntry('Workbook', 2, 0, stream.length)], 512);
  const fat = fatSectorOf([...chain(0, m), END, END, FATSECT]);
  return Uint8Array.from([...header({ dirStart: m + 1, fatSector: m + 2, miniFatStart: m, nMiniFat: 1 }),
    ...container, ...miniFat, ...dir, ...fat]);
}

function checkBook(book) {
  assert.deepEqual(book.sheets.map((s) => s.name), ['Лист1', 'Второй']);
  const r = book.sheets[0].rows;
  assert.deepEqual(r[0], ['Наименование']);
  assert.deepEqual(r[1], ['Ст3 н/обр 1,5х3', 0.45, 12, 123.45]);
  assert.deepEqual(r[2], [null, null, null, null, 5, 6, 7]);
  assert.deepEqual(r[3], ['лист', 'Труба профильная 40х20х2 Ст3сп', 98500, 'т']);
  assert.deepEqual(r[4], [-3]);
  assert.deepEqual(book.sheets[1].rows, [['Lat']]);
}

describe('чтение .xls (Excel 97–2003)', () => {
  test('поток Workbook в обычных секторах', () => {
    const wb = workbook({ pad: 5000 });
    assert.ok(wb.length >= 4096);
    checkBook(X.readXls(cfbRegular(wb)));
  });

  test('маленький поток Workbook в мини-потоке', () => {
    const wb = workbook();
    assert.ok(wb.length < 4096);
    checkBook(X.readXls(cfbMini(wb)));
  });

  test('не .xls — понятная ошибка, а не мусор', () => {
    assert.throws(() => X.readXls(Uint8Array.from([0x50, 0x4b, 3, 4, 0, 0, 0, 0])), /не файл Excel 97–2003/i);
  });
});
