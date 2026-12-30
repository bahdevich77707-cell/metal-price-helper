/* Архив прайсов Металл Сервиса (Андрей 2026-12-24). Прайсы МС кладут в общую папку руками, и 23–24.12 старые zip из папки убрали —
   история цен пропала из помощника и динамики. Скрипт копирует каждый новый прайс МС в отдельную папку «Архив прайсов МС»:
   её владелец — тот, кто поставил скрипт, у остальных только просмотр, поэтому из архива файл никто, кроме владельца, не уберёт.
   Ставится ОТДЕЛЬНЫМ проектом (как скрипты ПСМ и НТПЗ). Инструкция — docs/mc-archive-setup.md.

   setup() — один раз: создаёт папку архива (или берёт уже созданную), даёт просмотр всем участникам общей папки, ставит запуск каждые 10 минут.
   archiveMc() — каждый запуск:
   - берёт из общей папки все metserv*.zip (корзину — нет);
   - такой же файл (MD5) уже есть в архиве — пропускает, второй копии не будет;
   - иначе кладёт копию «Металл Сервис ГГГГ-ММ-ДД.zip» — дата прайса из самого файла («Прайс-лист от 18.12.2026» в xls),
     не нашлась — «Металл Сервис загружен ГГГГ-ММ-ДД.zip» по дате загрузки; имя занято другим прайсом — «… (2).zip»;
   - залили новую версию поверх старого файла (как metserv (5) 23.12) — содержимое другое, в архив идёт и она, прежняя копия остаётся;
   - новых участников общей папки добавляет в архив на просмотр.

   Папки (Андрей 2026-12-30): прайсы берутся из общей папки и из «Актуальные прайсы / МЕТАЛЛСЕРВИС». Прайсы старее самого
   нового — по дате ВНУТРИ файла, не по дате загрузки — переносятся из этих двух папок в «АРХИВ ПРАЙСОВ / МЕТАЛЛСЕРВИС»,
   но только когда их копия уже есть в защищённом архиве. Файл без даты внутри не переносится. planArchive() — только посмотреть.
   Ничего не удаляет и не перезаписывает; из защищённого архива ничего не убирает. */

var FOLDER_ID = '1yQMJHaXY56Np24u0ArqkvH0YWhYnSdO-'; // общая папка помощника (driveFolderId в helper-settings.js)
var MC_FOLDER_ID = '1vXGhzM7iYprBkbrWU2gZuYjIDmD-P1fC'; // «Актуальные прайсы / МЕТАЛЛСЕРВИС»
var OLD_PRICES_ID = '1YQ8tVOtQKjn8evDlsUXTpJIWQeHAmzZm'; // «АРХИВ ПРАЙСОВ / МЕТАЛЛСЕРВИС»
var ARCHIVE_NAME = 'Архив прайсов МС';
var PREFIX = 'Металл Сервис ';
var TZ = 'Europe/Minsk';
var HEAD = 65536; // дата прайса в первых ~12 КБ каждого xls

function setup() {
  var archive = archiveFolder(true);
  shareArchive(archive);
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'archiveMc') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('archiveMc').timeBased().everyMinutes(10).create();
  report('папка архива: ' + archive.getName() + ' — id ' + archive.getId() + ' (впишите его в mcArchiveFolderId в helper-settings.js)');
  return archiveMc();
}

function archiveMc() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return report('другой запуск ещё идёт');
  try {
    var archive = archiveFolder(false);
    shareArchive(archive);
    var out = copyNew(workZips(), archive);
    tidyMc(archive);
    return report(out);
  } finally {
    lock.releaseLock();
  }
}

function report(text) {
  console.log(text);
  return text;
}

// Папка архива: id — в свойствах скрипта; удалили её — ошибка, а не тихое создание новой (история была бы в двух местах)
function archiveFolder(create) {
  var props = PropertiesService.getScriptProperties(), id = props.getProperty('ARCHIVE_ID');
  if (id) {
    var f = DriveApp.getFolderById(id);
    if (f.isTrashed()) throw new Error('папка архива в корзине — восстановите её');
    return f;
  }
  if (!create) throw new Error('архив не создан — запустите setup()');
  var folder = DriveApp.createFolder(ARCHIVE_NAME);
  props.setProperties({ ARCHIVE_ID: folder.getId() });
  return folder;
}

// Все, у кого есть доступ к общей папке, видят архив — иначе помощник не прочитает историю. Права «Редактор» в архиве не даём
function shareArchive(archive) {
  var main = DriveApp.getFolderById(FOLDER_ID), have = {};
  var me = Session.getEffectiveUser().getEmail().toLowerCase();
  archive.getEditors().concat(archive.getViewers()).forEach(function (u) { have[u.getEmail().toLowerCase()] = true; });
  have[me] = true;
  var owner = main.getOwner();
  main.getEditors().concat(main.getViewers()).concat(owner ? [owner] : []).forEach(function (u) {
    var email = u.getEmail().toLowerCase();
    if (email && !have[email]) { archive.addViewer(email); have[email] = true; }
  });
}

// Прайсы МС рабочих папок. Папка поставщика не открылась — общая всё равно копируется
function workZips() {
  var files = filesOf(DriveApp.getFolderById(FOLDER_ID));
  try {
    files = files.concat(filesOf(DriveApp.getFolderById(MC_FOLDER_ID)));
  } catch (e) {
    console.error('папка МЕТАЛЛСЕРВИС не прочиталась: ' + e.message);
  }
  return files.filter(isMcZip);
}

// MD5 копии — в описании файла архива; нет описания (положили руками) — считаем
function md5Of(f) {
  var m = /md5:([0-9a-f]{32})/.exec(f.getDescription() || '');
  return m ? m[1] : md5(f.getBlob().getBytes());
}

// Прайсы с датой внутри старее самой новой. Прайс один или дат нет — ничего
function olderZips(zips) {
  if (zips.length < 2) return [];
  var dated = zips.map(function (f) { return { file: f, date: priceDate(f.getBlob().getBytes()) }; }).filter(function (x) { return x.date; });
  var newest = dated.reduce(function (b, x) { return x.date > b ? x.date : b; }, '');
  return dated.filter(function (x) { return x.date < newest; }).map(function (x) { return x.file; });
}

// Только перемещение и только того, что уже скопировано в защищённый архив. Ошибки — в журнал
function tidyMc(archive) {
  try {
    var old = olderZips(workZips());
    if (!old.length) return;
    var copied = {};
    filesOf(archive).forEach(function (f) { copied[md5Of(f)] = true; });
    var target = DriveApp.getFolderById(OLD_PRICES_ID);
    if (target.isTrashed()) throw new Error('папка «АРХИВ ПРАЙСОВ / МЕТАЛЛСЕРВИС» в корзине');
    old.forEach(function (f) {
      try {
        if (!copied[md5(f.getBlob().getBytes())]) return;
        f.moveTo(target);
        console.log('в архив прайсов: ' + f.getName());
      } catch (e) {
        console.error('не перенесён ' + f.getName() + ': ' + e.message);
      }
    });
  } catch (e) {
    console.error('перенос старых прайсов МС не удался: ' + e.message);
  }
}

/** Предварительная проверка: только пишет в журнал, что ушло бы в архив. Ничего не копирует и не перемещает. */
function planArchive() {
  var names = olderZips(workZips()).map(function (f) { return f.getName(); });
  return report('ПРОВЕРКА, ничего не перемещается. Старее самого нового прайса МС: ' + (names.join(', ') || 'нет таких файлов'));
}

function copyNew(zips, archive) {
  var known = {}, names = {}, kept = filesOf(archive);
  kept.forEach(function (f) { names[f.getName()] = true; });
  var bySize = {};
  kept.forEach(function (f) { (bySize[f.getSize()] = bySize[f.getSize()] || []).push(f); });
  var done = [];
  zips.forEach(function (f) {
    var bytes = f.getBlob().getBytes(), digest = md5(bytes);
    if (known[digest]) return;
    var twins = bySize[bytes.length] || [];
    if (twins.some(function (t) { return md5Of(t) === digest; })) { known[digest] = true; return; }
    var name = freeName(nameFor(f, bytes), names);
    var copy = archive.createFile(Utilities.newBlob(bytes, 'application/zip', name));
    copy.setDescription('md5:' + digest + '; из «' + f.getName() + '», загружен ' + Utilities.formatDate(f.getDateCreated(), TZ, 'yyyy-MM-dd HH:mm'));
    names[name] = true; known[digest] = true;
    (bySize[bytes.length] = bySize[bytes.length] || []).push(copy);
    done.push(name);
  });
  return done.length ? 'в архив: ' + done.join(', ') : 'новых прайсов нет';
}

function isMcZip(f) {
  return /\.zip$/i.test(f.getName()) && /metserv/i.test(f.getName());
}

function nameFor(f, bytes) {
  var date = priceDate(bytes);
  return date ? PREFIX + date + '.zip' : PREFIX + 'загружен ' + Utilities.formatDate(f.getDateCreated(), TZ, 'yyyy-MM-dd') + '.zip';
}

function freeName(name, names) {
  if (!names[name]) return name;
  for (var i = 2; ; i++) {
    var next = name.replace(/\.zip$/, ' (' + i + ').zip');
    if (!names[next]) return next;
  }
}

/** Дата прайса МС из zip: строка «Прайс-лист от 18.12.2026» в xls (текст в xls — UTF-16LE) → 'ГГГГ-ММ-ДД' | null.
    Файлы прайса дают одну дату; разные — берём самую позднюю (как разбор помощника: дата прайса — из шапки) */
function priceDate(bytes) {
  var entries;
  try { entries = Utilities.unzip(Utilities.newBlob(bytes, 'application/zip')); } catch (e) { return null; }
  var best = null;
  entries.forEach(function (b) {
    if (!/\.xls$/i.test(b.getName())) return;
    var d = dateIn(b.getBytes().slice(0, HEAD));
    if (d && (!best || d > best)) best = d;
  });
  return best;
}

function dateIn(bytes) {
  var re = /Прайс-лист\s+от\s+(\d{1,2})\.(\d{1,2})\.(\d{4})/i;
  for (var shift = 0; shift < 2; shift++) {
    var chars = [];
    for (var i = shift; i + 1 < bytes.length; i += 2) chars.push(String.fromCharCode((bytes[i] & 0xff) | ((bytes[i + 1] & 0xff) << 8)));
    var m = re.exec(chars.join(''));
    if (m) return m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2);
  }
  return null;
}

// Файлы папки без корзины
function filesOf(folder) {
  var it = folder.getFiles(), out = [];
  while (it.hasNext()) {
    var f = it.next();
    if (!f.isTrashed()) out.push(f);
  }
  return out;
}

function md5(bytes) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, bytes).map(function (b) {
    return ('0' + (b & 0xff).toString(16)).slice(-2);
  }).join('');
}
