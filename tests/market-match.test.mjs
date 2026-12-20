import { test, describe, before } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { psmetXlsx } from './helpers/psmet-book.mjs';
const require = createRequire(import.meta.url);
const H = require('../helper-core.js');
const S = require('../sources-core.js');

// Цена Промстроя у строки заявки — ориентир рынка (Андрей 2026-12-20): только точное совпадение, самая дешёвая,
// надбавка за малый объём по тоннам строки; в расчёт и вход не идёт
let market;
before(async () => {
  const r = await S.parseFile('Промстрой.xlsx', psmetXlsx());
  const cache = { p: { name: 'Промстрой 2026-12-19.xlsx', modifiedTime: '2026-12-19T05:00:00Z', parser: S.PARSER_VERSION, result: r } };
  market = S.summary(cache, '2026-12-20', {}).market;
});

const MC = [{ key: 'sheet:10 мм', kind: 'sheet', name: 'Лист 10 мм', grade: 'Ст3', variant: null, metal: 'steel', cut: null, special: null,
  price: 80000, text: 'Лист 10 Ст3', source: { type: 'mc', label: 'Прайс МС', date: '2026-12-19' } }];
const run = (text, withMarket = true) => H.evaluate({ text, rate: '3,65', today: '2026-12-20',
  sources: { offers: [], mc: MC, list: [], market: withMarket ? market : [] } });
const row0 = (text) => run(text).rows.find((r) => r.metal);

describe('цена Промстроя у строки заявки', () => {
  test('лист 10 Ст3 5 т: цена Промстроя, без надбавки, формат — стандартный; расчёт тот же, что без Промстроя', () => {
    const a = run('Лист 10 мм Ст3 - 5 т'), b = run('Лист 10 мм Ст3 - 5 т', false);
    const r = a.rows[0];
    assert.equal(r.market.price, 1874.68);
    assert.equal(r.market.surcharge, 0);
    assert.equal(r.market.total, 1874.68);
    assert.equal(r.market.cutAssumed, true);
    assert.equal(r.market.supplier, 'Промстрой');
    assert.equal(r.priceFrom, b.rows[0].priceFrom);
    assert.equal(r.entryPerTon, b.rows[0].entryPerTon);
    assert.deepEqual(a.totals, b.totals);
    assert.equal(b.rows[0].market, null);
  });

  test('лист нестандартного раскроя — с листом Промстроя не совпадает', () => {
    assert.equal(row0('Лист 10х1250х2500 Ст3 - 5 т').market, null);
  });

  test('арматура А240 12, 0,05 т — надбавка 200; А500 не берёт строку А240', () => {
    const r = row0('Арматура А240 12 - 0,05 т');
    assert.equal(r.market.price, 1756.44);
    assert.equal(r.market.surcharge, 200);
    assert.equal(r.market.total, 1956.44);
    assert.match(r.market.surchargeText, /\+200 BYN\/т за объём до 0,1 т/);
    assert.equal(row0('Арматура А500С 12 - 5 т').market.price, 1709.32);
  });

  test('оцинкованный и чёрный лист не путаются; оцинковка без покрытия — только «похожее» (правило МС), ориентира нет', () => {
    assert.equal(row0('Лист оцинкованный 1 мм - 2 т').market, null);
    assert.equal(row0('Лист 1 мм Ст3 - 2 т').market, null);
  });

  test('профильная труба: две строки Промстроя — самая дешёвая и вилка', () => {
    const m = row0('Труба профильная 80х80х4 Ст3 - 3 т').market;
    assert.equal(m.price, 1836.13);
    assert.equal(m.from, 1836.13);
    assert.equal(m.to, 1950);
    assert.equal(m.count, 3);
  });

  test('ревью: чёрный круг не берёт оцинкованный; ВГП находится; Ст3 не берёт 09Г2С «По запросу»; швеллер 4 не берёт гнутый', () => {
    assert.equal(row0('Круг 16 Ст3 - 2 т').market, null);
    assert.equal(row0('Труба ВГП 20х2,8 - 2 т').market.price, 1934.44);
    assert.equal(row0('Лист 12 мм Ст3 - 5 т').market, null);
    assert.equal(row0('Швеллер 4 - 2 т').market, null);
  });

  test('без тонн — без надбавки, с подписью', () => {
    const m = row0('Уголок 50х5 Ст3').market;
    assert.equal(m.surcharge, 0);
    assert.equal(m.surchargeText, 'надбавка зависит от объёма');
  });

  test('бухты (не рядовая позиция) в ориентир не идут', () => {
    assert.equal(row0('Арматура А500С 8 - 3 т').market, null);
  });
});
