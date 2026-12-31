import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { makeXlsx } from './helpers/make-xlsx.mjs';
import { bmBook, itogiBook } from './helpers/butb-books.mjs';
const require = createRequire(import.meta.url);
const B = require('../butb-core.js');
const S = require('../sources-core.js');
const C = require('../control-core.js');
const Drive = require('../drive.js');
const Settings = require('../helper-settings.js');
const page = (name) => readFileSync(new URL('../' + name, import.meta.url), 'utf8');

// Андрей 2026-12-31: «поставка против платежа» — не обычные итоги; биржа читается только из папки «БИРЖЕВЫЕ ТОРГИ»
const FOLDER = '1fnRxULbmxC5KQ6naCyFOfQ9LH3kVukAO';
const xlsx = (b) => makeXlsx({ [b.sheets[0].name]: b.sheets[0].rows });
// Настоящий отчёт «deliv v pay» — те же колонки, что у итогов, отличается подзаголовком
const dvpBook = () => {
  const rows = itogiBook().sheets[0].rows.map((r) => r.map((v) => typeof v === 'string' && /внутренний рынок|до 20 т/i.test(v) ? '(торги "поставка против платежа")' : v));
  return { sheets: [{ name: 'итоги торгов', rows: rows.slice(0, rows.length - 3) }] };
};
const rep = (book) => B.parseReport(book, 'x.xls', { today: '2026-12-31' });

describe('«поставка против платежа» — отдельный тип', () => {
  test('разборщик отличает его от обычных итогов', () => {
    const main = rep(itogiBook()), dvp = rep(dvpBook());
    assert.equal(main.type, 'results');
    assert.equal(dvp.ok, true, dvp.errors.join());
    assert.equal(dvp.type, 'dvp');
    assert.equal(dvp.date, main.date);
    assert.equal(dvp.segment, 'поставка против платежа');
  });

  test('загружен позже — обычные итоги за тот же день не вытесняет', () => {
    const p = B.pick([
      { id: 'main', createdTime: '2026-12-30T12:31:52Z', report: rep(itogiBook()) },
      { id: 'dvp', createdTime: '2026-12-30T12:31:59Z', report: rep(dvpBook()) },
    ]);
    assert.deepEqual(p.log.map((e) => [e.id, e.status]).sort(), [['dvp', 'used'], ['main', 'used']]);
    const reports = p.used.map((f) => f.report);
    assert.equal(B.latest(reports, 'results').rows.length, B.latest([rep(itogiBook())], 'results').rows.length);
    assert.deepEqual(B.dates(reports).dvp, [rep(dvpBook()).date]);
  });

  test('в ориентир у позиций помощника не идёт', async () => {
    const result = await S.parseFile('deliv.xlsx', xlsx(dvpBook()));
    const s = S.summary({ d: { name: 'deliv.xlsx', modifiedTime: '2026-12-24T11:00:00Z', result, exchange: true } }, '2026-12-24', Settings);
    assert.equal(s.exchange.length, 0);
    assert.match(s.list[0].label, /поставка против платежа/);
    assert.doesNotMatch(s.list[0].note, /ориентир у позиций/);
  });

  test('старый разбор перечитывается: версии разборщиков подняты', () => {
    assert.ok(B.VERSION >= 2);
    assert.ok(S.PARSER_VERSION >= 25);
  });
});

describe('биржа читается только из папки «БИРЖЕВЫЕ ТОРГИ»', () => {
  test('настройки: папка в списке читаемых, первой (копия отчёта берётся из неё)', () => {
    assert.equal(Settings.exchangeFolderId, FOLDER);
    assert.deepEqual(Settings.extraFolders[0], { id: FOLDER, name: 'БИРЖЕВЫЕ ТОРГИ', exchange: true });
  });

  test('файлы этой папки помечены, подпапки в ней не открываются', async () => {
    const asked = [];
    globalThis.fetch = async (url) => {
      const q = new URL(url).searchParams.get('q');
      asked.push(q);
      const parent = /^'([^']+)'/.exec(q)[1];
      const files = / = 'application\/vnd\.google-apps\.folder'/.test(q) ? [] :
        parent === 'root' ? [{ id: 'old', name: 'BM.xls', md5Checksum: '1' }] : parent === 'ex' ? [{ id: 'new', name: 'BM2.xls', md5Checksum: '2' }] : [];
      return { ok: true, json: async () => ({ files }) };
    };
    globalThis.SourcesCore = S;
    const files = await Drive.listFolders('root', [{ id: 'ex', name: 'БИРЖЕВЫЕ ТОРГИ', exchange: true }], 't');
    assert.deepEqual(files.map((f) => [f.id, !!f.exchange]).sort(), [['new', true], ['old', false]]);
    assert.equal(asked.filter((q) => q.startsWith("'ex'")).length, 1);
  });

  test('отчёт вне папки в ориентир не идёт, после переноса (пометка из списка папки) — идёт', async () => {
    const result = await S.parseFile('bm.xlsx', xlsx(bmBook()));
    const cache = { b: { name: 'bm.xlsx', modifiedTime: '2026-12-24T11:00:00Z', result } };
    const off = S.summary(cache, '2026-12-24', Settings);
    assert.equal(off.exchange.length, 0);
    assert.match(off.list[0].note, /не в папке «БИРЖЕВЫЕ ТОРГИ»/);
    S.markExchange(cache, [{ id: 'b', exchange: true }]);
    assert.ok(S.summary(cache, '2026-12-24', Settings).exchange.length > 0);
    S.markExchange(cache, [{ id: 'b' }]);
    assert.equal(S.summary(cache, '2026-12-24', Settings).exchange.length, 0);
  });

  test('помощник и сравнение поставщиков ставят пометку перед сохранением кеша', () => {
    for (const p of ['helper.html', 'suppliers.html']) assert.match(page(p), /SC\.markExchange\(/, p);
  });

  test('страница биржи читает, показывает и загружает только эту папку', () => {
    const html = page('exchange.html');
    assert.match(html, /Drive\.list\(S\.exchangeFolderId, token\)/);
    assert.match(html, /Drive\.upload\(S\.exchangeFolderId,/);
    assert.match(html, /a\.folder === S\.exchangeFolderId/);
    assert.doesNotMatch(html, /Drive\.(list|upload)\(S\.driveFolderId/);
  });

  test('«Контроль системы»: отчёты мимо папки не считаются загруженными и названы', () => {
    const file = (id, exchange) => ({ id, name: id + '.xls', modifiedTime: '2026-12-30T12:00:00Z', createdTime: '2026-12-30T12:00:00Z', exchange });
    const cached = (type) => ({ parser: 1, modifiedTime: '2026-12-30T12:00:00Z', result: { kind: 'exchange', error: null, result: { ok: true, type, date: '2026-12-30', items: [{}], errors: [] } } });
    const run = (inFolder) => C.build({ files: [file('bm', inFolder), file('it', inFolder)], cache: { bm: cached('bm'), it: cached('results') },
      parserVersion: 1, today: '2026-12-31', now: '2026-12-31T09:00:00Z', cfg: Settings }).rows.find((r) => r.id === 'exchange');
    assert.equal(run(true).status, 'ok');
    const off = run(false);
    assert.equal(off.status, 'warn');
    assert.match(off.text, /не в папке «БИРЖЕВЫЕ ТОРГИ».*bm\.xls/);
  });
});
