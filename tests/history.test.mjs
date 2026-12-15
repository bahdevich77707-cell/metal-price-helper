import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const HI = require('../history-core.js');
const H = require('../helper-core.js');
const SETTINGS = require('../helper-settings.js');

// Время — местное, как у менеджера
const at = (d, h, m) => new Date(2026, 11, d, h, m).toISOString();
const order = (extra = {}) => ({ draft: '', text: '', client: '', prices: {}, edits: {}, rate: '', region: 'moscow', ...extra });
const result = (tons, sum, priced = 1, rate = 3.65) => ({ totals: { tons, sum, priced, recognized: priced, noWeight: 0 }, rate });

describe('HistoryCore.isEmpty: пустую заявку в историю не кладём', () => {
  test('нет ни текста, ни черновика, ни клиента — пусто', () => {
    assert.equal(HI.isEmpty(order()), true);
    assert.equal(HI.isEmpty(order({ draft: '  \n ' })), true);
  });
  test('есть черновик, разобранный текст или клиент — не пусто', () => {
    assert.equal(HI.isEmpty(order({ draft: 'Лист 4 мм' })), false);
    assert.equal(HI.isEmpty(order({ text: 'Лист 4 мм' })), false);
    assert.equal(HI.isEmpty(order({ client: 'Стройтрест' })), false);
  });
});

describe('HistoryCore.record: запись истории', () => {
  test('название — клиент, тоннаж и итог — из расчёта, заявка — как есть', () => {
    const o = order({ client: ' Стройтрест ', text: 'Лист 4 мм — 5 т', rate: '3,7' });
    const rec = HI.record(o, result(5, 12345.6, 1, 3.7), at(15, 9, 5), 'h1');
    assert.deepEqual(rec, { id: 'h1', savedAt: at(15, 9, 5), title: 'Стройтрест', client: 'Стройтрест',
      tons: 5, sum: 12345.6, rate: 3.7, order: o });
  });
  test('клиента нет — первая непустая строка заявки, длинная обрезается', () => {
    const rec = HI.record(order({ text: '\n  Двутавр 30Б2 (12м) С245 — 24 м\nЛист 4 мм' }), result(1, 1), at(15, 9, 5), 'h1');
    assert.equal(rec.title, 'Двутавр 30Б2 (12м) С245 — 24 м');
    const long = 'Х'.repeat(100);
    assert.equal(HI.record(order({ draft: long }), result(0, 0, 0), at(15, 9, 5), 'h1').title, 'Х'.repeat(60) + '…');
  });
  test('ничего не посчитано — итога нет (null), а не 0', () => {
    const rec = HI.record(order({ draft: 'Бетон М300' }), result(0, 0, 0, null), at(15, 9, 5), 'h1');
    assert.equal(rec.sum, null);
    assert.equal(rec.rate, null);
  });
});

describe('HistoryCore.put / remove: список, новые сверху', () => {
  const rec = (id) => ({ id, savedAt: at(15, 9, 0), title: id, client: '', tons: 0, sum: null, rate: null, order: order() });
  test('новая — первой', () => {
    assert.deepEqual(HI.put([rec('a')], rec('b'), 50).map((r) => r.id), ['b', 'a']);
  });
  test('та же заявка (открыли из истории и снова закрыли) — заменяется и поднимается наверх', () => {
    assert.deepEqual(HI.put([rec('a'), rec('b'), rec('c')], rec('b'), 50).map((r) => r.id), ['b', 'a', 'c']);
  });
  test('больше max — самые старые уходят', () => {
    assert.deepEqual(HI.put([rec('a'), rec('b')], rec('c'), 2).map((r) => r.id), ['c', 'a']);
  });
  test('remove убирает одну', () => {
    assert.deepEqual(HI.remove([rec('a'), rec('b')], 'a').map((r) => r.id), ['b']);
  });
  test('по умолчанию хранится 50', () => {
    assert.equal(SETTINGS.historyMax, 50);
  });
});

describe('HistoryCore.clean: из памяти устройства — только похожее на записи', () => {
  test('мусор отбрасывается, не список — пустой список', () => {
    const good = { id: 'a', savedAt: at(15, 9, 0), title: 'x', client: '', tons: 1, sum: 2, rate: 3.65, order: { draft: 'x' } };
    assert.deepEqual(HI.clean([good, null, 5, { id: 'b' }, { id: 'c', savedAt: 'x', order: [] }]), [good]);
    assert.deepEqual(HI.clean({ a: 1 }), []);
    assert.deepEqual(HI.clean(null), []);
  });
});

describe('HistoryCore.store: хранилище переполнено — удаляем самые старые, без ошибок', () => {
  const rec = (id, size) => ({ id, savedAt: at(15, 9, 0), title: id, client: '', tons: 0, sum: null, rate: null, order: order({ draft: 'x'.repeat(size) }) });
  test('влезает — сохраняется весь список', () => {
    let saved = null;
    const list = [rec('a', 10), rec('b', 10)];
    assert.deepEqual(HI.store(list, (s) => { saved = s; }), list);
    assert.deepEqual(JSON.parse(saved).map((r) => r.id), ['a', 'b']);
  });
  test('не влезает — по одной убираются самые старые (с конца), пока не влезет', () => {
    let saved = null;
    // две новые записи — около 600 символов, все три — около 1000
    const write = (s) => { if (s.length > 800) throw new Error('QuotaExceededError'); saved = s; };
    const kept = HI.store([rec('new', 100), rec('mid', 200), rec('old', 300)], write);
    assert.deepEqual(kept.map((r) => r.id), ['new', 'mid']);
    assert.deepEqual(JSON.parse(saved).map((r) => r.id), ['new', 'mid']);
  });
  test('не пишется вовсе (приватный режим) — пустой список, без исключения', () => {
    assert.deepEqual(HI.store([rec('a', 1)], () => { throw new Error('нет хранилища'); }), []);
  });
});

describe('HistoryCore.toCsv: выгрузка истории для Excel', () => {
  test('BOM, «;», запятая в числах, местное время, текст заявки в кавычках', () => {
    const rec = { id: 'a', savedAt: at(15, 9, 5), title: 'Стройтрест', client: 'Стройтрест', tons: 5.125, sum: 12345.6, rate: 3.65,
      order: order({ text: 'Лист 4 мм; 5 т\nУголок "50"', region: 'other' }) };
    const csv = HI.toCsv([rec]);
    assert.ok(csv.startsWith('﻿'));
    const lines = csv.slice(1).split('\r\n');
    assert.equal(lines[0], 'Дата;Клиент / заявка;Тоннаж, т;Вход в РБ без НДС, BYN;Курс, BYN за 100 RUB;Откуда;Заявка');
    // перевод строки внутри заявки — \n в кавычках, записи разделяет \r\n
    assert.equal(lines[1], '15.12.2026 09:05;Стройтрест;5,125;12346;3,65;другой регион;"Лист 4 мм; 5 т\nУголок ""50"""');
    assert.equal(lines.length, 2);
  });
  test('итога нет — пустая ячейка; черновик, если заявку не разбирали', () => {
    const rec = { id: 'a', savedAt: at(15, 9, 5), title: 'x', client: '', tons: 0, sum: null, rate: null, order: order({ draft: 'Бетон' }) };
    assert.equal(HI.toCsv([rec]).split('\r\n')[1], '15.12.2026 09:05;x;0;;;Москва и МО;Бетон');
  });
  test('формула в начале ячейки не исполняется в Excel', () => {
    const rec = { id: 'a', savedAt: at(15, 9, 5), title: '=HYPERLINK("x")', client: '', tons: 0, sum: null, rate: null, order: order() };
    assert.match(HI.toCsv([rec]).split('\r\n')[1], /;"'=HYPERLINK\(""x""\)";/);
  });
});

describe('HistoryCore.dateText: дата записи в списке', () => {
  test('ДД.ММ.ГГГГ ЧЧ:ММ по местному времени', () => {
    assert.equal(HI.dateText(at(3, 18, 7)), '03.12.2026 18:07');
  });
});

describe('итог заявки для истории — из того же расчёта, что видит менеджер', () => {
  test('evaluate отдаёт тоннаж, сумму и курс', () => {
    const r = H.evaluate({ text: 'Лист 4 мм — 5 т', rate: '3,65', prices: { } });
    const rec = HI.record(order({ text: 'Лист 4 мм — 5 т' }), r, at(15, 9, 0), 'h');
    assert.equal(rec.tons, 5);
    assert.equal(rec.rate, 3.65);
  });
});
