import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const C = require('../compare-core.js');
const S = require('../helper-settings.js');
const html = readFileSync(new URL('../suppliers.html', import.meta.url), 'utf8');

const it = (label, type, size, price, extra = {}) => ({ key: 'pipe-prof:' + size, kind: 'pipe-prof', grade: 'Ст3', variant: 'profile', metal: 'steel', special: null, cut: null,
  price, text: 'Труба профильная ' + size, source: { type, label, date: '2026-12-21' }, ...extra });
const mc = (s, p, e) => it('Прайс МС', 'mc', s, p, e), nt = (s, p, e) => it('НТПЗ', 'ntpz', s, p, e);
const psm = (s, p, e) => it('Промстрой', 'market', s, p, e), sary = (s, p, e) => it('Сарыарка', 'market', s, p, e);
const build = (src, opts = {}) => C.build({ mc: [], ntpz: [], market: [], ...src }, 3.65, S, { kind: 'pipe-prof', ...opts });

describe('сравнение поставщиков', () => {
  test('рубли приведены к входу в РБ без НДС с доставкой, белорусские цены — как есть; самая дешёвая отмечена', () => {
    const r = build({ mc: [mc('80×40×3', 50000)], ntpz: [nt('80×40×3', 60000)], market: [psm('80×40×3', 2005), sary('80×40×3', 1720)] });
    assert.equal(r.rows.length, 1);
    const c = r.rows[0].cells;
    // 50000 / 1,22 = 40983,61 × 3,65 / 100 = 1495,90; + 5 % = 1570,70
    assert.equal(Math.round(c.mc.value), 1571);
    assert.equal(c.mc.rub, 50000);
    assert.equal(c.psm.value, 2005);
    assert.equal(c.saryarka.value, 1720);
    assert.deepEqual(r.rows[0].best, ['mc']);
    assert.equal(r.wins.mc, 1);
    assert.equal(r.rows[0].spreadPct, 27.6);
  });

  test('только позиции, которые есть хотя бы у двух', () => {
    const r = build({ mc: [mc('80×40×3', 50000), mc('90×90×3', 50000)], market: [sary('80×40×3', 1720)] });
    assert.deepEqual(r.rows.map((x) => x.size), ['80×40×3']);
    assert.equal(r.single, 1);
  });

  test('стороны в другом порядке — та же труба', () => {
    assert.equal(build({ mc: [mc('150×100×4', 50000)], market: [sary('100×150×4', 1710)] }).rows.length, 1);
  });

  test('по ТУ — рядом, но самой дешёвой не считается и вторым поставщиком не делает', () => {
    const tu = sary('80×40×3', 1000, { text: 'Трубы ТУ (Ст08): 80х40х3' });
    const r = build({ mc: [mc('80×40×3', 50000)], market: [sary('80×40×3', 1720), tu] });
    assert.equal(r.rows[0].cells.saryarka.value, 1720);
    assert.equal(r.rows[0].cells.saryarka.tu, 1000);
    assert.deepEqual(r.rows[0].best, ['mc']);
    assert.equal(build({ mc: [mc('80×40×3', 50000)], market: [tu] }).rows.length, 0);
  });

  test('другая сталь — отдельная строка; уценка, нержавейка и цинк не участвуют', () => {
    const r = build({ mc: [mc('80×40×3', 50000), mc('80×40×3', 60000, { grade: '09Г2С' }), mc('80×40×3', 100, { special: 'неконд' }),
      mc('80×40×3', 100, { metal: 'stainless' }), mc('80×40×3', 100, { variant: 'zinc' }), mc('80×40×3', 100, { text: 'ТРУБЫ: 80 НН 3' })],
    market: [psm('80×40×3', 2005), psm('80×40×3', 2300, { grade: '09Г2С' })] });
    assert.deepEqual(r.rows.map((x) => [x.grade, x.cells.mc.rub]), [['Ст3', 50000], ['09Г2С', 60000]]);
  });

  test('у поставщика несколько строк — самая дешёвая и их число', () => {
    const c = build({ mc: [mc('80×40×3', 52000), mc('80×40×3', 50000)], market: [sary('80×40×3', 1720)] }).rows[0].cells.mc;
    assert.deepEqual([c.rub, c.count], [50000, 2]);
  });

  test('курса нет — рублёвых цен нет, победителя среди одних белорусских не объявляем', () => {
    const r = C.build({ mc: [mc('80×40×3', 50000)], ntpz: [], market: [psm('80×40×3', 2005), sary('80×40×3', 1720)] }, null, S, { kind: 'pipe-prof' });
    assert.equal(r.rows[0].cells.mc.value, null);
    assert.equal(r.rows[0].cells.mc.rub, 50000);
    assert.deepEqual(r.rows[0].best, []);
  });

  test('поиск по размеру и порядок по размеру', () => {
    const src = { mc: [mc('100×100×4', 1e4), mc('40×40×2', 1e4)], market: [sary('100×100×4', 1710), sary('40×40×2', 1850)] };
    assert.deepEqual(build(src).rows.map((x) => x.size), ['40×40×2', '100×100×4']);
    assert.deepEqual(build(src, { size: '40 2' }).rows.map((x) => x.size), ['40×40×2']);
  });

  test('цены равны — дешёвые оба', () => {
    assert.deepEqual(build({ market: [psm('80×40×3', 1720), sary('80×40×3', 1720)] }).rows[0].best, ['psm', 'saryarka']);
  });
});

describe('страница сравнения', () => {
  test('четыре поставщика, виды труб, без индексации; порядок скриптов', () => {
    assert.deepEqual(C.SUPPLIERS.map((s) => s.title), ['МС', 'НТПЗ', 'ПСМ', 'Сарыарка']);
    assert.deepEqual(C.KINDS.map((k) => k.kind), ['pipe-prof', 'vgp', 'pipe']);
    assert.match(html, /noindex/);
    assert.match(html, /saryarka-core\.js[\s\S]*sources-core\.js[\s\S]*helper-core\.js[\s\S]*compare-core\.js/);
  });
  test('помощник ведёт на страницу', () => {
    assert.match(readFileSync(new URL('../helper.html', import.meta.url), 'utf8'), /href="suppliers\.html"/);
  });
});
