import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { bmBook, itogiBook, itogi2025Book, etpBook, ITOGI_2026_ROWS } from './helpers/butb-books.mjs';
const require = createRequire(import.meta.url);
const B = require('../butb-core.js');

// Биржевые отчёты БУТБ по чёрным металлам (Андрей 2026-12-24). Книги перепечатаны с настоящих отчётов —
// tests/helpers/butb-books.mjs; сами файлы проверяет tools/butb-check.mjs (в репозиторий их не кладём).
//   сводка BM 23.12.2026 (и она же, пересохранённая в .xlsx) — котировка, сделки от 20 т
//   итоги 23.12.2026 — сделки до 20 т; итоги 22.10.2025 — прежняя шапка; ЭТП — электротехника, не наш отчёт
const BOOKS = {
  '2026-12-23_BM.xls': bmBook, '2026-12-23_BM_resaved.xlsx': () => bmBook({ crlf: true }),
  '2026-12-23_itogi.xls': itogiBook, '2025-10-22_itogi.xls': itogi2025Book, '2025-10-22_etp.xls': etpBook,
};
const book = async (f) => BOOKS[f]();
const parse = async (f, opts) => B.parseReport(await book(f), f, opts);
const find = (r, name, size, extra = {}) => r.items.filter((x) => x.name === name && x.size === size &&
  Object.entries(extra).every(([k, v]) => x[k] === v));

describe('тип и дата отчёта — по содержимому', () => {
  test('сводка BM: котировка, сделки от 20 т, торговый день 23.12.2026', async () => {
    const r = await parse('2026-12-23_BM.xls');
    assert.equal(r.ok, true, r.errors.join('; '));
    assert.equal(r.type, 'bm');
    assert.equal(r.date, '2026-12-23');
    assert.match(r.typeLabel, /котировк/i);
    assert.match(r.segment, /от 20 т/);
    assert.deepEqual(r.prevPeriod, { from: '2026-11-23', to: '2026-12-22' });
  });

  test('итоги 2026: сделки до 20 т, дата в шапке без подписи', async () => {
    const r = await parse('2026-12-23_itogi.xls');
    assert.equal(r.ok, true, r.errors.join('; '));
    assert.equal(r.type, 'results');
    assert.equal(r.date, '2026-12-23');
    assert.match(r.segment, /до 20 т/);
  });

  test('итоги 2025: прежняя шапка («Ценовые итоги торгов за» и дата рядом) тоже читается', async () => {
    const r = await parse('2025-10-22_itogi.xls');
    assert.equal(r.ok, true, r.errors.join('; '));
    assert.equal(r.type, 'results');
    assert.equal(r.date, '2025-10-22');
  });

  test('итоги электротехнической продукции — отказ с понятной причиной', async () => {
    const r = await parse('2025-10-22_etp.xls');
    assert.equal(r.ok, false);
    assert.match(r.errors[0], /электротехн/i);
    assert.match(r.errors[0], /только чёрные металлы/);
  });

  test('книга не от БУТБ — отказ «не биржевой отчёт»', () => {
    const r = B.parseReport({ sheets: [{ name: 'Лист1', rows: [['Прайс'], ['Лист 10', 1800]] }] }, 'прайс.xlsx');
    assert.equal(r.ok, false);
    assert.match(r.errors[0], /не биржевой отчёт БУТБ/);
  });

  test('isReport узнаёт отчёт без полного разбора', async () => {
    assert.equal(B.isReport(await book('2026-12-23_BM.xls')), true);
    assert.equal(B.isReport(await book('2026-12-23_itogi.xls')), true);
    assert.equal(B.isReport(await book('2025-10-22_etp.xls')), true); // биржевой, но не наш — помощник не должен звать его СП
    assert.equal(B.isReport({ sheets: [{ name: 'x', rows: [['Лист 10', 1800]] }] }), false);
  });
});

describe('строки сводки BM', () => {
  test('все 26 позиций, нумерация без пропусков', async () => {
    const r = await parse('2026-12-23_BM.xls');
    assert.equal(r.items.length, 26);
    assert.deepEqual(r.warnings, []);
  });

  test('цена, цена прошлого периода и изменение — «+109,58» строкой читается числом', async () => {
    const r = await parse('2026-12-23_BM.xls');
    const [x] = find(r, 'Арматура S500 в бухтах', '8');
    assert.equal(x.grade, 'S500');
    assert.equal(x.delivery, 'Франко-склад покупателя');
    assert.equal(x.payment, 'Отсрочка');
    assert.equal(x.currency, 'BYN');
    assert.equal(x.unit, 'т');
    assert.equal(x.avg, 1950);
    assert.equal(x.periodAvg, 1840.42);
    assert.equal(x.periodChange, 109.58);
    assert.equal(x.periodChangePct, 5.95);
    assert.equal(x.min, null); // в сводке BM мин/макс и объёма нет — не выдумываем
    assert.equal(x.volume, null);
    assert.equal(x.deals, null);
  });

  test('«-» в прошлом периоде — сделок не было, а не ноль', async () => {
    const r = await parse('2026-12-23_BM.xls');
    const rows = find(r, 'Арматура S800', '12');
    assert.equal(rows.length, 2); // франко-склад покупателя и продавца — разные позиции
    rows.forEach((x) => { assert.equal(x.periodAvg, null); assert.equal(x.periodChange, null); assert.equal(x.periodChangePct, null); });
  });

  test('типоразмер приводится к одному виду: «10,00х1500х6000» → «10×1500×6000», марка-число — текстом', async () => {
    const r = await parse('2026-12-23_BM.xls');
    assert.equal(find(r, 'Лист г/к', '10×1500×6000').length, 1);
    assert.equal(find(r, 'Труба бесшовная х/д', '28×3')[0].grade, '20');
    assert.equal(find(r, 'Лист г/к', '10×1500×6000')[0].sizeRaw, '10,00х1500х6000');
  });

  test('одинаковая позиция с предоплатой и отсрочкой — разные ключи', async () => {
    const r = await parse('2026-12-23_BM.xls');
    const pre = find(r, 'Арматура А500С', '16', { payment: 'Предоплата' })[0];
    const def = find(r, 'Арматура А500С', '16', { payment: 'Отсрочка' })[0];
    assert.notEqual(pre.key, def.key);
    assert.equal(pre.avg, 1412.33);
    assert.equal(def.avg, 1424);
  });
});

describe('строки итогов', () => {
  test('итоги 2026: мин, макс, средневзвешенная, объём, сделки', async () => {
    const r = await parse('2026-12-23_itogi.xls');
    const [x] = find(r, 'Арматура S240', '16');
    assert.deepEqual([x.volume, x.unit, x.deals, x.min, x.max, x.avg], [4.48, 'т', 2, 1637, 1855, 1709.02]);
    assert.equal(x.periodAvg, null);
  });

  test('итоги 2026: все строки, нумерация без пропусков', async () => {
    const r = await parse('2026-12-23_itogi.xls');
    assert.equal(r.items.length, ITOGI_2026_ROWS.length);
    assert.equal(r.skipped.length, 0);
    assert.deepEqual(r.warnings, []);
  });

  test('не металл и не тонны — в отчёте остаются, но помечены', async () => {
    const r = await parse('2025-10-22_itogi.xls');
    const pvc = r.items.find((x) => x.name === 'Труба ПВХ');
    assert.equal(pvc.ferrous, false);
    const flange = r.items.find((x) => x.name === 'Адаптер фланцевый');
    assert.equal(flange.ferrous, false);
    assert.equal(flange.perTon, false);
    const rebar = find(r, 'Арматура S500', '12', { delivery: 'Франко-склад покупателя' })[0];
    assert.equal(rebar.ferrous, true);
    assert.equal(rebar.perTon, true);
    assert.equal(rebar.category, 'Арматура');
  });

  test('рубли России в итогах — валюта в ключе, с BYN не смешиваются', async () => {
    const r = await parse('2025-10-22_itogi.xls');
    const rub = r.items.filter((x) => x.currency === 'RUB');
    assert.ok(rub.length > 0);
    rub.forEach((x) => assert.match(x.key, /\|RUB\|/));
  });
});

describe('категории', () => {
  for (const [name, cat, ferrous] of [
    ['Арматура S500 в бухтах', 'Арматура', true], ['Лист г/к', 'Лист', true], ['Лист оцинкованный', 'Лист', true],
    ['Труба эл/св', 'Трубы', true], ['Труба профильная эл/св', 'Трубы', true], ['Уголок', 'Уголок', true],
    ['Швеллер', 'Швеллер', true], ['Балка', 'Балка', true], ['Круг', 'Круг', true], ['Катанка', 'Катанка', true],
    ['Проволока ВР-2', 'Проволока', true], ['Сетка сварная в картах', 'Сетка', true], ['Профиль гнутый сварной', 'Профиль гнутый', true],
    ['Лом и отходы черных металлов', 'Лом', true], ['Лист нержавеющий', 'Лист', false], ['Труба ПВХ', 'Прочее', false],
    ['Труба полиэтиленовая', 'Прочее', false], ['Задвижка чугунная фланцевая с обрезиненным клином', 'Прочее', false], ['Болт', 'Прочее', false],
  ]) {
    test(`${name} → ${cat}${ferrous ? '' : ', не чёрный прокат'}`, () => {
      assert.equal(B.categoryOf(name).category, cat);
      assert.equal(B.categoryOf(name).ferrous, ferrous);
    });
  }
});

describe('проверки отчёта', () => {
  const header = ['№', 'Наименование товара', 'Типоразмер', 'Марка \nстали', 'Условия поставки', 'Условия оплаты', 'Общий объем', 'Ед. изм.',
    'Кол-во сделок', 'Валюта', 'Мин.\n цена (без НДС)', 'Mакс.\nцена (без НДС)', 'Средне-взвешенная цена (без НДС)'];
  const itogi = (rows, extra = {}) => itogiBook({ rows, header: extra.header || header, date: extra.date === undefined ? 46379 : extra.date });
  const row = (no, over = {}) => {
    const r = [no, 'Уголок', '50х5', ' Ст3', 'Франко-склад покупателя', 'Отсрочка', 2, 'т', 1, 'BYN', 1800, 1800, 1800];
    Object.entries(over).forEach(([i, v]) => { r[i] = v; });
    return r;
  };

  test('нет даты торгов — отчёт не принимается', () => {
    const r = B.parseReport(itogi([row(1)], { date: null }), 'x.xls');
    assert.equal(r.ok, false);
    assert.match(r.errors.join(), /дата торгов/);
  });

  test('нет колонки — отчёт не принимается, названа колонка', () => {
    const r = B.parseReport(itogi([row(1)], { header: header.map((h) => (/Кол-во/.test(h) ? 'Сделки' : h)) }), 'x.xls');
    assert.equal(r.ok, false);
    assert.match(r.errors.join(), /Кол-во сделок/);
  });

  test('пустая цена — строка пропущена и названа', () => {
    const r = B.parseReport(itogi([row(1), row(2, { 12: null })]), 'x.xls');
    assert.equal(r.ok, true);
    assert.equal(r.items.length, 1);
    assert.equal(r.skipped.length, 1);
    assert.match(r.skipped[0], /№ 2.*нет средневзвешенной цены/);
  });

  test('цена вне вилки мин–макс, пропуск номера — предупреждения', () => {
    const r = B.parseReport(itogi([row(1, { 12: 2500 }), row(3)]), 'x.xls');
    assert.equal(r.items.length, 2);
    assert.match(r.warnings.join('\n'), /№ 1.*вне вилки/);
    assert.match(r.warnings.join('\n'), /после № 1 идёт № 3/);
  });

  test('дата в имени файла не совпадает с датой в отчёте — предупреждение', () => {
    const r = B.parseReport(itogi([row(1)]), '22.12.2026_итоги.xls');
    assert.match(r.warnings.join(), /в имени файла 22\.12\.2026, в отчёте 23\.12\.2026/);
  });

  test('дата торгов позже сегодняшней — ошибка; выходной — предупреждение', () => {
    assert.equal(B.parseReport(itogi([row(1)]), 'x.xls', { today: '2026-12-22' }).ok, false);
    const sat = B.parseReport(itogi([row(1)], { date: 46382 }), 'x.xls', { today: '2026-12-28' }); // 26.12.2026 — суббота
    assert.equal(sat.ok, true);
    assert.match(sat.warnings.join(), /выходной/);
  });
});

describe('дубликаты и исправленные отчёты', () => {
  test('.xls и пересохранённый .xlsx одного отчёта — одинаковый отпечаток данных', async () => {
    const a = await parse('2026-12-23_BM.xls');
    const b = await parse('2026-12-23_BM_resaved.xlsx');
    assert.equal(a.hash, b.hash);
    assert.notEqual(a.hash, (await parse('2026-12-23_itogi.xls')).hash);
  });

  test('pick: копия — «уже загружен», исправленный — заменяет прежний, прежний остаётся в журнале', async () => {
    const bm = await parse('2026-12-23_BM.xls');
    const fixed = { ...bm, hash: bm.hash + 'x', items: bm.items.slice(1) };
    const files = [
      { id: 'a', name: '23.12.2026_BM (3).xls', createdTime: '2026-12-24T11:03:00Z', report: bm },
      { id: 'b', name: '23.12.2026_BM .xlsx', createdTime: '2026-12-24T11:04:00Z', report: bm },
      { id: 'c', name: '23.12.2026_BM испр.xls', createdTime: '2026-12-24T15:00:00Z', report: fixed },
    ];
    const p = B.pick(files);
    assert.deepEqual(p.used.map((f) => f.id), ['c']);
    assert.deepEqual(p.log.map((x) => [x.id, x.status]), [['c', 'used'], ['b', 'duplicate'], ['a', 'replaced']]);
    assert.equal(p.log.find((x) => x.id === 'b').of, 'a');
    assert.equal(p.log.find((x) => x.id === 'a').by, 'c');
  });

  test('pick: битый файл — в журнале с ошибкой, в расчёт не идёт', () => {
    const p = B.pick([{ id: 'e', name: 'x.xls', createdTime: '2026-12-24T10:00:00Z', report: { ok: false, errors: ['не биржевой отчёт БУТБ'] } }]);
    assert.equal(p.used.length, 0);
    assert.equal(p.log[0].status, 'error');
  });
});

describe('динамика', () => {
  // Ряд одной позиции по торговым дням; пропуски — дни без сделок
  const mk = (type, date, rows) => ({ ok: true, type, date, items: rows.map(([name, payment, avg]) => ({
    key: B.keyOf({ type, name, size: '16', grade: 'S500', delivery: 'Франко-склад покупателя', payment, currency: 'BYN', unit: 'т' }),
    name, size: '16', grade: 'S500', delivery: 'Франко-склад покупателя', payment, currency: 'BYN', unit: 'т', avg,
    category: 'Арматура', ferrous: true, perTon: true })) });
  const reports = [
    mk('results', '2026-11-25', [['Арматура S500', 'Отсрочка', 1500]]),
    mk('results', '2026-12-17', [['Арматура S500', 'Отсрочка', 1550], ['Арматура S500', 'Предоплата', 1500]]),
    mk('results', '2026-12-22', [['Арматура S500', 'Предоплата', 1480]]),
    mk('results', '2026-12-23', [['Арматура S500', 'Отсрочка', 1612], ['Арматура S500', 'Предоплата', 1470]]),
    mk('bm', '2026-12-23', [['Арматура S500', 'Отсрочка', 1700]]),
  ];

  test('последние торги: изменение к последней сделке по той же позиции и условиям', () => {
    const l = B.latest(reports, 'results');
    assert.equal(l.date, '2026-12-23');
    assert.equal(l.prevDate, '2026-12-22');
    const def = l.rows.find((x) => x.payment === 'Отсрочка');
    assert.deepEqual([def.prev.date, def.prev.avg, def.change, def.changePct], ['2026-12-17', 1550, 62, 4]);
    assert.equal(def.prevGap, true); // 22.12 сделок не было — сравнение с 17.12, и это видно
    const pre = l.rows.find((x) => x.payment === 'Предоплата');
    assert.deepEqual([pre.prev.date, pre.change, pre.changePct, pre.prevGap], ['2026-12-22', -10, -0.68, false]);
  });

  test('котировка BM и итоги не смешиваются', () => {
    const l = B.latest(reports, 'bm');
    assert.equal(l.rows.length, 1);
    assert.equal(l.rows[0].prev, null);
  });

  test('сегодня сделок нет — позиция в «без сделок» с датой последней, цена не переносится', () => {
    const l = B.latest(reports.slice(0, 3), 'results'); // последний день 22.12: отсрочки нет
    assert.equal(l.rows.some((x) => x.payment === 'Отсрочка'), false);
    const m = l.missing.find((x) => x.payment === 'Отсрочка');
    assert.deepEqual([m.lastDate, m.lastAvg], ['2026-12-17', 1550]);
  });

  test('периоды 7/30/90/365: от первой сделки окна к последней, мин и макс за окно, без выдуманных точек', () => {
    const s = B.series(reports).get(B.keyOf({ type: 'results', name: 'Арматура S500', size: '16', grade: 'S500',
      delivery: 'Франко-склад покупателя', payment: 'Отсрочка', currency: 'BYN', unit: 'т' }));
    assert.deepEqual(s.points.map((p) => p.date), ['2026-11-25', '2026-12-17', '2026-12-23']);
    const w7 = B.periodChange(s.points, 7, '2026-12-23');
    assert.deepEqual([w7.from.date, w7.to.date, w7.change, w7.changePct, w7.count], ['2026-12-17', '2026-12-23', 62, 4, 2]);
    const w30 = B.periodChange(s.points, 30, '2026-12-23');
    assert.deepEqual([w30.from.date, w30.change, w30.min, w30.max], ['2026-11-25', 112, 1500, 1612]);
    const one = B.periodChange(s.points, 3, '2026-12-23');
    assert.equal(one.count, 1);
    assert.equal(one.change, null); // одна сделка — изменения нет, а не «0 %»
    assert.equal(B.periodChange(s.points, 10, '2026-12-31').to.date, '2026-12-23');
    assert.equal(B.periodChange(s.points, 3, '2026-12-31'), null);
  });
});

describe('биржевой файл в общей папке — не СП', async () => {
  const { makeXlsx } = await import('./helpers/make-xlsx.mjs');
  const SC = require('../sources-core.js');
  const xlsx = (b) => makeXlsx({ [b.sheets[0].name]: b.sheets[0].rows });
  const today = '2026-12-24';

  test('сводка BM и итоги узнаются как биржевые, в подбор не идут, «пришлите образец» не пишется', async () => {
    const bm = await SC.parseFile('23.12.2026_BM (3).xlsx', xlsx(bmBook()));
    const it = await SC.parseFile('23.12.2026_итоги торгов черными металлами (3).xlsx', xlsx(itogiBook()));
    assert.equal(bm.kind, 'exchange');
    assert.equal(bm.error, null);
    assert.equal(bm.result.items.length, 26);
    assert.equal(it.kind, 'exchange');
    const cache = {
      a: { name: '23.12.2026_BM (3).xlsx', modifiedTime: '2026-12-24T11:03:00Z', parser: SC.PARSER_VERSION, result: bm },
      b: { name: '23.12.2026_итоги.xlsx', modifiedTime: '2026-12-24T11:03:00Z', parser: SC.PARSER_VERSION, result: it },
    };
    const s = SC.summary(cache, today, {});
    assert.equal(s.offers.length, 0);
    assert.equal(s.mc.length, 0);
    const rows = s.list.filter((r) => /Биржа БУТБ/.test(r.label));
    assert.equal(rows.length, 2);
    rows.forEach((r) => { assert.equal(r.error, null); assert.equal(r.date, '2026-12-23'); assert.match(r.note, /ориентир у позиций, в расчёт не идут/); });
  });

  test('итоги электротехники в папке — понятная причина вместо «пришлите образец»', async () => {
    const etp = await SC.parseFile('22.10.2025_итоги торгов ЭТП.xlsx', xlsx(etpBook()));
    assert.equal(etp.kind, 'exchange');
    assert.match(etp.error, /только чёрные металлы/);
  });
});

describe('экран «Объёмы за период»', () => {
  const it = (name, payment, avg, volume, deals, extra = {}) => Object.assign({ name, size: '16', grade: 'А500С', delivery: 'Франко-склад покупателя', payment,
    currency: 'BYN', unit: 'т', avg, volume, deals }, extra);
  const rep = (date, items, type = 'results') => ({ ok: true, type, date, items: items.map((x) => Object.assign(x, {
    category: B.categoryOf(x.name).category, ferrous: B.categoryOf(x.name).ferrous, perTon: x.unit === 'т', key: B.keyOf(Object.assign({ type }, x)) })) });
  const mesh = (avg, volume) => it('Сетка сварная', 'Отсрочка', avg, volume, 1, { unit: 'м2', grade: 'Ст3' });
  const list = [
    rep('2026-12-01', [it('Арматура', 'Отсрочка', 1000, 500, 9)]),
    rep('2026-12-23', [it('Арматура', 'Отсрочка', 1500, 10, 1), it('Арматура', 'Предоплата', 1400, 4, 1), mesh(6, 1000), it('Труба ПВХ', 'Отсрочка', 9, 100, 1, { unit: 'м' })]),
    rep('2026-12-24', [it('Лист', 'Отсрочка', 2000, 50, 2)]),
    rep('2026-12-28', [it('Арматура', 'Отсрочка', 1600, 30, 3), mesh(5.4, 72)]),
    rep('2026-12-28', [it('Арматура', 'Отсрочка', 7777, 99, 1)], 'bm'),
  ];
  const v = (opts) => B.volumes(list, Object.assign({ type: 'results', from: '2026-12-23', to: '2026-12-31' }, opts));

  test('объём, сделки и дни по позиции — только за период и только этот тип отчёта', () => {
    const r = v().rows.find((x) => x.name === 'Арматура');
    assert.deepEqual([r.volume, r.deals, r.days], [44, 5, 2]);
    assert.deepEqual(v().dates, ['2026-12-23', '2026-12-24', '2026-12-28']);
  });

  test('цена — средняя по объёму, отдельно по каждой оплате, и изменение от первой сделки периода к последней', () => {
    const r = v().rows.find((x) => x.name === 'Арматура');
    assert.equal(r.pay['Отсрочка'].avg, 1575); // (1500×10 + 1600×30) / 40
    assert.deepEqual([r.pay['Отсрочка'].change, r.pay['Отсрочка'].from], [100, '2026-12-23']);
    assert.equal(r.pay['Предоплата'].change, null);
    assert.deepEqual(r.history.map((h) => [h.date, h.payment, h.avg, h.change]),
      [['2026-12-23', 'Отсрочка', 1500, null], ['2026-12-23', 'Предоплата', 1400, null], ['2026-12-28', 'Отсрочка', 1600, 100]]);
  });

  test('порядок — тонны по убыванию объёма, потом остальные единицы; пластик скрыт; итоги по единицам', () => {
    assert.deepEqual(v().rows.map((r) => r.name), ['Лист', 'Арматура', 'Сетка сварная']);
    assert.deepEqual(v().totals, [{ unit: 'т', volume: 94 }, { unit: 'м2', volume: 1072 }]);
    assert.equal(v().deals, 9);
    assert.deepEqual(v({ category: 'Сетка' }).rows.map((r) => r.volume), [1072]);
    assert.deepEqual(v({ query: 'лист' }).rows.map((r) => r.name), ['Лист']);
  });
});

describe('экран «Последние торги»', () => {
  const it = (name, size, grade, payment, avg, extra = {}) => Object.assign({ name, size, grade, delivery: 'Франко-склад покупателя', payment,
    currency: 'BYN', unit: 'т', avg }, extra);
  const rep = (type, date, items) => ({ ok: true, type, date, items: items.map((x) => Object.assign(x, { type,
    category: B.categoryOf(x.name).category, ferrous: B.categoryOf(x.name).ferrous, perTon: x.unit === 'т', key: B.keyOf(Object.assign({ type }, x)) })) });
  const list = [
    rep('bm', '2026-12-22', [it('Арматура А500С', '16', 'А500С', 'Отсрочка', 1482)]),
    rep('bm', '2026-12-23', [it('Арматура А500С', '16', 'А500С', 'Отсрочка', 1424, { periodAvg: 1482.13, periodChangePct: -3.92 }),
      it('Арматура А500С', '16', 'А500С', 'Предоплата', 1412.33), it('Лист г/к', '10×1500×6000', 'Ст3', 'Отсрочка', 1738)]),
    rep('results', '2026-12-23', [it('Уголок', '50×5', 'Ст3', 'Отсрочка', 1800, { volume: 2, deals: 1 }),
      it('Уголок', '50×5', 'Ст3', 'Предоплата', 1780, { volume: 3, deals: 2 }), it('Труба ПВХ', '110×3,2', 'НПВХ', 'Отсрочка', 9.4, { unit: 'м' }),
      it('Лист нержавеющий', '2', 'AISI 304', 'Отсрочка', 9000)]),
  ];

  test('одна строка на товар: цены отсрочки и предоплаты рядом, изменение — у каждой своё', () => {
    const t = B.table(list, { type: 'bm' });
    assert.equal(t.date, '2026-12-23');
    assert.deepEqual(t.payments, ['Отсрочка', 'Предоплата']);
    const r = t.rows.find((x) => x.name === 'Арматура А500С');
    assert.equal(r.pay['Отсрочка'].avg, 1424);
    assert.equal(r.pay['Отсрочка'].change, -58);
    assert.equal(r.pay['Отсрочка'].periodChangePct, -3.92);
    assert.equal(r.pay['Предоплата'].avg, 1412.33);
    assert.equal(r.pay['Предоплата'].prev, null);
    assert.equal(t.rows.length, 2);
  });

  test('по умолчанию — чёрный прокат в тоннах; «показать всё» — и остальное', () => {
    assert.deepEqual(B.table(list, { type: 'results' }).rows.map((r) => r.name), ['Уголок']);
    assert.equal(B.table(list, { type: 'results', all: true }).rows.length, 3);
    const u = B.table(list, { type: 'results' }).rows[0];
    assert.deepEqual([u.volume, u.deals], [5, 3]); // объём и сделки строки — по обеим оплатам
  });

  test('сетка видна по умолчанию, хотя торгуется в м² и штуках (Андрей 2027-01-02: за сетками следим)', () => {
    const day = [rep('results', '2026-12-30', [it('Сетка сварная в картах', '100×100×5', 'Ст3', 'Отсрочка', 5.87, { unit: 'м2', volume: 72, deals: 1 }),
      it('Сетка тканая нержавеющая в картах', '4,5×4,5×0,9', '1.4301', 'Отсрочка', 664.75, { unit: 'шт' }), it('Труба ПВХ', '110×3,2', 'НПВХ', 'Отсрочка', 9.4, { unit: 'м' })])];
    const t = B.table(day, { type: 'results' });
    assert.deepEqual(t.rows.map((r) => r.name), ['Сетка сварная в картах', 'Сетка тканая нержавеющая в картах']);
    assert.deepEqual(t.categories, ['Сетка']);
    assert.equal(B.table(day, { type: 'results', category: 'Сетка' }).rows.length, 2);
  });

  test('фильтры: категория, марка, типоразмер, поиск; списки для выбора — из отчёта', () => {
    const t = B.table(list, { type: 'bm' });
    assert.deepEqual(t.categories, ['Арматура', 'Лист']);
    assert.deepEqual(t.grades, ['А500С', 'Ст3']);
    assert.deepEqual(B.table(list, { type: 'bm', category: 'Лист' }).rows.map((r) => r.name), ['Лист г/к']);
    assert.deepEqual(B.table(list, { type: 'bm', grade: 'А500С' }).rows.map((r) => r.name), ['Арматура А500С']);
    assert.deepEqual(B.table(list, { type: 'bm', size: '10х1500' }).rows.map((r) => r.name), ['Лист г/к']);
    assert.deepEqual(B.table(list, { type: 'bm', query: 'арм 16' }).rows.map((r) => r.name), ['Арматура А500С']);
  });

  test('дата торгов на выбор: прошлый день показывается как был, без позднейших отчётов', () => {
    const t = B.table(list, { type: 'bm', date: '2026-12-22' });
    assert.equal(t.date, '2026-12-22');
    assert.equal(t.rows.length, 1);
    assert.equal(t.rows[0].pay['Отсрочка'].avg, 1482);
    assert.deepEqual(B.dates(list), { bm: ['2026-12-23', '2026-12-22'], results: ['2026-12-23'], dvp: [], all: ['2026-12-23', '2026-12-22'] });
  });
});

describe('график: разрывы там, где торги были, а сделок по позиции нет', () => {
  test('соседние торговые дни — одна линия; пропущенный торговый день — разрыв', () => {
    const pts = [{ date: '2026-12-17', avg: 1 }, { date: '2026-12-18', avg: 2 }, { date: '2026-12-22', avg: 3 }, { date: '2026-12-23', avg: 4 }];
    const days = ['2026-12-17', '2026-12-18', '2026-12-19', '2026-12-22', '2026-12-23'];
    assert.deepEqual(B.segments(pts, days).map((s) => s.map((p) => p.date)), [['2026-12-17', '2026-12-18'], ['2026-12-22', '2026-12-23']]);
    // Выходные — не торговые дни: отчётов нет, линия не рвётся
    assert.deepEqual(B.segments(pts, ['2026-12-17', '2026-12-18', '2026-12-22', '2026-12-23']).length, 1);
  });
});

describe('новый отчёт', () => {
  test('загружен меньше суток назад — новый; выходные не считаются', () => {
    assert.equal(B.isNew('2026-12-24T11:03:00Z', '2026-12-25T10:00:00Z', 24), true);
    assert.equal(B.isNew('2026-12-24T11:03:00Z', '2026-12-25T12:00:00Z', 24), false);
    assert.equal(B.isNew('2026-12-25T13:00:00Z', '2026-12-28T12:00:00Z', 24), true); // пятница → понедельник
    assert.equal(B.isNew(null, '2026-12-25T12:00:00Z', 24), false);
  });
});
