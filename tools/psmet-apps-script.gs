/* Прайс Промстрой металл (psmet.by) в общую папку помощника — проверка раз в час по рабочим дням.
   Раз в час, а не утром: час выкладки у ПСМ свой (21.12.2026 — 10:30), утренний запуск забирал вчерашний прайс.
   Ставится один раз в Google Apps Script под аккаунтом, у которого есть право записи в общую папку.
   Инструкция — docs/psmet-setup.md в репозитории metal-price-helper.

   Что делает fetchPsmet():
   - в субботу и воскресенье ничего не делает;
   - прайс за сегодня уже загружен (дата — в свойствах скрипта, PSMET_UPDATED) — сразу выходит;
   - ещё идёт другой запуск — выходит (LockService);
   - скачивает https://psmet.by/upload/pricelist.xlsx; сайт ответил «не менялся» (304) — файл не передаётся;
   - не ответ 200 или не файл Excel — ошибка: Google пришлёт письмо «сбой выполнения триггера»;
   - тот же файл, что последний «Промстрой …» в папке (прайс не менялся) — новый не создаёт;
   - иначе кладёт его в папку как «Промстрой ГГГГ-ММ-ДД.xlsx». Старые файлы не удаляет — это история цен.
   Папки (Андрей 2026-12-30): новый прайс — в «Актуальные прайсы / ПРОМСТРОЙМЕТАЛЛ»; прежние (и из общей папки, откуда скрипт писал раньше)
   переносит в «АРХИВ ПРАЙСОВ / ПРОМСТРОЙМЕТАЛЛ» — после сохранения и при каждом запуске, так убирается и прайс, положенный руками.
   Не перенеслось — запись в журнале, загрузка от этого не зависит. planArchive() — только посмотреть. */

var PSMET_URL = 'https://psmet.by/upload/pricelist.xlsx';
var FOLDER_ID = '1qDsNpJOwDW-xZdxPCy2cjOQx3sLwt6OH'; // «Актуальные прайсы / ПРОМСТРОЙМЕТАЛЛ» — сюда кладём новый прайс
var OLD_FOLDER_ID = '1yQMJHaXY56Np24u0ArqkvH0YWhYnSdO-'; // общая папка: прежнее место, пока прайсы не перенесены
var PREFIX = 'Промстрой ';
var TZ = Session.getScriptTimeZone(); // часовой пояс проекта: «Настройки проекта», должен быть Минск

function fetchPsmet() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return report('другой запуск ещё идёт');
  try {
    tidy();
    return report(updatePsmet());
  } finally {
    lock.releaseLock();
  }
}

// Итог — в журнал выполнения, вместе с часовым поясом: по нему считается «сегодня»
function report(text) {
  console.log(text + ' (часовой пояс проекта: ' + TZ + ')');
  return text;
}

function updatePsmet() {
  var now = new Date();
  var weekday = Utilities.formatDate(now, TZ, 'u'); // 1 — понедельник … 7 — воскресенье
  if (weekday === '6' || weekday === '7') return 'выходной';

  var props = PropertiesService.getScriptProperties();
  var today = Utilities.formatDate(now, TZ, 'yyyy-MM-dd');
  if (props.getProperty('PSMET_UPDATED') === today) return 'прайс за сегодня уже обновлён';

  // Метка последней версии (ETag) годится, только пока её файл лежит в папке: удалили — скачиваем заново
  var folder = DriveApp.getFolderById(FOLDER_ID);
  var old = DriveApp.getFolderById(OLD_FOLDER_ID);
  var last = newer(lastPsmetFile(folder), lastPsmetFile(old));
  var etag = last && props.getProperty('PSMET_FILE') === last.getId() ? props.getProperty('PSMET_ETAG') : null;

  var resp = UrlFetchApp.fetch(PSMET_URL, { muteHttpExceptions: true, followRedirects: true, headers: etag ? { 'If-None-Match': etag } : {} });
  if (etag && resp.getResponseCode() === 304) return 'прайс не менялся';
  if (resp.getResponseCode() !== 200) throw new Error('psmet.by ответил ' + resp.getResponseCode());
  var bytes = resp.getContent();
  if (bytes.length < 1000 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw new Error('psmet.by отдал не файл Excel');
  if (!endsAsXlsx(bytes)) throw new Error('Excel скачался не целиком');

  var digest = md5(bytes);
  var newEtag = header(resp, 'etag') || '';
  if (last && md5(last.getBlob().getBytes()) === digest) {
    props.setProperties({ PSMET_FILE: last.getId(), PSMET_ETAG: newEtag });
    return 'прайс не менялся';
  }

  var name = PREFIX + Utilities.formatDate(now, TZ, 'yyyy-MM-dd') + '.xlsx';
  var taken = hasName(folder, name) || hasName(old, name);
  if (taken) name = PREFIX + Utilities.formatDate(now, TZ, 'yyyy-MM-dd HH-mm') + '.xlsx';
  var file = folder.createFile(Utilities.newBlob(bytes, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', name));

  // Только после успешной записи файла: при ошибке выше даты нет, и через час будет новая попытка.
  // Пишем день выкладки прайса, а не день запуска: вечерний прайс, забранный после полуночи, не должен закрыть новый день
  var published = new Date(header(resp, 'last-modified') || now);
  if (isNaN(published.getTime())) published = now;
  props.setProperties({ PSMET_UPDATED: Utilities.formatDate(published, TZ, 'yyyy-MM-dd'), PSMET_FILE: file.getId(), PSMET_ETAG: newEtag });
  tidy();
  return 'сохранён ' + name;
}

// Заголовок ответа без учёта регистра букв в имени
function header(resp, name) {
  var all = resp.getHeaders();
  for (var k in all) if (k.toLowerCase() === name) return String(all[k]);
  return null;
}

// .xlsx — это zip: целый кончается записью «конец архива» (PK 05 06, 22 байта и примечание названной в ней длины).
// Оборванный записался бы как успешная загрузка и отправил бы прежний прайс в архив
function endsAsXlsx(bytes) {
  for (var i = bytes.length - 22; i >= 0 && i >= bytes.length - 22 - 65535; i--) {
    if (bytes[i] === 0x50 && bytes[i + 1] === 0x4b && bytes[i + 2] === 5 && bytes[i + 3] === 6 &&
        i + 22 + (bytes[i + 20] & 0xff) + (bytes[i + 21] & 0xff) * 256 === bytes.length) return true;
  }
  return false;
}

function lastPsmetFile(folder) {
  var it = folder.getFiles(), best = null;
  while (it.hasNext()) {
    var f = it.next();
    // Файлы из корзины DriveApp тоже отдаёт: удалённый сегодняшний прайс не должен считаться «последним»
    if (f.isTrashed() || f.getName().indexOf(PREFIX) !== 0) continue;
    if (!best || f.getDateCreated() > best.getDateCreated()) best = f;
  }
  return best;
}

function md5(bytes) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, bytes).map(function (b) {
    return ('0' + (b & 0xff).toString(16)).slice(-2);
  }).join('');
}

// ---------- архив предыдущих прайсов ----------

var ARCHIVE_FOLDER_ID = '14bXEJ05rgz7lN3yJd9-YZiiYTvYBAluI'; // «АРХИВ ПРАЙСОВ / ПРОМСТРОЙМЕТАЛЛ»
var PRICE_NAME = /^Промстрой (\d{4}-\d{2}-\d{2}( \d{2}-\d{2})?)\.xlsx$/; // только файлы с таким именем; остальные не трогаем

function newer(a, b) { return !a || b && b.getDateCreated() > a.getDateCreated() ? b : a; }

function hasName(folder, name) {
  var it = folder.getFilesByName(name);
  while (it.hasNext()) if (!it.next().isTrashed()) return true;
  return false;
}

// Дата (и время, если было) из имени — по ней видно, какой прайс старше; чужой файл — null
function priceKey(file) {
  var m = PRICE_NAME.exec(file.getName());
  return m ? m[1] : null;
}

// Прайсы этого поставщика в папке (без корзины)
function pricesIn(folder) {
  var it = folder.getFiles(), out = [];
  while (it.hasNext()) {
    var f = it.next();
    if (!f.isTrashed() && priceKey(f)) out.push(f);
  }
  return out;
}

// Файл целый: оборванный или пустой новый прайс не должен отправить в архив предыдущий
function isWhole(file) {
  var b = file.getBlob().getBytes();
  return b.length >= 1000 && b[0] === 0x50 && b[1] === 0x4b && endsAsXlsx(b);
}

// keep — самый новый целый прайс в обеих папках; old — всё, что старше него. Прайс один — сравнивать не с чем
function archivePlan() {
  var all = pricesIn(DriveApp.getFolderById(FOLDER_ID)).concat(pricesIn(DriveApp.getFolderById(OLD_FOLDER_ID)))
    .sort(function (a, b) { return priceKey(a) < priceKey(b) ? 1 : priceKey(a) > priceKey(b) ? -1 : 0; });
  if (all.length < 2) return { keep: all[0] || null, old: [] };
  var keep = null;
  for (var i = 0; i < all.length && !keep; i++) if (isWhole(all[i])) keep = all[i];
  return { keep: keep, old: keep ? all.filter(function (f) { return priceKey(f) < priceKey(keep); }) : [] };
}

function archiveFolder() {
  var target = DriveApp.getFolderById(ARCHIVE_FOLDER_ID);
  if (target.isTrashed()) throw new Error('папка архива в корзине');
  return target;
}

// Только перемещение. Ошибки не выбрасываются: загрузка нового прайса от архивации не зависит
function tidy() {
  try {
    var old = archivePlan().old;
    if (!old.length) return;
    var target = archiveFolder();
    old.forEach(function (f) {
      try {
        f.moveTo(target);
        console.log('в архив: ' + f.getName());
      } catch (e) {
        console.error('не перенесён в архив ' + f.getName() + ': ' + e.message);
      }
    });
  } catch (e) {
    console.error('архивация не удалась: ' + e.message);
  }
}

/** Предварительная проверка: только пишет в журнал, что ушло бы в архив. Ничего не перемещает. */
function planArchive() {
  var plan = archivePlan(), target = archiveFolder();
  if (!plan.keep) return report('ПРОВЕРКА: прайса с именем «Промстрой ГГГГ-ММ-ДД.xlsx» нет');
  var names = plan.old.map(function (f) { return f.getName(); });
  return report('ПРОВЕРКА, ничего не перемещается. Остаётся: ' + plan.keep.getName() + '. В папку «' + target.getName() + '» ушли бы: ' + (names.join(', ') || 'нет таких файлов'));
}

/** Запустить один раз: ставит запуск fetchPsmet раз в час (свой старый убирает). */
function installTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'fetchPsmet') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('fetchPsmet').timeBased().everyHours(1).create();
  return 'запуск поставлен: раз в час, в выходные скрипт ничего не делает';
}
