// Опечатка в прайсе МС (29.12: «ДУ 40 черн 4» — 518 090 вместо ~50 тыс.): не в расчёт и не в индекс динамики
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const SC = require('../sources-core.js');
const Match = require('../match-core.js');
const Parse = require('../parse-core.js');
const D = require('../dynamics-core.js');
const Cat = require('../catalog-core.js');
const Compare = require('../compare-core.js');

const SEC = 'ТРУБЫ ВОДОГАЗОПРОВ. ЧЕРНЫЕ ГОСТ 3262-75';
function item(name, wall, price, extra) {
  const pos = Parse.parseLine('Труба ВГП ' + name.replace('ДУ ', 'Ду').replace(' черн', '') + 'х' + wall, { vgpBySize: false });
  return Object.assign({ key: pos.key, kind: pos.kind, name: pos.name, grade: null, variant: 'vgp', metal: 'steel', price,
    unit: 'теор.т', special: null, cut: null, section: SEC, text: SEC + ': ' + name + ' ' + wall }, extra);
}
const du40 = () => [item('ДУ 40 черн', '3', 50090), item('ДУ 40 черн', '3', 50590), item('ДУ 40 черн', '3,5', 51090),
  item('ДУ 40 черн', '3,5', 52090), item('ДУ 40 черн', '4', 518090), item('ДУ 40 черн', '4', 520090)];

test('цена в 10 раз выше строк того же размера помечается, соседние — нет', () => {
  const items = SC.markTypos(du40());
  assert.deepEqual(items.map((x) => !!x.typoUsual), [false, false, false, false, true, true]);
});

test('заниженная в 10 раз цена тоже помечается; некондиция и честный разброс в 2 раза — нет', () => {
  const items = SC.markTypos([item('ДУ 25 черн', '3', 50000), item('ДУ 25 черн', '3,5', 5000), item('ДУ 25 черн', '4', 52000),
    item('ДУ 25 черн', '5', 104000), item('ДУ 25 черн', '6', 9000, { special: 'неконд' })]);
  assert.deepEqual(items.map((x) => !!x.typoUsual), [false, true, false, false, false]);
});

test('одиночная строка размера сверяется с разделом (порог 8 раз)', () => {
  const base = ['15', '20', '25', '32', '50'].map((d) => item('ДУ ' + d + ' черн', '3', 50000));
  const items = SC.markTypos(base.concat([item('ДУ 65 черн', '4', 250000), item('ДУ 80 черн', '4', 550000)]));
  assert.deepEqual(items.slice(5).map((x) => !!x.typoUsual), [false, true]);
});

test('подбор: цена с опечаткой не идёт в расчёт, у строки подсказка со строкой прайса', () => {
  const want = Object.assign(Parse.parseLine('Труба ВГП 40х4 3 т'), { text: 'Труба ВГП 40х4 3 т' });
  const found = Match.findFor(want, [], SC.markTypos(du40()));
  assert.equal(found.mc, null);
  assert.ok(found.variants.length && found.variants.every((v) => v.type === 'other'), 'предложения видны, выбирает менеджер');
  assert.match(found.hint, /опечатк/);
  assert.match(found.hint, /ДУ 40 черн 4/);
  assert.match(found.hint, /518 090/);
});

test('«Что есть в СП»: цена с опечаткой помечена, в конце списка и без «В заявку»', () => {
  const mc = SC.markTypos(du40()).map((x, i) => Object.assign(x, { fileIdx: i, source: { type: 'mc', fileId: 'f', label: 'МС' } }));
  const rows = Cat.build([], { kind: 'vgp' }, mc).rows;
  const bad = rows.filter((r) => r.typoUsual);
  assert.equal(bad.length, 2);
  assert.ok(bad.every((r) => r.variantId === null));
});

test('сравнение поставщиков не берёт цену с опечаткой', () => {
  const src = (list, type) => list.map((x) => Object.assign({}, x, { source: { type } }));
  const r = Compare.build({ mc: src(SC.markTypos(du40()), 'mc'), ntpz: src([item('ДУ 40 черн', '4', 60000)], 'ntpz') }, 3, { vatDivisor: 1.22, rateScale: 100 }, { kind: Compare.KINDS.filter((k) => k.kind === 'vgp')[0].id });
  assert.ok(r.rows.every((row) => !/40×4/.test(row.size) || !row.cells.mc));
});

test('динамика: изменение больше чем в 2 раза помечено и не входит в индекс', () => {
  const row = (t, price) => ({ section: SEC, text: SEC + ': ' + t, grade: null, special: null, price });
  const r = D.compare([row('ДУ 40 черн 4', 54090), row('ДУ 25 черн 3', 50000), row('ДУ 15 черн 3', 100000)],
    [row('ДУ 40 черн 4', 518090), row('ДУ 25 черн 3', 45000), row('ДУ 15 черн 3', 49000)]);
  const g = r.groups[0];
  assert.deepEqual([g.count, g.up, g.down], [1, 0, 1]);
  assert.equal(Math.round(g.index), -10);
  assert.equal(g.items.filter((x) => x.typo).length, 2);
  assert.equal(r.typos, 2);
});

test('динамика: ровно в 2 раза — ещё не опечатка', () => {
  const row = (price) => ({ section: SEC, text: SEC + ': ДУ 40 черн 4', price });
  assert.equal(D.compare([row(50000)], [row(100000)]).typos, 0);
});

test('сохранённый итог тренда прежнего правила пересчитывается, когда позиции есть', () => {
  const row = (price) => [{ section: SEC, text: SEC + ': ДУ 40 черн 4', price }];
  const archive = { a: { name: 'a', date: '2026-12-25', items: row(50000) },
    b: { name: 'b', date: '2026-12-29', items: row(500000), trend: { prev: '2026-12-25', prevFile: 'a', total: 900 } } };
  assert.equal(D.settleTrend(archive).points[0].total, null);
  archive.a.items = null; archive.a.light = true;
  archive.b.trend = { prev: '2026-12-25', prevFile: 'a', total: 900 };
  assert.equal(D.settleTrend(archive).points[0].total, 900, 'позиций нет — прежний итог остаётся');
});
