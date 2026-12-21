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
   - иначе кладёт его в папку как «Промстрой ГГГГ-ММ-ДД.xlsx». Старые файлы не удаляет — это история цен. */

var PSMET_URL = 'https://psmet.by/upload/pricelist.xlsx';
var FOLDER_ID = '1yQMJHaXY56Np24u0ArqkvH0YWhYnSdO-'; // общая папка помощника (driveFolderId в helper-settings.js)
var PREFIX = 'Промстрой ';
var TZ = Session.getScriptTimeZone(); // часовой пояс проекта: «Настройки проекта», должен быть Минск

function fetchPsmet() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return report('другой запуск ещё идёт');
  try {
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
  var last = lastPsmetFile(folder);
  var etag = last && props.getProperty('PSMET_FILE') === last.getId() ? props.getProperty('PSMET_ETAG') : null;

  var resp = UrlFetchApp.fetch(PSMET_URL, { muteHttpExceptions: true, followRedirects: true, headers: etag ? { 'If-None-Match': etag } : {} });
  if (etag && resp.getResponseCode() === 304) return 'прайс не менялся';
  if (resp.getResponseCode() !== 200) throw new Error('psmet.by ответил ' + resp.getResponseCode());
  var bytes = resp.getContent();
  if (bytes.length < 1000 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw new Error('psmet.by отдал не файл Excel');

  var digest = md5(bytes);
  var newEtag = header(resp, 'etag') || '';
  if (last && md5(last.getBlob().getBytes()) === digest) {
    props.setProperties({ PSMET_FILE: last.getId(), PSMET_ETAG: newEtag });
    return 'прайс не менялся';
  }

  var name = PREFIX + Utilities.formatDate(now, TZ, 'yyyy-MM-dd') + '.xlsx';
  var same = folder.getFilesByName(name), taken = false;
  while (same.hasNext()) if (!same.next().isTrashed()) taken = true;
  if (taken) name = PREFIX + Utilities.formatDate(now, TZ, 'yyyy-MM-dd HH-mm') + '.xlsx';
  var file = folder.createFile(Utilities.newBlob(bytes, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', name));

  // Только после успешной записи файла: при ошибке выше даты нет, и через час будет новая попытка.
  // Пишем день выкладки прайса, а не день запуска: вечерний прайс, забранный после полуночи, не должен закрыть новый день
  var published = new Date(header(resp, 'last-modified') || now);
  if (isNaN(published.getTime())) published = now;
  props.setProperties({ PSMET_UPDATED: Utilities.formatDate(published, TZ, 'yyyy-MM-dd'), PSMET_FILE: file.getId(), PSMET_ETAG: newEtag });
  return 'сохранён ' + name;
}

// Заголовок ответа без учёта регистра букв в имени
function header(resp, name) {
  var all = resp.getHeaders();
  for (var k in all) if (k.toLowerCase() === name) return String(all[k]);
  return null;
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

/** Запустить один раз: ставит запуск fetchPsmet раз в час (свой старый убирает). */
function installTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'fetchPsmet') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('fetchPsmet').timeBased().everyHours(1).create();
  return 'запуск поставлен: раз в час, в выходные скрипт ничего не делает';
}
