/* Google Диск: вход через Google Identity Services (token client, без сервера и секретов) и чтение
   общей папки через Drive API v3. Только сеть — что качать и как разбирать, решает SourcesCore.
   Доступ drive.readonly: нужен, чтобы видеть файлы, которые положили в папку другие люди.
   Браузер: window.Drive. В Node (тесты) — module.exports, fetch подменяется. */
(function (root) {
  'use strict';

  var SCOPE = 'https://www.googleapis.com/auth/drive.readonly';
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

  /** Окно входа Google → Promise<{ token, expiresAt }>. Токен живёт около часа, потом вход заново */
  function signIn(clientId) {
    if (!clientId) return Promise.reject(new Error('Не настроен вход: нет googleClientId в helper-settings.js'));
    return loadGis().then(function () {
      return new Promise(function (resolve, reject) {
        var handle = function (resp) {
          if (resp && resp.access_token) {
            resolve({ token: resp.access_token, expiresAt: Date.now() + (Number(resp.expires_in) || 3600) * 1000 });
          } else {
            reject(new Error('Вход не выполнен' + (resp && resp.error ? ': ' + resp.error : '')));
          }
        };
        // Новый клиент на каждый вход: обработчики держат промис именно этого входа
        root.google.accounts.oauth2.initTokenClient({
          client_id: clientId, scope: SCOPE, callback: handle,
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
        '&fields=' + encodeURIComponent('nextPageToken,files(id,name,modifiedTime,createdTime,mimeType,lastModifyingUser(displayName,emailAddress))') +
        '&pageSize=1000&supportsAllDrives=true&includeItemsFromAllDrives=true' +
        (pageToken ? '&pageToken=' + encodeURIComponent(pageToken) : '');
      return request(url, token).then(function (res) { return res.json(); }).then(function (data) {
        (data.files || []).forEach(function (f) {
          var sheet = f.mimeType === SHEET_MIME;
          files.push({ id: f.id, name: sheet && !/\.xlsx$/i.test(f.name) ? f.name + '.xlsx' : f.name,
            modifiedTime: f.modifiedTime, createdTime: f.createdTime, mimeType: f.mimeType, exportXlsx: sheet,
            user: f.lastModifyingUser ? { name: f.lastModifyingUser.displayName || '', email: f.lastModifyingUser.emailAddress || '' } : null });
        });
        return data.nextPageToken ? page(data.nextPageToken) : files;
      });
    }
    return page(null);
  }

  /** Содержимое файла → Promise<Uint8Array>; exportXlsx — таблица Google, выгрузить как .xlsx */
  function download(id, token, exportXlsx) {
    var url = API + '/' + encodeURIComponent(id) +
      (exportXlsx ? '/export?mimeType=' + encodeURIComponent(XLSX_MIME) : '?alt=media&supportsAllDrives=true');
    return request(url, token).then(function (res) { return res.arrayBuffer(); }).then(function (buf) { return new Uint8Array(buf); });
  }

  /** Кто вошёл → Promise<{ name, email }> (биржевая аналитика: «мои загрузки») */
  function me(token) {
    return request('https://www.googleapis.com/drive/v3/about?fields=' + encodeURIComponent('user(displayName,emailAddress)'), token)
      .then(function (res) { return res.json(); })
      .then(function (d) { var u = d && d.user || {}; return { name: u.displayName || '', email: u.emailAddress || '' }; });
  }

  var api = { SCOPE: SCOPE, signIn: signIn, list: list, download: download, me: me };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Drive = api;
})(typeof window !== 'undefined' ? window : globalThis);
