/* Прайс НТПЗ (ntpz.ru) в общую папку помощника — проверка раз в час по рабочим дням. Устроен как скрипт Промстроя
   (psmet-apps-script.gs), ставится ОТДЕЛЬНЫМ проектом: имена функций у них общие. Инструкция — docs/ntpz-setup.md.

   Что делает fetchNtpz():
   - в субботу и воскресенье ничего не делает;
   - прайс за сегодня уже загружен (NTPZ_UPDATED в свойствах скрипта) — сразу выходит; идёт другой запуск — тоже;
   - находит на странице продукции ссылку на прайс-лист (PDF) и скачивает его; «не менялся» (304) — файл не передаётся;
   - сайт не ответил, ссылки нет, файл не PDF или скачался не целиком — ошибка: дата не пишется, через час новая попытка,
     Google пришлёт письмо «сбой выполнения триггера»;
   - такой же файл уже есть в папке (под любым именем) — второй не создаёт;
   - прайс изменился — кладёт его в папку как «НТПЗ ГГГГ-ММ-ДД.pdf». Старые файлы не удаляет — это история цен. */

var SITE = 'https://ntpz.ru';
var PAGE_URL = SITE + '/produktsiya/'; // здесь ссылка «Скачать прайс-лист»
var FOLDER_ID = '1yQMJHaXY56Np24u0ArqkvH0YWhYnSdO-'; // общая папка помощника (driveFolderId в helper-settings.js)
var PREFIX = 'НТПЗ ';
var TZ = 'Europe/Minsk'; // «сегодня» и выходные — по Минску, какой бы пояс ни стоял в настройках проекта

function fetchNtpz() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return report('другой запуск ещё идёт');
  try {
    return report(updateNtpz());
  } finally {
    lock.releaseLock();
  }
}

// Итог — в журнал выполнения
function report(text) {
  console.log(text);
  return text;
}

function updateNtpz() {
  var now = new Date();
  var weekday = Utilities.formatDate(now, TZ, 'u'); // 1 — понедельник … 7 — воскресенье
  if (weekday === '6' || weekday === '7') return 'выходной';

  var props = PropertiesService.getScriptProperties();
  var today = Utilities.formatDate(now, TZ, 'yyyy-MM-dd');
  if (props.getProperty('NTPZ_UPDATED') === today) return 'прайс за сегодня уже обновлён';

  // Метка последней версии (ETag) годится, только пока её файл лежит в папке: удалили — скачиваем заново
  var folder = DriveApp.getFolderById(FOLDER_ID);
  var files = filesOf(folder), lastId = props.getProperty('NTPZ_FILE');
  var etag = files.some(function (f) { return f.getId() === lastId; }) ? props.getProperty('NTPZ_ETAG') : null;

  var resp = UrlFetchApp.fetch(priceUrl(), { muteHttpExceptions: true, followRedirects: true, headers: etag ? { 'If-None-Match': etag } : {} });
  if (etag && resp.getResponseCode() === 304) return unchanged(resp, today, props);
  if (resp.getResponseCode() !== 200) throw new Error('ntpz.ru ответил ' + resp.getResponseCode());
  var bytes = resp.getContent();
  if (bytes.length < 1000 || bytes[0] !== 0x25 || bytes[1] !== 0x50) throw new Error('ntpz.ru отдал не PDF');
  if (!endsAsPdf(bytes)) throw new Error('PDF скачался не целиком');

  var digest = md5(bytes);
  var newEtag = header(resp, 'etag') || '';
  // Размер — чтобы не читать содержимое всех файлов папки
  var twin = files.filter(function (f) { return f.getSize() === bytes.length && md5(f.getBlob().getBytes()) === digest; })[0];
  if (twin) {
    props.setProperties({ NTPZ_FILE: twin.getId(), NTPZ_ETAG: newEtag });
    return unchanged(resp, today, props);
  }

  var name = PREFIX + Utilities.formatDate(now, TZ, 'yyyy-MM-dd') + '.pdf';
  var same = folder.getFilesByName(name), taken = false;
  while (same.hasNext()) if (!same.next().isTrashed()) taken = true;
  if (taken) name = PREFIX + Utilities.formatDate(now, TZ, 'yyyy-MM-dd HH-mm') + '.pdf';
  var file = folder.createFile(Utilities.newBlob(bytes, 'application/pdf', name));

  // Только после успешной записи файла: при ошибке выше даты нет, и через час будет новая попытка.
  // Пишем день выкладки прайса, а не день запуска: вечерний прайс, забранный после полуночи, не должен закрыть новый день
  props.setProperties({ NTPZ_UPDATED: publishedDay(resp) || today, NTPZ_FILE: file.getId(), NTPZ_ETAG: newEtag });
  return 'сохранён ' + name;
}

// Прайс с сайта уже есть в папке. Выложен сегодня — день закрыт, иначе через час проверяем снова
function unchanged(resp, today, props) {
  if (publishedDay(resp) !== today) return 'прайс не менялся';
  props.setProperties({ NTPZ_UPDATED: today });
  return 'прайс за сегодня уже лежит в папке';
}

// День выкладки прайса по Минску; сайт дату не прислал — null
function publishedDay(resp) {
  var d = new Date(header(resp, 'last-modified') || NaN);
  return isNaN(d.getTime()) ? null : Utilities.formatDate(d, TZ, 'yyyy-MM-dd');
}

// Целый PDF кончается меткой %%EOF; оборванный записался бы как успешная загрузка до завтра
function endsAsPdf(bytes) {
  return String.fromCharCode.apply(null, bytes.slice(-1024).map(function (b) { return b & 0xff; })).indexOf('%%EOF') >= 0;
}

// Адрес прайса — со страницы продукции: имя файла завод может поменять. Берём только PDF с самого ntpz.ru со словом «прайс» в имени
function priceUrl() {
  var resp = UrlFetchApp.fetch(PAGE_URL, { muteHttpExceptions: true, followRedirects: true });
  if (resp.getResponseCode() !== 200) throw new Error('страница ntpz.ru ответила ' + resp.getResponseCode());
  var re = /href="((?:https:\/\/ntpz\.ru)?\/(?!\/)[^"]+\.pdf)"/gi, html = resp.getContentText(), m;
  while ((m = re.exec(html))) {
    var href = m[1].replace(/&amp;/g, '&'), name = href;
    try { name = decodeURIComponent(href); } catch (e) { /* имя не в кодировке адреса — смотрим как есть */ }
    if (/прайс/i.test(name)) return encodeURI(name.indexOf('/') === 0 ? SITE + name : name);
  }
  throw new Error('на странице ntpz.ru не нашлась ссылка на прайс-лист');
}

// Заголовок ответа без учёта регистра букв в имени
function header(resp, name) {
  var all = resp.getHeaders();
  for (var k in all) if (k.toLowerCase() === name) return String(all[k]);
  return null;
}

// Файлы папки без корзины: DriveApp отдаёт и удалённые, а удалённый прайс надо скачать заново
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

/** Запустить один раз: ставит запуск fetchNtpz раз в час (свой старый убирает). */
function installTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'fetchNtpz') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('fetchNtpz').timeBased().everyHours(1).create();
  return 'запуск поставлен: раз в час, в выходные скрипт ничего не делает';
}
