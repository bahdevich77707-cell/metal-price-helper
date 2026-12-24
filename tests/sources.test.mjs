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

describe('plan: только свежий прайс МС (динамика, 2026-12-18; три последних — 2026-12-23)', () => {
  // Старые архивы в папке — история для страницы динамики: помощник их не качает (за год ~150 файлов)
  const files = [
    { id: 'mc10', name: 'metserv.zip', modifiedTime: '2026-12-10T10:48:09Z' },
    { id: 'mc15', name: 'metserv (2).zip', modifiedTime: '2026-12-15T07:17:23Z' },
    { id: 'mc16', name: 'metserv (4).zip', modifiedTime: '2026-12-16T14:58:18Z' },
    { id: 'mc17', name: 'metserv 17.12.zip', modifiedTime: '2026-12-17T16:17:53Z' },
    { id: 'sp', name: 'СП.xlsx', modifiedTime: '2026-12-17T11:46:06Z' }
  ];
  const fresh = (f) => ({ name: f.name, modifiedTime: f.modifiedTime, parser: S.PARSER_VERSION, result: {} });

  test('пустой кеш: качаются три последних zip и СП, старые zip — нет', () => {
    const p = S.plan(files, {}, { mcLatestOnly: true });
    assert.deepEqual(p.download.sort(), ['mc15', 'mc16', 'mc17', 'sp']);
    assert.deepEqual(p.drop, []);
  });

  test('старый zip в кеше помощника — убирается', () => {
    const p = S.plan(files, { mc10: fresh(files[0]), mc16: fresh(files[2]), mc17: fresh(files[3]), sp: fresh(files[4]) }, { mcLatestOnly: true });
    assert.deepEqual(p.drop, ['mc10']);
    assert.deepEqual(p.keep.sort(), ['mc16', 'mc17', 'sp']);
    assert.deepEqual(p.download.sort(), ['mc15']);
  });

  test('новая версия разбора: перекачиваются только три последних zip, архивные — нет', () => {
    const old = (f) => ({ ...fresh(f), parser: S.PARSER_VERSION - 1 });
    const p = S.plan(files, { mc10: old(files[0]), mc17: old(files[3]), sp: fresh(files[4]) }, { mcLatestOnly: true });
    assert.deepEqual(p.download.sort(), ['mc15', 'mc16', 'mc17']);
    assert.deepEqual(p.drop, ['mc10']);
  });

  // Ревью 2026-12-18: «самый новый .zip» без проверки имени — чужой архив в папке (фото, СП в zip) стал бы «прайсом МС»,
  // настоящий metserv убран из кеша, у всех менеджеров пропала бы цена МС
  test('правило «только свежий» — только для metserv*.zip; чужой zip новее не вытесняет прайс', () => {
    const more = files.concat([{ id: 'photo', name: 'фото склада.zip', modifiedTime: '2026-12-18T09:00:00Z' }]);
    const p = S.plan(more, {}, { mcLatestOnly: true });
    assert.deepEqual(p.download.sort(), ['mc15', 'mc16', 'mc17', 'photo', 'sp']);
  });

  test('без опции — как раньше: качается всё', () => {
    assert.deepEqual(S.plan(files, {}).download.sort(), ['mc10', 'mc15', 'mc16', 'mc17', 'sp']);
  });

  // 2026-12-23: metserv (5) — прайс от 22.12, перезалит 23.12 в 06:30; metserv (9) скачан в 12:02, но внутри тот же прайс от 21.12
  // (как (7) и (8) — побайтно один файл). Выбор «самый новый по дате загрузки» оставил только (9): цены откатились с 22.12 на 21.12
  describe('прайс не откатывается назад из-за свежей даты загрузки (metserv (5)/(8)/(9), 2026-12-23)', () => {
    const drive = [
      { id: 'z5', name: 'metserv (5).zip', modifiedTime: '2026-12-23T06:30:19Z' },
      { id: 'z7', name: 'metserv (7).zip', modifiedTime: '2026-12-21T07:28:09Z' },
      { id: 'z8', name: 'metserv (8).zip', modifiedTime: '2026-12-22T08:12:09Z' },
      { id: 'z9', name: 'metserv (9).zip', modifiedTime: '2026-12-23T09:02:51Z' },
      { id: 'z2', name: 'metserv (2).zip', modifiedTime: '2026-12-15T07:17:23Z' }
    ];
    const mc = (f, date) => ({ name: f.name, modifiedTime: f.modifiedTime, parser: S.PARSER_VERSION,
      result: { kind: 'mc', result: { date, skipped: 0, items: [{ key: 'sheet:3 мм', kind: 'sheet', name: 'Лист', price: 60000, variant: null, metal: 'steel', cut: null, special: null, row: 1, text: 'Лист 3' }] }, error: null } });

    test('пустой кеш: (5) скачивается, хотя он не самый новый по дате загрузки', () => {
      const p = S.plan(drive, {}, { mcLatestOnly: true });
      assert.deepEqual(p.download.sort(), ['z5', 'z8', 'z9']);
    });

    test('в кеше (5) от 22.12, пришёл (9): (5) остаётся в кеше, даже если выпал бы из трёх последних', () => {
      const more = drive.concat([
        { id: 'z10', name: 'metserv (10).zip', modifiedTime: '2026-12-24T09:00:00Z' },
        { id: 'z11', name: 'metserv (11).zip', modifiedTime: '2026-12-25T09:00:00Z' },
        { id: 'z12', name: 'metserv (12).zip', modifiedTime: '2026-12-26T09:00:00Z' }
      ]);
      const p = S.plan(more, { z5: mc(drive[0], '2026-12-22') }, { mcLatestOnly: true });
      assert.ok(p.keep.includes('z5') && !p.drop.includes('z5'));
    });

    test('в подбор идёт прайс с более свежей датой внутри (22.12), а не загруженный позже (21.12)', () => {
      const cache = { z5: mc(drive[0], '2026-12-22'), z8: mc(drive[2], '2026-12-21'), z9: mc(drive[3], '2026-12-21') };
      const s = S.summary(cache, '2026-12-23', {}, '2026-12-23T09:10:00Z');
      assert.equal(s.mc.length, 1);
      assert.equal(s.mc[0].source.date, '2026-12-22');
      assert.equal(s.mc[0].source.fileName, 'metserv (5).zip');
      assert.match(s.list.find((r) => r.id === 'z9').note, /не используется/);
    });

    test('два файла одной даты (МС отдал тот же прайс дважды): в подбор один, позиции не удваиваются', () => {
      const cache = { z8: mc(drive[2], '2026-12-21'), z9: mc(drive[3], '2026-12-21') };
      const s = S.summary(cache, '2026-12-23', {}, '2026-12-23T09:10:00Z');
      assert.equal(s.mc.length, 1);
      assert.equal(s.mc[0].source.fileName, 'metserv (9).zip');
      assert.match(s.list.find((r) => r.id === 'z8').note, /тот же прайс/);
    });

    test('прайс от 21.12, скачанный 23.12: в списке пояснение, что новее у МС пока нет', () => {
      const s = S.summary({ z9: mc(drive[3], '2026-12-21') }, '2026-12-23', {}, '2026-12-23T09:10:00Z');
      assert.equal(s.list[0].date, '2026-12-21');
      assert.match(s.list[0].note, /прайс МС от 21\.12: новее на сайте МС пока нет/);
    });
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

  // 2026-12-24: на странице не было grades-core.js — архив запомнил «metserv (6).zip — не разобран (reading 'find')»,
  // а после исправления файл с той же датой и версией так и оставался ошибкой
  test('запись с ошибкой разбора перечитывается, даже при том же файле и версии', () => {
    const p = S.planArchive(files, { dec: { ...rec(files[1]), error: 'не разобран' }, dec2: { ...rec(files[2]), error: null } }, '2026-09-19');
    assert.deepEqual(p.download, ['dec']);
    assert.deepEqual(p.keep, ['dec2']);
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

describe('архив прайсов МС: withMcArchive и имена архива', () => {
  test('из архива — только прайсы МС, копии файлов папки (тот же MD5) не добавляются', () => {
    const main = [{ id: 'm6', name: 'metserv (6).zip', md5: 'aaa' }, { id: 'sp', name: 'СП.xlsx', md5: 'ccc' }];
    const arch = [{ id: 'a1', name: 'Металл Сервис 2026-12-24.zip', md5: 'aaa' }, { id: 'a2', name: 'Металл Сервис 2026-12-22.zip', md5: 'bbb' },
      { id: 'x', name: 'заметки.zip', md5: 'ddd' }, { id: 'a3', name: 'Металл Сервис загружен 2026-12-20.zip' }];
    const out = S.withMcArchive(main, arch);
    assert.deepEqual(out.map((f) => f.id), ['m6', 'sp', 'a2', 'a3']);
    assert.equal(out[2].archive, true);
    assert.equal(arch[1].archive, undefined, 'исходные записи не меняются');
  });

  test('архивный прайс — прайс МС для плана помощника и динамики', () => {
    const files = [{ id: 'a2', name: 'Металл Сервис 2026-12-22.zip', modifiedTime: '2026-12-24T08:00:00Z', archive: true }];
    assert.deepEqual(S.plan(files, {}, { mcLatestOnly: true }).download, ['a2']);
    assert.deepEqual(S.planArchive(files, {}, '2026-09-25').download, ['a2']);
  });

  test('архивный zip разбирается как прайс МС', async () => {
    const r = await S.parseFile('Металл Сервис 2026-12-22.zip', new Uint8Array([1, 2, 3]));
    assert.equal(r.kind, 'mc');
  });
});

describe('planArchive без since — вся история', () => {
  test('since null: качаются прайсы МС любой давности', () => {
    const files = [{ id: 'old', name: 'Металл Сервис 2025-03-01.zip', modifiedTime: '2025-03-01T08:00:00Z' }, { id: 'sp', name: 'СП.xlsx', modifiedTime: '2025-03-01T08:00:00Z' }];
    assert.deepEqual(S.planArchive(files, {}, null).download, ['old']);
  });
});
