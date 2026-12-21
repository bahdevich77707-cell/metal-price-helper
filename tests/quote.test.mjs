import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const Q = require('../quote-core.js');
const H = require('../helper-core.js');
const SETTINGS = require('../helper-settings.js');

const TODAY = '2026-12-15';
// Заявка через настоящее ядро помощника: курс 3,65, Москва, цены вписаны вручную
const evaluate = (text, prices, extra = {}) => H.evaluate({ text, prices, rate: '3,65', region: 'moscow', today: TODAY, ...extra });
const opts = (extra = {}) => ({ client: 'Стройтрест', today: TODAY, ...extra });

// 15 т листа 10 мм: доставка 80 BYN/т; 92 000 ₽/т с НДС → 75 409,84 → 2 752,46 → +80 = 2 832,46 → вход 2 832
// Ключ цены позиции — как его даёт ядро
const keyOf = (line) => H.evaluate({ text: line }).rows[0].key;
const ONE = 'Лист 10 мм 1,5×6 — 15 т';
const TWO = 'Лист 12 мм 1,5×6 — 5 т';
const ONE_PRICE = { [keyOf(ONE)]: '92000' };
const BOTH_PRICE = { ...ONE_PRICE, [keyOf(TWO)]: '90000' };

describe('QuoteCore.build: цена клиенту = вход + наценка, до 10 BYN/т', () => {
  test('наценка по умолчанию 10 % на вход строки; округление до 10; сумма по тоннам', () => {
    const r = evaluate(ONE, ONE_PRICE);
    const row = r.rows[0];
    assert.equal(row.entryPerTon, 2832);
    const q = Q.build(r, {}, opts());
    assert.equal(q.markupPct, 10);
    assert.equal(q.rows.length, 1);
    const x = q.rows[0];
    // 2 832 × 1,10 = 3 115,20 → 3 120
    assert.equal(x.entry, 2832);
    assert.equal(x.markupPct, 10);
    assert.equal(x.price, 3120);
    assert.equal(x.sum, 46800);
    assert.equal(x.included, true);
    assert.equal(x.why.replace(/ /g, ' '), 'Вход 2 832 + 10 % = 3 115,2 → 3 120 BYN/т');
    // НДС 20 % (2026-12-17): 46 800 × 0,2 = 9 360; всего 56 160
    // Прибыль (Андрей 2026-12-19): (цена клиенту − вход) × тонны = (3 120 − 2 832) × 15 = 4 320; маржа — от продажи: 4 320 / 46 800 = 9,2 %
    assert.equal(x.profit, 4320);
    assert.deepEqual(q.totals, { tons: 15, sum: 46800, vat: 9360, total: 56160, count: 1, profit: 4320, margin: 9.2, marketCount: 0, marketAbove: 0 });
  });

  test('округление — всегда вверх до 10: наценка не ниже заданной; ровное число не трогается', () => {
    assert.equal(Q.clientPrice(2350, 10, 10), 2590); // 2 585 → 2 590
    assert.equal(Q.clientPrice(2340, 10, 10), 2580); // 2 574 → 2 580, а не 2 570
    assert.equal(Q.clientPrice(2341, 10, 10), 2580); // 2 575,1 → 2 580
    assert.equal(Q.clientPrice(1000, 12.5, 10), 1130); // 1 125 → 1 130
    assert.equal(Q.clientPrice(2300, 10, 10), 2530); // ровно 2 530 — без шума плавающей точки
    assert.equal(Q.clientPrice(1000, 0, 10), 1000);
    for (let e = 1000; e < 4000; e += 7) assert.ok(Q.clientPrice(e, 10, 10) >= e * 1.1 - 1e-9, 'наценка ниже 10 % у входа ' + e);
  });

  test('сумма — до копейки: цена кратна 10, тонны в 3 знака', () => {
    const r = evaluate('Лист 10 мм 1,5×6 — 1,234 т', ONE_PRICE);
    const x = Q.build(r, {}, opts()).rows[0];
    assert.equal(x.sum, Math.round(x.price * 1.234 * 100) / 100);
  });

  test('общая наценка заявки и своя у строки; своя ниже минимума — подсвечивается, но разрешена', () => {
    const r = evaluate(ONE + '\n' + TWO, BOTH_PRICE);
    const q = Q.build(r, { markup: '15', rows: { 1: { markup: '8' } } }, opts());
    assert.equal(q.rows[0].markupPct, 15);
    assert.equal(q.rows[0].markupOwn, false);
    assert.equal(q.rows[0].low, false);
    assert.equal(q.rows[1].markupPct, 8);
    assert.equal(q.rows[1].markupOwn, true);
    assert.equal(q.rows[1].low, true);
    assert.equal(q.rows[1].lowText, 'ниже минимальной наценки');
    assert.ok(q.warnings.includes('Наценка ниже минимальной (10 %) у 1 поз.'));
    // Наценка с запятой — как пишет менеджер
    assert.equal(Q.build(r, { markup: '12,5' }, opts()).markupPct, 12.5);
  });

  test('наценка не число: у заявки — берётся 10 % с предупреждением, у строки — общая', () => {
    const r = evaluate(ONE, ONE_PRICE);
    const q = Q.build(r, { markup: 'много' }, opts());
    assert.equal(q.markupPct, 10);
    assert.equal(q.markupBad, true);
    assert.ok(q.warnings.includes('Наценка заявки не похожа на число — взята 10 %'));
    const own = Q.build(r, { markup: '12', rows: { 0: { markup: '1o' } } }, opts()).rows[0];
    assert.equal(own.markupPct, 12);
    assert.equal(own.markupBad, true);
  });

  test('менеджер снимает позицию с КП: она видна, но в итог и печать не идёт', () => {
    const r = evaluate(ONE + '\n' + TWO, BOTH_PRICE);
    const q = Q.build(r, { rows: { 0: { off: true } } }, opts());
    assert.equal(q.rows.length, 2);
    assert.equal(q.rows[0].included, false);
    assert.deepEqual(q.items.map((x) => x.id), [1]);
    assert.equal(q.items[0].no, 1);
    assert.equal(q.totals.count, 1);
    assert.equal(q.totals.sum, q.items[0].sum);
  });

  test('без цены, без курса, без веса — в КП не идёт, с причиной; не металл и удалённые не показываются', () => {
    const text = 'Лист 10 мм 1,5×6 — 15 т\nЛист 12 мм — 3 листа\nБетон М300 — 5 м3\nЛист 14 мм 1,5×6 — 2 т\nСетка кладочная — 10 шт';
    const r = evaluate(text, { ...ONE_PRICE, [keyOf('Лист 14 мм 1,5×6 — 2 т')]: '90000', [keyOf('Лист 12 мм — 3 листа')]: '90000' },
      { edits: { 3: { deleted: true } } });
    const q = Q.build(r, {}, opts());
    const byId = Object.fromEntries(q.rows.map((x) => [x.id, x]));
    assert.deepEqual(Object.keys(byId).map(Number), [0, 1, 4]);
    assert.equal(byId[0].available, true);
    assert.equal(byId[1].available, false);
    assert.equal(byId[1].reason, 'нет веса');
    assert.equal(byId[4].available, false);
    assert.equal(byId[4].included, false);
    assert.equal(byId[4].reason, 'нет цены');
    const noRate = Q.build(evaluate(ONE, ONE_PRICE, { rate: '' }), {}, opts()).rows[0];
    assert.equal(noRate.available, false);
    assert.equal(noRate.reason, 'нет курса');
  });

  test('название позиции — как в таблице для снабжения; количество — как в заявке', () => {
    const line = 'Двутавр 30Б2 (12м) С245 ГОСТ 27772-2021 — 24 м';
    const r = evaluate(line, { [keyOf(line)]: '95000' });
    const x = Q.build(r, {}, opts()).rows[0];
    assert.match(x.name, /^Двутавр 30Б2 \(12 м\) С245 ГОСТ 27772-2021$/);
    assert.equal(x.qtyText, '24 м');
  });

  test('дата КП, срок действия по умолчанию 3 дня и свой; кривой срок — по умолчанию с предупреждением', () => {
    const r = evaluate(ONE, ONE_PRICE);
    const q = Q.build(r, {}, opts());
    assert.equal(q.days, 3);
    assert.equal(q.date, '15.12.2026');
    assert.equal(q.validUntil, '18.12.2026');
    assert.equal(q.validText, 'действительно до 18.12.2026 (3 дня)');
    assert.equal(Q.build(r, { days: '20' }, opts()).validUntil, '04.01.2027');
    assert.equal(Q.build(r, { days: '1' }, opts()).validText, 'действительно до 16.12.2026 (1 день)');
    assert.equal(Q.build(r, { days: '5' }, opts()).validText, 'действительно до 20.12.2026 (5 дней)');
    const bad = Q.build(r, { days: '0' }, opts());
    assert.equal(bad.days, 3);
    assert.ok(bad.warnings.includes('Срок действия — целое число дней, от 1; взято 3'));
  });

  test('клиент не указан — предупреждение; нечего класть в КП — ready: false', () => {
    const r = evaluate(ONE, ONE_PRICE);
    assert.ok(Q.build(r, {}, opts({ client: '  ' })).warnings.includes('Клиент не указан — впишите его в поле «Клиент» у заявки'));
    assert.equal(Q.build(r, {}, opts()).client, 'Стройтрест');
    assert.equal(Q.build(r, {}, opts()).ready, true);
    assert.equal(Q.build(r, { rows: { 0: { off: true } } }, opts()).ready, false);
    assert.equal(Q.build(evaluate('', {}), {}, opts()).ready, false);
  });

  test('шапка КП — из настроек: компания, адрес офиса, телефоны, почта', () => {
    const q = Q.build(evaluate(ONE, ONE_PRICE), {}, opts());
    assert.equal(q.company.name, 'ООО «БелСтальИмпорт»');
    assert.equal(q.company.address, 'Адрес офиса: 220075, г. Минск, пр-т Партизанский, 178, каб. 507');
    assert.equal(q.company.phones.join(', '), 'Тел. (017) 388-22-07, GSM +375 29 344-1000');
    assert.equal(q.company.email, 'sales@mirstali.by');
    assert.equal(q.note, 'Цены указаны без НДС, ориентировочные. Окончательная цена и наличие подтверждаются при заказе.');
  });

  test('настройки КП: 10 %, минимум 10 %, шаг 10 BYN, 3 дня', () => {
    assert.equal(SETTINGS.quoteMarkupPct, 10);
    assert.equal(SETTINGS.quoteMinMarkupPct, 10);
    assert.equal(SETTINGS.quoteRoundTo, 10);
    assert.equal(SETTINGS.quoteValidDays, 3);
  });
});

describe('QuoteCore.clean: из памяти устройства — только похожее на состояние КП', () => {
  // + поля формы КП (2026-12-17): номер, адресат, условия оплаты и доставки
  const EMPTY = { markup: '', days: '', number: '', to: '', payment: '', delivery: '', rows: {}, merged: [] };
  test('мусор — пустое состояние', () => {
    assert.deepEqual(Q.clean(null), EMPTY);
    assert.deepEqual(Q.clean([1]), EMPTY);
  });
  test('строки и флаг off остаются, чужое отбрасывается', () => {
    const q = Q.clean({ markup: '12', days: 5, rows: { 0: { off: true, markup: '15', x: 1 }, a: { off: true }, 2: 'x', 3: { off: 'yes' } } });
    assert.deepEqual(q, { ...EMPTY, markup: '12', rows: { 0: { off: true, markup: '15' }, 3: {} } });
  });
});

describe('КП в истории: состояние КП — часть заявки', () => {
  test('запись истории хранит заявку с КП как есть', () => {
    const HI = require('../history-core.js');
    const order = { draft: ONE, text: ONE, client: 'Стройтрест', prices: {}, edits: {}, rate: '', region: 'moscow',
      quote: { markup: '12', days: '5', rows: { 0: { markup: '15' } } } };
    const rec = HI.record(order, evaluate(ONE, ONE_PRICE), new Date().toISOString(), 'h1');
    assert.deepEqual(rec.order.quote, order.quote);
  });
});

// Андрей, 2026-12-18: менеджеры шлют КП из Битрикса, The Bat или почты в браузере — КП скачивается файлом, отправляют сами.
// Имя PDF подставляет браузер из заголовка страницы: номер, клиент, дата; без знаков, которые Windows не пускает в имя файла.
describe('имя файла КП', () => {
  const Q = createRequire(import.meta.url)('../quote-core.js');
  test('номер, клиент и дата', () => {
    assert.equal(Q.fileName({ number: '010935', client: 'Стройтрест', date: '18.12.2026' }), 'КП 010935 Стройтрест 18.12.2026');
  });
  test('«№» менеджера не дублируется; без номера и без клиента — короче', () => {
    assert.equal(Q.fileName({ number: '№ 15', client: 'Стройтрест', date: '18.12.2026' }), 'КП 15 Стройтрест 18.12.2026');
    assert.equal(Q.fileName({ number: '', client: '', date: '18.12.2026' }), 'КП 18.12.2026');
  });
  test('кавычки, слэши и прочие запрещённые в Windows знаки убираются, пробелы схлопываются', () => {
    assert.equal(Q.fileName({ number: '12/3', client: 'ООО "Ромашка" : цех*2?', date: '18.12.2026' }), 'КП 12-3 ООО Ромашка цех2 18.12.2026');
  });
  test('очень длинное название клиента обрезается, дата остаётся', () => {
    const name = Q.fileName({ number: '1', client: 'А'.repeat(300), date: '18.12.2026' });
    assert.ok(name.length <= 120, String(name.length));
    assert.ok(name.endsWith('18.12.2026'));
  });
});

// Андрей 2026-12-19: при сборке КП видеть прибыль от прихода; поле «Доставка» — выбором, а не вписывать руками
describe('КП: прибыль и доставка выбором', () => {
  test('прибыль строки и итог только по позициям в КП; без позиций — 0 и маржа null', () => {
    const r = evaluate(ONE + '\n' + TWO, BOTH_PRICE);
    const q = Q.build(r, { rows: { 1: { off: true } } }, opts());
    assert.equal(q.totals.profit, q.items[0].profit);
    const none = Q.build(r, { rows: { 0: { off: true }, 1: { off: true } } }, opts());
    assert.equal(none.totals.profit, 0);
    assert.equal(none.totals.margin, null);
  });

  test('варианты доставки — в настройках; первый — «Доставка включена»', () => {
    assert.ok(Array.isArray(SETTINGS.quoteDeliveryOptions) && SETTINGS.quoteDeliveryOptions.length >= 3);
    assert.equal(SETTINGS.quoteDeliveryOptions[0], SETTINGS.quoteTerms.delivery);
  });
});

// Мелочи КП (ревью 2026-12-17, сделаны 2026-12-20)
describe('КП: мелочи', () => {
  test('«№» в номере, вписанный менеджером, не двоится', () => {
    const r = evaluate(ONE, ONE_PRICE);
    for (const n of ['№ 010935', '№010935', 'No. 010935', '010935']) assert.equal(Q.build(r, { number: n }, opts()).number, '010935', n);
  });
});
