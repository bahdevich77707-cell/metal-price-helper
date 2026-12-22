import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const H = createRequire(import.meta.url)('../helper-core.js');

const keyOf = (text, i = 0) => H.evaluate({ text }).rows[i].key;
const copyOf = (state) => H.evaluate({ today: '2026-12-05', ...state }).copy;

// Двутавр 20 по ГОСТ 8239-89 — 21,0 кг/м: 714,286 м — 15 т
const BEAM15 = 'Двутавр 20 — 714,286 м';
const KEY20 = keyOf(BEAM15);
const HEAD = 'Позиция\tКоличество\tТонны\tЦена, ₽/т с НДС\tИсточник цены\tВход, BYN/т\tСумма, BYN';
const NOTE = 'Цена ориентировочная, окончательную подтверждает снабжение.';

describe('текст для копирования: пример из спеки', () => {
  test('15 т, 80 000 ₽/т, курс 3,65: таблица через табуляцию, итог 37 102 BYN, под ней сводка', () => {
    assert.equal(copyOf({ text: BEAM15, prices: { [KEY20]: '80 000' }, rate: '3,65' }), [
      HEAD,
      'Двутавр 20\t714,286 м\t15,000\t80000\tmc.ru вручную, 05.12\t2473\t37102',
      'Итого\t\t15,000\t\t\t\t37102',
      '',
      'Курс: 3,65 BYN за 100 RUB — свой, вписан вручную',
      'Доставка: 80 BYN/т — тоннаж от 10 т, Москва и МО, во входе',
      'Предупреждения:',
      '• Курс вписан вручную, а не взят у НБРБ',
      '',
      NOTE,
    ].join('\n'));
  });
});

// Ответ api.nbrb.by/exrates/rates/RUB?parammode=2 — как его отдаёт НБРБ
const NBRB = { Cur_ID: 456, Cur_Code: '643', Date: '2026-12-05T00:00:00', Cur_Abbreviation: 'RUB',
  Cur_Scale: 100, Cur_Name: 'Российских рублей', Cur_OfficialRate: 3.6621 };

describe('текст для копирования: заявка с предупреждениями', () => {
  const text = [
    'Двутавр 30Б2 (12м) С245 ГОСТ 27772-2021 — 24 м',
    'Лист 16 мм 1,5×3 — 4 листа',
    'Бетон М300 — 5 м3',
    'Сетка кладочная 50х50 — 10 шт',
    'Профиль 20×20×2 (6 м.п.) — 5 шт',
  ].join('\n');
  const state = { text, nbrb: NBRB, region: 'other', prices: { [keyOf(text)]: '80 000' }, edits: { 4: { deleted: true } } };

  test('в таблице — металл в расчёте: без цены пустые ячейки; не металл, «вне расчёта» (сетка) и удалённая строка не копируются', () => {
    // 80 000 / 1,22 = 65 573,77 ₽/т × 3,6621 / 100 = 2 401,38 BYN/т, доставки нет; × 0,881 т = 2 115,62
    assert.deepEqual(copyOf(state).split('\n').slice(0, 4), [
      HEAD,
      'Двутавр 30Б2 (12 м) С245 ГОСТ 27772-2021\t24 м\t0,881\t80000\tmc.ru вручную, 05.12\t2401\t2116',
      'Лист 16 мм 1,5×3\t4 лист\t2,261\t\t\t\t',
      'Итого\t\t3,142\t\t\t\t2116',
    ]);
  });

  test('сводка: курс НБРБ с датой, доставку уточнить, предупреждения, оговорка; расчёта по шагам нет', () => {
    assert.deepEqual(copyOf(state).split('\n').slice(4), [
      '',
      'Курс: 3,6621 BYN за 100 RUB — НБРБ на 05.12.2026',
      'Доставка: уточнить у снабжения — регион не Москва и МО, вход посчитан без доставки',
      'Предупреждения:',
      '• Вне расчёта: 2 поз. (не металл или нет в калькуляторе веса) — в сумму и КП не вошли, цену по ним дайте отдельно',
      '• Доставку уточнить у снабжения — вход посчитан без доставки',
      '• Без 1 позиции, цену уточнить у снабжения',
      '',
      NOTE,
    ]);
  });

  test('курса нет — в сводке «Курс: нет», почему — в предупреждениях; суммы нет — итог пустой', () => {
    const lines = copyOf({ text: BEAM15, prices: { [KEY20]: '80 000' }, nbrb: 'failed' }).split('\n');
    assert.equal(lines[1], 'Двутавр 20\t714,286 м\t15,000\t80000\tmc.ru вручную, 05.12\t\t');
    assert.equal(lines[2], 'Итого\t\t15,000\t\t\t\t');
    assert.equal(lines[4], 'Курс: нет');
    assert.ok(lines.includes('• НБРБ не ответил — впишите курс вручную'));
  });
});

describe('цены заявки для автосохранения', () => {
  test('вписанная цена сохраняется с датой, когда вписана: на следующий день она не становится сегодняшней', () => {
    const typed = H.evaluate({ text: BEAM15, prices: { [KEY20]: '80 000' }, today: '2026-12-05' }).orderPrices;
    assert.deepEqual(typed, { [KEY20]: { value: 80000, date: '2026-12-05', source: 'mc-manual' } });
    // Страница обновлена через 10 дней: цена та же, вписана 05.12 — устарела
    const row = H.evaluate({ text: BEAM15, prices: typed, today: '2026-12-15' }).rows[0];
    assert.equal(row.priceInfo.dateText, '05.12');
    assert.equal(row.priceNote, 'цена устарела, проверьте');
  });

  test('стёртая или испорченная цена не сохраняется', () => {
    const r = H.evaluate({ text: BEAM15, prices: { [KEY20]: '', x: 'abc', y: { value: -1, date: '2026-12-05', source: 'mc-manual' } } });
    assert.deepEqual(r.orderPrices, {});
  });
});

describe('текст для копирования: копировать нечего', () => {
  test('пустая заявка и заявка без металла — null', () => {
    assert.equal(copyOf({ text: '' }), null);
    assert.equal(copyOf({ text: 'Бетон М300 — 5 м3\nпривет' }), null);
  });

  test('весь металл удалён — null', () => {
    assert.equal(copyOf({ text: BEAM15, edits: { 0: { deleted: true } } }), null);
  });
});
