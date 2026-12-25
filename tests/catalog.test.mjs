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

  // Андрей 2026-12-19: кнопки — все виды, что есть в прайсе МС, даже если в СП их нет; пустой вид — позиции МС (ответить клиенту по рынку)
  const MCSRC = { type: 'mc', label: 'Прайс МС', date: '2026-12-18', fileId: 'M', fileName: 'metserv.zip' };
  const mcIt = (key, name, price, i, extra = {}) => ({ key, kind: key.split(':')[0].replace(/-zinc$/, ''), name, grade: 'Ст3', price, text: 'МС: ' + name,
    source: MCSRC, fileIdx: i, ...extra });
  const MC = [mcIt('beam:20Б1', 'Двутавр 20Б1', 89990, 0), mcIt('beam:16Б1', 'Двутавр 16Б1', 91990, 1), mcIt('sheet:6 мм', 'Лист 6 мм', 58490, 2),
    mcIt('hex:24', 'Шестигранник 24', 120000, 3)];

  test('кнопки: сначала виды из СП по числу, потом виды МС, которых в СП нет, — с нулём', () => {
    const r = C.build(OFFERS.filter((x) => x.kind !== 'beam'), {}, MC);
    assert.deepEqual(r.kinds.map((k) => [k.id, k.count]), [['sheet', 4], ['channel', 1], ['beam', 0], ['hex', 0]]);
    assert.equal(r.kind, 'sheet');
    assert.equal(r.from, 'offer');
  });

  test('вид без СП — позиции МС: источник МС, сортировка по размеру, id варианта МС, строка для заявки', () => {
    const r = C.build(OFFERS.filter((x) => x.kind !== 'beam'), { kind: 'beam' }, MC);
    assert.equal(r.kind, 'beam');
    assert.equal(r.from, 'mc');
    assert.deepEqual(r.rows.map((x) => [x.name, x.price, x.supplier, x.variantId, x.mc]),
      [['Двутавр 16Б1', 91990, 'Прайс МС', 'M:1', true], ['Двутавр 20Б1', 89990, 'Прайс МС', 'M:0', true]]);
    assert.equal(r.rows[0].line, 'Двутавр 16Б1 Ст3');
    assert.equal(C.build([], { kind: 'beam', size: '20' }, MC).rows.length, 1);
  });

  test('в СП вид есть — позиции МС не подмешиваются', () => {
    const r = C.build(OFFERS, { kind: 'sheet' }, MC);
    assert.equal(r.from, 'offer');
    assert.ok(r.rows.every((x) => !x.mc));
  });

  // Андрей 2026-12-19: в СП была только гладкая «Арматура А1 14мм» — кнопка «Арматура» показывала её, рифлёной А500 из МС не было видно.
  // Арматура — две кнопки: рифлёная (А500С, А400, А3, без класса) и гладкая (А1, А240)
  test('арматура: рифлёная и гладкая — разные кнопки; рифлёной нет в СП — цены МС', () => {
    const offers = [sp('rebar:14', 'Арматура 14', 39500, 1.42, MT, { grade: 'А1' })];
    const mc = [mcIt('rebar:12', 'Арматура 12', 52000, 0, { grade: 'кл А3 А400;500' }), mcIt('rebar:10', 'Арматура 10', 60000, 1, { grade: 'кл А1 А240' })];
    const r = C.build(offers, {}, mc);
    assert.deepEqual(r.kinds.map((k) => [k.id, k.name, k.count]),
      [['rebar-smooth', 'Арматура А240 (гладкая)', 1], ['rebar', 'Арматура А500 (рифлёная)', 0]]);
    const ribbed = C.build(offers, { kind: 'rebar' }, mc);
    assert.equal(ribbed.from, 'mc');
    assert.deepEqual(ribbed.rows.map((x) => x.name), ['Арматура 12']);
    assert.deepEqual(C.build(offers, { kind: 'rebar-smooth' }, mc).rows.map((x) => x.name), ['Арматура 14']);
    assert.equal(C.build([sp('rebar:12', 'Арматура 12', 50000, 2, MMK, { grade: null })], {}, []).kinds[0].id, 'rebar', 'без класса — рифлёная (рядовая А500)');
  });

  test('цены МС: неконд и уценка — в конце своего размера, а не первыми как самые дешёвые', () => {
    const mc = [mcIt('rebar:20', 'Арматура 20', 33490, 0, { grade: 'кл А3', special: 'неконд' }), mcIt('rebar:20', 'Арматура 20', 52990, 1, { grade: 'кл А3' }),
      mcIt('rebar:12', 'Арматура 12', 54000, 2, { grade: 'кл А3', special: 'уценка' })];
    assert.deepEqual(C.build([], { kind: 'rebar' }, mc).rows.map((x) => [x.name, x.price]),
      [['Арматура 12', 54000], ['Арматура 20', 52990], ['Арматура 20', 33490]]);
  });

  // Андрей 2026-12-19: вернувшись в список, видеть, что уже взято; тонны править прямо на карточке
  test('taken: какие предложения уже в заявке — по выбору строки (pickId), удалённые не считаются', () => {
    const rows = [{ id: 0, pickId: 'F1:7', qty: 0.77, deleted: false }, { id: 3, pickId: 'F1:7', qty: 2, deleted: false },
      { id: 4, pickId: 'M:1', qty: null, deleted: true }, { id: 5, pickId: null, qty: 1 }];
    assert.deepEqual(C.taken(rows), { 'F1:7': [{ id: 0, no: null, qty: 0.77, unit: null, tons: null }, { id: 3, no: null, qty: 2, unit: null, tons: null }] });
    assert.deepEqual(C.taken(null), {});
  });

  test('summary для полоски: позиции металла, тонны, сумма (если всё с ценой)', () => {
    const r = { rows: [{ status: 'ok', deleted: false }, { status: 'header' }, { status: 'ok', deleted: true }, { status: 'ok', deleted: false }],
      totals: { tons: 6.3, sum: 18420, priced: 2, recognized: 2, noWeight: 0 } };
    assert.deepEqual(C.summary(r), { count: 2, tons: 6.3, sum: 18420 });
    assert.deepEqual(C.summary({ rows: [], totals: { tons: 0, sum: 0, priced: 0, recognized: 0, noWeight: 0 } }), { count: 0, tons: 0, sum: null });
  });

  test('пусто — без ошибок; неизвестный вид — первый по числу', () => {
    assert.deepEqual(C.build([], {}), { kinds: [], kind: null, from: null, rows: [] });
    assert.deepEqual(C.build(null, { kind: 'sheet' }), { kinds: [], kind: null, from: null, rows: [] });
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
    // Андрей 2026-12-19: таблицу приходилось прокручивать вправо до «В заявку» — теперь карточки в две строки, без таблицы
    assert.match(html, /<div class="cat-list" id="catalog"/);
    assert.doesNotMatch(html, /<tbody id="catalog">/);
  });
  test('кнопка «В заявку»: дописывает строку в конец, не сбрасывая правки, выбирает предложение; после — отметка в списке', () => {
    // Андрей 2026-12-19: «Зачем задваивать? Выбрали и всё» — у взятой позиции кнопки нет, только «✓ в заявке» и тонны
    assert.match(html, /\(x\.variantId && x\.price !== null && !\(t && t\.length\) \? '<button class="btn secondary take" type="button" data-take="' \+ x\.idx \+ '">В заявку<\/button>'/);
    const card = html.slice(html.indexOf('function catalogCard('), html.indexOf('function renderCatalog('));
    assert.ok(card.indexOf('cat-main') >= 0 && card.indexOf('takeControl(x, t)') > 0 && card.indexOf('cat-more') > card.indexOf('takeControl(x, t)'), 'кнопка — в первой строке карточки, сравнение — во второй');
    // Андрей 2026-12-19: вход в РБ — на виду, в первой строке рядом с ценой
    assert.ok(card.indexOf('cat-entry') >= 0 && card.indexOf('cat-entry') < card.indexOf('takeControl(x, t)'), 'вход — в первой строке, перед кнопкой');
    const take = html.slice(html.indexOf('function takeToOrder('), html.indexOf('function updateOrderBar('));
    assert.ok(take.length > 0, 'есть takeToOrder');
    assert.doesNotMatch(take, /state\.edits = \{\}/, 'правки заявки не сбрасываются');
    assert.match(take, /editsOf\(id\)\.pick = x\.variantId/);
    assert.match(take, /editsOf\(id\)\.unit = x\.unit \|\| 'т'/, 'единица — из строки: тонны, у сетки м²');
    // Андрей 2026-12-19: количество — сразу тоннаж из СП (остаток), менеджер может поправить
    assert.match(take, /if \(x\.tons !== null\) editsOf\(id\)\.qty = String\(x\.tons\)\.replace\('\.', ','\)/);
    assert.match(take, /renderCatalog\(\)/, 'страница остаётся в списке, позиция отмечена');
    assert.match(take, /saveOrder\(\)/);
  });

  test('полоска заявки внизу и поле тонн на карточке; «В заявку» не уводит страницу', () => {
    assert.match(html, /<div class="order-bar" id="order-bar" role="status" hidden>/);
    assert.match(html, /<button class="btn" type="button" id="order-bar-go">К заявке и КП ↑<\/button>/);
    const take = html.slice(html.indexOf('function takeToOrder('), html.indexOf('function updateOrderBar('));
    assert.doesNotMatch(take, /scrollIntoView/, 'страница остаётся в списке СП');
    const card = html.slice(html.indexOf('function takeControl('), html.indexOf('function catalogCard('));
    assert.match(card, /data-cat-qty="/);
    assert.match(card, /✓ в заявке/);
    assert.doesNotMatch(card, /Ещё раз/);
    const nums = html.slice(html.indexOf('function renderNumbers('), html.indexOf('function renderNumbers(') + 6000);
    assert.match(nums, /updateOrderBar\(r\)/);
    assert.match(html, /\['catalog', 'deals'\]\.forEach/, 'правка тонн и кнопка — в обоих списках');
  });

  // Андрей 2026-12-19: прибыль видна при сборке КП — в таблице КП, итоге КП и полоске заявки; доставка в КП — выбором
  test('прибыль: колонка в КП, строка итога, полоска; доставка — список с «Другое»', () => {
    assert.match(html, /<th class="num">Прибыль, BYN<\/th><\/tr><\/thead>\s*<tbody id="quote-rows">/);
    assert.match(html, /data-label="Прибыль, BYN">' \+ numberOrDash\(x\.profit, 0\)/);
    assert.match(html, /'Прибыль ' \+ fmt\(q\.totals\.profit, 0\) \+ ' BYN'/);
    const bar = html.slice(html.indexOf('function updateOrderBar('), html.indexOf("$('order-bar-go')"));
    assert.match(bar, /quoteOf\(/);
    assert.match(bar, /прибыль/);
    assert.match(html, /<select id="quote-delivery-pick"/);
    assert.match(html, /quoteDeliveryOptions/);
    assert.match(html, /<option value="other"[^>]*>Другое — вписать<\/option>|value="other"' \+ \(dPick === 'other' \? ' selected' : ''\) \+ '>Другое — вписать<\/option>/);
  });

  // Мелочи (2026-12-20): пустые реквизиты — предупреждение на экране; итог с НДС рядом с суммой; «Итого» не повторяется на страницах печати;
  // устаревший текст в «Источниках цен» убран
  test('КП: реквизиты, итог с НДС, «Итого» в печати один раз; текст источников', () => {
    assert.match(html, /Реквизиты компании не заполнены/);
    assert.match(html, /' с НДС ' \+ money2\(q\.totals\.total\)/);
    assert.match(html, /\.qs-table tfoot \{ display: table-row-group; \}/);
    assert.doesNotMatch(html, /Похожее показывается подсказкой, без цены/);
  });

  test('пересчёт при новых источниках, курсе и при смене вида и размера; вход и МС — из DealsCore', () => {
    assert.match(html, /CatalogCore\.build\(state\.sources\.offers/);
    const deals = html.slice(html.indexOf('function renderDeals('), html.indexOf("$('deal-tons').value"));
    assert.match(deals, /catalogDeals = window\.DealsCore\.build\(state\.sources, rate, S, \{\}\)/);
    assert.match(deals, /renderCatalog\(\)/);
    assert.match(html, /CatalogCore\.build\(state\.sources\.offers, \{ kind: catalogKind, size: \$\('catalog-size'\)\.value \}, state\.sources\.mc, localSp\(\)\)/);
    assert.match(html, /В СП нет — цены Металл Сервиса/);
    assert.match(html, /H\.entryByn\(x\.price, catalogFor\.rate, S\)/, 'вход у строк МС — по той же формуле');
    assert.match(html, /\$\('catalog-size'\)\.addEventListener\('input'/);
  });
});

// Андрей 2026-12-21: «сделай выбор в заявку оттуда ещё, так же как и „Что есть в СП“»
describe('«Выгодные СП»: кнопка «В заявку»', () => {
  test('CatalogCore.offerRow — та же строка для заявки, что у «Что есть в СП»; нет такой — null', () => {
    const offers = [
      { kind: 'rebar', key: 'rebar:12', name: 'Арматура 12', text: 'Арматура 12 А500С', grade: 'А500С', price: 50000, tons: 5.2, fileIdx: 7, source: { fileId: 'F', label: 'СП А' } },
      { kind: 'rebar', key: 'rebar:14', name: 'Арматура 14', text: 'Арматура 14 А500С', grade: 'А500С', price: 51000, tons: 3, fileIdx: 8, source: { fileId: 'F', label: 'СП А' } }];
    const x = C.offerRow(offers, 1);
    assert.equal(x.line, 'Арматура 14 А500С');
    assert.equal(x.variantId, 'F:8');
    assert.equal(x.tons, 3);
    const { nums, ...same } = x;
    assert.deepEqual(same, C.build(offers, { kind: 'rebar', size: '14' }).rows[0]);
    assert.equal(C.offerRow(offers, 5), null);
    assert.equal(C.offerRow(null, 0), null);
  });
  test('кнопка — под названием позиции, без новой колонки; отметки обновляются без пересчёта таблицы', () => {
    const deals = html.slice(html.indexOf('function renderDeals('), html.indexOf('function takeControl('));
    assert.match(deals, /<td class="pos">[\s\S]*<div class="deal-take" data-deal="' \+ x\.id \+ '"><\/div><\/td>/);
    assert.match(deals, /renderDealTakes\(\)/);
    assert.match(html, /\$\('deals-card'\)\.open && !\$\('deals'\)\.contains\(document\.activeElement\)\) renderDealTakes\(r\)/);
    assert.match(html, /\(\$\('catalog-card'\)\.open \|\| \$\('deals-card'\)\.open\) && sm\.count > 0/, 'полоска заявки — и при «Выгодных СП»');
  });
});
