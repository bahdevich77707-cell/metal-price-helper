/* Google Диск: вход через Google Identity Services (token client, без сервера и секретов) и чтение
   общей папки через Drive API v3. Только сеть — что качать и как разбирать, решает SourcesCore.
   Доступ drive.readonly: нужен, чтобы видеть файлы, которые положили в папку другие люди.
   Браузер: window.Drive. В Node (тесты) — module.exports, fetch подменяется. */
(function (root) {
  'use strict';

  var SCOPE = 'https://www.googleapis.com/auth/drive.readonly';
  // Загрузка биржевых отчётов в общую папку (Андрей 2026-12-24): drive.file — создавать файлы, без права читать или менять чужие.
  // Просится только при нажатии «Загрузить в папку», вместе с чтением. Не хватит (Google не пустит в папку, созданную не приложением) —
  // в настройках driveUploadScope меняют на полный drive, см. docs/butb-setup.md
  var FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
  var UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3/files';
  var GIS_URL = 'https://accounts.google.com/gsi/client';
  var API = 'https://www.googleapis.com/drive/v3/files';
  var SHEET_MIME = 'application/vnd.google-apps.spreadsheet';
  var XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

  var gisLoading = null;

  function loadGis() {
    if (root.google && root.google.accounts && root.google.accounts.oauth2) return Promise.resolve();
    if (gisLoading) return gisLoading;
    gisLoading = new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = GIS_URL;
      s.async = true;
      s.onload = function () { resolve(); };
      s.onerror = function () { gisLoading = null; reject(new Error('Не загрузился вход Google — проверьте интернет')); };
      document.head.appendChild(s);
    });
    return gisLoading;
  }

  /** Какие права просить: обычный вход — только чтение; для загрузки — чтение и право класть файлы (uploadScope — из настроек) */
  function scopeFor(purpose, uploadScope) { return purpose === 'upload' ? SCOPE + ' ' + (uploadScope || FILE_SCOPE) : SCOPE; }

  /** Окно входа Google → Promise<{ token, expiresAt }>. Токен живёт около часа, потом вход заново.
      opts.scope — права (scopeFor); если Google выдал не все (галочку в окне сняли) — отказ с объяснением */
  function signIn(clientId, opts) {
    var scope = opts && opts.scope || SCOPE;
    if (!clientId) return Promise.reject(new Error('Не настроен вход: нет googleClientId в helper-settings.js'));
    return loadGis().then(function () {
      return new Promise(function (resolve, reject) {
        var handle = function (resp) {
          if (resp && resp.access_token && scope !== SCOPE && root.google.accounts.oauth2.hasGrantedAllScopes &&
            !root.google.accounts.oauth2.hasGrantedAllScopes.apply(null, [resp].concat(scope.split(' ')))) {
            reject(new Error('Google не выдал права на загрузку: в окне входа отметьте галочку про файлы Google Диска и попробуйте ещё раз'));
          } else if (resp && resp.access_token) {
            resolve({ token: resp.access_token, expiresAt: Date.now() + (Number(resp.expires_in) || 3600) * 1000 });
          } else {
            reject(new Error('Вход не выполнен' + (resp && resp.error ? ': ' + resp.error : '')));
          }
        };
        // Новый клиент на каждый вход: обработчики держат промис именно этого входа
        root.google.accounts.oauth2.initTokenClient({
          client_id: clientId, scope: scope, include_granted_scopes: true, callback: handle,
          error_callback: function (e) { reject(new Error('Вход не выполнен: ' + (e && e.type || 'окно закрыто'))); }
        }).requestAccessToken({ prompt: '' });
      });
    });
  }

  function request(url, token) {
    return root.fetch(url, { headers: { Authorization: 'Bearer ' + token } }).then(function (res) {
      if (res.ok) return res;
      var why = res.status === 401 ? 'вход устарел — войдите снова'
        : res.status === 403 ? 'нет доступа к папке — попросите Андрея добавить ваш адрес'
        : res.status === 404 ? 'папка или файл не найдены — проверьте driveFolderId'
        : 'ошибка Google Диска ' + res.status;
      var err = new Error(why);
      err.status = res.status;
      throw err;
    });
  }

  /** Файлы папки (без вложенных папок и корзины) → [{ id, name, modifiedTime, createdTime, mimeType, exportXlsx, user }]; user — кто последним
      положил или изменил файл ({ name, email }, журнал биржевых загрузок).
      Таблица Google в списке получает имя с .xlsx: скачивается выгрузкой в Excel */
  function list(folderId, token) {
    var files = [];
    function page(pageToken) {
      var q = "'" + String(folderId).replace(/['\\]/g, '\\$&') + "' in parents and trashed = false and mimeType != 'application/vnd.google-apps.folder'";
      var url = API + '?q=' + encodeURIComponent(q) +
        '&fields=' + encodeURIComponent('nextPageToken,files(id,name,modifiedTime,createdTime,mimeType,md5Checksum,lastModifyingUser(displayName,emailAddress))') +
        '&pageSize=1000&supportsAllDrives=true&includeItemsFromAllDrives=true' +
        (pageToken ? '&pageToken=' + encodeURIComponent(pageToken) : '');
      return request(url, token).then(function (res) { return res.json(); }).then(function (data) {
        (data.files || []).forEach(function (f) {
          var sheet = f.mimeType === SHEET_MIME;
          files.push({ id: f.id, name: sheet && !/\.xlsx$/i.test(f.name) ? f.name + '.xlsx' : f.name,
            modifiedTime: f.modifiedTime, createdTime: f.createdTime, mimeType: f.mimeType, exportXlsx: sheet, md5: f.md5Checksum || null,
            user: f.lastModifyingUser ? { name: f.lastModifyingUser.displayName || '', email: f.lastModifyingUser.emailAddress || '' } : null });
        });
        return data.nextPageToken ? page(data.nextPageToken) : files;
      });
    }
    return page(null);
  }

  var FOLDER_MIME = 'application/vnd.google-apps.folder';
  var ARCHIVE_NAME = /архив|стар[ыа]/i; // такую подпапку внутри папок поставщиков не открываем: старые цены — не в расчёт

  /** Подпапки папки → [{ id, name }] */
  function subfolders(folderId, token) {
    var q = "'" + String(folderId).replace(/['\\]/g, '\\$&') + "' in parents and trashed = false and mimeType = '" + FOLDER_MIME + "'";
    var url = API + '?q=' + encodeURIComponent(q) + '&fields=' + encodeURIComponent('files(id,name)') + '&pageSize=100&supportsAllDrives=true&includeItemsFromAllDrives=true';
    return request(url, token).then(function (res) { return res.json(); }).then(function (d) { return d.files || []; });
  }

  // Файлы папки и подпапок (два уровня хватает: «Актуальные прайсы / поставщик»); у каждого — folder, где он лежит.
  // Любая из папок не прочиталась — ошибка: без неё помощник выбросил бы из кеша действующие цены
  function listTree(id, path, depth, token) {
    var fail = function (e) {
      if (e && e.status !== 401 && !e.folder) { e.message = 'папка «' + path + '»: ' + e.message; e.folder = path; }
      throw e;
    };
    return Promise.all([list(id, token), depth ? subfolders(id, token) : []]).catch(fail).then(function (got) {
      var files = got[0].map(function (f) { f.folder = path; return f; });
      var subs = got[1].filter(function (s) { return !ARCHIVE_NAME.test(s.name); });
      return Promise.all(subs.map(function (s) { return listTree(s.id, path + ' / ' + String(s.name).trim(), depth - 1, token); }))
        .then(function (lists) { return lists.reduce(function (a, b) { return a.concat(b); }, files); });
    });
  }

  /** Общая папка + папки по поставщикам (extra: [{ id, name }] из extraFolders) → Promise<список без дублей> */
  function listFolders(folderId, extra, token) {
    var folders = extra || [];
    var main = list(folderId, token);
    if (!folders.length) return main;
    // Папка биржевых торгов (exchange: true) — без подпапок, её файлы помечены: биржа читается только из неё
    var one = function (f) {
      return listTree(f.id, f.name, f.exchange ? 0 : 2, token).then(function (got) {
        if (f.exchange) got.forEach(function (x) { x.exchange = true; });
        return got;
      });
    };
    return Promise.all([main].concat(folders.map(one))).then(function (got) {
      got[0].forEach(function (f) { f.folder = 'общая папка'; });
      return root.SourcesCore.mergeFolders(got[0], got.slice(1).reduce(function (a, b) { return a.concat(b); }, []));
    });
  }

  /** Содержимое файла → Promise<Uint8Array>; exportXlsx — таблица Google, выгрузить как .xlsx */
  function download(id, token, exportXlsx) {
    var url = API + '/' + encodeURIComponent(id) +
      (exportXlsx ? '/export?mimeType=' + encodeURIComponent(XLSX_MIME) : '?alt=media&supportsAllDrives=true');
    return request(url, token).then(function (res) { return res.arrayBuffer(); }).then(function (buf) { return new Uint8Array(buf); });
  }

  var MIME = { xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
  /** Файл → в папку: Promise<{ id, name, createdTime, modifiedTime }>. file: { name, bytes: Uint8Array }. Один запрос multipart:
      метаданные (имя, папка) и байты файла как есть. Ошибки — текстом для сотрудника: нет роли «Редактор», Google не пустил в папку */
  function upload(folderId, file, token) {
    var ext = (/\.([a-z]+)$/i.exec(file.name) || [])[1] || '';
    var type = MIME[ext.toLowerCase()] || 'application/octet-stream';
    var boundary = 'mph' + Date.now().toString(36) + Math.random().toString(36).slice(2);
    var enc = new root.TextEncoder();
    var head = enc.encode('--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' +
      JSON.stringify({ name: file.name, parents: [folderId] }) + '\r\n--' + boundary + '\r\nContent-Type: ' + type + '\r\n\r\n');
    var tail = enc.encode('\r\n--' + boundary + '--\r\n');
    var body = new Uint8Array(head.length + file.bytes.length + tail.length);
    body.set(head, 0); body.set(file.bytes, head.length); body.set(tail, head.length + file.bytes.length);
    var url = UPLOAD_API + '?uploadType=multipart&supportsAllDrives=true&fields=' + encodeURIComponent('id,name,createdTime,modifiedTime');
    return root.fetch(url, { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'multipart/related; boundary=' + boundary }, body: body })
      .then(function (res) {
        if (res.ok) return res.json();
        var why = res.status === 401 ? 'вход устарел — войдите снова'
          : res.status === 403 ? 'нет права класть файлы в папку «БИРЖЕВЫЕ ТОРГИ» — нужна роль «Редактор» у папки (попросите Андрея)'
          : res.status === 404 ? 'Google не дал положить файл в папку с узким разрешением на загрузку. Андрею: в helper-settings.js driveUploadScope — полный drive и тот же доступ в Google Cloud (docs/butb-setup.md)'
          : 'ошибка Google Диска ' + res.status;
        var err = new Error(why);
        err.status = res.status;
        throw err;
      });
  }

  /** Кто вошёл → Promise<{ name, email }> (биржевая аналитика: «мои загрузки») */
  function me(token) {
    return request('https://www.googleapis.com/drive/v3/about?fields=' + encodeURIComponent('user(displayName,emailAddress)'), token)
      .then(function (res) { return res.json(); })
      .then(function (d) { var u = d && d.user || {}; return { name: u.displayName || '', email: u.emailAddress || '' }; });
  }

  /** Общая папка, папки по поставщикам (extra) и архив прайсов МС (archiveId из mcArchiveFolderId; null — без архива) → Promise<список SourcesCore.withMcArchive>.
      Архив не прочитался (нет доступа, папку удалили) — список папки как есть, причина в поле archiveError массива: обновление
      источников из-за архива не останавливается. Вход устарел — ошибка, как у list */
  function listSources(folderId, archiveId, token, extra) {
    var main = listFolders(folderId, extra, token);
    var arch = archiveId ? list(archiveId, token).catch(function (e) {
      if (e && e.status === 401) throw e;
      return { error: e && e.message || 'ошибка' };
    }) : Promise.resolve([]);
    return Promise.all([main, arch]).then(function (got) {
      var archive = Array.isArray(got[1]) ? got[1] : [];
      var files = root.SourcesCore.withMcArchive(got[0], archive);
      if (!Array.isArray(got[1])) files.archiveError = 'архив прайсов МС не прочитался (' + got[1].error + ') — попросите владельца архива дать вам просмотр';
      return files;
    });
  }

  var api = { SCOPE: SCOPE, FILE_SCOPE: FILE_SCOPE, scopeFor: scopeFor, signIn: signIn, list: list, listFolders: listFolders, listSources: listSources, download: download, upload: upload, me: me };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Drive = api;
})(typeof window !== 'undefined' ? window : globalThis);
