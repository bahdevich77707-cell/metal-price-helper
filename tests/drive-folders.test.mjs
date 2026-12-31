import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
globalThis.SourcesCore = require('../sources-core.js');
const SC = globalThis.SourcesCore;
const D = require('../drive.js');
const Settings = require('../helper-settings.js');

// Папки по поставщикам (Андрей 2026-12-30): помощник читает «клэд код» и папки «Актуальные прайсы», «Специальные предложения»
// с подпапками. Архив не читается как действующие цены; один и тот же файл в двух местах — один раз.
const FOLDER = 'application/vnd.google-apps.folder';
const file = (id, name, md5 = 'm' + id) => ({ id, name, modifiedTime: 't' + id, md5Checksum: md5, mimeType: 'application/pdf' });
const dir = (id, name) => ({ id, name, mimeType: FOLDER });

// Диск из словаря: папка → содержимое; число вместо списка — код ошибки
function disk(tree) {
  const asked = [];
  globalThis.fetch = async (url) => {
    const q = new URL(url).searchParams.get('q');
    const id = /^'([^']+)' in parents/.exec(q)[1], folders = q.includes("mimeType = '" + FOLDER + "'");
    asked.push(id);
    const c = tree[id];
    if (typeof c === 'number') return { ok: false, status: c };
    return { ok: true, status: 200, json: async () => ({ files: (c || []).filter((f) => (f.mimeType === FOLDER) === folders) }) };
  };
  return asked;
}
const EXTRA = [{ id: 'P', name: 'Актуальные прайсы' }, { id: 'S', name: 'Спецпредложения' }];
const tree = () => ({
  ROOT: [file('r1', 'Промстрой 2026-12-29.xlsx'), file('bm', '28.12.2026_BM.xls'), dir('A', 'АРХИВ ПРАЙСОВ'), dir('P', 'актуальные прайсы')],
  A: [file('old', 'НТПЗ 2026-12-01.pdf')],
  P: [dir('PN', 'НТПЗ'), dir('PP', 'ПРОМСТРОЙМЕТАЛЛ'), dir('PA', 'архив'), dir('PO', 'Старые')],
  PN: [file('n1', 'НТПЗ 2026-12-30.pdf')], PP: [file('p1', 'Промстрой 2026-12-30.xlsx')], PA: [file('x', 'НТПЗ 2026-01-01.pdf')], PO: [file('y', 'НТПЗ 2026-01-02.pdf')],
  S: [dir('SM', 'МЕТАЛЛОТОРГ'), file('s0', 'СП без папки.xlsx')], SM: [file('s1', 'СП Металлоторг.xlsx')]
});

describe('чтение папок по поставщикам', () => {
  test('корень + новые папки с подпапками; архив не читается; у файла — его папка', async () => {
    const asked = disk(tree());
    const files = await D.listSources('ROOT', null, 'T', EXTRA);
    assert.deepEqual(files.map((f) => f.id).sort(), ['bm', 'n1', 'p1', 'r1', 's0', 's1']);
    for (const id of ['A', 'PA', 'PO']) assert.ok(!asked.includes(id), 'архив ' + id + ' не открывается');
    const at = (id) => files.find((f) => f.id === id).folder;
    assert.equal(at('n1'), 'Актуальные прайсы / НТПЗ');
    assert.equal(at('s0'), 'Спецпредложения');
    assert.equal(at('r1'), 'общая папка');
  });

  test('пока новые папки пустые — тот же набор файлов, что раньше', async () => {
    disk({ ROOT: [file('r1', 'metserv.zip')], P: [], S: [] });
    assert.deepEqual((await D.listSources('ROOT', null, 'T', EXTRA)).map((f) => f.id), ['r1']);
  });

  test('копия в корне и в новой папке — один раз, берётся из новой; повторная загрузка того же файла не двоится', async () => {
    disk({ ROOT: [file('r', 'СП.xlsx', 'same'), file('b1', 'a.xls', 'twin'), file('b2', 'a (1).xls', 'twin')], P: [], S: [file('s', 'СП.xlsx', 'same'), file('s2', 'СП (1).xlsx', 'same')] });
    const ids = (await D.listSources('ROOT', null, 'T', EXTRA)).map((f) => f.id);
    assert.deepEqual(ids, ['b1', 'b2', 's'], 'копии внутри корня — как раньше, их видит журнал биржи и контроль');
  });

  test('копия из архива МС не добавляется, если прайс лежит в папке поставщика', async () => {
    disk({ ROOT: [], P: [file('z', 'metserv.zip', 'h1')], S: [], ARCH: [file('a1', 'Металл Сервис 2026-12-29.zip', 'h1'), file('a2', 'Металл Сервис 2026-12-25.zip', 'h2')] });
    const files = await D.listSources('ROOT', 'ARCH', 'T', EXTRA);
    assert.deepEqual(files.map((f) => [f.id, !!f.archive]), [['z', false], ['a2', true]]);
  });

  test('новая папка или подпапка не читается — ошибка с названием папки, а не тихая потеря цен', async () => {
    disk({ ...tree(), S: 403 });
    await assert.rejects(D.listSources('ROOT', null, 'T', EXTRA), /Спецпредложения.*нет доступа/);
    disk({ ...tree(), PN: 404 });
    await assert.rejects(D.listSources('ROOT', null, 'T', EXTRA), /НТПЗ.*не найдены/);
    disk({ ...tree(), P: 401 });
    await assert.rejects(D.listSources('ROOT', null, 'T', EXTRA), /вход устарел/);
  });

  test('в настройках — две новые папки, не архивы', () => {
    assert.deepEqual(Settings.extraFolders.map((f) => f.id), ['1fnRxULbmxC5KQ6naCyFOfQ9LH3kVukAO', '1pv9kQadoP_sQ-hOuRkZTIrt8yUamX2KK', '1mNF5i-P-gjcUKd8oMslTSQ8oQow8CpSb']);
    assert.ok(!Settings.extraFolders.some((f) => f.id === '1xOMu9KhLY_tuN1IovaNKVaRbLt7acpzp'));
  });

  test('помощник берёт самый новый прайс поставщика, где бы он ни лежал', () => {
    const files = [{ id: 'r', name: 'Промстрой 2026-12-29.xlsx', modifiedTime: '2026-12-29' }, { id: 'p', name: 'Промстрой 2026-12-30.xlsx', modifiedTime: '2026-12-30' }];
    assert.deepEqual(SC.plan(files, {}, { mcLatestOnly: true }).download, ['p']);
  });
});
