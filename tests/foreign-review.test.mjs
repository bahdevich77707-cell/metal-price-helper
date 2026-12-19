import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const G = require('../grades-core.js');
const M = require('../match-core.js');
const P = require('../parse-core.js');
const H = require('../helper-core.js');
const Q = require('../quote-core.js');

// Ревью ветки foreign-grades (2026-12-19): находки, которые ломали правила Андрея.
const want = (line) => Object.assign(P.parseLine(line), { text: line });
const base = (o) => Object.assign({ kind: o.key.split(/[-:]/)[0], name: o.key, grade: null, variant: null,
  metal: 'steel', cut: null, special: null, price: 50000, text: o.key }, o);
const mc = (o) => base(Object.assign({ unit: 'т', source: { type: 'mc', label: 'Металл Сервис', date: '2026-12-10', stale: false } }, o));
const offer = (o) => base(Object.assign({ tons: 5, priceNote: null, row: 7, source: { type: 'offer', label: 'ММК', date: '2026-12-03', stale: false } }, o));
const types = (r) => r.variants.map((v) => v.type + ':' + (v.item.grade || '—'));

describe('S355, S235, Q235, Q355 без класса качества', () => {
  test('известная марка, но класс не указан: стандарт есть, аналоги только условные', () => {
    for (const [line, grade] of [['Лист 10 мм S355 - 3 т', 'S355'], ['Лист 10 S235', 'S235'], ['Лист 10 S275', 'S275'], ['Уголок 50х5 Q235', 'Q235'], ['Лист 10 Q355', 'Q355']]) {
      const f = G.find(line);
      assert.equal(f && f.grade, grade, line);
      assert.equal(f.known, true, line);
      assert.ok(G.analogs(grade).length && G.analogs(grade).every((a) => a.degree === 'conditional'), grade);
    }
  });
  test('«S355 J2», «Q355 D» через пробел — это S355J2, Q355D', () => {
    assert.equal(G.find('Лист 10 S355 J2').grade, 'S355J2');
    assert.equal(G.find('Лист 10 Q355 D').grade, 'Q355D');
  });
  test('«Лист 10 мм S355» против МС Ст3сп: не точное, не в расчёте, подсказка про класс', () => {
    const r = M.findFor(want('Лист 10 мм S355 - 3 т'), [], [mc({ key: 'sheet:10 мм', cut: '1,5×6', grade: 'Ст3сп' })]);
    assert.equal(r.mc, null);
    assert.ok(!r.variants.some((v) => v.type === 'exact'), types(r).join());
    assert.match(r.hint, /класс качества не указан/);
  });
});

describe('две марки в строке прайса или заявки', () => {
  test('«S235JR/Ст3сп» в прайсе — точное совпадение для заявки Ст3сп, как было', () => {
    const r = M.findFor(want('Лист 10 мм Ст3сп - 3 т'), [], [mc({ key: 'sheet:10 мм', cut: '1,5×6', grade: P.parseLine('Лист 10 S235JR/Ст3сп').grade })]);
    assert.ok(r.mc, types(r).join());
  });
  test('заявка «Ст3сп/Q235B» против МС Ст3сп — точное', () => {
    const r = M.findFor(want('Лист 10 мм Ст3сп/Q235B - 3 т'), [], [mc({ key: 'sheet:10 мм', cut: '1,5×6', grade: 'Ст3сп' })]);
    assert.ok(r.mc, types(r).join());
  });
});

describe('чёрный лист: иностранная марка, не аналог, скрыта; подсказка «марка не указана» на месте', () => {
  test('«Лист 10 мм Ст3» и СП S355J2 — не показывается (как другие стали у чёрного листа)', () => {
    const r = M.findFor(want('Лист 10 мм Ст3 - 3 т'), [offer({ key: 'sheet:10 мм', cut: '1,5×6', grade: 'S355J2' })], []);
    assert.deepEqual(types(r), []);
  });
  test('«Лист 10 мм» без марки и СП Q235B — аналог рядовой Ст3, подсказка «взята Ст3»', () => {
    const r = M.findFor(want('Лист 10 мм - 3 т'), [offer({ key: 'sheet:10 мм', cut: '1,5×6', grade: 'Q235B' })], []);
    assert.match(r.hint, /Марка в заявке не указана/);
  });
});

describe('мелочи ревью', () => {
  test('одна марка разными написаниями: «A572 GR50» в СП = «A572 Gr.50» в заявке', () => {
    const r = M.findFor(want('Лист 20 мм A572 Gr.50 - 3 т'), [offer({ key: 'sheet:20 мм', cut: '1,5×6', grade: 'A572 GR50' })], []);
    assert.ok(r.offer, types(r).join());
  });
  test('нержавейка «SS304» — не иностранная конструкционная марка', () => {
    assert.equal(G.find('Лист нерж SS304 2 мм'), null);
    assert.equal(G.find('Лист SS316L'), null);
  });
  test('класс арматуры «S500C» — арматура, не иностранная марка', () => {
    assert.equal(G.find('Арматура 12 S500C'), null);
    assert.equal(G.find('Арматура 12 S400C'), null);
  });
  test('номер заявки «187324» — не «бесшовная» труба', () => {
    const r = M.findFor(want('Труба квадратная 90х90х10 заявка 187324 - 2 т'), [], [mc({ key: 'pipe-prof:90×90×10', variant: 'profile' })]);
    assert.ok(r.mc);
  });
});

describe('КП: выбранный аналог виден клиенту', () => {
  const SRC = { type: 'mc', label: 'Прайс МС', date: '2026-12-10', stale: false, fileId: 'fm', fileName: 'metserv.zip', fileUrl: null };
  const items = [{ key: 'sheet:10 мм', kind: 'sheet', name: 'Лист 10 мм', grade: '09Г2С', variant: null, metal: 'steel', cut: '1,5×6',
    special: null, price: 90000, unit: 'т', text: 'Лист г/к 10 мм 09Г2С 1,5×6', source: SRC, fileIdx: 1 }];
  const run = (extra = {}) => H.evaluate({ text: 'Лист 10 мм 1500х6000 Q355D - 3 т', rate: '3,65', today: '2026-12-19',
    sources: { offers: [], mc: items, list: [] }, ...extra });
  test('в строке КП — «Q355D (аналог: 09Г2С)», предупреждение называет аналог марки', () => {
    const id = run().rows[0].variants[0].id;
    const res = run({ edits: { 0: { pick: id } } });
    const kp = Q.build(res, {}, { client: 'Тест', today: '2026-12-19' });
    assert.match(kp.items[0].name, /Q355D \(аналог: 09Г2С\)/);
    assert.ok(kp.warnings.some((w) => /по аналогу марки/.test(w)), kp.warnings.join(' | '));
  });
});
