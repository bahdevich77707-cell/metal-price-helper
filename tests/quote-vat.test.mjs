import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const Q = require('../quote-core.js');
const S = require('../helper-settings.js');

// КП по форме БелСтальИмпорта (Андрей, 2026-12-17, образец КП №010935): НДС 20 % по каждой строке, итоги — суммы строк,
// суммы прописью, номер, адресат, условия оплаты и доставки.

const TODAY = '2026-12-17';
// Результат помощника «как есть»: строки с готовыми входом и тоннами — без перебора цен и курса
const row = (id, over = {}) => Object.assign({ id, no: id, metal: true, deleted: false, name: 'Двутавр 18Б2', lengthText: null, grade: null, gost: null,
  qty: 1, unit: 'т', tons: 1, price: 1, entryPerTon: 1000 }, over);
const result = (rows) => ({ rows, rateInfo: { source: 'manual' } });
// Наценка 0 %, шаг округления 5: цена клиенту = вход
const flat = { settings: { quoteMarkupPct: 0, quoteMinMarkupPct: 0, quoteRoundTo: 5 } };
const build = (rows, quote = {}, extra = {}) => Q.build(result(rows), quote, Object.assign({ client: 'Стройтрест', today: TODAY }, flat, extra));

// Образец: 0,232 т × 3 125 = 725; 1,000 т × 2 700 = 2 700; 2,100 т × 2 240 = 4 704 (НДС 20 %: 145; 540; 940,80)
const SAMPLE = () => [
  row(1, { tons: 0.232, qty: 0.232, entryPerTon: 3125 }),
  row(2, { tons: 1, qty: 1, entryPerTon: 2700 }),
  row(3, { tons: 2.1, qty: 2.1, entryPerTon: 2240 })
];

describe('QuoteCore.moneyWords: сумма прописью', () => {
  const cases = [
    [9754.8, 'Девять тысяч семьсот пятьдесят четыре рубля 80 копеек'],
    [1625.8, 'Одна тысяча шестьсот двадцать пять рублей 80 копеек'],
    [0, 'Ноль рублей 00 копеек'],
    [1, 'Один рубль 00 копеек'],
    [2000.01, 'Две тысячи рублей 01 копейка'],
    [1000000.02, 'Один миллион рублей 02 копейки'],
    [21, 'Двадцать один рубль 00 копеек'],
    [112, 'Сто двенадцать рублей 00 копеек'],
    [5, 'Пять рублей 00 копеек'],
    [13, 'Тринадцать рублей 00 копеек'],
    [3000000, 'Три миллиона рублей 00 копеек']
  ];
  cases.forEach(([n, text]) => test(n + ' → ' + text, () => assert.equal(Q.moneyWords(n), text)));

  test('копейки считаются целыми: 0,07 + 0,01 не даёт 7 копеек с хвостом', () => {
    assert.equal(Q.moneyWords(0.07 + 0.01), 'Ноль рублей 08 копеек');
  });
});

describe('QuoteCore.dateLong: «17 декабря 2026 г.»', () => {
  test('месяц словом, день без нуля', () => {
    assert.equal(Q.dateLong('2026-12-17'), '17 декабря 2026 г.');
    assert.equal(Q.dateLong('2026-03-01'), '1 марта 2026 г.');
  });
});

describe('КП: НДС 20 % по строкам, итоги — суммы строк', () => {
  test('образец КП №010935: сумма, НДС и «всего с НДС» по каждой позиции', () => {
    const q = build(SAMPLE());
    assert.deepEqual(q.items.map((x) => x.price), [3125, 2700, 2240]);
    assert.deepEqual(q.items.map((x) => x.sum), [725, 2700, 4704]);
    assert.deepEqual(q.items.map((x) => x.vat), [145, 540, 940.8]);
    assert.deepEqual(q.items.map((x) => x.total), [870, 3240, 5644.8]);
    assert.equal(q.vatPct, 20);
  });

  test('итоги: сумма 8 129,00, НДС 1 625,80, всего 9 754,80; тонны 3,332', () => {
    const q = build(SAMPLE());
    const { profit, margin, marketCount, marketAbove, ...rest } = q.totals;
    assert.deepEqual(rest, { tons: 3.332, sum: 8129, vat: 1625.8, total: 9754.8, count: 3 });
    assert.equal(typeof profit, "number");
  });

  test('суммы прописью для итогов', () => {
    const q = build(SAMPLE());
    assert.equal(q.sumWords, 'Девять тысяч семьсот пятьдесят четыре рубля 80 копеек');
    assert.equal(q.vatWords, 'Одна тысяча шестьсот двадцать пять рублей 80 копеек');
  });

  test('НДС строки — до копейки: сумма 0,05 → НДС 0,01, а не 0,010000000000000002', () => {
    const q = build([row(1, { tons: 0.01, qty: 0.01, entryPerTon: 5 })]);
    assert.equal(q.items[0].sum, 0.05);
    assert.equal(q.items[0].vat, 0.01);
    assert.equal(q.items[0].total, 0.06);
  });

  test('НДС итого — сумма НДС строк, а не 20 % от итоговой суммы', () => {
    // 3 строки по 0,07 (цена 5 BYN/т × 0,014 т): НДС каждой — 0,014 → 0,01; итого 0,03, а не 20 % от 0,21 = 0,04
    const q = build([1, 2, 3].map((i) => row(i, { tons: 0.014, qty: 0.014, entryPerTon: 5 })));
    assert.deepEqual(q.items.map((x) => x.vat), [0.01, 0.01, 0.01]);
    assert.equal(q.totals.vat, 0.03);
    assert.equal(q.totals.total, round2(q.totals.sum + q.totals.vat));
  });

  test('позиция без цены в КП не идёт и в итоги не входит', () => {
    const q = build([...SAMPLE(), row(4, { price: null, entryPerTon: null })]);
    assert.equal(q.items.length, 3);
    assert.equal(q.totals.total, 9754.8);
  });
});

const round2 = (x) => Math.round(x * 100) / 100;

describe('КП: номер, адресат, условия, подвал', () => {
  test('clean: новые поля по умолчанию — пустые строки; нестроки отбрасываются', () => {
    ['number', 'to', 'payment', 'delivery'].forEach((k) => {
      assert.equal(Q.clean({})[k], '');
      assert.equal(Q.clean(undefined)[k], '');
      assert.equal(Q.clean({ [k]: 42 })[k], '');
    });
    const c = Q.clean({ number: '010935', to: 'ОАО «Заказчик»', payment: 'x', delivery: 'y', markup: '12', days: '100' });
    assert.deepEqual([c.number, c.to, c.payment, c.delivery, c.markup, c.days], ['010935', 'ОАО «Заказчик»', 'x', 'y', '12', '100']);
  });

  test('номер печатается как набран; пусто — пустая строка', () => {
    assert.equal(build(SAMPLE(), { number: ' 010935 ' }).number, '010935');
    assert.equal(build(SAMPLE(), {}).number, '');
  });

  test('«Кому»: поле → оно; пусто, но есть клиент → «Руководителю <клиент>»; нет ни того ни другого → пусто', () => {
    assert.equal(build(SAMPLE(), { to: 'Руководителю ОАО «Заказчик»' }).to, 'Руководителю ОАО «Заказчик»');
    assert.equal(build(SAMPLE(), {}, { client: 'ООО Рога' }).to, 'Руководителю ООО Рога');
    assert.equal(build(SAMPLE(), {}, { client: '  ' }).to, '');
  });

  test('оплата и доставка: пусто → значения по умолчанию из настроек, заполнено → как введено', () => {
    const q = build(SAMPLE());
    assert.equal(q.payment, 'Оплата в течение 1 рабочего дня со дня поставки');
    assert.equal(q.delivery, 'Доставка включена');
    assert.equal(q.payment, S.quoteTerms.payment);
    const own = build(SAMPLE(), { payment: 'Предоплата 100 %', delivery: 'Самовывоз' });
    assert.deepEqual([own.payment, own.delivery], ['Предоплата 100 %', 'Самовывоз']);
  });

  test('срок действия образца — 100 дней', () => {
    const q = build(SAMPLE(), { days: '100' });
    assert.equal(q.days, 100);
    assert.equal(q.validUntil, '27.03.2027');
  });

  test('срок действия словами: «100 дней», «1 день», «3 дня»', () => {
    assert.deepEqual(['100', '1', '3', '21'].map((d) => build(SAMPLE(), { days: d }).daysText), ['100 дней', '1 день', '3 дня', '21 день']);
  });

  test('дата словами и подвал из настроек', () => {
    const q = build(SAMPLE());
    assert.equal(q.dateLong, '17 декабря 2026 г.');
    assert.ok(Array.isArray(q.footer) && q.footer.length >= 4);
    assert.equal(q.footer.filter((l) => l.red).length, 1);
    q.footer.forEach((l) => assert.equal(typeof l.text, 'string'));
  });

  test('реквизитов (УНП, р/с, банк) в настройках нет — они вписываются на странице', () => {
    const all = JSON.stringify(S);
    assert.ok(!/УНП|р\/с|BY\d\d/i.test(all));
  });
});

describe('КП: наименование и количество в тоннах', () => {
  test('просили не в тоннах — в названии «(в заявке: 120 м)»; в тоннах — без пометки', () => {
    const m = build([row(1, { qty: 120, unit: 'м', tons: 0.5, entryPerTon: 3000, name: 'Арматура 12' })]);
    assert.match(m.items[0].printName, /^Арматура 12.*\(в заявке: 120 м\)$/);
    const t = build([row(1, { qty: 3, unit: 'т', tons: 3, entryPerTon: 3000, name: 'Арматура 12' })]);
    assert.ok(!/в заявке/.test(t.items[0].printName));
  });

  test('листы склоняются: «(в заявке: 5 листов)»', () => {
    const m = build([row(1, { qty: 5, unit: 'лист', tons: 1.2, entryPerTon: 3000, name: 'Лист 10 мм' })]);
    assert.match(m.items[0].printName, /\(в заявке: 5 листов\)$/);
  });
});
