import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const Y = require('../saryarka-core.js');
const SC = require('../sources-core.js');

// Настоящий прайс Сарыарки от 03.12.2026: куски текста трёх страниц (без контактов сотрудников)
export const pages = () => JSON.parse(readFileSync(new URL('./helpers/saryarka-pages.json', import.meta.url), 'utf8'))
  .map((p) => p.map(([x, y, width, str]) => ({ str, width, transform: [1, 0, 0, 1, x, y] })));
const find = (r, key, tu = false) => r.items.filter((i) => i.key === key && /ТУ/.test(i.text) === tu).map((i) => i.price);

describe('прайс Сарыарки', () => {
  const r = Y.parseSaryarka(pages());

  test('узнаётся по содержимому, дата из шапки, разобраны все строки с ценой', () => {
    assert.equal(Y.isSaryarka(pages()[0]), true);
    assert.equal(Y.isSaryarka([{ str: 'ntpz.ru Прайс-лист', width: 1, transform: [1, 0, 0, 1, 0, 0] }]), false);
    assert.equal(r.date, '2026-12-03');
    assert.equal(r.supplier, 'Сарыарка');
    assert.equal(r.skipped, 0);
    const prices = pages().flat().filter((p) => p.transform[4] > 265 && p.transform[4] < 280 && /^\d \d{3}$/.test(p.str)).length;
    assert.equal(r.items.length, prices);
  });

  test('размер стоит по центру объединённой ячейки — достаётся каждой её строке', () => {
    assert.deepEqual(find(r, 'pipe-prof:80×40×3'), [1720]);
    assert.deepEqual(find(r, 'pipe-prof:80×40×1,5'), [2100]);
    assert.deepEqual(find(r, 'pipe-prof:100×100×3'), [1790]);
    assert.deepEqual(find(r, 'pipe:57×2'), [2010]);
    assert.deepEqual(find(r, 'pipe:219×6'), [1780]);
  });

  test('размер, разрезанный переносом страницы: 20×20 и 80×60', () => {
    assert.deepEqual(find(r, 'pipe-prof:20×20×1,5'), [2250]);
    assert.deepEqual(find(r, 'pipe-prof:20×20×2'), [2000]);
    assert.deepEqual(find(r, 'pipe-prof:80×60×3'), [1720]);
    assert.deepEqual(find(r, 'pipe-prof:80×60×5'), [1780]);
  });

  test('по ТУ — отдельные позиции: дешевле ГОСТа, это другой товар', () => {
    assert.deepEqual(find(r, 'pipe-prof:80×40×3', true), [1650]);
    assert.deepEqual(find(r, 'pipe-prof:80×40×2', true), [1770]);
  });

  test('ВГП и лист', () => {
    const vgp = r.items.filter((i) => i.kind === 'vgp');
    assert.equal(vgp.length, 6);
    assert.equal(vgp[0].price, 1840);
    const sheet = r.items.filter((i) => i.kind === 'sheet');
    assert.deepEqual(sheet.map((i) => [i.key, i.cut, i.grade, i.price]), [['sheet:4 мм', '1,5×6', 'Ст3сп', 1830], ['sheet:5 мм', '1,5×6', 'Ст3сп', 1830], ['sheet:6 мм', '1,5×6', 'Ст3сп', 1830]]);
  });

  test('вёрстка другая — ошибка, а не чужие цены: вес метра не сходится с размером', () => {
    const bad = pages();
    bad.forEach((p) => p.forEach((x) => { if (x.transform[4] < 110) x.transform = [1, 0, 0, 1, x.transform[4], x.transform[5] - 33]; }));
    assert.throws(() => Y.parseSaryarka(bad), /раскладка/);
    assert.throws(() => Y.parseSaryarka([pages()[1]]), /раскладка/);
  });
});

describe('Сарыарка в источниках', () => {
  const file = async (readPdf) => SC.parseFile('price.pdf', new Uint8Array(1), { readPdf });
  const readPdf = async (u8, all) => (all ? pages() : pages()[0]);
  const entry = (name, result, day) => ({ name, modifiedTime: day + 'T09:00:00Z', result });

  test('файл узнаётся под любым именем и читается целиком', async () => {
    const p = await file(readPdf);
    assert.equal(p.kind, 'market');
    assert.equal(p.error, null);
    assert.ok(p.result.items.length > 150);
  });

  test('ПСМ и Сарыарка — рядом, у каждого самый новый прайс; срок свежести свой', async () => {
    const sary = await file(readPdf);
    const psm = (date, price) => ({ kind: 'market', error: null, result: { supplier: 'Промстрой', date, items: [{ key: 'k', price }], surchargeNote: null } });
    const s = SC.summary({ a: entry('Промстрой 1.xlsx', psm('2026-12-20', 1), '2026-12-20'), b: entry('Промстрой 2.xlsx', psm('2026-12-21', 2), '2026-12-21'),
      c: entry('Сарыарка.pdf', sary, '2026-12-03') }, '2026-12-21', require('../helper-settings.js'));
    assert.deepEqual(s.market.filter((i) => i.source.label === 'Промстрой').map((i) => i.price), [2]);
    const mine = s.market.filter((i) => i.source.label === 'Сарыарка');
    assert.equal(mine.length, sary.result.items.length);
    assert.equal(mine[0].source.stale, false, 'прайс от 03.12 — действующий: Сарыарка меняет его редко');
    assert.match(mine[0].source.terms, /самовывоз/i);
    assert.equal(s.list.find((x) => x.label === 'Прайс Сарыарка').error, null);
  });

  test('из папки качается только новый прайс Сарыарки', () => {
    const f = (id, name, modifiedTime) => ({ id, name, modifiedTime });
    const plan = SC.plan([f('1', 'Сарыарка 2026-11-01.pdf', '2026-11-01T00:00:00Z'), f('2', 'Сарыарка 2026-12-03.pdf', '2026-12-03T00:00:00Z')], {}, { mcLatestOnly: true });
    assert.deepEqual(plan.download, ['2']);
  });
});
