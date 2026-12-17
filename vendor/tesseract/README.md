# Tesseract.js — распознавание картинок заявки в браузере

Зачем: скриншот письма с заявкой распознаётся прямо в браузере менеджера — заявка никуда не уходит.
Файлы лежат на нашем сайте: CDN с рабочего компьютера недоступен (проба 2026-12-17).
Страница грузит их только при первой картинке (`ocr.js`), без картинок сайт не тяжелеет.

| Файл | Откуда | Лицензия |
|---|---|---|
| `tesseract.min.js`, `worker.min.js` | npm `tesseract.js` 5.1.1, `dist/` | Apache-2.0 (`LICENSE`) |
| `tesseract-core-lstm.wasm.js`, `tesseract-core-simd-lstm.wasm.js` | npm `tesseract.js-core` 5.1.1 | Apache-2.0 |
| `rus.traineddata.gz`, `eng.traineddata.gz` | npm `@tesseract.js-data/rus`, `/eng` 1.0.0, папка `4.0.0_best_int` (tessdata_best, LSTM) | Apache-2.0 |

Ядро без `-lstm` и `.wasm` отдельно не нужны: с данными LSTM и `oem 1` Tesseract.js берёт `*-lstm.wasm.js`
(SIMD — если браузер умеет). Карты исходников (`*.map`) не кладём.

Обновить: `npm i tesseract.js@<версия> @tesseract.js-data/rus @tesseract.js-data/eng` во временной папке,
скопировать те же файлы, поправить версию здесь и в `tests/ocr-vendor.test.mjs`, проверить на скриншотах в Chrome.
