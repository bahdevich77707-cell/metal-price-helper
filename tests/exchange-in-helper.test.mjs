import { test, describe, before } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { makeXlsx } from './helpers/make-xlsx.mjs';
import { bmBook, itogiBook, BM_ROWS } from './helpers/butb-books.mjs';
const require = createRequire(import.meta.url);
const H = require('../helper-core.js');
const S = require('../sources-core.js');

// Ориентир биржи у позиции (Андрей 2026-12-24): цены БУТБ рядом с ПСМ, зелёным; отсрочка и предоплата раздельно,
// крупные (от 20 т) и мелкие (до 20 т) партии раздельно. В расчёт, вход и КП не идёт
const xlsx = (b) => makeXlsx({ [b.sheets[0].name]: b.sheets[0].rows });
let cache;
before(async () => {
  const entry = async (name, book, created) => ({ name, modifiedTime: created, createdTime: created, parser: S.PARSER_VERSION,
    result: await S.parseFile(name, xlsx(book)) });
  // 22.12: только арматура А500С 16 отсрочка (1482) и лист 30 (2218); 23.12 — полная сводка и итоги
  const rows22 = [[1, 'Арматура А500С', 16, ' А500С', 'Франко-склад покупателя', 'Отсрочка', 'BYN', 1482, '-', '-', '-'],
    [2, 'Лист г/к', ' 30,00х2000х6000', ' 09Г2С', 'Франко-склад покупателя', 'Отсрочка', 'BYN', 2218, '-', '-', '-'],
    [3, 'Швеллер', ' 12П', ' Ст3', 'Франко-склад покупателя', 'Отсрочка', 'BYN', 1950, '-', '-', '-']];
  cache = {
    b22: await entry('22.12.2026_BM.xlsx', bmBook({ rows: rows22, date: 46378 }), '2026-12-22T15:00:00Z'),
    b23: await entry('23.12.2026_BM.xlsx', bmBook(), '2026-12-24T11:03:00Z'),
    i23: await entry('23.12.2026_итоги.xlsx', itogiBook(), '2026-12-24T11:03:00Z'),
  };
});

const MC = [{ key: 'rebar:16', kind: 'rebar', name: 'Арматура 16', grade: 'А500С', variant: null, metal: 'steel', cut: null, special: null,
  price: 60000, text: 'Арматура 16 А500С', source: { type: 'mc', label: 'Прайс МС', date: '2026-12-23' } }];
const run = (text, today = '2026-12-24', withExchange = true) => {
  const sources = S.summary(cache, today, {});
  return H.evaluate({ text, rate: '3,65', today, sources: Object.assign({}, sources, { mc: MC, exchange: withExchange ? sources.exchange : [] }) });
};
const row0 = (text, today) => run(text, today).rows.find((r) => r.metal);

describe('биржевые позиции в источниках помощника', () => {
  test('summary().exchange — позиции БУТБ с ключом подбора; в СП, МС и ПСМ не попадают', () => {
    const s = S.summary(cache, '2026-12-24', {});
    assert.ok(s.exchange.length > 20);
    assert.equal(s.offers.length, 0);
    assert.equal(s.market.length, 0);
    const r = s.exchange.find((x) => x.key === 'rebar:16' && x.exchange.type === 'bm' && x.exchange.payment === 'Предоплата');
    assert.equal(r.price, 1412.33);
    assert.equal(r.source.type, 'exchange');
    assert.equal(r.currency, 'BYN/т');
  });

  test('лом, проволока, бухты — не в подбор: у заявки им нет пары', () => {
    const s = S.summary(cache, '2026-12-24', {});
    assert.equal(s.exchange.some((x) => /лом|проволок/i.test(x.text)), false);
    assert.equal(s.exchange.find((x) => /бухт/i.test(x.text)).special, 'в бухтах');
  });
});

describe('ориентир биржи у строки заявки', () => {
  test('арматура 16 А500С: от 20 т — отсрочка 1424 и предоплата 1412,33 отдельно; до 20 т — своя цена', () => {
    const x = row0('Арматура 16 А500С - 5 т').exchange;
    assert.equal(x.date, '2026-12-23');
    const bm = x.segs.find((s) => s.type === 'bm');
    assert.equal(bm.label, 'от 20 т');
    assert.deepEqual(bm.pays.map((p) => [p.payment, p.from, p.to]), [['Отсрочка', 1424, 1424], ['Предоплата', 1412.33, 1412.33]]);
    assert.equal(bm.pays[0].changePct, -3.91); // к сделке 22.12 (1482)
    assert.equal(bm.pays[0].prevDate, '2026-12-22');
    const small = x.segs.find((s) => s.type === 'results');
    assert.equal(small, undefined); // в итогах 23.12 арматуры 16 А500С нет
  });

  test('расчёт от биржи не меняется: цена, вход и итог — как без неё', () => {
    const a = run('Арматура 16 А500С - 5 т'), b = run('Арматура 16 А500С - 5 т', '2026-12-24', false);
    const ra = a.rows.find((r) => r.metal), rb = b.rows.find((r) => r.metal);
    assert.equal(ra.price, rb.price);
    assert.equal(ra.priceFrom, rb.priceFrom);
    assert.deepEqual(a.totals, b.totals);
    assert.equal(rb.exchange, null);
  });

  test('несколько строк биржи на одну позицию — вилка от–до', () => {
    const x = row0('Арматура 12 S500 - 3 т').exchange; // в BM нет; в итогах нет 12 — проверим лист 6 (два марки: 09Г2С и Ст3сп5 — разные)
    assert.equal(x, null);
    const sheet = row0('Лист 6 мм 09Г2С - 3 т').exchange;
    assert.deepEqual(sheet.segs[0].pays.map((p) => [p.payment, p.from, p.count]), [['Отсрочка', 1870, 1]]);
  });

  test('позиции нет в последних торгах — цена последней сделки с её датой, не как сегодняшняя', () => {
    const x = row0('Швеллер 12П Ст3 - 2 т').exchange;
    const p = x.segs[0].pays[0];
    assert.deepEqual([p.from, p.date, p.old], [1950, '2026-12-22', true]);
  });

  test('нет совпадения — ориентира нет, «похожее» не показываем', () => {
    assert.equal(row0('Швеллер 16П - 2 т').exchange, null);
  });

  test('торги старше 4 дней — пометка «устарели»', () => {
    assert.equal(row0('Арматура 16 А500С - 5 т', '2026-12-24').exchange.stale, false);
    assert.equal(row0('Арматура 16 А500С - 5 т', '2026-12-30').exchange.stale, true);
  });
});

test('страница помощника рисует плашку биржи под позицией', async () => {
  const { readFileSync } = await import('node:fs');
  const html = readFileSync(new URL('../helper.html', import.meta.url), 'utf8');
  assert.match(html, /if \(row\.exchange\) out\.push\(exchangeHtml\(row\.exchange\)\)/);
  assert.match(html, /\.v-note\.exch \{[^}]*var\(--ok-bg\)/);
});

test('изменение к сделке старше месяца не показывается — только к недавней', async () => {
  const old = await S.parseFile('22.10.2025_BM.xlsx', xlsx(bmBook({ date: 45952 })));
  const c = Object.assign({}, cache, { old: { name: '22.10.2025_BM.xlsx', modifiedTime: '2025-10-22T15:00:00Z', createdTime: '2025-10-22T15:00:00Z', parser: S.PARSER_VERSION, result: old } });
  const sources = S.summary(c, '2026-12-24', {});
  const lst = sources.exchange.find((x) => x.text.startsWith('Лист г/к 10×1500×6000') && x.exchange.type === 'bm');
  assert.equal(lst.exchange.changePct, null); // прошлая сделка — 22.10.2025
  assert.equal(lst.exchange.prevDate, null);
});
