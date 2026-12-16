import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const Parse = require('../parse-core.js');
const Match = require('../match-core.js');
const Offer = require('../offer-core.js');
const H = require('../helper-core.js');

// #27: оцинковку клиенты пишут по-разному — «ОЦ», «оц», «цинк.», «с цинковым покрытием».
// Любая такая запись — не чёрный лист: цену чёрного Ст3 ей давать нельзя (ложное совпадение хуже «не найдено»)

const keyOf = (line) => Parse.parseLine(line).key;
const want = (line) => Object.assign({ text: line }, Parse.parseLine(line));
const black = (key, kind) => ({ key, kind, name: 'x', grade: 'Ст3', metal: 'steel', variant: null, cut: null, special: null,
  price: 60000, tons: null, text: 'чёрный ' + key, source: { type: 'mc', label: 'Прайс МС', date: '2026-12-10', stale: false } });

describe('#27: оцинкованный лист по словам клиента — ключ строки', () => {
  const zinc = [
    ['Лист ОЦ 1 мм — 5 т', 'sheet-zinc:1 мм'],
    ['Лист оц 1х1250х2500 — 5 т', 'sheet-zinc:1 мм 1,25×2,5'],
    ['Лист цинк. 1 мм — 5 т', 'sheet-zinc:1 мм'],
    ['Лист с цинковым покрытием 1 мм — 5 т', 'sheet-zinc:1 мм'],
    ['Лист 1 мм ОЦ — 5 т', 'sheet-zinc:1 мм'],
    // уже работало — не сломать
    ['Лист оц. 1 мм — 5 т', 'sheet-zinc:1 мм'],
    ['Лист оцинк. 1 мм — 5 т', 'sheet-zinc:1 мм'],
    ['Лист ГЦ 1 мм — 5 т', 'sheet-zinc:1 мм'],
    ['Лист Zn140 1 мм — 5 т', 'sheet-zinc:1 мм']
  ];
  for (const [line, key] of zinc) {
    test(line + ' → ' + key, () => assert.equal(keyOf(line), key));
  }

  const notZinc = [
    ['Лист 3 мм — 5 т', 'sheet:3 мм'],
    ['Лист г/к 3 мм — 5 т', 'sheet:3 мм'],
    ['Лист 3 мм по оценке клиента — 5 т', 'sheet:3 мм'],
    ['Лист 3 мм отец — 5 т', 'sheet:3 мм']
  ];
  for (const [line, key] of notZinc) {
    test('чёрный лист не задет: ' + line, () => assert.equal(keyOf(line), key));
  }
});

describe('#27: оцинковка не получает цену чёрного листа', () => {
  test('«Лист ОЦ 1 мм» и чёрный лист Ст3 — не совпадение', () => {
    const r = Match.compare(want('Лист ОЦ 1 мм — 5 т'), black('sheet:1 мм', 'sheet'));
    assert.equal(r.level, null);
  });

  test('в заявке цена чёрного Ст3 у «Лист ОЦ 1 мм» не появляется', () => {
    const row = H.evaluate({ text: 'Лист ОЦ 1 мм — 5 т', today: '2026-12-16',
      sources: { offers: [], mc: [black('sheet:1 мм', 'sheet')], list: [] } }).rows[0];
    assert.equal(row.price, null);
    assert.equal(row.priceFrom, null);
  });

  // У уголка, круга и трубы вид «оцинкованный» ключ не различает — его видит match-core по тексту строки. С 2026-12-16
  // оцинкованный — отдельная категория металла: чёрному цена оцинкованного не нужна, и наоборот (не вариант вовсе)
  for (const [line, kind] of [['Уголок оц 50х50х5 — 5 т', 'angle'], ['Круг оц 20 — 5 т', 'round']]) {
    test(line + ' — чёрный прокат не вариант (другая категория)', () => {
      const w = want(line);
      assert.equal(w.kind, kind);
      assert.equal(Match.compare(w, black(w.key, w.kind)).level, null);
    });
  }

  // Труба: в прайсе МС «электросварная» — вид указан. Раньше «цинк.» трактовалось как обычная электросварная и давало совпадение
  test('Труба 57х3 цинк. — чёрная электросварная не вариант (другая категория)', () => {
    const w = want('Труба 57х3 цинк. — 5 т');
    assert.equal(w.kind, 'pipe');
    assert.equal(Match.compare(w, Object.assign(black(w.key, w.kind), { variant: 'es' })).level, null);
  });
});

describe('#27: то же слово в спецпредложении поставщика', () => {
  const book = (rows) => ({ sheets: [{ name: 'Л1', rows: [['Номенклатура', 'Цена'], ...rows] }] });

  test('«Уголок оц» в СП — оцинкованный вид, а не чёрный', () => {
    const it = Offer.parseOffer(book([['Уголок оц 50х50х5', 80000]]), 'СП Тест.xlsx').items[0];
    assert.equal(it.variant, 'zinc');
  });

  test('«Лист ОЦ 1 мм» в СП — ключ оцинкованного листа', () => {
    const it = Offer.parseOffer(book([['Лист ОЦ 1 мм', 80000]]), 'СП Тест.xlsx').items[0];
    assert.equal(it.key, 'sheet-zinc:1 мм');
  });
});

// Покрытие цинка «Z140» (класс по EN 10346: Z100, Z140, Z275…) — это не размер. Раньше «Лист Z140 1 мм» читался как лист толщиной
// 140 мм, а «Лист оцинкованный Z275 …» — толщиной 275 мм, и тонны не считались (покрытие вырезалось только у «Zn140» и «Ц100»)
describe('покрытие цинка Z140: класс покрытия, а не размер', () => {
  const cases = [
    ['Лист Z140 1 мм — 5 т', 'sheet-zinc:1 мм'],
    ['Лист 1 мм Z140 — 5 т', 'sheet-zinc:1 мм'],
    ['Лист Z 140 1 мм — 5 т', 'sheet-zinc:1 мм'],
    ['Лист оцинкованный Z275 0,7х1250х2500 — 3 т', 'sheet-zinc:0,7 мм 1,25×2,5'],
    ['Лист ГЦ Z100 2 мм — 1 т', 'sheet-zinc:2 мм'],
    ['Лист оцинк. Z140 1 мм — 5 т', 'sheet-zinc:1 мм'],
    ['Лист Z275 1,5х1250х2500 — 2 т', 'sheet-zinc:1,5 мм 1,25×2,5']
  ];
  for (const [line, key] of cases) {
    test(line + ' → ' + key, () => {
      const p = Parse.parseLine(line);
      assert.equal(p.key, key);
      assert.notEqual(p.tons, null, 'тонны считаются');
    });
  }

  test('тонны верные: «Лист Z140 1 мм — 5 т» — 5 т', () => assert.equal(Parse.parseLine('Лист Z140 1 мм — 5 т').tons, 5));

  test('покрытие Z140 сверяется с Zn140 в прайсе: то же покрытие — совпадение, другое — нет', () => {
    const z = (text) => ({ key: 'sheet-zinc:1 мм', kind: 'sheet', name: 'x', grade: null, variant: null, metal: 'steel', cut: null, special: null,
      price: 90000, text, source: { type: 'mc', label: 'Прайс МС', date: '2026-12-10', stale: false } });
    const w = want('Лист Z140 1 мм — 5 т');
    assert.equal(Match.compare(w, z('СТАЛЬ ЛИСТОВАЯ ОЦИНКОВАННАЯ: н/обр Zn140 1')).level, 'match');
    const other = Match.compare(w, z('СТАЛЬ ЛИСТОВАЯ ОЦИНКОВАННАЯ: н/обр Zn275 1'));
    assert.equal(other.level, 'similar');
    assert.ok(other.diffs.some((d) => /покрытие Zn275 вместо Zn140/.test(d)), other.diffs.join('; '));
  });

  test('в спецпредложении «Лист Z140 1 мм» — тоже оцинкованный лист толщиной 1 мм', () => {
    const book = { sheets: [{ name: 'Л1', rows: [['Номенклатура', 'Цена'], ['Лист Z140 1 мм', 80000]] }] };
    assert.equal(Offer.parseOffer(book, 'СП Тест.xlsx').items[0].key, 'sheet-zinc:1 мм');
  });

  test('чёрный лист и настоящая толщина 140 мм не задеты', () => {
    assert.equal(Parse.parseLine('Лист 140 мм — 5 т').key, 'sheet:140 мм');
    assert.equal(Parse.parseLine('Лист 3 мм — 5 т').key, 'sheet:3 мм');
    assert.equal(Parse.parseLine('Лист Zn140 1 мм — 5 т').key, 'sheet-zinc:1 мм');
  });
});
