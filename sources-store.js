/* Хранилище разобранных файлов общей папки в IndexedDB этого браузера — общее у помощника (кеш источников) и
   страницы «Динамика цен МС» (архив прайсов МС). База и хранилище прежние ('metal-price-helper' / 'sources'),
   поэтому кеш у менеджеров не теряется. Ключи: cache.v2.<папка> — помощник, archive.v1.<папка> — динамика, exchange.v1.<папка> — биржевая аналитика.
   Запись убирает только чужое (другие папки, старый вид 'cache.v1'): раньше помощник очищал всё хранилище
   и стёр бы архив динамики. Браузер: window.SourcesStore; в Node (тесты) — только чистые функции. */
(function (root) {
  'use strict';

  var isNode = typeof module !== 'undefined' && module.exports;
  var DB_NAME = 'metal-price-helper', DB_STORE = 'sources';

  function cacheKey(folderId) { return 'cache.v2.' + folderId; }
  function archiveKey(folderId) { return 'archive.v1.' + folderId; }
  function exchangeKey(folderId) { return 'exchange.v1.' + folderId; } // биржевая аналитика БУТБ (exchange.html)

  /** Ключи хранилища → те, что убрать при записи: всё, кроме кеша и архива своей папки */
  function staleKeys(allKeys, folderId) {
    var mine = [cacheKey(folderId), archiveKey(folderId), exchangeKey(folderId)];
    return (allKeys || []).map(String).filter(function (k) { return mine.indexOf(k) < 0; });
  }

  function withDb(mode, run) {
    return new Promise(function (resolve, reject) {
      if (!root.indexedDB) { reject(new Error('нет IndexedDB')); return; }
      var open = root.indexedDB.open(DB_NAME, 1);
      open.onupgradeneeded = function () { open.result.createObjectStore(DB_STORE); };
      open.onerror = function () { reject(open.error); };
      open.onsuccess = function () {
        var tx = open.result.transaction(DB_STORE, mode), box = {};
        run(tx.objectStore(DB_STORE), box);
        tx.oncomplete = function () { open.result.close(); resolve(box.result); };
        tx.onerror = tx.onabort = function () { open.result.close(); reject(tx.error); };
      };
    });
  }

  function isPlain(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }

  /** Запись под ключом → Promise<{ files, syncedAt }>; нет записи или ошибка — пустая */
  function load(key) {
    var empty = { files: {}, syncedAt: null };
    return withDb('readonly', function (st, box) {
      var req = st.get(key);
      req.onsuccess = function () { box.result = req.result; };
    }).then(function (c) {
      return isPlain(c) && isPlain(c.files) ? { files: c.files, syncedAt: typeof c.syncedAt === 'string' ? c.syncedAt : null } : empty;
    }, function () { return empty; });
  }

  /** Запись { files, syncedAt } под ключом; в той же транзакции убирает staleKeys. Ошибки глотает: без кеша — качаем каждый раз */
  function save(folderId, key, record) {
    return withDb('readwrite', function (st) {
      var req = st.getAllKeys();
      req.onsuccess = function () {
        staleKeys(req.result, folderId).forEach(function (k) { st.delete(k); });
        st.put(record, key);
      };
    }).catch(function () { /* приватный режим, нет места — работаем без кеша */ });
  }

  var api = { cacheKey: cacheKey, archiveKey: archiveKey, exchangeKey: exchangeKey, staleKeys: staleKeys, load: load, save: save };
  if (isNode) module.exports = api;
  else root.SourcesStore = api;
})(this);
