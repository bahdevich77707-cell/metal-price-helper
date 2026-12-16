import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const M = require('../match-core.js');
const P = require('../parse-core.js');
const H = require('../helper-core.js');

// Правило Андрея (2026-12-16): подбор идёт в своей категории металла и ни в какой другой.
//  • чёрный металл (сталь) — только среди чёрного; лист — Ст3 или 09Г2С;
//  • оцинкованный — только среди оцинкованного, нержавейка — только среди нержавейки,
//  • цветные (алюминий, дюраль, латунь, медь, бронза) — только среди цветных.
// Раньше на запрос «Лист 6 мм Ст3» в «других» лезли нержавейка, алюминий и дюраль («нержавейка вместо стали»).
const want = (line) => Object.assign(P.parseLine(line), { text: line });
const item = (o) => Object.assign({ kind: o.key.split(/[-:]/)[0], name: o.key, grade: null, variant: null, metal: 'steel', cut: null,
  special: null, price: 60000, text: o.key, source: { type: 'mc', label: 'Металл Сервис', date: '2026-12-10', stale: false } }, o);
const level = (line, it) => M.compare(want(line), it).level;
const found = (line, items) => M.findFor(want(line), [], items).variants;

describe('чёрный лист: цветные металлы и нержавейка не показываются', () => {
  const sheets = (metal, grade) => item({ key: 'sheet:6 мм', grade, metal, text: 'Лист 6 мм ' + metal });
  const LINE = 'Лист 6 мм Ст3 — 10 т';

  test('нержавейка, алюминий, дюраль, латунь, медь, бронза — вообще не вариант для запроса Ст3', () => {
    for (const metal of ['stainless', 'aluminium', 'duralumin', 'brass', 'copper', 'bronze'])
      assert.equal(level(LINE, sheets(metal, null)), null, metal);
  });

  test('через findFor: в вариантах нет ни одного не-стального предложения', () => {
    const list = ['stainless', 'aluminium', 'duralumin'].map((m) => sheets(m, null)).concat([item({ key: 'sheet:6 мм', grade: 'Ст3' })]);
    const v = found(LINE, list);
    assert.equal(v.length, 1);
    assert.equal(v[0].item.metal, 'steel');
  });

  test('лист: Ст3 и 09Г2С — свои друг для друга (разная марка видна как «другое предложение»)', () => {
    assert.equal(level('Лист 6 мм Ст3 — 10 т', item({ key: 'sheet:6 мм', grade: '09Г2С' })), 'similar');
    assert.equal(level('Лист 6 мм 09Г2С — 10 т', item({ key: 'sheet:6 мм', grade: 'Ст3' })), 'similar');
    assert.equal(level('Лист 6 мм Ст3 — 10 т', item({ key: 'sheet:6 мм', grade: 'Ст3' })), 'match');
  });

  test('лист: другие стали (10ХСНД, Ст45, 65Г) на запрос Ст3 или 09Г2С не показываются', () => {
    for (const g of ['10ХСНД', 'Ст45', '65Г', 'Ст20']) {
      assert.equal(level('Лист 6 мм Ст3 — 10 т', item({ key: 'sheet:6 мм', grade: g })), null, g);
      assert.equal(level('Лист 6 мм 09Г2С — 10 т', item({ key: 'sheet:6 мм', grade: g })), null, g);
    }
  });

  test('запрос без марки — рядовая Ст3: 09Г2С показывается, Ст45 нет', () => {
    assert.equal(level('Лист 6 мм — 10 т', item({ key: 'sheet:6 мм', grade: '09Г2С' })), 'similar');
    assert.equal(level('Лист 6 мм — 10 т', item({ key: 'sheet:6 мм', grade: 'Ст45' })), null);
  });

  test('клиент назвал другую сталь (10ХСНД) — ограничение «Ст3 или 09Г2С» его запрос не режет: остальные марки видны', () => {
    assert.equal(level('Лист 6 мм 10ХСНД — 10 т', item({ key: 'sheet:6 мм', grade: 'Ст45' })), 'similar');
    assert.equal(level('Лист 6 мм 10ХСНД — 10 т', item({ key: 'sheet:6 мм', grade: 'Ст3' })), 'similar');
  });

  test('прайс МС без марки (у листа её не пишут) остаётся рядовой Ст3: точное совпадение не пострадало', () => {
    assert.equal(level('Лист 6 мм Ст3 — 10 т', item({ key: 'sheet:6 мм', grade: null })), 'match');
  });
});

describe('нержавейка ищется только среди нержавейки', () => {
  const LINE = 'Лист нержавеющий AISI 304 2 мм — 1 т';
  const ss = (grade) => item({ key: 'sheet:2 мм', grade, metal: 'stainless' });

  test('чёрный лист и алюминий на запрос нержавейки — не вариант', () => {
    const w = want(LINE);
    assert.equal(w.key, 'sheet:2 мм');
    assert.equal(M.compare(w, item({ key: 'sheet:2 мм', grade: 'Ст3' })).level, null);
    assert.equal(M.compare(w, item({ key: 'sheet:2 мм', metal: 'aluminium' })).level, null);
  });

  test('нержавейка другой марки — аналог (другое предложение), та же марка — совпадение', () => {
    assert.equal(M.compare(want(LINE), ss('AISI 304')).level, 'match');
    const r = M.compare(want(LINE), ss('AISI 321'));
    assert.equal(r.level, 'similar');
    assert.ok(r.diffs.some((d) => /марка AISI 321 вместо AISI 304/.test(d)), r.diffs.join('; '));
  });
});

describe('цветные металлы — только среди цветных', () => {
  const LINE = 'Лист алюминиевый 3 мм — 1 т';
  const nf = (metal) => item({ key: 'sheet:3 мм', metal });

  test('сталь и нержавейка на запрос алюминия — не вариант', () => {
    assert.equal(M.compare(want(LINE), item({ key: 'sheet:3 мм', grade: 'Ст3' })).level, null);
    assert.equal(M.compare(want(LINE), nf('stainless')).level, null);
  });

  test('дюраль, латунь, медь, бронза и сам алюминий — в категории цветных: показываются как аналоги', () => {
    for (const metal of ['duralumin', 'brass', 'copper', 'bronze'])
      assert.equal(M.compare(want(LINE), nf(metal)).level, 'similar', metal);
  });
});

describe('оцинкованный — только среди оцинкованного', () => {
  test('оцинкованный уголок и чёрный — разные категории: ни одно не вариант для другого', () => {
    const w = want('Уголок оц 50х50х5 — 5 т');
    const black = item({ key: w.key, grade: 'Ст3' });
    assert.equal(M.compare(w, black).level, null);
    const zinc = item({ key: w.key, variant: 'zinc', grade: 'Ст3' });
    assert.notEqual(M.compare(want('Уголок 50х50х5 Ст3 — 5 т'), zinc).level, 'match');
    assert.equal(M.compare(want('Уголок 50х50х5 Ст3 — 5 т'), zinc).level, null);
  });

  test('оцинкованная труба и чёрная электросварная — разные категории', () => {
    const w = want('Труба 57х3 цинк. — 5 т');
    assert.equal(M.compare(w, item({ key: w.key, variant: 'es', grade: 'Ст3' })).level, null);
  });

  test('оцинкованный лист — по-прежнему только среди оцинкованного листа с тем же покрытием', () => {
    const z = item({ key: 'sheet-zinc:1 мм', text: 'ОЦИНК Zn140', cut: null });
    assert.equal(M.compare(want('Лист оцинкованный 1 мм Zn140 — 5 т'), z).level, 'match');
  });
});

describe('в строке заявки — только своя категория', () => {
  const SRC = { type: 'mc', label: 'Прайс МС', date: '2026-12-10', stale: false, fileId: 'f1', fileName: 'x.zip', fileUrl: 'https://drive.google.com/open?id=f1' };
  let i = 0;
  const it = (extra) => Object.assign({ key: 'sheet:6 мм', kind: 'sheet', name: 'Лист 6 мм', grade: 'Ст3', variant: null, metal: 'steel', cut: null,
    special: null, price: 60000, priceNote: null, tons: null, text: 'Лист 6 мм', source: SRC, fileIdx: i++ }, extra);

  test('для чёрного листа в блоке подбора нет нержавейки, алюминия и дюрали; чужие марки стали не показаны; Ст3 и 09Г2С — есть', () => {
    const mc = [it({ grade: 'Ст3', price: 60000 }), it({ grade: '09Г2С', price: 66000 }), it({ grade: null, metal: 'stainless', price: 200000 }),
      it({ grade: null, metal: 'aluminium', price: 300000 }), it({ grade: null, metal: 'duralumin', price: 320000 }), it({ grade: '65Г', price: 70000 })];
    const row = H.evaluate({ text: 'Лист 6 мм Ст3 — 10 т', rate: '3,65', today: '2026-12-16', sources: { offers: [], mc, list: [] } }).rows[0];
    assert.deepEqual(row.variants.map((v) => [v.type, v.grade, v.price]), [['exact', 'Ст3', 60000], ['other', '09Г2С', 66000]]);
    assert.equal(row.price, 60000);
  });
});
