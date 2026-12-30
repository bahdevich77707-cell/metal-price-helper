import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

// Скрипт Google (tools/mc-archive-apps-script.gs) на заглушках сервисов Google
const CODE = readFileSync(new URL('../tools/mc-archive-apps-script.gs', import.meta.url), 'utf8');

// «zip» в заглушке — JSON со списком файлов; xls — текст в UTF-16LE, как в настоящем прайсе МС (строки xls — UTF-16LE)
const xls = (text, pad = 0) => [...Buffer.alloc(pad), ...Buffer.from(text, 'utf16le')];
const zip = (entries) => [...Buffer.from(JSON.stringify(entries))];
const price = (date, extra = '') => zip([{ name: 'truby.xls', bytes: xls('МЕТАЛЛ СЕРВИС  Прайс-лист   от   ' + date + extra, 1) },
  { name: 'listovojprokat.xls', bytes: xls('Прайс-лист   от   ' + date + extra) }]);

function world() {
  const w = { props: {}, busy: false, main: [], mcDir: [], oldDir: [], errors: [], failMove: null, noMcDir: false, archive: null, folders: [], mainPeople: ['me@x.by', 'kolya@x.by'], unzipFails: false };
  let n = 0;
  const file = (name, bytes, created) => ({ id: 'f' + (++n), name, bytes, created: new Date(created || '2026-12-24T08:00:00+03:00'), trashed: false, description: '',
    getId() { return this.id; }, getName() { return this.name; }, isTrashed() { return this.trashed; }, getSize() { return this.bytes.length; },
    getBlob() { return { getBytes: () => this.bytes }; }, getDateCreated() { return this.created; },
    getDescription() { return this.description; }, setDescription(d) { this.description = d; return this; },
    moveTo(target) { if (w.failMove === this.name) throw new Error('нет прав'); assert.equal(target.getId(), '1YQ8tVOtQKjn8evDlsUXTpJIWQeHAmzZm');
      const from = w.main.includes(this) ? w.main : w.mcDir; from.splice(from.indexOf(this), 1); w.oldDir.push(this); } });
  const iter = (a) => { let i = 0; return { hasNext: () => i < a.length, next: () => a[i++] }; };
  const user = (email) => ({ getEmail: () => email });
  const folder = (id, name, files, people) => ({ id, name, files, viewers: [], trashed: false,
    getId() { return id; }, getName() { return name; }, isTrashed() { return this.trashed; }, getFiles: () => iter(files),
    getEditors: () => people().map(user), getViewers() { return this.viewers.map(user); }, getOwner: () => user('me@x.by'),
    addViewer(e) { this.viewers.push(e); },
    createFile: (b) => { const f = file(b.name, b.bytes); files.push(f); return f; } });
  const main = folder('MAIN', 'клэд код', w.main, () => w.mainPeople);
  const ctx = {
    console: { log() {}, error(t) { w.errors.push(t); } },
    Session: { getEffectiveUser: () => user('me@x.by') },
    LockService: { getScriptLock: () => ({ tryLock: () => !w.busy, releaseLock() {} }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => w.props[k] ?? null, setProperties: (o) => { Object.assign(w.props, o); } }) },
    ScriptApp: { triggers: [], getProjectTriggers() { return this.triggers; }, deleteTrigger() {},
      newTrigger(fn) { const t = { fn, every: null }; const b = { timeBased: () => b, everyMinutes: (m) => { t.every = m; return b; }, create: () => { w.trigger = t; } }; return b; } },
    Utilities: {
      DigestAlgorithm: { MD5: 'md5' },
      formatDate: (d, tz, f) => { const s = new Date(d.getTime() + 3 * 3600e3).toISOString(); return f === 'yyyy-MM-dd' ? s.slice(0, 10) : s.slice(0, 10) + ' ' + s.slice(11, 16); },
      computeDigest: (_, b) => [...createHash('md5').update(Buffer.from(b)).digest()],
      newBlob: (bytes, type, name) => ({ bytes, name }),
      unzip: (blob) => {
        if (w.unzipFails) throw new Error('не zip');
        return JSON.parse(Buffer.from(blob.bytes).toString()).map((e) => ({ getName: () => e.name, getBytes: () => e.bytes }));
      }
    },
    DriveApp: {
      getFolderById: (id) => { if (id === '1yQMJHaXY56Np24u0ArqkvH0YWhYnSdO-') return main; if (w.archive && id === w.archive.id) return w.archive;
        if (id === '1vXGhzM7iYprBkbrWU2gZuYjIDmD-P1fC' && !w.noMcDir) return folder(id, 'МЕТАЛЛСЕРВИС', w.mcDir, () => []);
        if (id === '1YQ8tVOtQKjn8evDlsUXTpJIWQeHAmzZm') return folder(id, 'старые', w.oldDir, () => []);
        throw new Error('нет папки ' + id); },
      createFolder: (name) => { w.archive = folder('ARCH', name, [], () => []); w.folders.push(name); return w.archive; }
    }
  };
  vm.createContext(ctx);
  vm.runInContext(CODE, ctx);
  w.ctx = ctx;
  w.put = (name, bytes, created) => { const f = file(name, bytes, created); w.main.push(f); return f; };
  w.putMc = (name, bytes) => { const f = file(name, bytes); w.mcDir.push(f); return f; };
  w.names = () => w.archive.files.map((f) => f.name);
  return w;
}

describe('скрипт Google: архив прайсов МС', () => {
  test('setup: создаёт папку архива, даёт просмотр участникам общей папки (себе — нет), запуск каждые 10 минут, сразу архивирует', () => {
    const w = world();
    w.put('metserv (6).zip', price('24.12.2026'));
    const out = w.ctx.setup();
    assert.deepEqual(w.folders, ['Архив прайсов МС']);
    assert.equal(w.props.ARCHIVE_ID, 'ARCH');
    assert.deepEqual(w.archive.viewers, ['kolya@x.by']);
    assert.equal(w.trigger.fn, 'archiveMc');
    assert.equal(w.trigger.every, 10);
    assert.deepEqual(w.names(), ['Металл Сервис 2026-12-24.zip']);
    assert.match(out, /в архив: Металл Сервис 2026-12-24\.zip/);
  });

  test('повторный setup не создаёт вторую папку', () => {
    const w = world();
    w.ctx.setup();
    w.ctx.setup();
    assert.equal(w.folders.length, 1);
  });

  test('имя — по дате прайса внутри файла, а не по имени metserv (N); тот же прайс второй раз не кладётся', () => {
    const w = world();
    w.ctx.setup();
    w.put('metserv (7).zip', price('21.12.2026'));
    w.put('metserv (8).zip', price('21.12.2026')); // тот же файл скачан ещё раз
    assert.match(w.ctx.archiveMc(), /Металл Сервис 2026-12-21\.zip/);
    assert.deepEqual(w.names(), ['Металл Сервис 2026-12-21.zip']);
    assert.equal(w.ctx.archiveMc(), 'новых прайсов нет');
    assert.equal(w.names().length, 1);
  });

  test('описание копии — MD5 и откуда; по нему дубль узнаётся без чтения файла', () => {
    const w = world();
    w.ctx.setup();
    const bytes = price('22.12.2026');
    w.put('metserv (5).zip', bytes);
    w.ctx.archiveMc();
    const md5 = createHash('md5').update(Buffer.from(bytes)).digest('hex');
    assert.match(w.archive.files[0].description, new RegExp('^md5:' + md5 + '; из «metserv \\(5\\)\\.zip», загружен 2026-12-24 08:00$'));
  });

  test('файл убрали из общей папки — копия в архиве остаётся; новая версия поверх старого файла — вторая копия', () => {
    const w = world();
    w.ctx.setup();
    const f = w.put('metserv (5).zip', price('18.12.2026'));
    w.ctx.archiveMc();
    f.bytes = price('22.12.2026'); // залили новую версию поверх
    w.ctx.archiveMc();
    w.main.length = 0; // убрали из папки
    w.ctx.archiveMc();
    assert.deepEqual(w.names(), ['Металл Сервис 2026-12-18.zip', 'Металл Сервис 2026-12-22.zip']);
  });

  test('другой прайс той же даты — «(2)», а не перезапись', () => {
    const w = world();
    w.ctx.setup();
    w.put('metserv.zip', price('22.12.2026'));
    w.put('metserv (1).zip', price('22.12.2026', ' ')); // МС перевыложил прайс того же дня
    w.ctx.archiveMc();
    assert.deepEqual(w.names(), ['Металл Сервис 2026-12-22.zip', 'Металл Сервис 2026-12-22 (2).zip']);
  });

  test('даты в файле нет или zip не читается — имя по дню загрузки', () => {
    const w = world();
    w.ctx.setup();
    w.put('metserv.zip', zip([{ name: 'truby.xls', bytes: xls('без даты') }]), '2026-12-23T23:30:00Z'); // по Минску уже 24.12
    w.ctx.archiveMc();
    w.unzipFails = true;
    w.put('metserv (2).zip', [1, 2, 3]);
    w.ctx.archiveMc();
    assert.deepEqual(w.names(), ['Металл Сервис загружен 2026-12-24.zip', 'Металл Сервис загружен 2026-12-24 (2).zip']);
  });

  test('берёт только metserv*.zip и не трогает корзину; файл, положенный в архив руками, — дубль по содержимому', () => {
    const w = world();
    w.ctx.setup();
    const bytes = price('20.12.2026');
    w.archive.files.push({ ...w.main, name: 'руками.zip', bytes, trashed: false, description: '', getName() { return this.name; }, isTrashed: () => false,
      getSize() { return bytes.length; }, getBlob: () => ({ getBytes: () => bytes }), getDescription() { return this.description; } });
    w.put('metserv (3).zip', bytes);
    w.put('Промстрой 2026-12-24.xlsx', [1, 2]);
    w.put('архив.zip', price('19.12.2026'));
    w.put('metserv (9).zip', price('19.12.2026')).trashed = true;
    assert.equal(w.ctx.archiveMc(), 'новых прайсов нет');
  });

  test('новый участник общей папки получает просмотр архива; ничего не удаляется', () => {
    const w = world();
    w.ctx.setup();
    w.mainPeople.push('olya@x.by');
    w.ctx.archiveMc();
    w.ctx.archiveMc();
    assert.deepEqual(w.archive.viewers, ['kolya@x.by', 'olya@x.by']);
    assert.ok(!/setTrashed|\.remove|removeFile|setContent/.test(CODE), 'скрипт ничего не удаляет и не перезаписывает');
  });

  test('архив не создан — понятная ошибка; папка архива в корзине — ошибка, а не новая папка; идёт другой запуск — выходит', () => {
    const w = world();
    assert.throws(() => w.ctx.archiveMc(), /запустите setup\(\)/);
    w.ctx.setup();
    w.archive.trashed = true;
    assert.throws(() => w.ctx.archiveMc(), /в корзине/);
    assert.equal(w.folders.length, 1);
    w.busy = true;
    assert.equal(w.ctx.archiveMc(), 'другой запуск ещё идёт');
  });
});

// Папки по поставщикам (Андрей 2026-12-30): прайс МС кладут в «Актуальные прайсы / МЕТАЛЛСЕРВИС», старые по дате внутри — в архив прайсов
describe('скрипт Google: папка МЕТАЛЛСЕРВИС и старые прайсы', () => {
  const names = (a) => a.map((f) => f.name);
  const ready = () => { const w = world(); w.ctx.setup(); return w; };

  test('прайс из новой папки копируется; старее по дате ВНУТРИ — в архив прайсов, копия в защищённом архиве остаётся', () => {
    const w = ready();
    w.put('metserv (8).zip', price('25.12.2026'));
    w.putMc('metserv.zip', price('29.12.2026'));
    w.ctx.archiveMc();
    assert.deepEqual([names(w.main), names(w.mcDir), names(w.oldDir)], [[], ['metserv.zip'], ['metserv (8).zip']]);
    assert.deepEqual(w.names(), ['Металл Сервис 2026-12-25.zip', 'Металл Сервис 2026-12-29.zip']);
  });

  test('загружен позже, но прайс внутри старее — уезжает именно он (как 23.12)', () => {
    const w = ready();
    w.putMc('metserv (5).zip', price('22.12.2026'));
    w.putMc('metserv (9).zip', price('21.12.2026'));
    w.ctx.archiveMc();
    assert.deepEqual([names(w.mcDir), names(w.oldDir)], [['metserv (5).zip'], ['metserv (9).zip']]);
  });

  test('одна дата или дата не читается — не переносится', () => {
    const w = ready();
    w.putMc('metserv.zip', price('29.12.2026'));
    w.putMc('metserv (1).zip', price('29.12.2026', ' '));
    w.putMc('metserv (2).zip', [1, 2, 3]);
    w.ctx.archiveMc();
    assert.equal(w.oldDir.length, 0);
  });

  test('ошибка переноса или нет папки МС — копирование в архив идёт, файл на месте', () => {
    const w = ready();
    w.put('metserv (8).zip', price('25.12.2026'));
    w.putMc('metserv.zip', price('29.12.2026'));
    w.failMove = 'metserv (8).zip';
    assert.match(w.ctx.archiveMc(), /2026-12-25.*2026-12-29/);
    assert.equal(w.main.length, 1);
    assert.equal(w.errors.length, 1);
    const w2 = ready();
    w2.noMcDir = true;
    w2.put('metserv.zip', price('29.12.2026'));
    assert.match(w2.ctx.archiveMc(), /2026-12-29/);
  });

  test('planArchive только показывает', () => {
    const w = ready();
    w.put('metserv (8).zip', price('25.12.2026'));
    w.putMc('metserv.zip', price('29.12.2026'));
    assert.match(w.ctx.planArchive(), /ничего не перемещается.*metserv \(8\)\.zip/);
    assert.deepEqual([w.main.length, w.oldDir.length, w.names().length], [1, 0, 0]);
  });
});
