/* Чтение PDF в браузере через pdf.js (vendor/pdfjs/, со своего сайта — ничего не уходит наружу).
   pdf.js грузится при первом PDF. Страница отдаёт свой текст (textContent.items — строки из него собирает pdf-core.js)
   и умеет нарисовать себя картинкой (ImageData) около 200 dpi — для сканов; распознаёт её scan-reader.js.
   Решений о тексте здесь нет. Только браузер (window.PdfReader). */
(function (root) {
  'use strict';

  var BASE = 'vendor/pdfjs/';
  var MAX_PIXELS = 9000000; // A4 при 200 dpi — 3,9 млн точек; A3 и сканы 600 dpi уменьшаются до этого предела
  var OLD_BROWSER = 'PDF не открылся в этом браузере — обновите браузер или сделайте скриншот (Win+Shift+S) и вставьте его в поле (Ctrl+V).';
  var lib = null, worker = null, OPS = null;

  function url(file) { return new URL(BASE + file, root.location.href).href; }

  function load() {
    if (!lib) {
      lib = import(url('pdf.min.mjs')).then(function (pdfjs) {
        pdfjs.GlobalWorkerOptions.workerSrc = url('pdf.worker.min.mjs');
        OPS = pdfjs.OPS;
        worker = new pdfjs.PDFWorker(); // один воркер на вкладку: иначе каждый PDF качает и запускает его заново
        return pdfjs;
      });
      lib.catch(function () { lib = null; }); // не загрузилось — следующий PDF попробует заново
    }
    return lib.catch(function () { throw new Error(OLD_BROWSER); });
  }

  function pageApi(page) {
    return page.getTextContent().then(function (tc) {
      return {
        items: tc.items,
        // что нарисовано: картинки и режимы текста (3 и 7 — невидимый текст, его кладёт сканер поверх скана)
        paint: function () {
          return page.getOperatorList().then(function (ol) {
            var images = 0, modes = [];
            ol.fnArray.forEach(function (fn, k) {
              if (fn === OPS.paintImageXObject || fn === OPS.paintInlineImageXObject || fn === OPS.paintImageMaskXObject) images++;
              if (fn === OPS.setTextRenderingMode && modes.indexOf(ol.argsArray[k][0]) < 0) modes.push(ol.argsArray[k][0]);
            });
            return { images: images, modes: modes };
          });
        },
        image: function () {
          var base = page.getViewport({ scale: 1 }), scale = 200 / 72;
          if (base.width * base.height * scale * scale > MAX_PIXELS) scale = Math.sqrt(MAX_PIXELS / (base.width * base.height));
          var vp = page.getViewport({ scale: scale });
          var canvas = root.document.createElement('canvas');
          canvas.width = Math.floor(vp.width);
          canvas.height = Math.floor(vp.height);
          var ctx = canvas.getContext('2d', { willReadFrequently: true });
          ctx.fillStyle = '#fff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          return page.render({ canvasContext: ctx, viewport: vp }).promise.then(function () {
            return ctx.getImageData(0, 0, canvas.width, canvas.height);
          });
        },
      };
    });
  }

  /** Байты PDF → Promise<{ count, page(i) → Promise<{ items, paint() → Promise<{ images, modes }>, image() → Promise<ImageData> }>, close() }> */
  function open(bytes) {
    return load().then(function (pdfjs) {
      return pdfjs.getDocument({ data: bytes.slice(), worker: worker, wasmUrl: url('wasm/'), isEvalSupported: false, enableXfa: false }).promise
        .catch(function (e) {
          throw new Error('PDF не открылся: ' + (e && e.name === 'PasswordException' ? 'файл защищён паролем' : 'файл повреждён или это не PDF') +
            '. Откройте его, сделайте скриншот (Win+Shift+S) и вставьте в поле заявки (Ctrl+V).');
        });
    }).then(function (doc) {
      return {
        count: doc.numPages,
        page: function (i) { return doc.getPage(i + 1).then(pageApi); },
        close: function () { return doc.destroy(); },
      };
    });
  }

  root.PdfReader = { BASE: BASE, MAX_PIXELS: MAX_PIXELS, open: open };
})(this);
