import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

// Скрипт Google (tools/ntpz-apps-script.gs) на заглушках сервисов Google: своего запуска в репозитории у него нет
const CODE = readFileSync(new URL('../tools/ntpz-apps-script.gs', import.meta.url), 'utf8');

const HREF = '/tseny/include/%D0%9F%D1%80%D0%B0%D0%B9%D1%81-%D0%BB%D0%B8%D1%81%D1%82%20(%D0%B7%D0%B0%D0%B2%D0%BE%D0%B4%D1%81%D0%BA%D0%BE%D0%B9)%20(PDF).pdf';
const PAGE = '<a href="/docs/sertifikat.pdf">Сертификат</a><a href="' + HREF + '">Скачать прайс-лист</a>';

function world() {
  const w = { page: PAGE, urls: [], now: '', site: null, status: 200, files: [], props: {}, busy: false, locks: 0, requests: [], downloads: 0, failCreate: false, noDates: false };
  const RealDate = Date;
  class FakeDate extends RealDate { constructor(...a) { if (a.length) super(...a); else super(w.now); } }
  const minsk = (d) => new RealDate(d.getTime() + 3 * 3600e3).toISOString();
  const file = (name, bytes) => ({ name, bytes, at: new RealDate(w.now), trashed: false, id: 'f' + (w.files.length + 1),
    getId() { return this.id; }, getName() { return this.name; }, isTrashed() { return this.trashed; }, getSize() { return this.bytes.length; },
    getBlob() { return { getBytes: () => this.bytes }; } });
  const iter = (a) => { let i = 0; return { hasNext: () => i < a.length, next: () => a[i++] }; };
  const ctx = {
    Date: FakeDate, console: { log() {} },
    Session: { getScriptTimeZone: () => 'Europe/Minsk' },
    LockService: { getScriptLock: () => ({ tryLock: () => { if (w.busy) return false; w.locks++; return true; }, releaseLock: () => { w.locks--; } }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => w.props[k] ?? null, setProperties: (o) => { Object.assign(w.props, o); } }) },
    Utilities: {
      DigestAlgorithm: { MD5: 'md5' },
      formatDate: (d, tz, f) => { const s = minsk(d); return f === 'u' ? String(new RealDate(s).getUTCDay() || 7) : f === 'yyyy-MM-dd' ? s.slice(0, 10) : s.slice(0, 10) + ' ' + s.slice(11, 16).replace(':', '-'); },
      computeDigest: (_, b) => [...createHash('md5').update(Buffer.from(b)).digest()],
      newBlob: (bytes, type, name) => ({ bytes, name })
    },
    DriveApp: { getFolderById: () => ({ getFiles: () => iter(w.files), getFilesByName: (n) => iter(w.files.filter((f) => f.name === n)),
      createFile: (b) => { if (w.failCreate) throw new Error('Диск не ответил'); w.files.push(file(b.name, b.bytes)); return w.files.at(-1); } }) },
    UrlFetchApp: { fetch: (url, o) => {
      if (url === 'https://ntpz.ru/produktsiya/') return { getResponseCode: () => 200, getContentText: () => w.page };
      w.urls.push(url);
      w.requests.push(o);
      const s = w.site, code = w.status !== 200 ? w.status : o.headers && o.headers['If-None-Match'] === s.etag ? 304 : 200;
      if (code === 200) w.downloads++;
      return { getResponseCode: () => code, getContent: () => s.bytes, getHeaders: () => w.noDates ? {} : { ETag: s.etag, 'last-modified': s.modified } };
    } }
  };
  vm.createContext(ctx);
  vm.runInContext(CODE, ctx);
  w.publish = (n, iso) => { w.site = { bytes: [...Buffer.from('%PDF-'), n, ...Array(1000).fill(0), ...Buffer.from('%%EOF\n')], etag: `"v${n}"`, modified: new RealDate(iso).toUTCString() }; };
  w.run = (iso) => { w.now = iso; return ctx.fetchNtpz(); };
  w.names = () => w.files.map((f) => f.name);
  w.put = (name) => { w.files.push(file(name, [...w.site.bytes])); }; // положили руками
  return w;
}

// Время — по Минску. 2026-12-21 — понедельник
describe('скрипт Google: прайс НТПЗ', () => {
  const monday = () => { // в папке прайс прошлой недели, скачанный прежней версией скрипта (свойств ещё нет)
    const w = world();
    w.publish(1, '2026-12-18T10:30:00+03:00');
    w.run('2026-12-18T11:00:00+03:00');
    w.props = {};
    return w;
  };

  test('новый прайс скачан — до конца дня ни запросов, ни файлов', () => {
    const w = monday();
    w.publish(2, '2026-12-21T10:30:00+03:00');
    assert.equal(w.run('2026-12-21T11:00:00+03:00'), 'сохранён НТПЗ 2026-12-21.pdf');
    assert.equal(w.props.NTPZ_UPDATED, '2026-12-21');
    const n = w.requests.length;
    assert.match(w.run('2026-12-21T12:00:00+03:00'), /уже обновлён/);
    assert.match(w.run('2026-12-21T23:00:00+03:00'), /уже обновлён/);
    assert.equal(w.requests.length, n);
    assert.equal(w.files.length, 2);
  });

  test('нового прайса нет — дата не пишется, повторные проверки без скачивания', () => {
    const w = monday();
    assert.equal(w.run('2026-12-21T08:00:00+03:00'), 'прайс не менялся');
    const n = w.downloads;
    assert.equal(w.run('2026-12-21T09:00:00+03:00'), 'прайс не менялся');
    assert.equal(w.downloads, n);
    assert.equal(w.props.NTPZ_UPDATED, undefined);
    assert.equal(w.files.length, 1);
  });

  test('на следующий день проверка возобновляется', () => {
    const w = monday();
    w.publish(2, '2026-12-21T10:30:00+03:00');
    w.run('2026-12-21T11:00:00+03:00');
    assert.equal(w.run('2026-12-22T09:00:00+03:00'), 'прайс не менялся');
    w.publish(3, '2026-12-22T10:30:00+03:00');
    assert.equal(w.run('2026-12-22T11:00:00+03:00'), 'сохранён НТПЗ 2026-12-22.pdf');
  });

  test('вчерашний вечерний прайс, забранный ночью, не закрывает сегодняшний день', () => {
    const w = monday();
    w.publish(2, '2026-12-21T10:30:00+03:00');
    w.run('2026-12-21T11:00:00+03:00');
    w.publish(3, '2026-12-21T18:00:00+03:00');
    w.run('2026-12-22T00:30:00+03:00');
    assert.equal(w.props.NTPZ_UPDATED, '2026-12-21');
    w.publish(4, '2026-12-22T10:30:00+03:00');
    assert.equal(w.run('2026-12-22T11:00:00+03:00'), 'сохранён НТПЗ 2026-12-22 11-00.pdf');
    assert.equal(w.props.NTPZ_UPDATED, '2026-12-22');
  });

  test('ошибка сайта или Диска — дата не пишется, замок снят, через час повтор', () => {
    const w = monday();
    w.publish(2, '2026-12-21T10:30:00+03:00');
    w.status = 503;
    assert.throws(() => w.run('2026-12-21T11:00:00+03:00'), /503/);
    w.status = 200; w.failCreate = true;
    assert.throws(() => w.run('2026-12-21T12:00:00+03:00'), /Диск/);
    assert.deepEqual(w.props, {});
    assert.equal(w.locks, 0);
    w.failCreate = false;
    assert.match(w.run('2026-12-21T13:00:00+03:00'), /^сохранён/);
  });

  test('другой запуск ещё идёт — выходим, ничего не трогая', () => {
    const w = monday(), n = w.requests.length;
    w.busy = true;
    assert.match(w.run('2026-12-21T11:00:00+03:00'), /другой запуск/);
    assert.equal(w.requests.length, n);
  });

  test('сайт не прислал дату прайса — днём обновления считается сегодня', () => {
    const w = monday();
    w.publish(2, '2026-12-21T10:30:00+03:00'); w.noDates = true;
    w.run('2026-12-21T11:00:00+03:00');
    assert.equal(w.props.NTPZ_UPDATED, '2026-12-21');
  });

  test('последний файл удалили — «не менялось» ему не верим, скачиваем заново', () => {
    const w = monday();
    w.run('2026-12-21T08:00:00+03:00');
    w.files[0].trashed = true;
    assert.match(w.run('2026-12-21T09:00:00+03:00'), /^сохранён/);
  });

  test('выходной — ни запросов, ни файлов', () => {
    const w = monday(), n = w.requests.length;
    assert.equal(w.run('2026-12-19T11:00:00+03:00'), 'выходной');
    assert.equal(w.requests.length, n);
  });

  test('ссылка — со страницы: прайс, а не соседний PDF', () => {
    const w = monday();
    assert.equal(w.urls[0], 'https://ntpz.ru' + HREF);
  });

  test('ссылки на странице нет или она на чужой сайт — ошибка, файл не появляется', () => {
    const w = monday(), n = w.files.length;
    w.page = '<a href="https://example.com/прайс.pdf">прайс</a><a href="//example.com/прайс.pdf">прайс</a>';
    assert.throws(() => w.run('2026-12-21T11:00:00+03:00'), /не нашлась ссылка/);
    assert.equal(w.files.length, n);
  });

  test('PDF оборвался при скачивании — ошибка, дата не пишется, через час файл скачан целиком', () => {
    const w = monday();
    w.publish(2, '2026-12-21T10:30:00+03:00');
    const whole = w.site.bytes;
    w.site.bytes = whole.slice(0, -10);
    assert.throws(() => w.run('2026-12-21T11:00:00+03:00'), /не целиком/);
    assert.equal(w.files.length, 1);
    assert.equal(w.props.NTPZ_UPDATED, undefined);
    w.site.bytes = whole;
    assert.match(w.run('2026-12-21T12:00:00+03:00'), /^сохранён/);
  });

  test('сегодняшний PDF положили руками под другим именем — второго нет, дата записана, больше не качается', () => {
    const w = monday();
    w.publish(2, '2026-12-21T10:30:00+03:00');
    w.now = '2026-12-21T10:40:00+03:00';
    w.put('Прайс-лист (заводской) (PDF).pdf');
    assert.equal(w.run('2026-12-21T11:00:00+03:00'), 'прайс за сегодня уже лежит в папке');
    assert.equal(w.files.length, 2);
    assert.equal(w.props.NTPZ_UPDATED, '2026-12-21');
    const n = w.requests.length;
    assert.match(w.run('2026-12-21T12:00:00+03:00'), /уже обновлён/);
    assert.equal(w.requests.length, n);
  });

  test('дату в свойствах удалили — повторный запуск не создаёт дубликат и не скачивает файл', () => {
    const w = monday();
    w.publish(2, '2026-12-21T10:30:00+03:00');
    w.run('2026-12-21T11:00:00+03:00');
    delete w.props.NTPZ_UPDATED;
    const n = w.downloads;
    assert.equal(w.run('2026-12-21T12:00:00+03:00'), 'прайс за сегодня уже лежит в папке');
    assert.equal(w.downloads, n);
    assert.equal(w.files.length, 2);
    assert.equal(w.props.NTPZ_UPDATED, '2026-12-21');
  });

  test('старые прайсы остаются в папке', () => {
    const w = monday();
    w.publish(2, '2026-12-21T10:30:00+03:00'); w.run('2026-12-21T11:00:00+03:00');
    w.publish(3, '2026-12-22T10:30:00+03:00'); w.run('2026-12-22T11:00:00+03:00');
    assert.deepEqual(w.names(), ['НТПЗ 2026-12-18.pdf', 'НТПЗ 2026-12-21.pdf', 'НТПЗ 2026-12-22.pdf']);
    assert.ok(w.files.every((f) => !f.trashed));
  });

  test('сайт отдал не PDF — ошибка', () => {
    const w = monday();
    w.publish(2, '2026-12-21T10:30:00+03:00');
    w.site.bytes[0] = 0x3c;
    assert.throws(() => w.run('2026-12-21T11:00:00+03:00'), /не PDF/);
  });
});
