import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const C = createRequire(import.meta.url)('../catalog-core.js');

// Позиции СП в том виде, в каком их отдаёт SourcesCore.summary (offers)
const src = (label, extra = {}) => ({ type: 'offer', label, date: '2026-12-15', expired: false, fileUrl: 'https://drive.google.com/open?id=f', fileName: label + '.xlsx', ...extra });
const sp = (key, name, price, tons, source, extra = {}) => ({ key, kind: key.split(/[-:]/)[0] === 'pipe' && key.startsWith('pipe-prof') ? 'pipe-prof' : key.split(/[:]/)[0].replace(/-zinc$|-cold$/, ''),
  name, grade: 'Ст3', price, tons, text: 'исходная строка ' + name, cut: null, priceNote: null, source, ...extra });
const MMK = src('СП ММК'), MT = src('СП Металлоторг', { date: '2026-12-01', expired: true });
const OFFERS = [
  sp('sheet:16 мм', 'Лист 16 мм', 63000, 4, MMK),
  sp('sheet:6 мм', 'Лист 6 мм', 62000, 12.4, MMK),
  sp('sheet:6 мм', 'Лист 6 мм', 61000, 3.2, MT),
  sp('sheet-zinc:0,65 мм', 'Лист оцинкованный 0,65 мм', 60060, 0.075, MMK),
  sp('beam:20Б1', 'Двутавр 20Б1', 70000, 5, MT),
  sp('channel:16П', 'Швеллер 16П', null, 2, MT, { priceNote: 'цена за м' })
];

describe('Что есть в СП: виды и позиции', () => {
  test('кнопки — только виды, что есть в СП, с числом позиций, по убыванию; двутавр — «Балка (двутавр)»', () => {
    const r = C.build(OFFERS, {});
    assert.deepEqual(r.kinds.map((k) => [k.id, k.name, k.count]),
      [['sheet', 'Лист', 4], ['beam', 'Балка (двутавр)', 1], ['channel', 'Швеллер', 1]]);
  });

  test('вид не выбран — выбирается самый многочисленный; оцинковка внутри листа', () => {
    const r = C.build(OFFERS, {});
    assert.equal(r.kind, 'sheet');
    assert.equal(r.rows.length, 4);
    assert.ok(r.rows.some((x) => x.name === 'Лист оцинкованный 0,65 мм'));
  });

  test('сортировка: по размеру, при равном — по цене', () => {
    const r = C.build(OFFERS, { kind: 'sheet' });
    assert.deepEqual(r.rows.map((x) => [x.name, x.price]),
      [['Лист оцинкованный 0,65 мм', 60060], ['Лист 6 мм', 61000], ['Лист 6 мм', 62000], ['Лист 16 мм', 63000]]);
  });

  test('размер «6» — лист 6 мм, но не 16 и не 0,65; запятая и точка — одно', () => {
    assert.deepEqual(C.build(OFFERS, { kind: 'sheet', size: '6' }).rows.map((x) => x.name), ['Лист 6 мм', 'Лист 6 мм']);
    assert.deepEqual(C.build(OFFERS, { kind: 'sheet', size: '0.65' }).rows.map((x) => x.name), ['Лист оцинкованный 0,65 мм']);
    assert.equal(C.build(OFFERS, { kind: 'sheet', size: '7' }).rows.length, 0);
  });

  test('строка: поставщик, дата, срок истёк, ссылка, остаток, цена не за тонну', () => {
    const r = C.build(OFFERS, { kind: 'sheet', size: '6' });
    const mt = r.rows.find((x) => x.supplier === 'СП Металлоторг');
    assert.deepEqual([mt.date, mt.expired, mt.tons, mt.fileUrl, mt.grade, mt.text], ['2026-12-01', true, 3.2, 'https://drive.google.com/open?id=f', 'Ст3', 'исходная строка Лист 6 мм']);
    const ch = C.build(OFFERS, { kind: 'channel' }).rows[0];
    assert.equal(ch.price, null);
    assert.equal(ch.priceNote, 'цена за м');
  });

  // Андрей 2026-12-18: в строке — вход в РБ и цена МС; их считает DealsCore по номеру позиции в offers
  test('у строки — номер позиции в offers (idx), чтобы взять вход и МС из DealsCore', () => {
    const r = C.build(OFFERS, { kind: 'sheet', size: '16' });
    assert.equal(r.rows[0].idx, 0);
    assert.equal(C.build(OFFERS, { kind: 'beam' }).rows[0].idx, 4);
  });

  // Андрей 2026-12-18: кнопка «В заявку» — строка без количества (тонны впишет менеджер) и выбор именно этого предложения
  test('строка для заявки — название и марка; id варианта — файл:номер позиции в файле', () => {
    const offers = [sp('sheet:20 мм', 'Лист 20 мм 1,6×3', 45393, 0.77, { ...MMK, fileId: 'F1' }, { grade: 'Ст3сп-5', fileIdx: 7 }),
      sp('beam:20Б1', 'Двутавр 20Б1', 70000, 5, MT, { grade: null, fileIdx: 2 })];
    const [r] = C.build(offers, { kind: 'sheet' }).rows;
    assert.equal(r.line, 'Лист 20 мм 1,6×3 Ст3сп-5');
    assert.equal(r.variantId, 'F1:7');
    const [b] = C.build(offers, { kind: 'beam' }).rows;
    assert.equal(b.line, 'Двутавр 20Б1');
    assert.equal(b.variantId, null, 'нет файла — нечего выбирать, кнопки не будет');
  });

  test('пусто — без ошибок; неизвестный вид — первый по числу', () => {
    assert.deepEqual(C.build([], {}), { kinds: [], kind: null, rows: [] });
    assert.deepEqual(C.build(null, { kind: 'sheet' }), { kinds: [], kind: null, rows: [] });
    assert.equal(C.build(OFFERS, { kind: 'rebar' }).kind, 'sheet');
  });
});

import { readFileSync } from 'node:fs';
const html = readFileSync(new URL('../helper.html', import.meta.url), 'utf8');
describe('блок «Что есть в СП» в помощнике', () => {
  test('свёрнутый блок после «Источников цен»: кнопки видов, поле размера, таблица', () => {
    assert.match(html, /<details[^>]*id="catalog-card"[^>]*>\s*<summary>Что есть в СП <span[^>]*id="catalog-badge"/);
    assert.doesNotMatch(html, /<details[^>]*id="catalog-card"[^>]*\sopen/);
    assert.match(html, /id="catalog-kinds"/);
    assert.match(html, /<input[^>]*id="catalog-size"[^>]*inputmode="decimal"/);
    assert.match(html, /<tbody id="catalog">/);
  });
  test('кнопка «В заявку»: дописывает строку в конец, не сбрасывая правки, выбирает предложение, ставит курсор в количество', () => {
    assert.match(html, /data-take="' \+ x\.idx \+ '"[^>]*>В заявку<\/button>/);
    const take = html.slice(html.indexOf('function takeToOrder('), html.indexOf("$('catalog-kinds').addEventListener"));
    assert.ok(take.length > 0, 'есть takeToOrder');
    assert.doesNotMatch(take, /state\.edits = \{\}/, 'правки заявки не сбрасываются');
    assert.match(take, /editsOf\(id\)\.pick = x\.variantId/);
    assert.match(take, /editsOf\(id\)\.unit = 'т'/, 'единица — тонны: менеджер впишет тонны');
    assert.match(take, /cellSelector\(id, 'qty'\)/);
    assert.match(take, /saveOrder\(\)/);
  });

  test('пересчёт при новых источниках, курсе и при смене вида и размера; вход и МС — из DealsCore', () => {
    assert.match(html, /CatalogCore\.build\(state\.sources\.offers/);
    const deals = html.slice(html.indexOf('function renderDeals('), html.indexOf("$('deal-tons').value"));
    assert.match(deals, /catalogDeals = window\.DealsCore\.build\(state\.sources, rate, S, \{\}\)/);
    assert.match(deals, /renderCatalog\(\)/);
    assert.match(html, /<th class="num">МС, ₽\/т<\/th><th class="num">Вход СП \/ МС, BYN\/т<\/th><\/tr><\/thead>\s*<tbody id="catalog">/);
    assert.match(html, /\$\('catalog-size'\)\.addEventListener\('input'/);
  });
});
