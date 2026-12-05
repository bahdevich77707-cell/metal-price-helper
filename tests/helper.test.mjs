import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const H = createRequire(import.meta.url)('../helper-core.js');

const LINE = 'Двутавр 30Б2 (12м) — 24 м';

describe('разбор заявки', () => {
  test('строка с двутавром → позиция, 24 м и тонны по калькулятору веса', () => {
    const r = H.evaluate({ text: LINE });
    assert.equal(r.rows.length, 1);
    const row = r.rows[0];
    assert.equal(row.status, 'ok');
    assert.equal(row.name, 'Двутавр 30Б2');
    assert.equal(row.source, LINE);
    assert.equal(row.length, 12);
    assert.equal(row.qty, 24);
    assert.equal(row.unit, 'м');
    assert.equal(row.tons, 0.878); // 36,6 кг/м (ГОСТ) × 24 м
  });

  test('непонятная строка и неизвестный размер — «не распознано», без выдуманных тонн', () => {
    const r = H.evaluate({ text: `Бетон М300 — 5 м3\n${LINE}\nДвутавр 99Б9 — 10 м`, rate: '3,65' });
    assert.deepEqual(r.rows.map((x) => x.status), ['unrecognized', 'ok', 'unrecognized']);
    for (const x of [r.rows[0], r.rows[2]]) {
      assert.equal(x.tons, null);
      assert.equal(x.entryPerTon, null);
    }
    assert.equal(r.rows[0].source, 'Бетон М300 — 5 м3');
    assert.equal(r.totals.tons, 0.878);
  });

  test('размер строчными буквами («30б2») узнаётся так же', () => {
    const row = H.evaluate({ text: 'двутавр 30б2 (12м) — 24 м' }).rows[0];
    assert.equal(row.status, 'ok');
    assert.equal(row.name, 'Двутавр 30Б2');
    assert.equal(row.tons, 0.878);
  });
});

// Цену менеджер вписывает к позиции: страница берёт ключ позиции из результата ядра
const withPrice = (price, rate, extra = {}) => {
  const key = H.evaluate({ text: LINE }).rows[0].key;
  return H.evaluate({ text: LINE, prices: { [key]: price }, rate, ...extra });
};

describe('вход в РБ', () => {
  test('пример из спеки: 80 000 / 1,22 × 0,0365 = 2 393 BYN/т, сумма по тоннам', () => {
    const r = withPrice('80 000', '3,65');
    const row = r.rows[0];
    assert.equal(row.price, 80000);
    assert.equal(row.entryPerTon, 2393);
    assert.equal(row.sum, 2102); // 2 393,44 BYN/т × 0,8784 т
    assert.equal(r.totals.tons, 0.878);
    assert.equal(r.totals.sum, 2102);
    assert.equal(r.rate, 3.65);
  });

  test('делитель НДС берётся из настроек: с 1,2 вместо 1,22 вход 2 433 BYN/т', () => {
    const r = withPrice('80000', '3.65', { settings: { vatDivisor: 1.2 } });
    assert.equal(r.rows[0].entryPerTon, 2433);
  });

  test('курс-мусор не принимается за число', () => {
    assert.equal(withPrice('80 000', '3,6,5').rate, null);
    assert.equal(withPrice('80 000', 'abc').rows[0].entryPerTon, null);
  });

  test('без цены или без курса входа нет и в сумму позиция не идёт, тонны считаются', () => {
    for (const r of [withPrice('', '3,65'), withPrice('80 000', ''), withPrice('абв', '3,65')]) {
      assert.equal(r.rows[0].entryPerTon, null);
      assert.equal(r.rows[0].sum, null);
      assert.equal(r.totals.sum, 0);
      assert.equal(r.totals.tons, 0.878);
    }
  });
});

describe('предупреждения и счётчики итога', () => {
  test('нет курса — просим вписать, курс-мусор — говорим об этом', () => {
    assert.deepEqual(withPrice('80 000', '').warnings, ['Впишите курс НБРБ']);
    assert.deepEqual(withPrice('80 000', '3,6,5').warnings, ['Курс не похож на число — пример: 3,65']);
  });

  test('позиция без цены: счётчики и «цену уточнить у снабжения»', () => {
    const text = `${LINE}\nДвутавр 20Б1 — 6 м\nБетон М300 — 5 м3`;
    const keys = H.evaluate({ text }).rows.map((x) => x.key);
    const r = H.evaluate({ text, rate: '3,65', prices: { [keys[0]]: '80 000' } });
    assert.equal(r.totals.recognized, 2);
    assert.equal(r.totals.priced, 1);
    assert.deepEqual(r.warnings, ['Без цены 1 поз. — цену уточнить у снабжения']);
  });

  test('всё с ценой и курсом — предупреждений нет', () => {
    assert.deepEqual(withPrice('80 000', '3,65').warnings, []);
  });
});
