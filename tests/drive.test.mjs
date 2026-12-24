import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const D = createRequire(import.meta.url)('../drive.js');

// Сеть подменяется: проверяем, какие запросы уходят в Drive API и как разбираются ответы
let calls;
function stubFetch(responses) {
  calls = [];
  globalThis.fetch = async (url, opts) => {
    calls.push({ url, auth: opts.headers.Authorization });
    const r = responses.shift();
    return { ok: r.status === 200, status: r.status, json: async () => r.json, arrayBuffer: async () => new Uint8Array(r.bytes || []).buffer };
  };
}

describe('Drive: список и скачивание', () => {
  beforeEach(() => { calls = []; });

  test('list идёт по страницам, Таблица Google получает .xlsx и пометку выгрузки', async () => {
    stubFetch([
      { status: 200, json: { nextPageToken: 'p2', files: [{ id: '1', name: 'metserv.zip', modifiedTime: 't1', mimeType: 'application/zip' }] } },
      { status: 200, json: { files: [{ id: '2', name: 'СП ОВЧМ', modifiedTime: 't2', mimeType: 'application/vnd.google-apps.spreadsheet' }] } }
    ]);
    const files = await D.list("abc'1", 'TOK');
    assert.deepEqual(files.map((f) => [f.id, f.name, f.exportXlsx]), [['1', 'metserv.zip', false], ['2', 'СП ОВЧМ.xlsx', true]]);
    assert.equal(calls.length, 2);
    assert.equal(calls[0].auth, 'Bearer TOK');
    const q = decodeURIComponent(new URL(calls[0].url).searchParams.get('q'));
    assert.match(q, /'abc\\'1' in parents and trashed = false/);
    assert.match(calls[1].url, /pageToken=p2/);
  });

  test('download: обычный файл — alt=media, Таблица Google — export в xlsx', async () => {
    stubFetch([{ status: 200, bytes: [1, 2, 3] }, { status: 200, bytes: [9] }]);
    assert.deepEqual([...await D.download('f1', 'TOK')], [1, 2, 3]);
    assert.deepEqual([...await D.download('f2', 'TOK', true)], [9]);
    assert.match(calls[0].url, /files\/f1\?alt=media/);
    assert.match(calls[1].url, /files\/f2\/export\?mimeType=application%2Fvnd\.openxmlformats/);
  });

  test('ошибки Диска — понятным текстом для менеджера', async () => {
    stubFetch([{ status: 401 }, { status: 403 }, { status: 404 }]);
    await assert.rejects(D.list('x', 'T'), /вход устарел/);
    await assert.rejects(D.list('x', 'T'), /нет доступа к папке/);
    await assert.rejects(D.download('x', 'T'), /не найдены/);
  });

  test('signIn без clientId — отказ с подсказкой про настройки', async () => {
    await assert.rejects(D.signIn(''), /googleClientId/);
  });
});

describe('Drive: автор файла и кто вошёл (журнал биржевых загрузок)', () => {
  test('list отдаёт, кто последним положил файл; me — адрес вошедшего', async () => {
    stubFetch([
      { status: 200, json: { files: [{ id: '1', name: '23.12.2026_BM.xls', modifiedTime: 't', createdTime: 'c', mimeType: 'application/vnd.ms-excel',
        lastModifyingUser: { displayName: 'Сотрудник', emailAddress: 'worker@example.com' } }, { id: '2', name: 'x.xls', modifiedTime: 't' }] } },
      { status: 200, json: { user: { displayName: 'Андрей', emailAddress: 'boss@example.com' } } },
    ]);
    const files = await D.list('F', 'T');
    assert.deepEqual(files[0].user, { name: 'Сотрудник', email: 'worker@example.com' });
    assert.equal(files[1].user, null);
    assert.match(decodeURIComponent(calls[0].url), /lastModifyingUser\(displayName,emailAddress\)/);
    assert.deepEqual(await D.me('T'), { name: 'Андрей', email: 'boss@example.com' });
    assert.match(calls[1].url, /about\?fields=/);
  });
});

describe('Drive: загрузка файла в папку (биржевые отчёты, Андрей 2026-12-24)', () => {
  const td = new TextDecoder();
  function stubUpload(status, json) {
    calls = [];
    globalThis.fetch = async (url, opts) => {
      calls.push({ url, opts });
      return { ok: status === 200, status, json: async () => json };
    };
  }

  test('upload: multipart в папку — имя и parents в метаданных, байты файла как есть, вход — Bearer', async () => {
    stubUpload(200, { id: 'new1', name: '23.12.2026_BM.xls', createdTime: 'c', modifiedTime: 'm' });
    const bytes = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 1, 2, 3]);
    const f = await D.upload('FOLDER', { name: '23.12.2026_BM.xls', bytes }, 'TOK');
    assert.equal(f.id, 'new1');
    const c = calls[0];
    assert.match(c.url, /^https:\/\/www\.googleapis\.com\/upload\/drive\/v3\/files\?uploadType=multipart&supportsAllDrives=true/);
    assert.equal(c.opts.method, 'POST');
    assert.equal(c.opts.headers.Authorization, 'Bearer TOK');
    const boundary = /boundary=([^;]+)/.exec(c.opts.headers['Content-Type'])[1];
    const body = c.opts.body;
    const text = td.decode(body);
    assert.match(text, /"name":"23\.12\.2026_BM\.xls"/);
    assert.match(text, /"parents":\["FOLDER"\]/);
    assert.match(text, /Content-Type: application\/vnd\.ms-excel/);
    // байты файла лежат в теле без изменений
    const at = body.findIndex((b, i) => b === 0xd0 && body[i + 1] === 0xcf && body[i + 2] === 0x11);
    assert.deepEqual([...body.slice(at, at + 7)], [...bytes]);
    assert.ok(text.trimEnd().endsWith('--' + boundary + '--'));
  });

  test('upload .xlsx — тип книги Excel 2007', async () => {
    stubUpload(200, { id: 'x' });
    await D.upload('F', { name: 'BM.xlsx', bytes: new Uint8Array([0x50, 0x4b]) }, 'T');
    assert.match(td.decode(calls[0].opts.body), /spreadsheetml\.sheet/);
  });

  test('upload: нет права «Редактор» — понятная причина; папку Google не показал — подсказка про разрешение', async () => {
    stubUpload(403, { error: { message: 'The user does not have sufficient permissions' } });
    await assert.rejects(D.upload('F', { name: 'a.xls', bytes: new Uint8Array(1) }, 'T'), /роль «Редактор»/);
    stubUpload(404, { error: { message: 'File not found: F.' } });
    await assert.rejects(D.upload('F', { name: 'a.xls', bytes: new Uint8Array(1) }, 'T'), /не дал положить файл в папку.*driveUploadScope/s);
    stubUpload(401, {});
    await assert.rejects(D.upload('F', { name: 'a.xls', bytes: new Uint8Array(1) }, 'T'), /вход устарел/);
  });

  test('право загрузки — отдельное и узкое: drive.file, вход для загрузки просит его вместе с чтением', () => {
    assert.equal(D.FILE_SCOPE, 'https://www.googleapis.com/auth/drive.file');
    assert.equal(D.scopeFor('upload'), D.SCOPE + ' ' + D.FILE_SCOPE);
    assert.equal(D.scopeFor('upload', 'https://www.googleapis.com/auth/drive'), D.SCOPE + ' https://www.googleapis.com/auth/drive');
    assert.equal(D.scopeFor(), D.SCOPE);
  });
});

// Архив прайсов МС (Андрей 2026-12-24): папка + архив одним списком; архив недоступен — обновление не падает
describe('Drive.listSources: общая папка + архив МС', () => {
  globalThis.SourcesCore = createRequire(import.meta.url)('../sources-core.js');
  const page = (files) => ({ status: 200, json: { files } });

  test('MD5 в списке; копия файла из папки не двоится; архивный прайс — с пометкой archive', async () => {
    stubFetch([
      page([{ id: 'm6', name: 'metserv (6).zip', modifiedTime: 't', md5Checksum: 'aaa' }]),
      page([{ id: 'a1', name: 'Металл Сервис 2026-12-24.zip', modifiedTime: 't', md5Checksum: 'aaa' },
        { id: 'a2', name: 'Металл Сервис 2026-12-22.zip', modifiedTime: 't', md5Checksum: 'bbb' }])
    ]);
    const files = await D.listSources('MAIN', 'ARCH', 'T');
    assert.deepEqual(files.map((f) => [f.id, f.md5, !!f.archive]), [['m6', 'aaa', false], ['a2', 'bbb', true]]);
    assert.match(decodeURIComponent(calls[0].url), /md5Checksum/);
    assert.equal(files.archiveError, undefined);
  });

  test('без mcArchiveFolderId — только папка, второй запрос не уходит', async () => {
    stubFetch([page([{ id: 'm6', name: 'metserv (6).zip', modifiedTime: 't' }])]);
    const files = await D.listSources('MAIN', null, 'T');
    assert.equal(files.length, 1);
    assert.equal(calls.length, 1);
  });

  test('архив не прочитался — список папки и причина; вход устарел — ошибка', async () => {
    stubFetch([page([{ id: 'm6', name: 'metserv (6).zip', modifiedTime: 't' }]), { status: 403 }]);
    const files = await D.listSources('MAIN', 'ARCH', 'T');
    assert.deepEqual(files.map((f) => f.id), ['m6']);
    assert.match(files.archiveError, /архив прайсов МС не прочитался \(нет доступа.*\) — попросите владельца архива дать вам просмотр/);
    stubFetch([page([]), { status: 401 }]);
    await assert.rejects(D.listSources('MAIN', 'ARCH', 'T'), /вход устарел/);
  });
});
