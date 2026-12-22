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
    assert.equal(row.tons, 0.881); // 36,7 кг/м (ГОСТ Р 57837-2017) × 24 м
  });

  test('непонятная строка без количества — «текст письма», неизвестный размер — «вес не определён», без выдуманных тонн', () => {
    const r = H.evaluate({ text: `Срок поставки — до 20 декабря\n${LINE}\nДвутавр 99Б9 — 10 м`, rate: '3,65' });
    assert.deepEqual(r.rows.map((x) => x.status), ['text', 'ok', 'noWeight']);
    for (const x of [r.rows[0], r.rows[2]]) {
      assert.equal(x.tons, null);
      assert.equal(x.entryPerTon, null);
    }
    assert.equal(r.rows[0].source, 'Срок поставки — до 20 декабря');
    assert.equal(r.totals.tons, 0.881);
  });

  test('размер строчными буквами («30б2») узнаётся так же', () => {
    const row = H.evaluate({ text: 'двутавр 30б2 (12м) — 24 м' }).rows[0];
    assert.equal(row.status, 'ok');
    assert.equal(row.name, 'Двутавр 30Б2');
    assert.equal(row.tons, 0.881);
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
    assert.equal(row.sum, 2109); // 2 393,44 BYN/т × 0,881 т (вес, как его видит менеджер) = 2 108,62
    assert.equal(r.totals.tons, 0.881);
    assert.equal(r.totals.sum, 2109);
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
      assert.equal(r.totals.tons, 0.881);
    }
  });
});

// Заявки меньше 5 т: доставку уточнить у снабжения
const NO_DELIVERY = 'Доставку уточнить у снабжения — вход посчитан без доставки';

describe('предупреждения и счётчики итога', () => {
  test('нет курса — просим вписать, курс-мусор — говорим об этом', () => {
    assert.deepEqual(withPrice('80 000', '').warnings, ['Впишите курс НБРБ', NO_DELIVERY]);
    assert.deepEqual(withPrice('80 000', '3,6,5').warnings, ['Курс не похож на число — пример: 3,65', NO_DELIVERY]);
  });

  test('позиция без цены: счётчики; о цене говорит подпись итога, не предупреждение', () => {
    const text = `${LINE}\nДвутавр 20Б1 — 6 м\nБетон М300 — 5 м3`;
    const keys = H.evaluate({ text }).rows.map((x) => x.key);
    const r = H.evaluate({ text, rate: '3,65', prices: { [keys[0]]: '80 000' } });
    assert.equal(r.totals.recognized, 2);
    assert.equal(r.totals.priced, 1);
    assert.deepEqual(r.warnings, ['Вне расчёта: 1 поз. (не металл или нет в калькуляторе веса) — в сумму и КП не вошли, цену по ним дайте отдельно', NO_DELIVERY]);
  });

  test('всё с ценой и курсом, доставка по ставке — предупреждений нет', () => {
    const text = 'Двутавр 20 — 714,286 м'; // 15 т
    const key = H.evaluate({ text }).rows[0].key;
    const r = H.evaluate({ text, prices: { [key]: '80 000' }, rate: '3,65' });
    assert.deepEqual(r.warnings, []);
  });
});

// Двутавр 20 по ГОСТ 8239-89 — 21,0 кг/м: метры подобраны под нужный тоннаж
const beam20 = (meters) => `Двутавр 20 — ${meters} м`;
const KEY20 = H.evaluate({ text: beam20(1) }).rows[0].key;

describe('доставка', () => {
  test('пример из спеки: 15 т, 80 000 ₽/т, курс 3,65 → 2 393 + 80 = 2 473 BYN/т', () => {
    const r = H.evaluate({ text: beam20('714,286'), prices: { [KEY20]: '80 000' }, rate: '3,65' });
    assert.equal(r.totals.tons, 15);
    assert.equal(r.delivery.rate, 80);
    assert.equal(r.rows[0].entryPerTon, 2473);
    assert.equal(r.totals.sum, 37102); // 2 473,44 BYN/т × 15 т
  });
});

describe('доставка: границы и регион', () => {
  // Порог сравнивается с тоннажем, который видит менеджер (3 знака)
  const cases = [
    ['ровно 5 т → 160', '238,095', 5, 160, 'от 5 до 10 т'],       // 4,999995 т → 5,000
    ['ровно 10 т → 80', '476,19', 10, 80, 'от 10 т'],             // 9,99999 т → 10,000
    ['4,999 т → уточнить', '238,048', 4.999, null, 'меньше 5 т'],
    ['25 т (больше машины) → 80', '1190,476', 25, 80, 'от 10 т'],
  ];
  for (const [name, meters, tons, rate, reason] of cases) {
    test(name, () => {
      const d = H.evaluate({ text: beam20(meters) }).delivery;
      assert.equal(d.tons, tons);
      assert.equal(d.rate, rate);
      assert.equal(d.reason, reason);
    });
  }

  test('регион «другой» → ставки нет даже на 15 т, вход без доставки', () => {
    const r = H.evaluate({ text: beam20('714,286'), prices: { [KEY20]: '80 000' }, rate: '3,65', region: 'other' });
    assert.equal(r.delivery.rate, null);
    assert.equal(r.delivery.reason, 'регион не Москва и МО');
    assert.equal(r.rows[0].entryPerTon, 2393);
  });

  test('без ставки — пометка «доставку уточнить у снабжения», вход без доставки', () => {
    const r = H.evaluate({ text: beam20('238,048'), prices: { [KEY20]: '80 000' }, rate: '3,65' });
    assert.equal(r.rows[0].entryPerTon, 2393);
    assert.ok(r.warnings.includes(NO_DELIVERY));
  });

  test('ставки и пороги — из настроек', () => {
    const settings = { deliveryRates: [{ fromTons: 3, rate: 50 }] };
    const d = H.evaluate({ text: beam20('238,048'), settings }).delivery;
    assert.equal(d.rate, 50);
    assert.equal(d.reason, 'от 3 т');
  });
});

describe('доставка: тоннаж заявки', () => {
  test('позиция без цены входит в тоннаж: 3 т с ценой + 3 т без цены = 6 т → 160', () => {
    const text = 'Двутавр 20Б1 — 140,845 м\nДвутавр 20 — 142,857 м'; // 21,3 и 21,0 кг/м — по 3 т
    const key = H.evaluate({ text }).rows[0].key;
    const r = H.evaluate({ text, prices: { [key]: '80 000' }, rate: '3,65' });
    assert.equal(r.delivery.tons, 6);
    assert.equal(r.delivery.rate, 160);
    assert.equal(r.rows[0].entryPerTon, 2553); // 2 393,44 + 160
    assert.equal(r.rows[1].entryPerTon, null);
  });

  test('металл без веса (размера нет в калькуляторе) — «вес не определён» и тоннаж неполный', () => {
    const r = H.evaluate({ text: `${beam20('714,286')}\nДвутавр 99Б9 — 10 м`, rate: '3,65' });
    const row = r.rows[1];
    assert.equal(row.status, 'noWeight');
    assert.equal(row.name, 'Двутавр 99Б9');
    assert.equal(row.qty, 10);
    assert.equal(row.tons, null);
    assert.equal(r.delivery.tons, 15);
    assert.equal(r.delivery.rate, 80);
    assert.ok(r.warnings.includes('Тоннаж неполный (нет веса у 1 поз.), ставка доставки может измениться'));
  });

  test('не металл и нераспознанная строка тоннаж неполным не делают', () => {
    const r = H.evaluate({ text: `${beam20('714,286')}\nБетон М300 — 5 м3`, rate: '3,65' });
    assert.ok(!r.warnings.some((w) => w.startsWith('Тоннаж неполный')));
  });
});

describe('доставка: настройки и счётчики', () => {
  test('порядок ступеней в настройках не важен', () => {
    const settings = { deliveryRates: [{ fromTons: 5, rate: 160 }, { fromTons: 10, rate: 80 }] };
    const d = H.evaluate({ text: beam20('714,286'), settings }).delivery;
    assert.equal(d.rate, 80);
    assert.equal(d.reason, 'от 10 т');
  });

  test('позиции без веса считаются в итоге отдельно', () => {
    const r = H.evaluate({ text: `${beam20('714,286')}\nДвутавр 99Б9 — 10 м\nБетон М300 — 5 м3` });
    assert.equal(r.totals.recognized, 1);
    assert.equal(r.totals.noWeight, 1);
  });
});

// Ответ api.nbrb.by/exrates/rates/RUB?parammode=2 — как его отдаёт НБРБ
const NBRB = { Cur_ID: 456, Cur_Code: '643', Date: '2026-12-05T00:00:00', Cur_Abbreviation: 'RUB',
  Cur_Scale: 100, Cur_Name: 'Российских рублей', Cur_OfficialRate: 3.6621 };

describe('курс НБРБ', () => {
  test('курс НБРБ подставляется сам: 3,6621 за 100 RUB на 05.12.2026, вход 2 401 BYN/т', () => {
    const r = withPrice('80 000', '', { nbrb: NBRB });
    assert.equal(r.rate, 3.6621);
    assert.equal(r.rows[0].entryPerTon, 2401); // 80 000 / 1,22 × 0,036621 = 2 401,38
    assert.equal(r.totals.sum, 2116);         // 2 401,38 × 0,881 т = 2 115,62
    assert.deepEqual(r.rateInfo, { source: 'nbrb', nbrbStatus: 'ok',
      nbrb: { rate: 3.6621, text: '3,6621', date: '05.12.2026' }, saved: null,
      label: 'Курс НБРБ на 05.12.2026', trend: null, history: null, alert: false, canRestoreNbrb: false, canRetry: false });
    assert.ok(!r.warnings.some((w) => /курс/i.test(w)));
  });

  test('свой курс заменяет курс НБРБ и идёт в расчёт: 3,65 → вход 2 393 BYN/т', () => {
    const r = withPrice('80 000', '3,65', { nbrb: NBRB });
    assert.equal(r.rate, 3.65);
    assert.equal(r.rows[0].entryPerTon, 2393); // как в примере из спеки, а не 2 401 по НБРБ
    assert.equal(r.totals.sum, 2109);
    assert.equal(r.rateInfo.source, 'manual');
    assert.equal(r.rateInfo.nbrb.text, '3,6621'); // курс НБРБ остаётся под рукой — вернуть его
    assert.equal(r.rateInfo.canRestoreNbrb, true);
    assert.equal(r.rateInfo.label, 'Свой курс · НБРБ на 05.12.2026: 3,6621');
  });

  test('вписан тот же курс, что у НБРБ, — это курс НБРБ, возвращать нечего', () => {
    const r = withPrice('80 000', '3,6621', { nbrb: NBRB });
    assert.equal(r.rateInfo.source, 'nbrb');
    assert.equal(r.rateInfo.label, 'Курс НБРБ на 05.12.2026');
    assert.equal(r.rateInfo.canRestoreNbrb, false);
  });

  test('свой курс-мусор не подменяется курсом НБРБ: суммы нет, просим исправить', () => {
    const r = withPrice('80 000', '3,6,5', { nbrb: NBRB });
    assert.equal(r.rate, null);
    assert.equal(r.rows[0].entryPerTon, null);
    assert.ok(r.warnings.includes('Курс не похож на число — пример: 3,65'));
    assert.equal(r.rateInfo.alert, true);
  });

  const NO_NBRB = 'НБРБ не ответил — впишите курс вручную';

  test('НБРБ не ответил: прямо говорим и просим курс, сумм нет', () => {
    const r = withPrice('80 000', '', { nbrb: 'failed' });
    assert.equal(r.rate, null);
    assert.equal(r.rows[0].entryPerTon, null);
    assert.equal(r.totals.sum, 0);
    assert.equal(r.totals.priced, 0);
    assert.equal(r.rateInfo.source, null);
    assert.equal(r.rateInfo.nbrbStatus, 'failed');
    assert.equal(r.rateInfo.label, NO_NBRB);
    assert.equal(r.rateInfo.alert, true); // подпись красная: курса нет и ждать нечего
    assert.equal(r.rateInfo.canRestoreNbrb, false);
    assert.deepEqual(r.warnings, [NO_NBRB, NO_DELIVERY]);
  });

  test('испорченный ответ НБРБ — как отказ, никакого выдуманного курса', () => {
    const broken = [{}, '<html>502</html>', { ...NBRB, Cur_Abbreviation: 'USD' },
      { ...NBRB, Cur_OfficialRate: 0 }, { ...NBRB, Cur_Scale: null }, { ...NBRB, Date: '' }];
    for (const nbrb of broken) {
      const r = withPrice('80 000', '', { nbrb });
      assert.equal(r.rate, null, JSON.stringify(nbrb));
      assert.equal(r.rateInfo.label, NO_NBRB);
    }
  });

  test('курс за 1 рубль (Cur_Scale 1) пересчитывается в BYN за 100 RUB', () => {
    const r = withPrice('80 000', '', { nbrb: { ...NBRB, Cur_Scale: 1, Cur_OfficialRate: 0.036621 } });
    assert.equal(r.rate, 3.6621);
    assert.equal(r.rows[0].entryPerTon, 2401);
  });

  test('НБРБ не ответил, а свой курс вписан — считаем по нему', () => {
    const r = withPrice('80 000', '3,65', { nbrb: 'failed' });
    assert.equal(r.rows[0].entryPerTon, 2393);
    assert.equal(r.rateInfo.label, 'Свой курс · НБРБ не ответил');
    assert.equal(r.rateInfo.alert, false);
    assert.equal(r.rateInfo.canRestoreNbrb, false);
    assert.ok(!r.warnings.includes(NO_NBRB));
  });

  test('курс НБРБ ещё грузится — так и пишем, сумм пока нет', () => {
    const r = withPrice('80 000', '', { nbrb: 'loading' });
    assert.equal(r.rows[0].entryPerTon, null);
    assert.equal(r.rateInfo.label, 'Загружаем курс НБРБ…');
    assert.equal(r.rateInfo.nbrbStatus, 'loading');
    assert.equal(r.rateInfo.alert, false); // ещё ждём — не ошибка
    assert.deepEqual(r.warnings, ['Загружаем курс НБРБ…', NO_DELIVERY]);
  });
});

// Сегодня для тестов цен: дата цены и её возраст считаются от него
const TODAY = '2026-12-05';

describe('цена: дата и источник', () => {
  test('вписанная цена — сегодняшняя, источник «mc.ru вручную»', () => {
    const r = withPrice('92 000', '3,65', { today: TODAY });
    assert.deepEqual(r.rows[0].priceInfo, { value: 92000, date: TODAY, dateText: '05.12',
      source: 'mc-manual', sourceLabel: 'mc.ru вручную', itemText: null, stale: false });
  });
});

// Память цен на устройстве: ключ позиции → цена с датой и источником
const KEY = H.evaluate({ text: LINE }).rows[0].key;
const REMEMBERED = { value: 92000, date: '2026-12-01', source: 'mc-manual' };

describe('память цен', () => {
  test('в новой заявке цена из памяти — подсказка «92 000, вписана 01.12», в сумму не идёт', () => {
    const r = H.evaluate({ text: LINE, rate: '3,65', today: TODAY, memory: { [KEY]: REMEMBERED } });
    const row = r.rows[0];
    assert.equal(row.hint.text, '92 000, вписана 01.12');
    assert.equal(row.hint.value, 92000);
    assert.equal(row.hint.sourceLabel, 'mc.ru вручную');
    assert.equal(row.price, null);
    assert.equal(row.sum, null);
    assert.equal(r.totals.priced, 0);
  });

  test('менеджер подтвердил цену из памяти — она в расчёте со своей датой, подсказки нет', () => {
    const r = H.evaluate({ text: LINE, rate: '3,65', today: TODAY,
      memory: { [KEY]: REMEMBERED }, prices: { [KEY]: REMEMBERED } });
    const row = r.rows[0];
    assert.equal(row.hint, null);
    assert.equal(row.price, 92000);
    assert.equal(row.priceInfo.date, '2026-12-01');
    assert.equal(row.entryPerTon, 2752); // 92 000 / 1,22 × 0,0365 = 2 752,46
  });

  test('менеджер вписал свою цену — она сегодняшняя, подсказки нет', () => {
    const r = H.evaluate({ text: LINE, rate: '3,65', today: TODAY,
      memory: { [KEY]: REMEMBERED }, prices: { [KEY]: '95 000' } });
    assert.equal(r.rows[0].hint, null);
    assert.equal(r.rows[0].priceInfo.value, 95000);
    assert.equal(r.rows[0].priceInfo.date, TODAY);
  });
});

describe('устаревшая цена', () => {
  const STALE = 'цена устарела, проверьте';
  const remembered = (date) => ({ value: 92000, date, source: 'mc-manual' });
  const hintFor = (date, settings) => H.evaluate({ text: LINE, today: TODAY, settings,
    memory: { [KEY]: remembered(date) } }).rows[0].hint;

  test('ровно 7 дней — ещё не устарела, 8 дней — «цена устарела, проверьте»', () => {
    const fresh = hintFor('2026-11-28');
    assert.equal(fresh.stale, false);
    assert.equal(fresh.text, '92 000, вписана 28.11');
    const old = hintFor('2026-11-27');
    assert.equal(old.stale, true);
    assert.equal(old.text, `92 000, вписана 27.11 — ${STALE}`);
  });

  test('срок устаревания — из настроек', () => {
    assert.equal(hintFor('2026-12-03', { priceStaleDays: 1 }).stale, true);
  });

  test('подтверждённая старая цена идёт в расчёт, но помечена, и итог предупреждает', () => {
    const old = remembered('2026-11-20');
    const r = H.evaluate({ text: LINE, rate: '3,65', today: TODAY, memory: { [KEY]: old }, prices: { [KEY]: old } });
    assert.equal(r.rows[0].entryPerTon, 2752);
    assert.equal(r.rows[0].priceInfo.stale, true);
    assert.equal(r.rows[0].priceNote, STALE);
    assert.ok(r.warnings.includes('Цена устарела у 1 поз. — проверьте на mc.ru'));
  });

  test('свежая цена без пометок', () => {
    const r = withPrice('92 000', '3,65', { today: TODAY });
    assert.equal(r.rows[0].priceNote, null);
    assert.ok(!r.warnings.some((w) => w.startsWith('Цена устарела')));
  });
});

describe('позиция без цены', () => {
  test('«нет цены», в сумму не идёт, итог подписан «без 1 позиции, цену уточнить у снабжения»', () => {
    const text = `${LINE}\nДвутавр 20Б1 — 6 м\nБетон М300 — 5 м3`;
    const r = H.evaluate({ text, rate: '3,65', prices: { [KEY]: '80 000' } });
    assert.equal(r.rows[0].priceNote, null);
    assert.equal(r.rows[1].priceNote, 'нет цены');
    assert.equal(r.rows[1].sum, null);
    assert.equal(r.totals.sum, 2109); // только 30Б2
    assert.equal(r.totals.sumNote, 'без 1 позиции, цену уточнить у снабжения');
  });

  test('подпись склоняется: без 2 позиций, без 5 позиций, без 21 позиции', () => {
    for (const [n, note] of [[2, 'без 2 позиций'], [5, 'без 5 позиций'], [11, 'без 11 позиций'], [21, 'без 21 позиции']]) {
      const r = H.evaluate({ text: Array(n).fill(LINE).join('\n'), rate: '3,65' });
      assert.equal(r.totals.sumNote, `${note}, цену уточнить у снабжения`);
    }
  });

  test('подсказка из памяти, пока её не подтвердили, — тоже «нет цены»', () => {
    const r = H.evaluate({ text: LINE, rate: '3,65', today: TODAY, memory: { [KEY]: REMEMBERED } });
    assert.equal(r.rows[0].priceNote, 'нет цены');
    assert.equal(r.totals.sumNote, 'без 1 позиции, цену уточнить у снабжения');
  });

  test('все позиции с ценой — подписи нет', () => {
    assert.equal(withPrice('80 000', '3,65').totals.sumNote, null);
  });
});

describe('память цен: что запомнить', () => {
  const OTHER = { 'beam:20Б1': { value: 85000, date: '2026-11-30', source: 'mc-manual' } };

  test('вписанная цена запоминается с сегодняшней датой и источником, остальная память цела', () => {
    const r = H.evaluate({ text: LINE, today: TODAY, memory: { ...OTHER, [KEY]: REMEMBERED }, prices: { [KEY]: '95 000' } });
    assert.deepEqual(r.memory, { ...OTHER, [KEY]: { value: 95000, date: TODAY, source: 'mc-manual' } });
  });

  test('подтверждённая цена из памяти остаётся со своей датой', () => {
    const r = H.evaluate({ text: LINE, today: TODAY, memory: { [KEY]: REMEMBERED }, prices: { [KEY]: REMEMBERED } });
    assert.deepEqual(r.memory, { [KEY]: REMEMBERED });
  });

  test('стёртая или мусорная цена память не портит', () => {
    for (const typed of ['', 'абв']) {
      const r = H.evaluate({ text: LINE, today: TODAY, memory: { [KEY]: REMEMBERED }, prices: { [KEY]: typed } });
      assert.deepEqual(r.memory, { [KEY]: REMEMBERED });
    }
  });

  test('испорченная запись в памяти — не подсказка и выбрасывается', () => {
    const broken = [null, '92000', { value: '92000', date: TODAY, source: 'mc-manual' },
      { value: 92000, date: '05.12.2026', source: 'mc-manual' }, { value: 92000, date: '2026-13-45', source: 'mc-manual' },
      { value: 92000, date: TODAY, source: 'прайс' }];
    for (const entry of broken) {
      const r = H.evaluate({ text: LINE, today: TODAY, memory: { [KEY]: entry } });
      assert.equal(r.rows[0].hint, null, JSON.stringify(entry));
      assert.deepEqual(r.memory, {});
    }
  });
});

describe('кнопка «Найти на mc.ru»', () => {
  test('шаблона поиска нет: открыть mc.ru и скопировать название позиции', () => {
    assert.deepEqual(H.evaluate({ text: LINE }).rows[0].mcLink, { url: 'https://mc.ru/', copy: 'Двутавр 30Б2' });
  });

  test('шаблон поиска задан в настройках: открыть поиск по позиции, без копирования', () => {
    const settings = { mcSearchUrl: 'https://mc.ru/search/?q={query}' };
    assert.deepEqual(H.evaluate({ text: LINE, settings }).rows[0].mcLink,
      { url: 'https://mc.ru/search/?q=%D0%94%D0%B2%D1%83%D1%82%D0%B0%D0%B2%D1%80%2030%D0%912', copy: null });
  });

  test('у позиции без веса кнопка тоже есть, у нераспознанной строки — нет', () => {
    const r = H.evaluate({ text: 'Двутавр 99Б9 — 10 м\nБетон М300 — 5 м3' });
    assert.equal(r.rows[0].mcLink.copy, 'Двутавр 99Б9');
    assert.equal(r.rows[1].mcLink, null);
  });
});
