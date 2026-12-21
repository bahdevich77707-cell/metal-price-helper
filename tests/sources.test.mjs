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
      same: { name: 'ОВЧМ.xlsx', modifiedTime: '2026-12-01T08:00:00Z', parser: S.PARSER_VERSION, result: {} },
      gone: { name: 'старое.xls', modifiedTime: '2026-11-01T08:00:00Z', result: {} }
    };
    assert.deepEqual(S.plan(files, cache), { download: ['new', 'changed'], keep: ['same'], drop: ['gone'] });
  });

  test('пустой кеш — качается всё', () => {
    assert.deepEqual(S.plan([{ id: 'a', name: 'a.xls', modifiedTime: 't' }], null), { download: ['a'], keep: [], drop: [] });
  });
});

describe('plan: только свежий прайс МС (динамика, 2026-12-18)', () => {
  const files = [
    { id: 'mc15', name: 'metserv (2).zip', modifiedTime: '2026-12-15T07:17:23Z' },
    { id: 'mc17', name: 'metserv 17.12.zip', modifiedTime: '2026-12-17T16:17:53Z' },
    { id: 'sp', name: 'СП.xlsx', modifiedTime: '2026-12-17T11:46:06Z' }
  ];
  const fresh = (f) => ({ name: f.name, modifiedTime: f.modifiedTime, parser: S.PARSER_VERSION, result: {} });

  test('пустой кеш: качаются самый новый zip и СП, старый zip — нет', () => {
    const p = S.plan(files, {}, { mcLatestOnly: true });
    assert.deepEqual(p.download.sort(), ['mc17', 'sp']);
    assert.deepEqual(p.drop, []);
  });

  test('старый zip в кеше помощника — убирается', () => {
    const p = S.plan(files, { mc15: fresh(files[0]), mc17: fresh(files[1]), sp: fresh(files[2]) }, { mcLatestOnly: true });
    assert.deepEqual(p.drop, ['mc15']);
    assert.deepEqual(p.keep.sort(), ['mc17', 'sp']);
    assert.deepEqual(p.download, []);
  });

  test('новая версия разбора: перекачивается только свежий zip, архивный — нет', () => {
    const old = (f) => ({ ...fresh(f), parser: S.PARSER_VERSION - 1 });
    const p = S.plan(files, { mc15: old(files[0]), mc17: old(files[1]), sp: fresh(files[2]) }, { mcLatestOnly: true });
    assert.deepEqual(p.download, ['mc17']);
    assert.deepEqual(p.drop, ['mc15']);
  });

  // Ревью 2026-12-18: «самый новый .zip» без проверки имени — чужой архив в папке (фото, СП в zip) стал бы «прайсом МС»,
  // настоящий metserv убран из кеша, у всех менеджеров пропала бы цена МС
  test('правило «только свежий» — только для metserv*.zip; чужой zip новее не вытесняет прайс', () => {
    const more = files.concat([{ id: 'photo', name: 'фото склада.zip', modifiedTime: '2026-12-18T09:00:00Z' }]);
    const p = S.plan(more, {}, { mcLatestOnly: true });
    assert.deepEqual(p.download.sort(), ['mc17', 'photo', 'sp']);
  });

  test('без опции — как раньше: качается всё', () => {
    assert.deepEqual(S.plan(files, {}).download.sort(), ['mc15', 'mc17', 'sp']);
  });
});

describe('planArchive: какие прайсы МС качает страница динамики', () => {
  const files = [
    { id: 'aug', name: 'metserv.zip', modifiedTime: '2026-08-01T08:00:00Z' },
    { id: 'dec', name: 'metserv (2).zip', modifiedTime: '2026-12-15T08:00:00Z' },
    { id: 'dec2', name: 'metserv 17.12.zip', modifiedTime: '2026-12-17T08:00:00Z' },
    { id: 'sp', name: 'СП.xlsx', modifiedTime: '2026-12-17T08:00:00Z' }
  ];
  const rec = (f, parser = S.PARSER_VERSION) => ({ name: f.name, modifiedTime: f.modifiedTime, parser, mcParser: S.MC_VERSION, date: null, items: [] });

  // 2026-12-20: архиву своя версия — MC_VERSION (чтение прайса МС), а не общая PARSER_VERSION: правка разбора заявок не перекачивает 90 дней архива
  test('архив: прежняя PARSER_VERSION, но та же MC_VERSION — из архива; другая MC_VERSION — заново; записи без mcParser — версия 1', () => {
    const old = (f, extra) => ({ name: f.name, modifiedTime: f.modifiedTime, parser: S.PARSER_VERSION - 3, date: null, items: [], ...extra });
    const p = S.planArchive(files, { dec: old(files[1], { mcParser: S.MC_VERSION }), dec2: old(files[2], { mcParser: S.MC_VERSION + 1 }) }, '2026-09-19');
    assert.deepEqual(p.keep, ['dec']);
    assert.deepEqual(p.download, ['dec2']);
    // Запись без mcParser — версия 1: чтение с тех пор менялось («НН» — некондиция, версия 2), поэтому заново
    assert.ok(S.MC_VERSION > 1);
    assert.deepEqual(S.planArchive([files[1]], { dec: old(files[1], {}) }, '2026-09-19').download, ['dec']);
  });

  test('только zip не старше since; в архиве с той же версией — из архива, с прежней — заново', () => {
    const p = S.planArchive(files, { dec: rec(files[1]), dec2: { ...rec(files[2]), mcParser: S.MC_VERSION + 1 } }, '2026-09-19');
    assert.deepEqual(p.keep, ['dec']);
    assert.deepEqual(p.download, ['dec2']);
    assert.deepEqual(p.drop, []);
  });

  test('файла больше нет в папке или он старше since — убирается из архива', () => {
    const p = S.planArchive(files, { gone: { name: 'x.zip', modifiedTime: '2026-12-01T00:00:00Z', parser: S.PARSER_VERSION }, aug: rec(files[0]) }, '2026-09-19');
    assert.deepEqual(p.drop.sort(), ['aug', 'gone']);
    assert.deepEqual(p.download.sort(), ['dec', 'dec2']);
  });

  test('чужой zip в архив не качается', () => {
    const p = S.planArchive(files.concat([{ id: 'photo', name: 'фото.zip', modifiedTime: '2026-12-18T08:00:00Z' }]), {}, '2026-09-19');
    assert.ok(!p.download.includes('photo'));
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

  // Решение Андрея 2026-12-16: файл лежит в общей папке — СП действует. Срок из шапки истёк — цены в подборе,
  // с пометкой expired (предупреждение показывает ядро помощника); из папки удалили — исчезает (plan.drop)
  test('СП с периодом в прошлом — в подборе с пометкой expired и сроком, в списке — пометка', async () => {
    const cache = { a: await entry('Действующие скидки.xlsx', OFFER_ROWS, '2026-09-22T10:00:00Z') };
    const s = S.summary(cache, '2026-12-13', cfg);
    assert.ok(s.offers.length > 0);
    assert.ok(s.offers.every((o) => o.source.expired === true && o.source.validTo === '2026-09-27' && o.source.stale === false));
    assert.equal(s.list.length, 1);
    assert.match(s.list[0].note, /срок истёк/);
    assert.equal(s.list[0].date, '2026-09-22');
  });

  test('СП без даты в файле — дата из modifiedTime; возраст файла его не исключает и не «старит»', async () => {
    const cache = { a: await entry('СП Северсталь.xlsx', OFFER_NO_PERIOD, '2026-12-01T10:00:00Z') };
    const s = S.summary(cache, '2026-12-13', cfg);
    assert.equal(s.offers.length, 1);
    assert.deepEqual(s.offers[0].source, { type: 'offer', label: 'СП Северсталь', date: '2026-12-01', stale: false, expired: false, validTo: null,
      fileId: 'a', fileName: 'СП Северсталь.xlsx', fileUrl: 'https://drive.google.com/open?id=a' });
    assert.equal(s.offers[0].fileIdx, 0);
    assert.equal(s.list[0].stale, false);
    assert.equal(s.list[0].note, null);
  });

  test('свежее СП — в подборе, не expired', async () => {
    const cache = { a: await entry('СП Северсталь.xlsx', OFFER_NO_PERIOD, '2026-12-10T10:00:00Z') };
    const s = S.summary(cache, '2026-12-13', cfg);
    assert.equal(s.offers[0].source.stale, false);
    assert.equal(s.offers[0].source.expired, false);
    assert.equal(s.list[0].note, null);
    assert.equal(s.list[0].label, 'СП Северсталь');
  });

  test('срок в шапке ещё не истёк — validTo виден, expired нет', async () => {
    const cache = { a: await entry('Действующие скидки.xlsx', OFFER_ROWS, '2026-09-22T10:00:00Z') };
    const s = S.summary(cache, '2026-09-25', cfg);
    assert.ok(s.offers.every((o) => o.source.expired === false && o.source.validTo === '2026-09-27'));
    assert.equal(s.list[0].note, null);
  });

  test('прайс МС: позиции с source; из двух прайсов разных дат в подборе только новый', async () => {
    const cache = {
      old: await entry('listovojprokat.xlsx', MC_OLD, '2026-12-01T10:00:00Z'),
      cur: await entry('listovojprokat (1).xlsx', MC_ROWS, '2026-12-10T10:00:00Z')
    };
    const s = S.summary(cache, '2026-12-13', cfg);
    assert.equal(s.mc.length, 1);
    assert.equal(s.mc[0].price, 55990);
    assert.deepEqual(s.mc[0].source, { type: 'mc', label: 'Прайс МС', date: '2026-12-10', stale: false,
      fileId: 'cur', fileName: 'listovojprokat (1).xlsx', fileUrl: 'https://drive.google.com/open?id=cur' });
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
