# Промстрой металл — ориентир рынка: план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** прайс Промстроя каждое утро сам попадает в общую папку, помощник показывает его цену как ориентир рынка в строке заявки и в КП на экране.

**Architecture:** новое ядро `market-core.js` разбирает прайс psmet.by и считает надбавку; `sources-core` отдаёт `summary().market`; `match-core.marketFor` находит точное совпадение по правилам прайса МС (позиции `source.type = 'market'` не СП, значит лист без раскроя — стандартный); `helper-core` кладёт `row.market`, `quote-core` — `market`/`marketDiffPct`; страница показывает. В расчёт ничего не идёт. Скачивание — Apps Script в аккаунте Андрея.

**Tech Stack:** ванильный JS (UMD-обёртка как у остальных ядер), `node:test`, Google Apps Script.

**Spec:** `docs/superpowers/specs/2026-12-20-psmet-market-benchmark-design.md`

## Global Constraints

- Цена Промстроя не влияет на `priceFrom`, `entryPerTon`, итоги, шаги, `copy`, память цен, печатное КП, «Выгодные СП», «Что есть в СП».
- Цены Промстроя — BYN/т **без НДС** (колонка J), формула ÷1,22 × курс к ним не применяется.
- Доставку не учитываем; подпись «самовывоз».
- Только точное совпадение (`compare(...).level === 'match'`), несколько — самая дешёвая, вилка «от – до».
- Надбавки (BYN/т, «до X т» включительно): арматура ≤0,1 +200, ≤0,5 +80, ≤1 +50; сортовой (кроме балки/швеллера/уголка) и лист кроме г/к: ≤0,1 +200, ≤0,5 +30; балка, швеллер, уголок, лист г/к: ≤0,1 +200; трубы круглые и профильные: ≤0,1 +200.
- Прайс старше `marketStaleDays` = 3 дня — «устарел — проверьте скрипт Google».
- Новые цвета — переменными CSS в обеих темах (`tests/theme.test.mjs`).
- Меняем разбор — `PARSER_VERSION` 12 и новый хеш сторожа, `market-core.js` в список файлов сторожа. Перед коммитом с изменением скриптов/`helper.html` — `node tools/stamp-versions.mjs`.
- Образец прайса psmet в репозиторий не кладём; тестовая книга собирается `tests/helpers/make-xlsx.mjs`.

## Review Focus

1. Позиция «Лист оц.» / «Труба эл/св оц.» Промстроя не совпадает с запросом чёрного листа/трубы (категория металла) — тест в задаче 3.
2. Марка «А1; А240; А240С; S240» совпадает с заявкой «Арматура А240 12» и не совпадает с «А500» — тест в задаче 1/3.
3. Строка без тонн (количество в штуках без веса) — цена без надбавки и подпись «надбавка зависит от объёма» — тест в задаче 3.
4. Файл Промстроя в папке не становится СП и не попадает в `offers`/`mc` даже при старом кеше — тест в задаче 2.
5. Два файла «Промстрой …» в папке — помощник качает только новый — тест в задаче 2.

---

### Task 1: ядро разбора `market-core.js`

**Files:**
- Create: `market-core.js`, `tests/market-core.test.mjs`
- Modify: `sources-core.js` (PARSER_VERSION 12), `tests/sources-parser-version.test.mjs` (список файлов + метка), `helper-settings.js` (`psmetSurcharges`, `marketStaleDays: 3`)

**Interfaces:**
- Produces: `MarketCore.isPsmet(book) → boolean`; `MarketCore.parsePsmet(book) → { supplier: 'Промстрой', date: 'ГГГГ-ММ-ДД'|null, items, skipped, surchargeNote: string|null }`;
  item = `{ supplier, section, group, text, key, kind, name, grade, variant, metal, special, cut: null, price, currency: 'BYN/т' }`,
  `group` ∈ `'rebar' | 'long' | 'heavy' | 'pipe'` (группа надбавки);
  `MarketCore.surcharge(group, tons, table) → { add: number, text: string|null }` (tons null → `{ add: 0, text: 'надбавка зависит от объёма' }`).
- Браузер: `window.MarketCore`; Node: `module.exports`. Зависит от `ParseCore` (как mc-price-core).

- [ ] **Step 1: тесты** — книга из `makeXlsx` с листами «Оглавление» (строка «Указанные цены актуальны на» | «19.12.2026», строка «E-mail: info@psmet.by»), «Арматура Круг Проволока», «Сортовой металлопрокат», «Стальная труба», «Краны», «Надбавки к прайсу» (строки как в настоящем файле, колонки B/G/L/N). Раскладка строк: `[null, B, null, null, E, null, null, null, null, J, null, null, M]`.
  - `isPsmet` true; книга без «Надбавки к прайсу» — false.
  - `date === '2026-12-19'`.
  - «Лист г/к» / подзаголовок «ст3» / `['10','Ст3сп5',1874.68,2249.61]` → item `kind` лист, `price 1874.68`, `group 'heavy'`, `metal 'steel'`, без `variant`.
  - «Арматура А240» / `['12','А1; А240; А240С; S240',1756.44,…]` → `grade` содержит «А240», `group 'rebar'`.
  - «Арматура А500 (бухты)» → `special` не null.
  - «Труба проф. эл/св» `80x80x4` → `variant 'profile'`, `group 'pipe'`; «Труба эл/св» → `'es'`; «Труба б/ш г/д» → `'seamless'`; «Труба ВГП оц.» → ключ/variant оцинкованной ВГП; «Лист оц.» → оцинкованный лист.
  - «Уголок» `50x5` → `group 'heavy'`; «Полоса» → `group 'long'`; «Лист х/к» → `group 'long'`.
  - цена «По запросу» → в `skipped`, не в items; лист «Краны» не даёт позиций.
  - Надбавки в книге как в настройках → `surchargeNote === null`; поменять 80 на 90 → `surchargeNote` про «изменил надбавки».
  - `surcharge('rebar', 0.05)` → 200; `(rebar, 0.5)` → 80; `(rebar, 0.7)` → 50; `(rebar, 1.2)` → 0; `(long, 0.3)` → 30; `(heavy, 0.3)` → 0; `(pipe, 0.1)` → 200; `(heavy, null)` → 0 и текст «надбавка зависит от объёма».
- [ ] **Step 2:** `node --test tests/market-core.test.mjs` — FAIL (нет модуля).
- [ ] **Step 3:** реализовать. Раздел — строка, где J === «Цена без НДС»; таблица `SECTIONS` (регэксп по названию раздела → слово для `ParseCore.parseLine`, `variant`, `group`), по образцу mc-price-core. Текст для разбора — `word + ' ' + размер + ' ' + марка`; марка — `E` с «;» → «, » (так `gradeDiffs` в match-core видит список). Позиция без ключа от `parseLine` — в `skipped`. Надбавки из листа: числа в колонке N строк 3–14 сравниваются с таблицей настроек по порядку.
- [ ] **Step 4:** тесты PASS; затем поднять `PARSER_VERSION` до 12, добавить `market-core.js` в список сторожа, вписать новый хеш; `node --test tests/` PASS.
- [ ] **Step 5:** коммит `✨ feat: разбор прайса Промстрой металл (market-core)`.

### Task 2: источники — `sources-core.js`

**Files:** Modify `sources-core.js`; Test `tests/sources-market.test.mjs`

**Interfaces:**
- Consumes: `MarketCore.isPsmet/parsePsmet`.
- Produces: `parseFile` → `{ kind: 'market', result, error }`; `plan(..., { mcLatestOnly: true })` берёт из `Excel`-файлов с именем `/промстрой|psmet/i` только самый новый по `modifiedTime`; `summary(cache, today, cfg)` → `out.market` (items с `source = { type: 'market', label: 'Промстрой', date, stale, fileId, fileName, fileUrl }`), строка списка `label 'Прайс Промстрой'`, `stale` при возрасте > `cfg.marketStaleDays` (по умолчанию 3) с `note 'устарел — проверьте скрипт Google'`, `surchargeNote` — в `note`. Из нескольких разобранных — только самый новый по дате прайса, остальные `note 'есть прайс новее — не используется'`.

- [ ] **Step 1: тесты** — `parseFile('Промстрой 2026-12-20.xlsx', байты тестовой книги)` → kind `market`; `parseFile('pricelist.xlsx', …)` тоже `market` (по содержимому); `summary` с кешем из СП, МС и рынка: `market` непустой, ни один элемент `market` не в `offers`/`mc`; дата 2026-12-16 при today 2026-12-20 → stale и note; `plan` с двумя файлами «Промстрой …» → в download только новый, старый из кеша — в drop.
- [ ] **Step 2:** FAIL. **Step 3:** реализовать (проверка `isPsmet` до `Offer.parseOffer`; в браузере `MarketCore` — глобал, в Node — `require`). **Step 4:** PASS, весь `node --test tests/` PASS.
- [ ] **Step 5:** коммит `✨ feat: источники — прайс Промстроя из общей папки`.

### Task 3: сопоставление и строка заявки — `match-core.js`, `helper-core.js`

**Files:** Modify `match-core.js`, `helper-core.js`; Test `tests/market-match.test.mjs`

**Interfaces:**
- Produces: `MatchCore.marketFor(want, market) → { item, from, to, count } | null` — только `compare(...).level === 'match'`, сортировка по цене, `item` — самая дешёвая.
- `row.market = { supplier, price, surcharge, surchargeText, total, from, to, count, date, stale, cutAssumed }` или `null`; `total = price + surcharge` (по `row.tons`); `cutAssumed` true для листа (`/^sheet/` в ключе), подпись «формат у Промстроя не указан — считаем стандартным». Таблица надбавок — `cfg.psmetSurcharges`.

- [ ] **Step 1: тесты** через `HelperCore.evaluate` с `state.sources = { offers: [], mc: [...], market: items из тестовой книги }`:
  - «Лист 10 Ст3 5 т» → `row.market.price 1874.68`, `surcharge 0`, `cutAssumed true`; `priceFrom`, `entryPerTon` и итог — те же, что без `market`.
  - «Лист 10х1250х2500 Ст3» → `market null` (нестандартный раскрой).
  - «Арматура А240 12 0,05 т» → `surcharge 200`, `total = price + 200`; «Арматура А500 12» не берёт строку А240.
  - «Лист оцинкованный 1 мм» не берёт «Лист г/к»; «Лист 1 Ст3» не берёт «Лист оц.».
  - «Труба профильная 80х80х4 Ст3» с двумя строками Промстроя (Ст3сп и Ст3сп5, разные цены) → самая дешёвая, `from`/`to`, `count 2`.
  - строка в штуках без веса → `surcharge 0`, `surchargeText 'надбавка зависит от объёма'`.
- [ ] **Step 2:** FAIL. **Step 3:** реализовать (`marketFor` по корзине `bucketOf`, как `mcFor`; в `pickPrice` после расчёта цены — `row.market`). **Step 4:** PASS, весь набор PASS.
- [ ] **Step 5:** коммит `✨ feat: подбор цены Промстроя к строке заявки`.

### Task 4: КП и страница — `quote-core.js`, `helper.html`

**Files:** Modify `quote-core.js`, `helper.html`; Test `tests/quote-market.test.mjs`, дополнить `tests/helper-page.test.mjs`

**Interfaces:**
- Consumes: `row.market`.
- Produces: у строки КП `market` (= `row.market.total` или null), `marketDiffPct` = round1((price − market) / market × 100) или null; `totals.marketAbove` (сколько включённых строк дороже), `totals.marketCount` (у скольких есть цена Промстроя), `marketNote` 'Цены Промстроя — самовывоз со склада в Минске, без доставки; от 0,8–1 т у Промстроя скидка (размер не указан)' (если есть хоть одна).

- [ ] **Step 1: тесты** — `marketDiffPct` для цены 1 860 и Промстроя 1 875 → −0,8; для 1 900 и 1 830 → 3,8; `marketAbove 1`; строка без `row.market` — null. Страница: в `helper.html` есть колонка «Промстрой, BYN/т (самовывоз)» в таблице КП, её нет внутри `#quote-sheet` (печать); в строке позиции — текст «ориентир рынка».
- [ ] **Step 2:** FAIL. **Step 3:** реализовать. В строке заявки — серая подпись под ценой: «Промстрой (ориентир рынка, самовывоз): 1 875 BYN/т без НДС» + `surchargeText`/«+200 за объём до 0,1 т» + «от … до …» при `count > 1` + дата, если `stale`; для листа — «формат не указан — считаем стандартным». В КП — колонка после «Прибыль»: число и «▼ на 0,8 % дешевле» / «▲ на 3,8 % дороже» (дороже — класс с цветом из переменной `--bad` или новой в обеих палитрах); под таблицей — «дороже Промстроя: N из M позиций» и `marketNote`. Подключить `<script src="market-core.js">` до `sources-core.js`; `node tools/stamp-versions.mjs`.
- [ ] **Step 4:** весь `node --test tests/` PASS.
- [ ] **Step 5:** коммит `✨ feat: Промстрой в строке заявки и в КП на экране`.

### Task 5: скрипт Google и документация

**Files:** Create `tools/psmet-apps-script.gs`, `docs/psmet-setup.md`; Modify `CLAUDE.md` (раздел «Что где лежит»: market-core, Промстрой).

- [ ] **Step 1:** `fetchPsmet()`: выходной (Сб/Вс по `Europe/Minsk`) — выход; `UrlFetchApp.fetch(URL, { muteHttpExceptions: true })`; код ≠ 200 или байты не начинаются с `PK` — `throw` (Google пришлёт письмо о сбое); MD5 (`Utilities.computeDigest`) сравнить с последним файлом `Промстрой *` в папке `FOLDER_ID` — совпал, выход; иначе `createFile(blob.setName('Промстрой ' + yyyy-MM-dd + '.xlsx'))`. `installTrigger()`: удалить свои триггеры `fetchPsmet`, создать `ScriptApp.newTrigger('fetchPsmet').timeBased().everyDays(1).atHour(7).inTimezone('Europe/Minsk')`.
- [ ] **Step 2:** проверить логику без Google: `node -e` с заглушками `UrlFetchApp/DriveApp/Utilities` — повторный запуск с тем же содержимым файл не создаёт, выходной — выход.
- [ ] **Step 3:** инструкция для Андрея по шагам (script.google.com → новый проект → вставить → «Выполнить» `installTrigger` → разрешения → «Выполнить» `fetchPsmet` → файл в папке → «Войти через Google и обновить» в помощнике).
- [ ] **Step 4:** коммит `📝 docs: скрипт Google для прайса Промстроя и инструкция`.

### Task 6: замер на настоящем файле и проверка в браузере

- [ ] **Step 1:** скрипт в scratchpad: настоящий `pricelist.xlsx` → `parsePsmet`: число позиций, `skipped` по причинам, по разделам; глазами — 10 случайных позиций (ключ, марка, цена).
- [ ] **Step 2:** строки `tests/letters/` через `evaluate` с рынком: сколько получили цену Промстроя; глазами все совпадения листа и труб.
- [ ] **Step 3:** `node tools/serve-local.mjs --samples <папка с образцами + pricelist.xlsx>` и headless Chrome: строка заявки с подписью, колонка в КП, печатное КП без колонки, ширина 360 px.
