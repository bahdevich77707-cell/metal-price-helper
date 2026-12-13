import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { makeZip } from './helpers/make-zip.mjs';
import { makeXlsx } from './helpers/make-xlsx.mjs';
const S = createRequire(import.meta.url)('../sources-core.js');

// Синтетические таблицы: СП — строки из «Действующие скидки» без реквизитов, прайс МС — раздел г/к листа
const OFFER_ROWS = [
  ['Акция'],
  ['22.09.26 - 27.09.26'],
  ['Номенклатура (Склад)', 'Количество, тн.', 'Прайс'],
  ['*Лист г/к   3,00х1500х 6000 09Г2С ГОСТ 19281-2014   СС ', 3.22, 66330]
];
const OFFER_NO_PERIOD = [
  ['Номенклатура', 'Остаток, тн', 'Цена'],
  ['Лист г/к 4х1500х6000 Ст3сп', 5, 61000]
];
const MC_ROWS = [
  [null, null, null, null, null, 'Прайс-лист   от   10.12.2026   11:04'],
  ['Листовой прокат', null, null, null],
  ['СТАЛЬ ЛИСТОВАЯ Г/К ОБЫЧ КАЧЕСТВА', null, null, null],
  ['Марка', 'толщина', 'Ед.изм', 'Цена'],
  ['Ст3 н/обр', 2, 'т', 55990]
];
const MC_OLD = MC_ROWS.map((r, i) => (i === 0 ? [null, null, null, null, null, 'Прайс-лист   от   01.12.2026'] : r.slice()));
MC_OLD[4] = ['Ст3 н/обр', 2, 'т', 50000];

const NOT_PARSED = 'не разобран, пришлите образец';

describe('plan: что скачать, что взять из кеша, что убрать', () => {
  test('новый и изменённый файл качаются, неизменный — из кеша, исчезнувший — удаляется', () => {
    const files = [
      { id: 'new', name: 'СП.xlsx', modifiedTime: '2026-12-13T10:00:00Z' },
      { id: 'changed', name: 'metserv.zip', modifiedTime: '2026-12-13T09:00:00Z' },
      { id: 'same', name: 'ОВЧМ.xlsx', modifiedTime: '2026-12-01T08:00:00Z' }
    ];
    const cache = {
      changed: { name: 'metserv.zip', modifiedTime: '2026-12-10T09:00:00Z', result: {} },
      same: { name: 'ОВЧМ.xlsx', modifiedTime: '2026-12-01T08:00:00Z', result: {} },
      gone: { name: 'старое.xls', modifiedTime: '2026-11-01T08:00:00Z', result: {} }
    };
    assert.deepEqual(S.plan(files, cache), { download: ['new', 'changed'], keep: ['same'], drop: ['gone'] });
  });

  test('пустой кеш — качается всё', () => {
    assert.deepEqual(S.plan([{ id: 'a', name: 'a.xls', modifiedTime: 't' }], null), { download: ['a'], keep: [], drop: [] });
  });
});

describe('parseFile: файл папки → прайс МС, СП или пропуск', () => {
  test('.xlsx с понятной шапкой — СП', async () => {
    const r = await S.parseFile('Действующие скидки.xlsx', makeXlsx({ 'Лист1': OFFER_ROWS }));
    assert.equal(r.kind, 'offer');
    assert.equal(r.error, null);
    assert.equal(r.result.items[0].price, 66330);
    assert.equal(r.result.period.to, '2026-09-27');
  });

  test('listovojprokat.xlsx — часть прайса МС', async () => {
    const r = await S.parseFile('listovojprokat.xlsx', makeXlsx({ 'Лист1': MC_ROWS }));
    assert.equal(r.kind, 'mc');
    assert.equal(r.error, null);
    assert.equal(r.result.date, '2026-12-10');
    assert.equal(r.result.items[0].price, 55990);
  });

  test('metserv.zip: нужные файлы разобраны, остальные проигнорированы', async () => {
    const zip = makeZip({
      'listovojprokat.xlsx': makeXlsx({ 'Лист1': MC_ROWS }),
      'metizy.xlsx': makeXlsx({ 'Лист1': [['мусор']] }),
      'readme.txt': 'не Excel'
    });
    const r = await S.parseFile('metserv.zip', zip);
    assert.equal(r.kind, 'mc');
    assert.equal(r.error, null);
    assert.equal(r.result.date, '2026-12-10');
    assert.equal(r.result.items.length, 1);
  });

  test('.zip без файлов прайса МС — не разобран', async () => {
    const r = await S.parseFile('фото.zip', makeZip({ 'a.jpg': [1, 2, 3] }));
    assert.equal(r.kind, 'skip');
    assert.match(r.error, /не разобран, пришлите образец/);
  });

  test('.pdf — пропуск с пометкой', async () => {
    const r = await S.parseFile('СП Северсталь.pdf', new Uint8Array([0x25, 0x50, 0x44, 0x46]));
    assert.deepEqual(r, { kind: 'skip', result: null, error: NOT_PARSED });
  });

  test('битый .xlsx — ошибка, без исключения', async () => {
    const r = await S.parseFile('СП.xlsx', new Uint8Array([0x50, 0x4b, 3, 4, 1, 2, 3]));
    assert.equal(r.kind, 'offer');
    assert.equal(r.result, null);
    assert.match(r.error, /не разобран, пришлите образец/);
  });

  test('чужая таблица .xlsx — СП не разобрано, причина в error', async () => {
    const r = await S.parseFile('отчёт.xlsx', makeXlsx({ 'Лист1': [['Фамилия', 'Телефон'], ['Иванов', '123']] }));
    assert.equal(r.kind, 'offer');
    assert.equal(r.error, NOT_PARSED);
  });
});

describe('summary: что идёт в подбор и что видно в списке', () => {
  const cfg = { offerStaleDays: 7 };
  async function entry(name, rows, modifiedTime) {
    const parsed = await S.parseFile(name, makeXlsx({ 'Лист1': rows }));
    return { name, modifiedTime, result: parsed };
  }

  test('СП с периодом в прошлом — не в подборе, в списке «срок закончился»', async () => {
    const cache = { a: await entry('Действующие скидки.xlsx', OFFER_ROWS, '2026-09-22T10:00:00Z') };
    const s = S.summary(cache, '2026-12-13', cfg);
    assert.equal(s.offers.length, 0);
    assert.equal(s.list.length, 1);
    assert.equal(s.list[0].note, 'срок закончился');
    assert.equal(s.list[0].date, '2026-09-22');
  });

  test('СП без даты в файле — дата из modifiedTime; старше offerStaleDays — stale', async () => {
    const cache = { a: await entry('СП Северсталь.xlsx', OFFER_NO_PERIOD, '2026-12-01T10:00:00Z') };
    const s = S.summary(cache, '2026-12-13', cfg);
    assert.equal(s.offers.length, 1);
    assert.deepEqual(s.offers[0].source, { type: 'offer', label: 'СП Северсталь', date: '2026-12-01', stale: true });
    assert.equal(s.list[0].stale, true);
    assert.equal(s.list[0].note, 'старое');
  });

  test('свежее СП — в подборе, не stale', async () => {
    const cache = { a: await entry('СП Северсталь.xlsx', OFFER_NO_PERIOD, '2026-12-10T10:00:00Z') };
    const s = S.summary(cache, '2026-12-13', cfg);
    assert.equal(s.offers[0].source.stale, false);
    assert.equal(s.list[0].note, null);
    assert.equal(s.list[0].label, 'СП Северсталь');
  });

  test('прайс МС: позиции с source; из двух прайсов разных дат в подборе только новый', async () => {
    const cache = {
      old: await entry('listovojprokat.xlsx', MC_OLD, '2026-12-01T10:00:00Z'),
      cur: await entry('listovojprokat (1).xlsx', MC_ROWS, '2026-12-10T10:00:00Z')
    };
    const s = S.summary(cache, '2026-12-13', cfg);
    assert.equal(s.mc.length, 1);
    assert.equal(s.mc[0].price, 55990);
    assert.deepEqual(s.mc[0].source, { type: 'mc', label: 'Прайс МС', date: '2026-12-10', stale: false });
    const old = s.list.find((x) => x.date === '2026-12-01');
    assert.equal(old.note, 'есть прайс новее — не используется');
  });

  test('неразобранный файл виден в списке с пометкой, остальные работают', async () => {
    const cache = {
      pdf: { name: 'СП.pdf', modifiedTime: '2026-12-12T10:00:00Z', result: await S.parseFile('СП.pdf', new Uint8Array([1])) },
      ok: await entry('СП Северсталь.xlsx', OFFER_NO_PERIOD, '2026-12-12T10:00:00Z')
    };
    const s = S.summary(cache, '2026-12-13', cfg);
    assert.equal(s.offers.length, 1);
    const pdf = s.list.find((x) => x.name === 'СП.pdf');
    assert.equal(pdf.error, NOT_PARSED);
    assert.equal(pdf.label, 'СП.pdf');
  });

  test('позиции в кеше не меняются (source добавляется к копии)', async () => {
    const cache = { a: await entry('СП Северсталь.xlsx', OFFER_NO_PERIOD, '2026-12-10T10:00:00Z') };
    S.summary(cache, '2026-12-13', cfg);
    assert.equal(cache.a.result.result.items[0].source, undefined);
  });
});
