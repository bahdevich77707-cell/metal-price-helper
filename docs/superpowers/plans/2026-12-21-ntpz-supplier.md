# НТПЗ — альтернативный поставщик. План

**Goal:** цена НТПЗ у позиции заявки, в расчёт — только по кнопке.

**Architecture:** `ntpz-core.js` превращает куски текста PDF с координатами в позиции (ключ — `ParseCore.parseLine`); `sources-core` отдаёт
их списком `ntpz`; `match-core`/`helper-core`/`variants-core` показывают их вариантами. Файл приносит скрипт Google.

**Spec:** `docs/superpowers/specs/2026-12-21-ntpz-supplier-design.md`

## Global Constraints

- Без зависимостей; pdf.js — из `vendor/pdfjs/`. Перед коммитом страницы — `node tools/stamp-versions.mjs`.
- Правка разбора — `PARSER_VERSION` 15 и метка сторожа.

## Review Focus

- PDF с другой вёрсткой → «не разобран», а не часть цен (задача 1).
- Чужой PDF в папке → «не разобран, пришлите образец», как раньше (задача 2).
- Выбранный НТПЗ, а в папке новый прайс (другой файл) → «предложение не найдено», расчёт автоматический (задача 3).
- Заявка без цены МС и СП: цена НТПЗ видна, но расчёт пуст (задача 3).
- На сайте сменилось имя PDF или ссылки нет → ошибка скрипта и письмо Google (задача 4).

### Задача 1: разбор — `ntpz-core.js`, `tests/ntpz-core.test.mjs`, `tests/helpers/ntpz-items.mjs`
- [x] `isNtpz(items) → boolean`, `parseNtpz(items) → { supplier, date, items, skipped }`, бросает Error при чужой вёрстке.

### Задача 2: источники — `sources-core.js`, `helper-settings.js`, `tests/sources-ntpz.test.mjs`
- [x] `parseFile(name, u8, { readPdf })` → `kind: 'ntpz'`; `readPdf(u8) → Promise<items[]>`, по умолчанию через `PdfReader`.
- [x] `plan` — только новый «НТПЗ…»; `summary().ntpz` — только новый прайс; `ntpzStaleDays: 3`.

### Задача 3: подбор и показ — `match-core.js`, `helper-core.js`, `variants-core.js`, `helper.html`, `tests/ntpz-match.test.mjs`
- [x] `findFor(want, offers, mc, ntpz)` → варианты типа `ntpz` и `ntpz: [items]`; `row.ntpz = { id, price, text, pct, … }`.

### Задача 4: скрипт — `tools/ntpz-apps-script.gs`, `docs/ntpz-setup.md`, `tests/ntpz-script.test.mjs`
- [x] `fetchNtpz()`, `installTrigger()`.

### Задача 5: проверка на настоящем прайсе в браузере, `CLAUDE.md`, выкладка с меткой `site-before-ntpz`
