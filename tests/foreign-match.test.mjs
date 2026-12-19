import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const M = require('../match-core.js');
const P = require('../parse-core.js');
const V = require('../variants-core.js');

// Иностранные марки в подборе (Андрей, 2026-12-18): исходную марку не подменять, рядовой Ст3 не считать; та же марка — точное
// совпадение; марка-аналог — группа «Аналоги марки», цена только по выбору менеджера.
const want = (line) => Object.assign(P.parseLine(line), { text: line });
const base = (o) => Object.assign({ kind: o.key.split(/[-:]/)[0], name: o.key, grade: null, variant: null,
  metal: 'steel', cut: null, special: null, price: 50000, text: o.key }, o);
const mc = (o) => base(Object.assign({ unit: 'т', source: { type: 'mc', label: 'Металл Сервис', date: '2026-12-10', stale: false } }, o));
const offer = (o) => base(Object.assign({ tons: 5, priceNote: null, row: 7,
  source: { type: 'offer', label: o.label || 'ММК', date: '2026-12-03', stale: false } }, o));
const types = (r) => r.variants.map((v) => v.type + ':' + (v.item.grade || '—'));

describe('иностранная марка в заявке', () => {
  const q = want('Лист 10 мм Q355D - 3 т');
  const items = [mc({ key: 'sheet:10 мм', cut: '1,5×6', grade: '09Г2С', price: 90000 }), mc({ key: 'sheet:10 мм', cut: '1,5×6', grade: 'Ст3сп', price: 70000 })];

  test('рядовой Ст3 не становится: нет точного совпадения и цены в расчёт', () => {
    const r = M.findFor(q, [], items);
    assert.equal(r.mc, null);
    assert.equal(r.offer, null);
    assert.ok(!r.variants.some((v) => v.type === 'exact'), types(r).join(', '));
  });

  test('09Г2С — в группе аналогов, «близкий аналог» и почему; Ст3сп — не аналог Q355D, «другие»', () => {
    const r = M.findFor(q, [], items);
    const a = r.variants.find((v) => v.item.grade === '09Г2С');
    assert.equal(a.type, 'analog');
    assert.match(a.diffs.join(' '), /аналог марки: 09Г2С вместо Q355D — близкий аналог/);
    assert.match(a.diffs.join(' '), /345/);
    assert.equal(r.variants.find((v) => v.item.grade === 'Ст3сп').type, 'other');
  });

  test('подсказка у строки: стандарт, страна, аналоги по степеням; аналог в расчёт сам не идёт', () => {
    const r = M.findFor(q, [], items);
    assert.match(r.hint, /Q355D — GB\/T 1591-2018 \(Китай\)/);
    assert.match(r.hint, /близкий: S355J2.*09Г2С/);
    assert.match(r.hint, /условный: С345/);
    assert.match(r.hint, /выберите/);
  });

  test('та же марка в СП — точное совпадение, цена в расчёт', () => {
    const r = M.findFor(want('Лист 10 мм S355J2 - 3 т'), [offer({ key: 'sheet:10 мм', cut: '1,5×6', grade: 'S355J2', price: 95000 })]);
    assert.ok(r.offer, 'СП с той же маркой — в расчёте');
    assert.equal(r.variants[0].type, 'exact');
  });

  test('в обе стороны: заявка 09Г2С, в СП S355J2 — аналог, не скрыт правилом «чёрный лист — Ст3 или 09Г2С»', () => {
    const r = M.findFor(want('Лист 10 мм 09Г2С - 3 т'), [offer({ key: 'sheet:10 мм', cut: '1,5×6', grade: 'S355J2', price: 95000 })]);
    assert.equal(r.offer, null);
    assert.deepEqual(types(r), ['analog:S355J2']);
  });

  test('марки нет в справочнике — аналог не подбираем, говорим об этом', () => {
    const r = M.findFor(want('Лист 20 Q345R - 1 т'), [], [mc({ key: 'sheet:20 мм', cut: '1,5×6', grade: '09Г2С' })]);
    assert.match(r.hint, /Q345R.*в справочнике её нет — аналог не подбираем, уточните у снабжения/);
    assert.ok(!r.variants.some((v) => v.type === 'analog' || v.type === 'exact'));
  });

  test('Q420 — аналогов нет: «данных мало»', () => {
    const r = M.findFor(want('Лист 20 Q420 - 1 т'), [], [mc({ key: 'sheet:20 мм', cut: '1,5×6', grade: '09Г2С' })]);
    assert.match(r.hint, /аналогов в справочнике нет — данных мало/);
  });

  test('группа «Аналоги марки» после точных и просроченных, в расчёт сама не идёт', () => {
    const view = V.view({ variants: [{ id: 'a', type: 'analog', label: '09Г2С', warnings: [], inCalc: false }] });
    assert.equal(view.groups[0].title, 'Аналоги марки');
    assert.match(view.groups[0].note, /выбор за вами/);
  });
});

describe('выбор аналога менеджером', () => {
  const H = require('../helper-core.js');
  const SRC = { type: 'mc', label: 'Прайс МС', date: '2026-12-10', stale: false, fileId: 'fm', fileName: 'metserv.zip', fileUrl: null };
  const mcItems = [{ key: 'sheet:10 мм', kind: 'sheet', name: 'Лист 10 мм', grade: '09Г2С', variant: null, metal: 'steel', cut: '1,5×6',
    special: null, price: 90000, unit: 'т', text: 'Лист г/к 10 мм 09Г2С 1,5×6', source: SRC, fileIdx: 1 }];
  const run = (extra = {}) => H.evaluate({ text: 'Лист 10 мм 1500х6000 Q355D - 3 т', rate: '3,65', today: '2026-12-18',
    sources: { offers: [], mc: mcItems, list: [] }, ...extra });

  test('сам аналог в расчёт не идёт: цены нет', () => {
    const row = run().rows[0];
    assert.equal(row.price, null);
    assert.equal(row.variants[0].type, 'analog');
  });

  test('выбрал — цена из аналога и предупреждение «взят аналог … вместо Q355D — уточните у клиента»', () => {
    const id = run().rows[0].variants[0].id;
    const row = run({ edits: { 0: { pick: id } } }).rows[0];
    assert.equal(row.price, 90000);
    assert.match(row.pickNote, /Взят аналог марки: 09Г2С вместо Q355D.*уточните у клиента/);
  });
});

describe('бесшовная профильная труба (пример Андрея)', () => {
  test('«Труба квадратная бесшовная 90х90х10» и электросварная профильная из МС — не совпадение', () => {
    const r = M.findFor(want('Труба квадратная бесшовная 90х90х10 - 2 т'), [], [mc({ key: 'pipe-prof:90×90×10', variant: 'profile', grade: null })]);
    assert.equal(r.mc, null);
    assert.ok(!r.variants.some((v) => v.type === 'exact'));
  });
  test('без «бесшовная» — как раньше, совпадение', () => {
    const r = M.findFor(want('Труба квадратная 90х90х10 - 2 т'), [], [mc({ key: 'pipe-prof:90×90×10', variant: 'profile', grade: null })]);
    assert.ok(r.mc);
  });
});
