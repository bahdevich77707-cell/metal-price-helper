import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const V = require('../variants-core.js');
const H = require('../helper-core.js');

// Что видит менеджер в блоке подбора (этап 5): все предложения по группам, без лимита, каждая группа — своим заголовком;
// у предложения — цена, поставщик, марка, формат, файл со ссылкой, дата, срок, остаток, предупреждения и кнопка выбора.
// Группы: точные, просроченные СП, альтернативные раскрои, ценовые ориентиры, другие. Всё раскрыто, ничего не скрыто.
const REF = 'В прайсе не указан раскрой. Цена предоставлена как ориентир. Формат листа требует уточнения';
const TODAY = '2026-12-16';

const src = (id, label, extra = {}) => ({ type: 'offer', label, date: '2026-12-10', stale: false, expired: false, validTo: null,
  fileId: id, fileName: label + '.xlsx', fileUrl: 'https://drive.google.com/open?id=' + id, ...extra });
const A = src('fa', 'СП А'), B = src('fb', 'СП Б');
const MC_SRC = { type: 'mc', label: 'Прайс МС', date: '2026-12-10', stale: false, fileId: 'fm', fileName: 'metserv.zip',
  fileUrl: 'https://drive.google.com/open?id=fm' };

let idx = 0;
const item = (cut, price, source, extra = {}) => ({ key: 'sheet:6 мм', kind: 'sheet', name: 'Лист 6 мм', grade: 'Ст3', variant: null,
  metal: 'steel', special: null, cut, price, priceNote: null, tons: 20,
  text: 'Лист г/к 6 мм Ст3' + (cut ? ' ' + cut : ''), source, fileIdx: idx++, ...extra });
const mcItem = (price, extra) => item(null, price, MC_SRC, { tons: null, ...extra });

const rowOf = (offers, mc = [], edits = {}, text = 'Лист 6 мм 1500х6000 Ст3 — 10 т') =>
  H.evaluate({ text, rate: '3,65', today: TODAY, edits, sources: { offers, mc, list: [] } }).rows[0];
const NBSP = ' ';

describe('VariantsCore.view: группы', () => {
  const offers = () => [
    item('1,5×6', 80000, A), item('1,5×6', 78500, B), item('2×6', 82000, A), item('1,5×3', 83000, A), item(null, 79000, A),
    item('1,5×6', 77000, src('fe', 'СП Старое', { expired: true, validTo: '2026-11-27' })),
    item('1,5×6', 90000, A, { grade: '09Г2С', text: 'Лист г/к 6 мм 09Г2С 1,5×6' })
  ];

  test('группы идут в порядке: точные, просроченные, альтернативные раскрои, ориентиры, другие; с числом предложений', () => {
    const v = V.view(rowOf(offers(), [mcItem(65000)]));
    assert.deepEqual(v.groups.map((g) => [g.type, g.title, g.items.length]), [
      ['exact', 'Точные совпадения', 3],
      ['expired', 'Просроченные спецпредложения', 1],
      ['alt-cut', 'Альтернативные раскрои', 2],
      ['reference', 'Ценовые ориентиры', 1],
      ['other', 'Другие предложения', 1]
    ]);
    assert.equal(v.total, 8);
  });

  test('пустые группы не показываются; нет предложений — нет групп', () => {
    const v = V.view(rowOf([item('1,5×6', 80000, A)]));
    assert.deepEqual(v.groups.map((g) => g.type), ['exact']);
    const none = V.view(rowOf([]));
    assert.deepEqual([none.groups, none.total], [[], 0]);
  });

  test('без лимита: все двенадцать альтернативных раскроев — в группе', () => {
    const cuts = ['1,5×3', '2×6', '2×3', '1,25×2,5', '1,5×8', '1,5×12', '1×2', '1×3', '1,2×3', '1,2×6', '2,5×6', '2,5×12'];
    const v = V.view(rowOf(cuts.map((c, i) => item(c, 80000 + i * 100, A))));
    assert.equal(v.groups.find((g) => g.type === 'alt-cut').items.length, 12);
  });

  test('у каждой группы — пояснение; у альтернатив, ориентиров и прочего — «в расчёт сами не идут»', () => {
    const v = V.view(rowOf(offers(), [mcItem(65000)]));
    const note = (t) => v.groups.find((g) => g.type === t).note;
    assert.match(note('exact'), /Совпали марка, размер и раскрой/);
    assert.match(note('expired'), /цена идёт в расчёт, подтвердите её у поставщика/);
    for (const t of ['alt-cut', 'reference', 'other']) assert.match(note(t), /В расчёт сам[аи] не ид(?:ёт|ут) — выбор за вами/, t);
  });
});

describe('VariantsCore.view: предложение', () => {
  const first = (row, type) => V.view(row).groups.find((g) => g.type === type).items[0];

  test('цена, поставщик, марка, размер и файл со ссылкой', () => {
    const it = first(rowOf([item('1,5×6', 80000, A, { tons: 20 })]), 'exact');
    assert.equal(it.priceText, '80' + NBSP + '000' + NBSP + '₽/т', 'неразрывные пробелы: цена и единица не рвутся на строки');
    assert.equal(it.label, 'СП А');
    assert.equal(it.grade, 'Ст3');
    assert.equal(it.size, '6 мм');
    assert.deepEqual(it.file, { name: 'СП А.xlsx', url: 'https://drive.google.com/open?id=fa' });
    assert.equal(it.dateText, '10.12');
    assert.equal(it.stockText, 'остаток 20 т');
  });

  test('ссылка — только https; чужая схема не становится ссылкой', () => {
    const bad = src('fx', 'СП Х', { fileUrl: 'javascript:alert(1)' });
    assert.equal(first(rowOf([item('1,5×6', 80000, bad)]), 'exact').file.url, null);
    const none = src('fy', 'СП Y', { fileUrl: undefined, fileName: undefined });
    assert.deepEqual(first(rowOf([item('1,5×6', 80000, none)]), 'exact').file, { name: null, url: null });
  });

  test('формат листа: раскрой; в СП не указан — так и сказано; у МС без раскроя — стандартный', () => {
    assert.equal(first(rowOf([item('1,5×6', 80000, A)]), 'exact').formatText, 'раскрой 1,5×6');
    assert.equal(first(rowOf([item(null, 80000, A)]), 'reference').formatText, 'раскрой не указан');
    assert.equal(first(rowOf([], [mcItem(65000)]), 'exact').formatText, 'формат стандартный (в прайсе МС его не пишут)');
  });

  test('не лист — формата нет', () => {
    const pipe = { key: 'pipe:57×3', kind: 'pipe', name: 'Труба', grade: 'Ст3', variant: 'es', metal: 'steel', special: null, cut: null,
      price: 60000, priceNote: null, tons: null, text: 'Труба 57х3', source: A, fileIdx: 0 };
    const v = V.view(rowOf([pipe], [], {}, 'Труба э/с 57х3 Ст3 — 5 т'));
    assert.equal(v.groups[0].items[0].formatText, null);
  });

  test('срок: действует до …; просрочено — «срок истёк …»; предупреждение о сроке — в предупреждениях', () => {
    const live = first(rowOf([item('1,5×6', 80000, src('fl', 'СП Л', { validTo: '2026-12-27' }))]), 'exact');
    assert.equal(live.validText, 'действует до 27.12.2026');
    const old = first(rowOf([item('1,5×6', 80000, src('fe', 'СП Е', { expired: true, validTo: '2026-11-27' }))]), 'expired');
    assert.equal(old.validText, 'срок истёк 27.11.2026');
    assert.ok(old.warnings.some((w) => /Срок действия, указанный в спецпредложении, истёк/.test(w)));
    assert.equal(first(rowOf([item('1,5×6', 80000, A)]), 'exact').validText, null);
  });

  test('ориентир: предупреждение из ТЗ дословно', () => {
    assert.ok(first(rowOf([item(null, 79000, A)]), 'reference').warnings.includes(REF));
  });

  test('одинаковые строки одного файла — одно предложение и «таких строк в файле: 4»', () => {
    const row = rowOf([item('1,5×6', 80000, A), item('1,5×6', 80000, A), item('1,5×6', 80000, A), item('1,5×6', 80000, A)]);
    const it = first(row, 'exact');
    assert.equal(V.view(row).groups[0].items.length, 1);
    assert.equal(it.countText, 'таких строк в файле: 4');
    assert.equal(first(rowOf([item('1,5×6', 80000, A)]), 'exact').countText, null);
  });
});

describe('VariantsCore.view: пометки и кнопки', () => {
  const offers = () => [item('1,5×6', 80000, A), item('1,5×6', 78500, B), item('2×6', 82000, A)];
  const groupOf = (row, type) => V.view(row).groups.find((g) => g.type === type);

  test('«в расчёте» — на предложении из расчёта; «самая выгодная» — только если в группе есть из чего выбирать', () => {
    const exact = groupOf(rowOf(offers()), 'exact');
    const cheap = exact.items.find((i) => i.price === 78500);
    assert.deepEqual(cheap.badges, ['в расчёте', 'самая выгодная']);
    assert.deepEqual(exact.items.find((i) => i.price === 80000).badges, []);
    const single = groupOf(rowOf(offers()), 'alt-cut').items[0];
    assert.deepEqual(single.badges, [], 'одно предложение в группе — сравнивать не с чем');
  });

  test('выбрано менеджером — «выбрано вами» вместо «в расчёте», есть «вернуть автоматический выбор»', () => {
    const list = offers(); // один набор: id позиции — файл:номер, у нового набора номера другие
    const id = groupOf(rowOf(list), 'alt-cut').items[0].id;
    const row = rowOf(list, [], { 0: { pick: id } });
    const picked = groupOf(row, 'alt-cut').items[0];
    assert.ok(picked.badges.includes('выбрано вами'));
    assert.ok(!picked.badges.includes('в расчёте'));
    assert.equal(picked.canUnpick, true);
    assert.equal(picked.canPick, false);
    const autoOne = groupOf(row, 'exact').items.find((i) => i.price === 78500);
    assert.ok(!autoOne.badges.includes('в расчёте'), 'автоматический больше не в расчёте');
  });

  test('«взять в расчёт» — у всех, кто не в расчёте и у кого есть цена и id', () => {
    const row = rowOf(offers());
    const exact = groupOf(row, 'exact').items;
    assert.equal(exact.find((i) => i.price === 78500).canPick, false, 'уже в расчёте');
    assert.equal(exact.find((i) => i.price === 80000).canPick, true);
    assert.equal(groupOf(row, 'alt-cut').items[0].canPick, true);
  });

  test('нет цены за тонну или нет id — кнопки нет', () => {
    const noPrice = item('2×6', null, A, { priceNote: 'цена за кг' });
    const row = rowOf([item('1,5×6', 80000, A), noPrice]);
    const g = V.view(row).groups.find((x) => x.items.some((i) => i.price === null));
    const it = g.items.find((i) => i.price === null);
    assert.equal(it.priceText, 'без цены');
    assert.equal(it.canPick, false);
    const bare = item('2×6', 81000, { type: 'offer', label: 'СП без файла', date: '2026-12-10', stale: false });
    assert.equal(V.view(rowOf([bare])).groups[0].items[0].canPick, false);
  });
});

describe('VariantsCore.view: дата документа', () => {
  test('даты в файле нет — дата не выдумывается (не сегодняшняя), предложение при этом показано', () => {
    const noDate = { type: 'offer', label: 'СП без даты', stale: false, expired: false, validTo: null, fileId: 'fn', fileName: 'без даты.xlsx',
      fileUrl: 'https://drive.google.com/open?id=fn' };
    const it = V.view(rowOf([item('1,5×6', 80000, noDate)])).groups[0].items[0];
    assert.equal(it.dateText, null);
    assert.equal(it.price, 80000);
  });
});

// Выпадающий список под позицией (2026-12-16, замечание Андрея): список свёрнут, чтобы не листать до следующей позиции;
// заголовок говорит, сколько предложений, что в расчёте и нужно ли выбирать.
describe('VariantsCore.view: заголовок выпадающего списка', () => {
  const NB = '\u00a0';
  const exactA = () => [item('1,5×6', 80000, A), item('1,5×6', 78500, B), item('2×6', 82000, A), item(null, 79000, A)];
  const LINE_2x6 = 'Лист 6 мм 2000х6000 Ст3 — 10 т';

  test('есть точное: «Предложения: N (по видам) · в расчёте: поставщик, цена»', () => {
    const v = V.view(rowOf(exactA()));
    assert.equal(v.state, 'auto');
    assert.match(v.summaryText, /^Предложения по данной позиции: 4 \(точных 2, альтернативных раскроев 1, ориентиров 1\)/);
    assert.match(v.summaryText, new RegExp('в расчёте: СП Б, 78' + NB + '500' + NB + '₽/т$'));
  });

  test('точного нет, есть только альтернативы — так и сказано: «в расчёте ничего — выберите предложение»', () => {
    const v = V.view(rowOf([item('1,5×6', 80000, A), item('1,5×3', 83000, A)], [], {}, LINE_2x6));
    assert.equal(v.state, 'none');
    assert.match(v.summaryText, /^Предложения по данной позиции: 2 \(альтернативных раскроев 2\) · в расчёте ничего — выберите предложение$/);
  });

  test('выбрано менеджером — «выбрано вами: …»', () => {
    const list = exactA();
    const id = V.view(rowOf(list, [], {}, LINE_2x6)).groups.find((g) => g.type === 'alt-cut').items[0].id;
    const v = V.view(rowOf(list, [], { 0: { pick: id } }, LINE_2x6));
    assert.equal(v.state, 'picked');
    assert.match(v.summaryText, /· выбрано вами: СП Б, 78\s500\s₽\/т$/, 'первое по цене альтернативное — СП Б');
  });

  test('заголовок из двух частей — «что найдено» и «что в расчёте» (страница красит их по-разному); вместе — summaryText', () => {
    const v = V.view(rowOf(exactA()));
    assert.equal(v.summaryLead, 'Предложения по данной позиции: 4 (точных 2, альтернативных раскроев 1, ориентиров 1)');
    assert.match(v.summaryStatus, /^в расчёте: СП Б, 78\s500\s₽\/т$/);
    assert.equal(v.summaryText, v.summaryLead + ' · ' + v.summaryStatus);
    const none = V.view(rowOf([item('1,5×6', 80000, A)], [], {}, LINE_2x6));
    assert.equal(none.summaryStatus, 'в расчёте ничего — выберите предложение');
  });

  test('предложений нет — заголовка нет (список не показывается)', () => {
    const v = V.view(rowOf([]));
    assert.equal(v.total, 0);
    assert.equal(v.summaryText, '');
    assert.deepEqual([v.summaryLead, v.summaryStatus], ['', '']);
    assert.equal(v.state, 'empty');
  });

  test('вид в заголовке: просроченные и «другие» тоже считаются', () => {
    const old = src('fe', 'СП Старое', { expired: true, validTo: '2026-11-27' });
    const v = V.view(rowOf([item('1,5×6', 80000, old), item('1,5×6', 90000, A, { grade: '09Г2С', text: 'Лист г/к 6 мм 09Г2С 1,5×6' })]));
    assert.match(v.summaryText, /просроченных 1/);
    assert.match(v.summaryText, /других 1/);
  });
});
