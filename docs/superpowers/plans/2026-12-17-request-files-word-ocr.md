# Заявка файлом: Word и скриншоты — план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** менеджер загружает (кнопкой, перетаскиванием или Ctrl+V) Word или скриншот заявки — позиции появляются в поле заявки и сразу разбираются, распознавание картинок идёт в браузере.

**Architecture:** решения без сети — в ядрах UMD, как у Excel: `docx-core.js` (Word → части: строки текста и картинки по порядку документа), `request-file-core.js` (что за файл по первым байтам, какие картинки распознавать, сборка текста, тексты сообщений). Сеть и Worker — только `ocr.js`: подгружает Tesseract.js из `vendor/tesseract/` при первой картинке. `helper.html` только связывает кнопку, перетаскивание, вставку и ход распознавания.

**Tech Stack:** чистый JS (UMD, без сборки), `node:test`, Tesseract.js 5.1.1 + tesseract.js-core 5.1.1 (Apache-2.0), данные `rus`/`eng` из `@tesseract.js-data` (LSTM). Источник файлов — проба `…\scratchpad\ocr-spike\node_modules` (961187761736).

**Spec:** `docs/superpowers/specs/2026-12-17-request-files-word-ocr-design.md`

## Global Constraints

- Ничего не уходит из браузера: нет внешних URL в `helper.html` и `ocr.js`; Tesseract, ядро и языки — только из `vendor/tesseract/` своего сайта.
- Tesseract грузится только при первой картинке: в `helper.html` нет `<script src="vendor/…">`.
- Языки распознавания — русский + английский (`rus+eng`), `preserve_interword_spaces: '1'`; отдельных правил «под Tesseract» в разборе нет, распознанный текст идёт в обычный разбор (`scanNoise` там уже есть).
- Word — своим кодом (zip через `ZipCore.readZip`), без библиотек; абзац — строка, строка таблицы — ячейки через табуляцию; картинки Word — по порядку в документе.
- Результат — в поле заявки; поле не пустое — вопрос «Заменить…?», как у Excel; затем сразу «Разобрать». После картинки — сообщение «распознано с картинки — проверьте количества и размеры».
- Подпись хода — «Распознаём картинку 1 из 6…».
- PDF и сканы-таблицы — не этот этап: PDF получает понятный отказ с подсказкой.
- Чужих файлов в `tests/` нет: docx собирается в тесте (`tests/helpers/make-zip.mjs`).
- `parse-core / offer-core / mc-price-core / xls-core / zip-core` не меняем (иначе поднимать `PARSER_VERSION`).
- В `main` не сливать без слова Андрея.

## Мои решения сверх спека

- **Картинки внутри Word распознаются, только если в тексте Word нет ни одной позиции металла** (`HelperCore.evaluate` → строки `metal`). Иначе логотип в шапке письма («ТРУБА ВГП 40х3.5.docx») давал бы мусор и лишние секунды. Скриншоты писем в Word (образец «Вот так заявки приходят в почту.docx») — текст без позиций, картинки распознаются.
- **Ctrl+V скриншота в поле заявки** вставляет распознанный текст в место курсора без вопроса «заменить?» (так ведёт себя вставка; несколько скриншотов подряд складываются) и сразу разбирает.
- Картинки: PNG, JPEG, BMP, GIF, WebP — по первым байтам; прочие картинки Word (EMF/WMF) пропускаются молча.
- Старый Word `.doc` (OLE, как `.xls`) — `XlsCore` его не прочтёт; сообщение «Старый формат Word (.doc) — сохраните как .docx».
- В `vendor/tesseract/` кладутся только LSTM-ядра (`tesseract-core-lstm.wasm.js`, `tesseract-core-simd-lstm.wasm.js`): с данными LSTM и `oem 1` Tesseract.js 5 берёт именно их. Проверяется в браузере по запросам.

## Review Focus

1. Повторная картинка в той же вкладке — Worker не создаётся второй раз и не грузит языки заново (иначе каждая картинка по 10+ секунд). Тест: `ocr.js` держит один промис воркера; проверка в Chrome — два файла подряд.
2. Файл Tesseract не загрузился (сайт открыт как file://, обрыв сети) — сообщение «Не удалось запустить распознавание…», кнопка снова работает, поле заявки не тронуто. Тест: `request-file-core` даёт текст ошибки; в Chrome — подмена пути.
3. Word без текста и без картинок / скриншот без текста — не пустое поле и «Разобрать», а сообщение «нет текста». Тест в задаче 2.
4. Пользователь бросил второй файл, пока первый распознаётся — второй не запускается параллельно: «Дождитесь, распознаём предыдущий файл». Тест строкой в `helper-page.test.mjs` (флаг `busy`).
5. Вставка из буфера обычного текста (не картинки) — работает как раньше, перехвата нет. Тест строкой: обработчик `paste` выходит, если в буфере нет файла-картинки.

---

### Task 1: `docx-core.js` — Word в части по порядку

**Files:**
- Create: `docx-core.js`
- Test: `tests/docx.test.mjs`

**Interfaces:**
- Consumes: `ZipCore.readZip(bytes) → Promise<{ путь: Uint8Array }>`.
- Produces: `DocxCore.readDocx(bytes: Uint8Array) → Promise<{ parts: Part[] }>`, `Part = { text: string } | { image: { name: string, bytes: Uint8Array } }`; `DocxCore.fromFiles(files) → { parts }` (sync, по уже распакованному zip); ошибка `'Не Word: нет word/document.xml'`, если в zip нет `word/document.xml`. `DocxCore.imageType(bytes) → 'png'|'jpeg'|'bmp'|'gif'|'webp'|null`.

- [ ] **Step 1: тесты** (docx собирается `makeZip({ 'word/document.xml', 'word/_rels/document.xml.rels', 'word/media/image1.png': PNG_BYTES, 'word/media/image2.emf': [1,2,3] })`):
  - `абзацы — строки; табуляция и перенос внутри абзаца`: `<w:p><w:r><w:t>Труба ВГП 40х3,5х12000</w:t></w:r><w:r><w:t xml:space="preserve">   - 5 тонн</w:t></w:r></w:p>` → `{ text: 'Труба ВГП 40х3,5х12000   - 5 тонн' }`; `<w:tab/>` → `\t`; `<w:br/>` → две части; пустой абзац не даёт части; `&amp;`/`&#1046;` раскрыты.
  - `таблица — строка с ячейками через табуляцию`: 2 строки × 3 ячейки → `'Лист 10\t3\tт'`; два абзаца в одной ячейке — через пробел; пустые хвостовые ячейки срезаны.
  - `картинки по порядку документа`: абзац, картинка `r:embed="rId5"`, абзац → `[text, image, text]`, `image.name === 'image1.png'`, байты равны; VML `<v:imagedata r:id="rId6"/>` тоже картинка; EMF (`imageType` → null) пропущена; ссылка на несуществующий rId пропущена.
  - `не Word`: zip без `word/document.xml` → reject `/Не Word/`.
  - `imageType`: PNG `89 50 4E 47`, JPEG `FF D8 FF`, BMP `42 4D`, GIF `47 49 46 38`, WebP `RIFF....WEBP` → тип; `[1,2,3]` → null.
- [ ] **Step 2:** `node --test tests/docx.test.mjs` → FAIL (нет модуля).
- [ ] **Step 3:** `docx-core.js`, UMD как `zip-core.js` (`window.DocxCore`, в Node `require('./zip-core.js')`). Обход `document.xml` одним регулярным проходом по токенам `<w:p …>…</w:p>`, `<w:tbl>`, `<w:tr>`, `<w:tc>`, `<w:t>`, `<w:tab/>`, `<w:br/>`, `<a:blip r:embed>`, `<v:imagedata r:id>`; вложенные таблицы — ячейки внутренней таблицы идут в ячейку внешней через пробел. Связи — из `word/_rels/document.xml.rels` (путь относительно `word/`).
- [ ] **Step 4:** `node --test tests/docx.test.mjs` → PASS; `node --test tests/` → всё зелёное.
- [ ] **Step 5:** commit `✨ feat: docx-core — Word в строки и картинки по порядку документа`.

### Task 2: `request-file-core.js` — что за файл и какой текст из него

**Files:**
- Create: `request-file-core.js`
- Test: `tests/request-file.test.mjs`

**Interfaces:**
- Consumes: `ZipCore.readZip`, `ZipCore.readWorkbook`, `DocxCore.fromFiles`, `DocxCore.imageType`, `HelperCore.bookToText`, `HelperCore.evaluate`.
- Produces (`window.RequestFile`):
  - `read(bytes, name) → Promise<{ kind: 'excel'|'word'|'image', parts: Part[] }>`; для Excel — части-строки из `bookToText`; для Word — части `DocxCore`, картинки убраны, если `hasPositions` текста Word; для картинки — `[{ image: { name, bytes } }]`. Отказ — `Error` с текстом для менеджера: PDF → «PDF пока не читаем — откройте его, сделайте скриншот (Win+Shift+S) и вставьте в поле заявки (Ctrl+V)»; `.doc` (OLE и не книга) → «Старый формат Word (.doc) — сохраните его как .docx»; прочее → «Читаем Excel, Word (.docx) и картинки (.png, .jpg)».
  - `hasPositions(lines: string[]) → boolean` — есть ли строка `metal` в `HelperCore.evaluate({ text })`.
  - `images(parts) → Part['image'][]`.
  - `assemble(parts, recognized: string[]) → string` — текст частей и распознанный текст картинок по порядку, пустые строки и пробелы по краям убраны.
  - `progressText(i, n) → 'Распознаём картинку 1 из 6…'` (n = 1 → 'Распознаём картинку…').
  - `doneText(name, text, imagesCount) → string`: без картинок — как сейчас у Excel; с картинками — «Распознано с картинки («name»): N строк — проверьте количества и размеры.» (картинок больше одной — «с картинок (6)»).

- [ ] **Step 1: тесты:**
  - `Excel по-прежнему`: `makeXlsx({ 'Лист1': [['Лист 6 мм', 1]] })` → `kind 'excel'`, `assemble(parts, [])` = `'Лист 6 мм\t1'`.
  - `Word с позициями — картинки не распознаются`: docx с абзацем `Труба ВГП 40х3,5х12000 - 5 тонн` и картинкой-логотипом → `kind 'word'`, `images(parts).length === 0`.
  - `Word без позиций — картинки идут на распознавание по порядку`: абзац «Вот так заявки приходят в почту», 2 картинки → 2 картинки; `assemble(parts, ['Лист 10 мм - 3 т', 'Уголок 50х5 - 1 т'])` → 3 строки по порядку.
  - `картинка по первым байтам, а не по имени`: PNG-байты с именем `скрин.txt` → `kind 'image'`.
  - `PDF, .doc и мусор — понятный отказ`: `%PDF-1.4` → reject `/PDF пока не читаем/`; OLE-заголовок без книги → reject `/\.doc/`; `[1,2,3]` → reject `/Читаем Excel, Word/`.
  - `пустой результат`: `assemble([{ text: '  ' }], [])` → `''`; картинка с распознанным `'\n \n'` → `''`.
  - `тексты хода и итога`: `progressText(0, 6)` = `'Распознаём картинку 1 из 6…'`; `doneText('a.png', 'x\ny', 1)` содержит `'проверьте количества и размеры'` и `'2 строк'`.
- [ ] **Step 2:** `node --test tests/request-file.test.mjs` → FAIL.
- [ ] **Step 3:** `request-file-core.js` (UMD; в Node — `require` ядер; порядок в странице: после `zip-core.js`, `docx-core.js`, `helper-core.js`). Excel внутри zip: есть `xl/workbook.xml` → `readWorkbook`; есть `word/document.xml` → Word.
- [ ] **Step 4:** тесты PASS, `node --test tests/` зелёные.
- [ ] **Step 5:** commit `✨ feat: request-file-core — заявка файлом: Excel, Word, картинка; отказ PDF с подсказкой`.

### Task 3: Tesseract в репозитории, `ocr.js`, локальный запуск

**Files:**
- Create: `vendor/tesseract/{tesseract.min.js, worker.min.js, tesseract-core-lstm.wasm.js, tesseract-core-simd-lstm.wasm.js, rus.traineddata.gz, eng.traineddata.gz, LICENSE, README.md}`, `ocr.js`
- Modify: `tools/serve-local.mjs` (`SAFE_PATH`, `TYPES`)
- Test: `tests/ocr-vendor.test.mjs`, `tests/serve-local.test.mjs`

**Interfaces:**
- Produces: `window.Ocr.recognize(images: { name, bytes }[], onProgress(i, n)) → Promise<string[]>` — один воркер на вкладку (промис `workerReady` кешируется; отказ загрузки сбрасывает его, чтобы можно было повторить); `Ocr.BASE = 'vendor/tesseract/'`.

- [ ] **Step 1: тесты:**
  - `ocr-vendor`: все 8 файлов есть; `LICENSE` содержит `Apache License`; `README.md` называет версию `5.1.1`; сумма размеров < 20 МБ; в `ocr.js` нет `http://`/`https://`/`//cdn`; `ocr.js` задаёт `workerPath`, `corePath`, `langPath` от `Ocr.BASE`, `'rus+eng'` и `preserve_interword_spaces`; `workerReady` создаётся один раз.
  - `serve-local`: `/vendor/tesseract/worker.min.js` → 200 JS; `/vendor/tesseract/rus.traineddata.gz` → 200; `/vendor/../CLAUDE.md`, `/vendor/x/y.js`, `/tests/helpers/make-xlsx.mjs` → 403/404 (прежний тест чужих путей остаётся).
- [ ] **Step 2:** тесты FAIL.
- [ ] **Step 3:** скопировать файлы из пробы (`tesseract.js/dist`, `tesseract.js-core`, `tessdata/*.gz`, LICENSE из `tesseract.js`); README — версия, откуда, зачем, как обновить. `ocr.js`: при первом вызове вставляет `<script src="vendor/tesseract/tesseract.min.js">`, затем `Tesseract.createWorker('rus+eng', 1, { workerPath, corePath, langPath, gzip: true })` с абсолютными URL от `location.href`, `setParameters({ preserve_interword_spaces: '1' })`; картинки — `new Blob([bytes])`. `serve-local`: путь `/vendor/tesseract/<простое имя>` и типы `.gz` → `application/octet-stream`.
- [ ] **Step 4:** тесты PASS, `node --test tests/` зелёные.
- [ ] **Step 5:** commit `📦 chore: Tesseract.js 5.1.1 в vendor и ocr.js — распознавание в браузере по требованию`.

### Task 4: страница — кнопка, перетаскивание, Ctrl+V, ход распознавания

**Files:**
- Modify: `helper.html` (карточка заявки ~строки 245–255, обработчики ~1098–1133, список скриптов ~384–399)
- Test: `tests/helper-page.test.mjs`

**Interfaces:**
- Consumes: `RequestFile.*` (задача 2), `Ocr.recognize` (задача 3).

- [ ] **Step 1: тесты** (заменяют тест «заявка файлом Excel»):
  - кнопка `id="load-file"` с текстом «Загрузить файл»; `<input type="file" id="request-file" accept=".xlsx,.xls,.docx,.png,.jpg,.jpeg,.bmp,.gif,.webp">`; подсказка упоминает Word, скриншот и «Ctrl+V»; `id="file-status"` с `role="status"`.
  - список скриптов: после `zip-core.js` — `docx-core.js`; после `helper-core.js` — `request-file-core.js`, `ocr.js`; `vendor/` в `src` нет.
  - обработчик `paste` на `#text` выходит, если в буфере нет картинки (в коде проверка `type.indexOf('image/') === 0` до `preventDefault`).
  - флаг занятости: второй файл во время распознавания — «Дождитесь».
- [ ] **Step 2:** тесты FAIL.
- [ ] **Step 3:** `loadRequestFile(file)` → `RequestFile.read` → картинок нет: как раньше; есть: `busy = true`, `fileStatus(progressText)` на каждую, `Ocr.recognize` → `assemble` → пусто: «На картинке не нашлось текста»; иначе вопрос «Заменить…?», вставка, `$('parse').click()`, `doneText`. Ошибка загрузки Tesseract — «Не удалось запустить распознавание картинок: …. Обновите страницу и попробуйте ещё раз». `paste` на `#text`: картинка из буфера → распознать и вставить в место курсора, без вопроса, затем «Разобрать».
- [ ] **Step 4:** `node --test tests/` зелёные.
- [ ] **Step 5:** commit `✨ feat: заявка файлом — Word и скриншоты, вставка скриншота Ctrl+V`.

### Task 5: проверка на скриншотах Андрея, CLAUDE.md

**Files:**
- Modify: `CLAUDE.md` (параграф «Что где лежит» — `docx-core.js`, `request-file-core.js`, `ocr.js`, `vendor/tesseract/`; `serve-local` — vendor)
- Стенд — в scratchpad, не в репо.

- [ ] **Step 1:** `node tools/serve-local.mjs` + headless Chrome (CDP-скрипт в scratchpad): загрузить «Вот так заявки приходят в почту.docx» → ход «Распознаём картинку i из 6…», позиций металла и с тоннами; ориентир пробы — первый скриншот 29/18. Каждый скриншот отдельно (`image1..6.png`, извлечены в scratchpad) — Ctrl+V-путь через `input` файла.
- [ ] **Step 2:** «ТРУБА ВГП 40х3.5.docx» → без распознавания, позиция «Труба ВГП 40х3,5» 5 т. Excel «Заявка 9,8 арматура…xlsx» — как раньше. PDF — подсказка.
- [ ] **Step 3:** второй файл в той же вкладке — языки не качаются второй раз (запросы `.traineddata.gz` — по разу); какие ядра загружены (`*-lstm.wasm.js`). Ширина 360 px — без горизонтальной прокрутки.
- [ ] **Step 4:** CLAUDE.md; `node --test tests/` зелёные; commit `📝 docs: заявка файлом Word и картинкой — описание в CLAUDE.md`.
- [ ] **Step 5:** итог Андрею с цифрами; в `main` — только по его слову (метка отката `site-before-…`).
