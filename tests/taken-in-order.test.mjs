import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
const C = require('../catalog-core.js');
const H = require('../helper-core.js');
const P = require('../parse-core.js');
const html = readFileSync(new URL('../helper.html', import.meta.url), 'utf8');

// Андрей 2026-12-21: «не должно быть конфликта, если берём из „Что есть в СП“ и „Выгодных СП“ — подсвечивать, что уже взято».
// Взято — и кнопкой, и когда помощник сам подобрал цену из СП к позиции из письма
describe('что из СП уже в заявке', () => {
  const src = (type, fileId, label) => ({ type, fileId, label, date: '2026-12-21', stale: false });
  const item = (text, price, source, fileIdx, tons) => {
    const p = P.parseLine(text);
    return { key: p.key, kind: p.kind, name: p.name, grade: p.grade, variant: null, metal: 'steel', special: null, cut: null, price, priceNote: null, tons, text, fileIdx, source };
  };
  const sources = { offers: [item('Арматура 12 А500С', 50000, src('offer', 'F', 'СП А'), 3, 5), item('Арматура 14 А500С', 50000, src('offer', 'F', 'СП А'), 4, 5)],
    mc: [item('Арматура 16 А500С', 60000, src('mc', 'M', 'Прайс МС'), 9, null)], market: [], list: [] };
  const run = (text, edits = {}, prices = {}) => H.evaluate({ text, edits, prices, sources, rate: '3,6', region: 'moscow' }).rows;

  test('цену из СП помощник подобрал сам — предложение тоже отмечено взятым', () => {
    const rows = run('Арматура 12 А500С — 3 т');
    assert.equal(rows[0].pickId, null);
    assert.equal(rows[0].usedId, 'F:3');
    assert.deepEqual(C.taken(rows), { 'F:3': [{ id: 0, no: 1, qty: 3, unit: 'т', tons: 3 }] });
  });
  test('взяли кнопкой — отмечено один раз', () => {
    const rows = run('Арматура 12 А500С', { 0: { pick: 'F:3', unit: 'т', qty: '5' } });
    assert.equal(C.taken(rows)['F:3'].length, 1);
  });
  test('позиция по прайсу МС отмечает строку МС; цена вписана вручную — предложение не занято', () => {
    assert.deepEqual(Object.keys(C.taken(run('Арматура 16 А500С — 1 т'))), ['M:9']);
    const manual = H.evaluate({ text: 'Арматура 12 А500С — 3 т', edits: {}, prices: { [P.parseLine('Арматура 12 А500С').key]: '70000' }, sources, rate: '3,6', region: 'moscow' }).rows;
    assert.equal(manual[0].priceFrom, 'mc-manual');
    assert.deepEqual(C.taken(manual), {});
  });
  test('взяли кнопкой, потом вписали свою цену — предложение всё равно взято', () => {
    const rows = H.evaluate({ text: 'Арматура 12 А500С', edits: { 0: { pick: 'F:3', unit: 'т', qty: '5' } }, prices: { [P.parseLine('Арматура 12 А500С').key]: '70000' }, sources, rate: '3,6', region: 'moscow' }).rows;
    assert.equal(rows[0].priceFrom, 'mc-manual');
    assert.deepEqual(Object.keys(C.taken(rows)), ['F:3']);
  });
  test('over: взято из одного предложения больше остатка — на сколько, по всем строкам заявки', () => {
    const t = C.taken(run('Арматура 12 А500С — 3 т\nАрматура 12 А500С — 4,5 т'))['F:3'];
    assert.equal(t.length, 2);
    assert.equal(C.over(t, 5), 2.5);
    assert.equal(C.over(t, 7.5), null);
    assert.equal(C.over(t, null), null, 'остаток не указан — не с чем сравнить');
    assert.equal(C.over(null, 5), null);
  });
  test('страница: номер позиции, фон, штуки не выдаются за тонны, превышение остатка', () => {
    const ctl = html.slice(html.indexOf('function takeControl('), html.indexOf('function renderDealTakes('));
    assert.match(ctl, /✓ в заявке/);
    assert.match(ctl, /поз\. /);
    assert.match(ctl, /row\.unit === 'т'/);
    assert.match(ctl, /CatalogCore\.over\(t, x\.tons\)/);
    assert.match(html, /class="cat-item' \+ \(t && t\.length \? ' is-taken' : ''\)/);
    assert.match(html, /classList\.toggle\('is-taken'/);
  });
});
