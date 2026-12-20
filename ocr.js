/* Распознавание картинок заявки в браузере (Tesseract.js, русский + английский).
   Всё — со своего сайта (vendor/tesseract/): ни заявка, ни картинка никуда не уходят.
   Tesseract грузится при первой картинке и живёт один на вкладку: языки (≈5 МБ) качаются один раз,
   дальше берутся из кеша браузера (IndexedDB). Решений о тексте здесь нет — только картинка → текст;
   что с ним делать, решают request-file-core.js и разбор заявки. Только браузер (window.Ocr). */
(function (root) {
  'use strict';

  var BASE = 'vendor/tesseract/';
  var workerReady = null, ready = false;

  function url(file) { return new URL(BASE + file, root.location.href).href; }

  function loadScript() {
    if (root.Tesseract) return Promise.resolve();
    return new Promise(function (ok, fail) {
      var s = root.document.createElement('script');
      s.src = url('tesseract.min.js');
      s.onload = ok;
      s.onerror = function () { s.remove(); fail(new Error('не загрузился ' + BASE + 'tesseract.min.js')); };
      root.document.head.appendChild(s);
    });
  }

  function worker() {
    if (!workerReady) {
      workerReady = loadScript().then(function () {
        return root.Tesseract.createWorker('rus+eng', 1, {
          workerPath: url('worker.min.js'),
          corePath: url(''),
          langPath: url('').replace(/\/$/, ''),
          gzip: true,
        });
      }).then(function (w) {
        return w.setParameters({ preserve_interword_spaces: '1' }).then(function () { return w; });
      });
      workerReady.then(function () { ready = true; }, function () {});
      workerReady.catch(function () { workerReady = null; }); // не загрузилось — следующая картинка попробует заново
    }
    return workerReady;
  }

  /** Картинки [{ bytes } или { blob }, по желанию params — настройки Tesseract для неё] → Promise<[текст | null]> по порядку
      (null — картинка не прочиталась); onProgress(i, n) — перед каждой. Клетка таблицы: params { tessedit_pageseg_mode: '6',
      tessedit_char_whitelist: '0123…' }; без params — обычное распознавание листа целиком */
  function recognize(images, onProgress) {
    return worker().then(function (w) {
      return images.reduce(function (done, im, i) {
        return done.then(function (out) {
          if (onProgress) onProgress(i, images.length);
          var params = Object.assign({ tessedit_pageseg_mode: '6', tessedit_char_whitelist: '' }, im.params || {});
          return w.setParameters(params).then(function () { return w.recognize(im.blob || new Blob([im.bytes])); })
            .then(function (r) { out.push(r.data.text || ''); return out; },
              function () { out.push(null); return out; }); // битая или непонятная картинка — остальные распознаются
        });
      }, Promise.resolve([]));
    });
  }

  // isReady — распознавание уже загружено в этой вкладке: страница при первой картинке пишет «Загружаем распознавание (один раз…)»
  root.Ocr = { BASE: BASE, recognize: recognize, isReady: function () { return ready; } };
})(this);
