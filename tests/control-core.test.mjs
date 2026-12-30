import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const C = require('../control-core.js');

// «Контроль системы» (Андрей 2026-12-24): что не загрузилось, где ошибки, кто не загружает или какой скрипт перестал скачивать.
// Сегодня — четверг 24.12.2026, 15:00 по Минску. Прошлый рабочий день — 23.12
const TODAY = '2026-12-24', NOW = '2026-12-24T12:00:00Z';
const CFG = { marketStaleDays: 3, ntpzStaleDays: 3, saryarkaStaleDays: 60, controlMcWorkdays: 1, controlExchangeWorkdays: 1, sourcesStaleHours: 12, mcArchiveFolderId: 'ARCH' };
const PV = 23;
const file = (id, name, created, extra = {}) => Object.assign({ id, name, createdTime: created, modifiedTime: created, md5: 'md5-' + id, user: { name: 'Снабжение', email: 's@x' } }, extra);
const entry = (f, result, parser = PV) => ({ name: f.name, modifiedTime: f.modifiedTime, createdTime: f.createdTime, parser, result });
const mc = (date) => ({ kind: 'mc', error: null, result: { date, items: [{}] } });
const market = (date, supplier = 'Промстрой') => ({ kind: 'market', error: null, result: { date, supplier, items: [{}] } });
const ntpz = (date) => ({ kind: 'ntpz', error: null, result: { date, items: [{}] } });
const exch = (type, date, ok = true) => ({ kind: 'exchange', error: ok ? null : 'Это не биржевой отчёт', result: { ok, type, date, items: [{}], errors: ok ? [] : ['Это не биржевой отчёт'] } });
const offer = (supplier, to) => ({ kind: 'offer', error: null, result: { parsed: true, supplier, period: to ? { to } : null, items: [{}] } });

// Всё в порядке: прайс МС за 24.12, копия в архиве, ПСМ 23.12, НТПЗ 24.12, Сарыарка 01.12, биржа за 23.12 оба отчёта, СП действует
function healthy() {
  const files = [
    file('mc', 'metserv.zip', '2026-12-24T06:00:00Z'), file('psm', 'Промстрой 2026-12-23.xlsx', '2026-12-23T08:00:00Z'),
    file('nt', 'НТПЗ 2026-12-24.pdf', '2026-12-24T05:00:00Z'), file('sa', 'Сарыарка 2026-12-01.pdf', '2026-12-01T05:00:00Z'),
    file('bm', '23.12.2026_BM.xls', '2026-12-24T07:00:00Z'), file('it', '23.12.2026_итоги.xls', '2026-12-24T07:01:00Z'),
    file('sp', 'СП Металлоторг.xlsx', '2026-12-20T07:00:00Z'),
  ];
  const results = { mc: mc('2026-12-24'), psm: market('2026-12-23'), nt: ntpz('2026-12-24'), sa: market('2026-12-01', 'Сарыарка'),
    bm: exch('bm', '2026-12-23'), it: exch('results', '2026-12-23'), sp: offer('Металлоторг', '2026-12-31') };
  const cache = {};
  files.forEach((f) => { cache[f.id] = entry(f, results[f.id]); });
  const archive = [file('a1', 'Металл Сервис 2026-12-24.zip', '2026-12-24T06:05:00Z', { md5: 'md5-mc' })];
  return { files, archive, cache, parserVersion: PV, today: TODAY, now: NOW, cfg: CFG, syncedAt: '2026-12-24T11:00:00Z' };
}
const run = (patch) => { const input = healthy(); patch && patch(input); return C.build(input); };
const rowOf = (r, id) => r.rows.find((x) => x.id === id);

describe('всё вовремя', () => {
  test('итог зелёный, у каждого источника — кто загружает и ✓', () => {
    const r = run();
    assert.equal(r.problems, 0);
    assert.match(r.summary, /Всё загружено вовремя/);
    for (const id of ['mc', 'mc-archive', 'psm', 'ntpz', 'saryarka', 'exchange', 'offers', 'errors']) {
      assert.equal(rowOf(r, id).status, 'ok', id + ': ' + rowOf(r, id).text);
      assert.ok(rowOf(r, id).who, id);
    }
    assert.match(rowOf(r, 'mc').facts.join(' '), /положил: Снабжение/);
  });
});

describe('прайс МС (снабжение, вручную)', () => {
  test('прайса за сегодня или вчера нет — «опаздывает», что делать — положить свежий', () => {
    const r = run((i) => { i.cache.mc.result.result.date = '2026-12-22'; i.files[0].createdTime = i.cache.mc.createdTime = '2026-12-22T06:00:00Z'; });
    const x = rowOf(r, 'mc');
    assert.equal(x.status, 'warn');
    assert.match(x.text, /прайс от 22\.12/);
    assert.match(x.todo, /снабжени/i);
    assert.equal(r.problems, 1);
  });

  test('файл скачан сегодня, а внутри прайс 22.12 — МС не выложил новый: не вина снабжения, пометка без тревоги', () => {
    const x = rowOf(run((i) => { i.cache.mc.result.result.date = '2026-12-22'; }), 'mc');
    assert.equal(x.status, 'info');
    assert.match(x.text, /Металл Сервис новее не выложил/);
  });

  test('прайса МС в папке нет — ошибка', () => {
    const r = run((i) => { i.files = i.files.filter((f) => f.id !== 'mc'); delete i.cache.mc; });
    assert.equal(rowOf(r, 'mc').status, 'error');
  });
});

describe('архив прайсов МС (скрипт Google)', () => {
  test('копии последнего прайса в архиве нет — скрипт не сработал', () => {
    const x = rowOf(run((i) => { i.archive = []; }), 'mc-archive');
    assert.equal(x.status, 'warn');
    assert.match(x.todo, /скрипт/i);
  });
  test('архив не прочитался — ошибка с причиной; архив не настроен — пометка', () => {
    assert.equal(rowOf(run((i) => { i.archive = null; i.archiveError = 'нет доступа'; }), 'mc-archive').status, 'error');
    assert.equal(rowOf(run((i) => { i.cfg = Object.assign({}, CFG, { mcArchiveFolderId: null }); }), 'mc-archive').status, 'info');
  });
});

describe('скрипты ПСМ, НТПЗ, Сарыарки', () => {
  test('ПСМ старше 3 дней — скрипт не приносит или поставщик не обновлял; без новых файлов 2 дня — норма (тот же прайс скрипт не кладёт)', () => {
    assert.equal(rowOf(run(), 'psm').status, 'ok');
    const x = rowOf(run((i) => { i.cache.psm.result.result.date = '2026-12-18'; }), 'psm');
    assert.equal(x.status, 'warn');
    assert.match(x.todo, /триггер/i);
    assert.match(x.todo, /psmet\.by/);
  });
  test('НТПЗ старше 3 дней — опаздывает; Сарыарка — 60', () => {
    assert.equal(rowOf(run((i) => { i.cache.nt.result.result.date = '2026-12-19'; }), 'ntpz').status, 'warn');
    assert.equal(rowOf(run((i) => { i.cache.sa.result.result.date = '2026-10-01'; }), 'saryarka').status, 'warn');
  });
  test('файла поставщика нет вовсе — ошибка', () => {
    const r = run((i) => { i.files = i.files.filter((f) => f.id !== 'nt'); delete i.cache.nt; });
    assert.equal(rowOf(r, 'ntpz').status, 'error');
  });
});

describe('биржа БУТБ (сотрудник, вручную)', () => {
  test('нет итогов за прошлый торговый день — называется, какого отчёта и за какой день', () => {
    const x = rowOf(run((i) => { i.cache.it.result.result.date = '2026-12-22'; }), 'exchange');
    assert.equal(x.status, 'warn');
    assert.match(x.text, /нет итогов \(до 20 т\) за 23\.12/);
    assert.match(x.todo, /сотрудник/i);
  });
  test('в понедельник ждём пятницу', () => {
    const x = rowOf(run((i) => { i.today = '2026-12-28'; i.now = '2026-12-28T09:00:00Z'; i.cache.bm.result.result.date = '2026-12-25'; i.cache.it.result.result.date = '2026-12-25'; }), 'exchange');
    assert.equal(x.status, 'ok', x.text);
  });
  test('файл биржи не принят — ошибка с именем файла', () => {
    const x = rowOf(run((i) => { i.cache.bm.result = exch('bm', null, false); }), 'exchange');
    assert.equal(x.status, 'error');
    assert.match(x.text, /23\.12\.2026_BM\.xls/);
  });
});

describe('СП и ошибки разбора', () => {
  test('срок СП истёк, два файла одного поставщика — предупреждение', () => {
    const r = run((i) => {
      i.cache.sp.result.result.period.to = '2026-12-20';
      const f2 = file('sp2', 'СП Металлоторг (2).xlsx', '2026-12-22T07:00:00Z');
      i.files.push(f2); i.cache.sp2 = entry(f2, offer('Металлоторг', '2026-12-31'));
    });
    const x = rowOf(r, 'offers');
    assert.equal(x.status, 'warn');
    assert.match(x.text, /срок истёк: СП Металлоторг\.xlsx/);
    assert.match(x.text, /Металлоторг — 2 файла/);
  });
  test('файл «не разобран» — ошибка с именем и причиной; новый файл, который помощник ещё не разбирал, — подсказка обновить', () => {
    const r = run((i) => {
      const bad = file('bad', 'Счёт.pdf', '2026-12-24T09:00:00Z');
      i.files.push(bad); i.cache.bad = entry(bad, { kind: 'offer', error: 'не разобран, пришлите образец', result: null });
      i.files.push(file('new', 'СП Новый.xlsx', '2026-12-24T11:30:00Z'));
    });
    const x = rowOf(r, 'errors');
    assert.equal(x.status, 'error');
    assert.match(x.text, /Счёт\.pdf — не разобран, пришлите образец/);
    assert.match(x.text, /не разобраны помощником: СП Новый\.xlsx/);
  });
});

describe('без входа в Google', () => {
  test('список папки не читали — проверка по последнему разбору помощника, пропавшие файлы не видны: так и сказано', () => {
    const r = run((i) => { i.files = null; i.archive = null; });
    assert.match(r.note, /папка не проверялась/);
    assert.equal(rowOf(r, 'psm').status, 'ok');
    assert.equal(rowOf(r, 'mc-archive').status, 'info');
  });
});

describe('итог', () => {
  test('ошибки — первыми, число проблем в итоге', () => {
    const r = run((i) => { i.cache.it.result.result.date = '2026-12-22'; i.files = i.files.filter((f) => f.id !== 'nt'); delete i.cache.nt; });
    assert.equal(r.problems, 2);
    assert.match(r.summary, /2 проблемы/);
    assert.deepEqual(r.rows.slice(0, 2).map((x) => x.status), ['error', 'warn']);
  });
});

test('старые прайсы МС, ПСМ, НТПЗ в папке (история) — не «не разобраны»: помощник берёт только последний', () => {
  const r = run((i) => {
    i.files.push(file('mc0', 'metserv (3).zip', '2026-12-20T06:00:00Z'), file('psm0', 'Промстрой 2026-12-19.xlsx', '2026-12-19T08:00:00Z'), file('nt0', 'НТПЗ 2026-12-20.pdf', '2026-12-20T05:00:00Z'));
  });
  assert.equal(rowOf(r, 'errors').status, 'ok', rowOf(r, 'errors').text);
  assert.equal(r.problems, 0);
});

// Папки по поставщикам (Андрей 2026-12-30): где лежит файл и убраны ли прежние прайсы в архив
describe('папки и архивация', () => {
  test('у прайса — папка; прежних нет — «в порядке»', () => {
    const r = run((i) => { i.files.forEach((f) => { f.folder = 'Актуальные прайсы / X'; }); });
    const psm = rowOf(r, 'psm');
    assert.equal(psm.status, 'ok');
    assert.match(psm.facts.join(' '), /папка: Актуальные прайсы \/ X/);
    assert.match(psm.facts.join(' '), /прежних прайсов в рабочих папках нет/);
  });

  test('прежний прайс остался в рабочей папке — пометка с именем, не тревога', () => {
    const r = run((i) => { i.files.push(file('old', 'НТПЗ 2026-12-23.pdf', '2026-12-23T05:00:00Z', { folder: 'общая папка' })); });
    const nt = rowOf(r, 'ntpz');
    assert.equal(nt.status, 'info');
    assert.match(nt.facts.join(' '), /остались прежние — НТПЗ 2026-12-23\.pdf/);
    assert.equal(r.problems, 0);
  });

  test('СП — по файлам, с Мечелом; прайса нет или устарел — предупреждение', () => {
    const r = run((i) => {
      const f = file('me', 'мечел.xlsx', '2026-12-24T07:00:00Z', { folder: 'Специальные предложения / ПРОЧИЕ ПОСТАВЩИКИ' });
      i.files.push(f);
      i.cache.me = entry(f, { kind: 'market', error: null, result: { offer: true, supplier: 'Мечел Сервис Бел', date: '2026-12-25', items: [{}] } });
      i.files = i.files.filter((x) => x.id !== 'nt');
      i.cache.psm.result = market('2026-12-10');
    });
    assert.match(rowOf(r, 'offers').facts.join(' '), /файлов СП: 2 .*Мечел Сервис Бел: мечел\.xlsx, от 25\.12.*ПРОЧИЕ ПОСТАВЩИКИ/);
    assert.equal(rowOf(r, 'ntpz').status, 'error');
    assert.equal(rowOf(r, 'psm').status, 'warn');
  });
});
