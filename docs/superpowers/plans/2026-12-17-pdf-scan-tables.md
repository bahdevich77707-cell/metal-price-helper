# Заявка PDF и таблицы со сканов — план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** менеджер загружает PDF (текстовый или скан) или картинку с таблицей: текстовый PDF даёт текст как есть, таблица в рамке распознаётся по клеткам, а письмо без рамки распознаётся целиком, как сейчас.

**Architecture:** решения без сети и DOM вынесены в ядра UMD:
- `scan-table-core.js` — картинка RGBA → наклон, линии, клетки, шапка, строки;
- `pdf-core.js` — `textContent` → строки;
- `request-file-core.js` — вид файла, тексты.

Браузерная связка:
- `pdf-reader.js` — pdf.js: страница → текст или `ImageData`;
- `scan-reader.js` — картинка → таблица по клеткам или целиком через `Ocr`;
- `helper.html` только связывает.

pdf.js и Tesseract грузятся при первом PDF или картинке, всё со своего сайта.

**Tech Stack:** чистый JS (UMD), `node:test`, pdfjs-dist 5.7.284 (legacy build, Apache-2.0), Tesseract.js 5.1.1 (уже в `vendor/tesseract`).

**Spec:** `docs/superpowers/specs/2026-12-17-pdf-scan-tables-design.md`

## Global Constraints

- Ничего не уходит из браузера. Нет внешних URL в `helper.html`, `ocr.js`, `pdf-reader.js`, `scan-reader.js`.
- pdf.js грузится через `import()` только при первом PDF. В `helper.html` нет `<script src="vendor/…">`.
- `vendor/pdfjs/`: `pdf.min.mjs`, `pdf.worker.min.mjs` из `legacy/build`, `wasm/jbig2.wasm`, `wasm/openjpeg.wasm`, лицензии (`LICENSE`, `wasm/LICENSE_*`), `README.md` с версией 5.7.284. Карт исходников, `quickjs`, `sandbox` нет.
- Колонка количества: шапка содержит «Кол», «Всего» или «тн»; белый список `0123456789,.мтшкгп²`.
- Колонка единицы: шапка содержит «Ед» или «изм»; белый список `мтшкгпл.²`.
- Клетки: обрезка без рамки, увеличение ×2, белые поля 20 px, `tessedit_pageseg_mode` 6. Страница целиком — режим по умолчанию (3), без белого списка.
- Правило «Ø»/«$» — точные формулировки в задаче 1. Поднять `PARSER_VERSION` до 4 и метку сторожа.
- Сообщение «проверьте количества и размеры» — всегда, когда текст получен распознаванием. Текстовый PDF его не получает.
- Нет `import()` / pdf.js не открылся: «PDF не открылся в этом браузере — обновите браузер или сделайте скриншот (Win+Shift+S)».
- В `main` не сливать без слова Андрея.

## Review Focus

1. **Многостраничный PDF, где таблица продолжается на второй странице без шапки.** Колонки и белые списки берутся из шапки первой страницы. Тест: `ScanTable.rowText` с шапкой, переданной от прошлой страницы (задача 2).
2. **Строка-заголовок раздела внутри таблицы (одна клетка на всю ширину).** Выходит отдельной строкой текста, без табуляций, и номер колонки тонн у соседних строк не сдвигается. Тест в задаче 2.
3. **Очень большая страница PDF (A3, 600 dpi).** Рисуется с ограничением по пикселям, вкладка не падает. Предел — константа `MAX_PIXELS` в `pdf-reader.js`. Проверяется в Chrome на «Коровнике» (2480×3507).
4. **PDF с паролем или битый PDF.** Понятный отказ, `busy` сброшен. Проверяется в Chrome подложенным обрезанным PDF.
5. **Текстовый PDF с почти пустой страницей (одна подпись).** Не уходит в распознавание как скан, если на ней есть свой текст. Тест `PdfCore.hasText` (задача 3).

---

### Task 1: правило «Ø» и «$» в разборе строки

**Files:**
- Modify: `parse-core.js` (`scanNoise`, около строки 104), `sources-core.js:23` (`PARSER_VERSION` = 4), метка в `tests/sources-parser-version.test.mjs`
- Test: `tests/scan-noise.test.mjs`

- [ ] **Step 1: тест `знак Ø со скана у арматуры и круга`.** Через `HelperCore.evaluate` или `ParseCore.parseLine` проверить, что размер (диаметр) у строк такой:
  - `Арматура @О8 S500\t11340м` → 8;
  - `Арматура O16 S240\t62м` → 16;
  - `Арматура 024 $240\t48м` → 24, и класс прочитан так же, как у `S240`;
  - `Арматура 910 S500\t1589м` → 10;
  - `Арматура 920 $500` → 20;
  - `Круг О12` → 12;
  - `Круг 024` → 24;
  - `Арматура Ø12 S500` → 12.

  Не трогаются:
  - `Круг 96` → 96;
  - `Круг 910` → 910;
  - `Арматура 12 S500` → 12;
  - `Арматура 90` — как сейчас (сравнить с результатом до правки);
  - `Лист 024` — не меняется;
  - `$500` вне арматуры — не меняется.
- [ ] **Step 2:** `node --test tests/scan-noise.test.mjs` → FAIL.
- [ ] **Step 3:** в `scanNoise` после слова `Арматура|Круг` (и формы с заглавной):
  - убрать знаки `[@OОØø]+` перед цифрами;
  - убрать ведущий `0` у числа из 2–3 цифр;
  - только после `Арматура` — число `9\d{1,2}` из трёх цифр, где остаток 6–40, заменить остатком;
  - `\$(?=(240|400|500)\b)` → `S`.

  Поднять `PARSER_VERSION` до 4 с комментарием и обновить метку сторожа по его подсказке.
- [ ] **Step 4:** `node --test tests/` → всё зелёное.
- [ ] **Step 5:** commit `✨ feat: разбор — «Ø» со скана (@О8, 024, 910) и «$500» у арматуры; версия разбора 4`.

### Task 2: `scan-table-core.js` — таблица в рамке по клеткам

**Files:**
- Create: `scan-table-core.js`, `tests/helpers/draw-image.mjs` (рисует RGBA: белый лист, линии, прямоугольники «чернил», поворот)
- Test: `tests/scan-table.test.mjs`

**Interfaces** (`window.ScanTable` / `module.exports`). Картинка `Img = { width, height, data: Uint8ClampedArray RGBA }`:
- `skew(img) → number` — градусы, в пределах ±2, шаг 0,05.
- `rotate(img, deg) → Img` — белая заливка углов.
- `findTable(img) → Band[] | null`, где `Band = { y, h, cells: Cell[] }` и `Cell = { x, y, w, h, ink }`. Клетки — внутренняя часть без рамки (отступ 4 px). Пустая клетка имеет `ink < 30`. Полосы ниже 12 px и выше 250 px пропускаются. `null` — меньше двух полос с хотя бы двумя разделителями.
- `header(bands, texts) → Header | null`, где `texts[i][j]` — текст клетки `j` полосы `i` для полос сверху до первой строки данных. Строка данных: первая клетка — `^\d{1,3}$` или полоса не первая и в ней есть число в колонке количества. `Header = { cols: [{ x1, x2, title, kind: 'text'|'qty'|'unit' }], rows: number }`. Колонки берутся из полосы шапки с наибольшим числом клеток; тексты двухэтажной шапки одной колонки склеены через пробел.
- `kindAt(header, cell) → 'text'|'qty'|'unit'` — по наибольшему перекрытию по x.
- `rowText(header, band, cellTexts) → string`:
  - есть шапка — ячейки по колонкам шапки через `\t`, пустой хвост срезан;
  - полоса из одной клетки на всю ширину — просто текст;
  - без шапки — клетки по порядку через `\t`.
- `headerText(header) → string` — строка шапки через `\t`.

- [ ] **Step 1: тесты** (картинки 1200×800 рисует `draw-image.mjs`):
  - `сетка 4×3 → 3 полосы по 4 клетки; координаты клеток внутри рамки` (±3 px);
  - `объединённая клетка (полоса без внутренних линий) → одна клетка на всю ширину`;
  - `пустая клетка — ink < 30, клетка с «чернилами» — больше`;
  - `наклон 1° находится (skew ≈ 1 ± 0,1), после rotate — сетка снова 3×4`;
  - `страница без рамки (только прямоугольники текста) → null`;
  - `полоса выше 250 px (текст между таблицами) не считается строкой таблицы`;
  - `header: «№ п/п | Наименование | Кол-во | Ед. изм.» → kinds [text, text, qty, unit]; двухэтажная («Количество» сверху, «Всего, тн» снизу) → qty`;
  - `rowText`: строка с клетками по шапке → `'1\tПолоса 40х4\t0,559\tт'`; строка-заголовок раздела → без табуляций; шапка с прошлой страницы применяется к полосам новой страницы.
- [ ] **Step 2:** `node --test tests/scan-table.test.mjs` → FAIL.
- [ ] **Step 3:** реализация по пробе:
  - тёмная точка: яркость < 160;
  - горизонтальная линия: длиннейший тёмный отрезок строки (разрыв ≤ 4) > 20 % ширины;
  - разделитель в полосе: столбец тёмный больше чем на 90 % высоты полосы (с соседним столбцом);
  - наклон: максимум суммы квадратов горизонтальной проекции.
- [ ] **Step 4:** `node --test tests/` → зелёное.
- [ ] **Step 5:** commit `✨ feat: scan-table-core — таблица в рамке со скана по клеткам`.

### Task 3: `pdf-core.js` — строки текстового PDF

**Files:**
- Create: `pdf-core.js`
- Test: `tests/pdf-core.test.mjs`

**Interfaces** (`window.PdfCore`):
- `lines(items) → string[]`, где `items` — `textContent.items` pdf.js `{ str, transform: [a, b, c, d, x, y], width, height }`:
  - строки группируются по `y` с допуском в половину высоты, сверху вниз; внутри строки — по `x`;
  - разрыв больше двух средних ширин символа — `\t`, иначе пробел;
  - пустые строки убраны.
- `hasText(items) → boolean` — не меньше 20 непробельных символов.

- [ ] **Step 1: тесты:**
  - `две строки в обратном порядке items → сверху вниз`;
  - `таблица: «Полоса 40х4» x=50, «т» x=400, «0,559» x=480 → 'Полоса 40х4\tт\t0,559'`;
  - `слова через обычный пробел склеиваются пробелом`;
  - `y отличается на 1 — та же строка`;
  - `hasText: 'Директор' → false; 30 символов → true; [] → false`.
- [ ] **Step 2:** FAIL. **Step 3:** реализация. **Step 4:** `node --test tests/` зелёное.
- [ ] **Step 5:** commit `✨ feat: pdf-core — строки текстового PDF, колонки через табуляцию`.

### Task 4: pdf.js в репозитории, `pdf-reader.js`, локальный запуск

**Files:**
- Create: `vendor/pdfjs/{pdf.min.mjs, pdf.worker.min.mjs, LICENSE, README.md, wasm/jbig2.wasm, wasm/openjpeg.wasm, wasm/LICENSE_JBIG2, wasm/LICENSE_PDFJS_JBIG2, wasm/LICENSE_OPENJPEG, wasm/LICENSE_PDFJS_OPENJPEG}`, `pdf-reader.js`
- Modify: `tools/serve-local.mjs` (`SAFE_PATH`: `vendor/pdfjs/` и `vendor/pdfjs/wasm/`; `TYPES`: `.mjs` → `text/javascript`, `.wasm` → `application/wasm`)
- Test: `tests/pdf-vendor.test.mjs`, `tests/serve-local.test.mjs`

**Interfaces:**
- `window.PdfReader.open(bytes: Uint8Array) → Promise<{ count, page(i) → Promise<{ items, image() → Promise<ImageData> }> }>`.
- Рисование: масштаб 200/72, но не больше `MAX_PIXELS` = 9 000 000 точек. `PdfReader.BASE = 'vendor/pdfjs/'`.
- `getDocument` с `wasmUrl` от `BASE + 'wasm/'`, `isEvalSupported: false`, `enableXfa: false`.
- Отказ `import()` → `Error('PDF не открылся в этом браузере…')`. Пароль или битый файл → `Error('PDF не открылся: …')`.

- [ ] **Step 1: тесты:**
  - `pdf-vendor`: файлы на месте; README называет `5.7.284` и `legacy`; `LICENSE` — Apache; суммарно меньше 3 МБ; в `pdf-reader.js` нет `https?://`; есть `import(`, `MAX_PIXELS`, `wasmUrl`, `isEvalSupported: false`.
  - `serve-local`: `/vendor/pdfjs/pdf.min.mjs` → 200 javascript; `/vendor/pdfjs/wasm/jbig2.wasm` → 200 `application/wasm`; `/vendor/pdfjs/../CLAUDE.md`, `/vendor/pdfjs/x/y.mjs`, `/vendor/pdfjs/README.md` → 404.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** скопировать файлы из `scratchpad/pdfjs/node_modules/pdfjs-dist` (`legacy/build/*.min.mjs`, `wasm/…`, `LICENSE`). Написать `pdf-reader.js` и README. Обновить serve-local.
- [ ] **Step 4:** `node --test tests/` зелёное.
- [ ] **Step 5:** commit `📦 chore: pdf.js 5.7.284 в vendor и pdf-reader.js — PDF открывается по требованию`.

### Task 5: распознавание картинки — таблица по клеткам или целиком

**Files:**
- Modify: `ocr.js` (параметры на вызов), `request-file-core.js` (PDF — `kind: 'pdf'`, тексты хода)
- Create: `scan-reader.js`
- Test: `tests/ocr-vendor.test.mjs`, `tests/request-file.test.mjs`, `tests/scan-reader.test.mjs` (строковые проверки браузерного файла)

**Interfaces:**
- `Ocr.recognize(images, onProgress)` — у картинки можно задать `params` (`{ tessedit_pageseg_mode, tessedit_char_whitelist }`), они ставятся перед её распознаванием. Без `params` — режим 3 и пустой белый список (сброс). Картинка — `{ bytes }` или `{ blob }`.
- `ScanReader.read(img: ImageData, state: { header }, onProgress(done, total)) → Promise<{ table: boolean, text: string, failed: number }>`:
  - `skew` → `rotate` → `findTable`;
  - таблица есть: OCR полос шапки (если в `state.header` пусто), `ScanTable.header`, затем остальные клетки с `params` по `kindAt`; строки `rowText`;
  - шапка таблицы идёт первой строкой (`headerText`) только у той страницы, где найдена;
  - `state.header` обновляется для следующих страниц;
  - таблицы нет: весь лист одной картинкой, как сейчас.

  Обрезка клетки — canvas ×2 с полями 20 px → PNG `Blob`.
- `RequestFile.read`:
  - PDF → `{ kind: 'pdf', bytes }`, без отказа; прежнее сообщение про PDF убрано;
  - `RequestFile.pageProgress(page, pages, done, total) → 'Страница 1 из 2: распознаём таблицу, клетка 40 из 74…'` (одна страница → без «Страница…»);
  - `doneText` для PDF: текстовый PDF — без «проверьте…», распознанный — с ним.

- [ ] **Step 1: тесты:**
  - `request-file`: `%PDF` → `kind 'pdf'`, `bytes` те же; `pageProgress(0, 2, 40, 74)` — точная строка; `pageProgress(0, 1, 5, 10)` без «Страница»; `doneText('a.pdf', 'x', 0, { recognized: false })` без «проверьте»; с `recognized: true` — с «проверьте».
  - `ocr-vendor`: `params` ставятся через `setParameters` перед каждой картинкой; сброс `tessedit_char_whitelist: ''`.
  - `scan-reader`: нет внешних URL; использует `ScanTable.findTable`, `ScanTable.header`, `ScanTable.kindAt`, белые списки из Global Constraints, `tessedit_pageseg_mode: '6'`, `scale` ×2 и поля 20.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** реализация. Прежний тест «PDF — отказ» в `request-file.test.mjs` заменить на `kind 'pdf'`: решение Андрея снимает отказ.
- [ ] **Step 4:** `node --test tests/` зелёное.
- [ ] **Step 5:** commit `✨ feat: картинка с таблицей в рамке распознаётся по клеткам, колонки количества — цифрами`.

### Task 6: страница — PDF и картинки через новое распознавание

**Files:**
- Modify: `helper.html` (подсказка у поля, `accept` + `.pdf`, скрипты, `loadRequestFile`, вставка Ctrl+V)
- Test: `tests/helper-page.test.mjs`

- [ ] **Step 1: тесты:**
  - `accept` включает `.pdf`;
  - подсказка больше не говорит «PDF пока не читаем»;
  - список скриптов: `scan-table-core.js` после `docx-core.js`; `pdf-core.js`, `pdf-reader.js`, `scan-reader.js` после `ocr.js`;
  - в коде страницы есть `PdfReader.open`, `ScanReader.read`, `PdfCore.hasText`, `RF.pageProgress(`;
  - вставка Ctrl+V идёт через `ScanReader.read`.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** реализация:
  - PDF: по страницам; `hasText` → строки `PdfCore.lines`, иначе `image()` → `ScanReader.read` с общим `state` файла;
  - картинки Word и файл-картинка — тоже через `ScanReader.read` (картинка → `ImageData` через `createImageBitmap` и canvas);
  - итог `doneText` с `recognized`, `failed`, `skipped`; `busy` сбрасывается на всех путях.
- [ ] **Step 4:** `node --test tests/` зелёное.
- [ ] **Step 5:** commit `✨ feat: заявка PDF — текст как есть, скан по клеткам; картинки с таблицей тоже`.

### Task 7: проверка на PDF Андрея, CLAUDE.md

- [ ] **Step 1:** стенд `scratchpad/bench.mjs` (есть) дополнить пятью PDF. Headless Chrome через serve-local. Ориентиры пробы:
  - 06-3341: 0,559 т;
  - «Коровник»: тонны 13 из 13;
  - ВЕДАСТРОЙ: количества 21 из 22, тонн больше 13;
  - «Заявка 03.11»: строки и единицы `м` и `шт`;
  - «Заявка (4)» (JBIG2): открывается и распознаётся.
- [ ] **Step 2:** регресс:
  - скриншоты писем: первый — 29 позиций / 18 с тоннами;
  - Word со скриншотами — 35/21;
  - ТРУБА docx; Excel;
  - Ctrl+V;
  - битый PDF → отказ;
  - 360 px без прокрутки;
  - каждый файл `vendor` отдаётся сервером по разу.
- [ ] **Step 3:** CLAUDE.md:
  - описать `scan-table-core.js`, `pdf-core.js`, `pdf-reader.js`, `scan-reader.js`, `vendor/pdfjs/`;
  - правило «Ø» — в абзаце `parse-core`;
  - serve-local.
- [ ] **Step 4:** `node --test tests/` зелёное; commit `📝 docs: заявка PDF и таблицы со сканов — описание в CLAUDE.md`.
- [ ] **Step 5:** финальное ревью ветки свежим ревьюером. Итог Андрею с цифрами. В `main` — только по его слову.
