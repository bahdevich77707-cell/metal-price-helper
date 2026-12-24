import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const M = require('../mechel-core.js');
const H = require('../helper-core.js');
const V = require('../variants-core.js');
const SC = require('../sources-core.js');
const C = require('../compare-core.js');

// Андрей 2026-12-24: «мечел сервис бел спецпредложение от 25.12.2026.xlsx» — «не разобран»: шапки нет, позиция — одна ячейка
// «название; размер; … - остаток - цена», цена BYN/т без НДС; у двутавров — «по запросу ниже рынка» в соседней ячейке.
// Книга перепечатана с образца (строки как в файле, пустые ячейки — null)
const ROWS = [
  [null, 'Мечел сервис Бел ( беларусь Минск) ', null, null, null],
  [null, 'Полоса СТ3СП-2; 10х50; 2ГП; без т/о; ГОСТ 103-2006; ГОСТ 535-2005  - 16,660тн - 2150'],
  [null, 'Полоса СТ3СП-2; 6х60х6000; МД; 2ГП, без т/о; ГОСТ 103-2006; ГОСТ 535-2005  - 13,340тн - 1900'],
  [],
  [null, 'Двутавр С255-12; 50Ш1х12000; МД; (теор.вес); ГОСТ 35087-2024; ГОСТ 27772-2021', null, null, null, null, null, null, null, 'по запросу ниже рынка '],
  [null, 'Двутавр С355-13; 20К1х12000; МД; (теор.вес); ГОСТ 35087-2024; ГОСТ 27772-2021', null, null, null, null, null, null, null, 'по запросу ниже рынка '],
  [null, 'Швеллер С255-12; 27Ух12000; МД; ГОСТ 8240-97; ГОСТ 27772-2021 - 1 шт. - 3800'],
  [null, 'Швеллер С255-12; 20Ух12000; МД; ГОСТ 8240-97; ГОСТ 27772-2021 - 5,250тн - 3800'],
  [null, 'Арматура АI-СТ3СП; ф10х11700; МД; ГОСТ 5781-82  - 0,255тн - 1500'],
  [null, 'Арматура А240; ф22х11700; МД; ГОСТ 34028-2016  - 1,945тн - 1500']
];
const BOOK = { sheets: [{ name: 'Лист1', rows: ROWS }] };
const FILE = 'мечел сервис бел спецпредложение от 25.12.2026.xlsx';

describe('СП Мечел Сервис Бел: разбор', () => {
  const r = M.parseMechel(BOOK, FILE);
  const by = (key) => r.items.find((i) => i.key === key);

  test('узнаётся по содержимому, не по имени файла', () => {
    assert.equal(M.isMechel(BOOK), true);
    assert.equal(M.isMechel({ sheets: [{ rows: [['Номенклатура', 'Цена']] }] }), false);
  });

  test('все позиции, дата из имени файла, поставщик и условия', () => {
    assert.equal(r.items.length, 8);
    assert.equal(r.skipped, 0);
    assert.equal(r.date, '2026-12-25');
    assert.equal(r.supplier, 'Мечел Сервис Бел');
    assert.equal(r.offer, true);
  });

  test('цена и остаток из конца строки, BYN/т', () => {
    assert.deepEqual([by('strip:50×10').price, by('strip:50×10').tons, by('strip:50×10').currency], [2150, 16.66, 'BYN/т']);
    assert.deepEqual([by('rebar:22').price, by('rebar:22').tons, by('rebar:22').grade], [1500, 1.945, 'А240']);
  });

  test('«С255-12; 50Ш1х12000» — двутавр 50Ш1, сталь С255 (не двутавр №12)', () => {
    const b = by('beam:50Ш1');
    assert.ok(b, r.items.map((i) => i.key).join(', '));
    assert.equal(b.grade, 'С255');
    assert.ok(by('beam:20К1'));
    assert.ok(!r.items.some((i) => /^beam:1[23]$/.test(i.key)));
  });

  test('«по запросу ниже рынка» — позиция без цены с пометкой', () => {
    const b = by('beam:50Ш1');
    assert.equal(b.price, null);
    assert.equal(b.onRequest, true);
    assert.match(b.requestNote, /по запросу — цена ниже рынка/);
  });

  test('швеллер 27У и 20У; остаток в штуках — текстом, не тоннами', () => {
    const c = by('channel:27У');
    assert.deepEqual([c.price, c.tons, c.stockText], [3800, null, 'остаток 1 шт.']);
    assert.equal(by('channel:20У').tons, 5.25);
  });
});

describe('СП Мечел Сервис Бел: источники', () => {
  const xlsx = async () => {
    const { makeXlsx } = await import('./helpers/make-xlsx.mjs');
    return (rows) => makeXlsx({ 'Лист1': rows });
  };

  test('summary: «СП Мечел Сервис Бел», в sources.market с offer, не «устаревает»', () => {
    const cache = { f1: { name: FILE, modifiedTime: '2026-12-24T14:36:22Z', parser: SC.PARSER_VERSION, result: { kind: 'market', result: M.parseMechel(BOOK, FILE), error: null } } };
    const s = SC.summary(cache, '2027-02-20', {});
    assert.equal(s.list[0].label, 'СП Мечел Сервис Бел');
    assert.equal(s.list[0].stale, false);
    assert.equal(s.offers.length, 0);
    assert.equal(s.market.length, 8);
    assert.equal(s.market[0].source.offer, true);
    assert.equal(s.market[0].source.label, 'Мечел Сервис Бел');
  });

  test('parseFile: настоящий .xlsx не «не разобран», а СП белорусского поставщика', async () => {
    const make = await xlsx();
    const parsed = await SC.parseFile(FILE, make(ROWS));
    assert.equal(parsed.kind, 'market');
    assert.equal(parsed.error, null);
  });
});

describe('СП Мечел Сервис Бел: в заявке', () => {
  const sources = () => {
    const cache = { f1: { name: FILE, modifiedTime: '2026-12-24T14:36:22Z', parser: SC.PARSER_VERSION, result: { kind: 'market', result: M.parseMechel(BOOK, FILE), error: null } },
      fp: { name: 'Промстрой 2026-12-24.xlsx', modifiedTime: '2026-12-24T08:00:00Z', parser: SC.PARSER_VERSION, result: { kind: 'market', error: null, result: { supplier: 'Промстрой', date: '2026-12-24', items: [
        { supplier: 'Промстрой', key: 'strip:50×10', kind: 'strip', name: 'Полоса 50×10', grade: 'Ст3сп', variant: null, metal: 'steel', special: null, cut: null, price: 2300, currency: 'BYN/т', text: 'Полоса: 50х10', group: 'long' }] } } } };
    return SC.summary(cache, '2026-12-24', {});
  };
  const run = (text, edits = {}) => H.evaluate({ text, rate: '3,65', today: '2026-12-24', edits, sources: sources() });

  test('полоса: строка «СП Мечел Сервис Бел» у позиции, сама в расчёт не идёт; ПСМ — отдельно', () => {
    const row = run('Полоса 10х50 Ст3 - 5 т').rows[0];
    assert.equal(row.priceFrom, null);
    assert.equal(row.localOffers.length, 1);
    assert.deepEqual([row.localOffers[0].supplier, row.localOffers[0].total, row.localOffers[0].onRequest], ['Мечел Сервис Бел', 2150, false]);
    assert.equal(row.market.supplier, 'Промстрой', 'Мечел не подменяет ПСМ');
    assert.equal(row.market.total, 2300);
    const g = V.view(row).groups.find((x) => x.type === 'local');
    assert.ok(g.items.some((i) => i.label === 'Мечел Сервис Бел' && i.canPick));
  });

  test('взяли Мечел в расчёт: вход = цена BYN без НДС, без курса и доставки', () => {
    const row0 = run('Полоса 10х50 Ст3 - 5 т').rows[0];
    const r = run('Полоса 10х50 Ст3 - 5 т', { 0: { pick: row0.localOffers[0].id } }), row = r.rows[0];
    assert.equal(row.priceFrom, 'local');
    assert.equal(row.entryPerTon, 2150);
    assert.match(row.supplierNote, /Мечел Сервис Бел: спецпредложение, самовывоз, Минск/);
  });

  test('двутавр «по запросу»: строка без цены и без кнопки, в списке — «по запросу (ниже рынка)»', () => {
    const row = run('Двутавр 50Ш1 С255 - 3 т').rows[0];
    assert.equal(row.price, null);
    assert.equal(row.localOffers.length, 1);
    assert.equal(row.localOffers[0].onRequest, true);
    assert.equal(row.localOffers[0].id, null);
    const it = V.view(row).groups.find((x) => x.type === 'local').items[0];
    assert.equal(it.priceText, 'по запросу (ниже рынка)');
    assert.equal(it.canPick, false);
    assert.ok(it.warnings.some((w) => /По запросу — цена ниже рынка/.test(w)), it.warnings.join('\n'));
  });

  test('швеллер 27У: остаток в штуках виден у предложения', () => {
    const row = run('Швеллер 27У - 1 т').rows[0];
    const it = V.view(row).groups.find((x) => x.type === 'local').items[0];
    assert.equal(it.stockText, 'остаток 1 шт.');
  });

  test('сравнение поставщиков: Мечел — своя колонка, не ПСМ', () => {
    const r = C.build(sources(), 3.65, { dealsDeliveryPct: 5 }, { kind: 'strip', size: '' });
    const row = r.rows.find((x) => /50×10/.test(x.size));
    assert.ok(row, JSON.stringify(r.rows.map((x) => x.size)));
    assert.equal(row.cells.mechel.price, 2150);
    assert.equal(row.cells.psm.price, 2300);
  });
});
