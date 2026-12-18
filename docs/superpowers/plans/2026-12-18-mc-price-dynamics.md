# Динамика цен МС — план работ

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** отдельная страница `dynamics.html`: сравнение прайсов МС из общей папки — индекс по группам (разделам прайса), по клику — позиции, тренд общего индекса по датам.

**Architecture:** ядро `dynamics-core.js` (без сети и DOM) сравнивает прайсы; архив прайсов МС страница динамики держит в IndexedDB под своим ключом, помощник его не читает и сам качает только самый новый прайс МС. Общий код IndexedDB выносится из `helper.html` в `sources-store.js`.

**Tech Stack:** ванильный JS (ES5-стиль, IIFE `(function (root) {…})(this)`, Node + браузер), `node:test`, GitHub Pages, Drive API через `drive.js`.

**Spec:** `docs/superpowers/specs/2026-12-18-mc-price-dynamics-design.md`

## Global Constraints

- Без сервера; доступ к Диску — `drive.readonly` (`drive.js` как есть).
- Цены — российские рубли за тонну, ничего не конвертировать.
- Общий индекс = среднее индексов групп (каждая группа поровну); группа без общих позиций в среднее не входит.
- Индекс группы = среднее изменение в % по позициям, которые есть в обоих прайсах, без `special` (уценка, неконд, 2 сорт…).
- Архив качает только страница динамики, за последние `dynamicsDays` = **90** дней (`helper-settings.js`).
- Помощник считает цены по самому новому прайсу — его подбор и расчёт не меняются.
- Разбор (`parse-core`, `mc-price-core`, `xls-core`, `zip-core`, `offer-core`) не трогаем → `PARSER_VERSION` не поднимаем.
- Тексты страницы — по-русски, стиль — `DESIGN.md`, шапка/подвал как у `helper.html`.
- Работа в ветке `mc-price-dynamics`; в `main` — только по слову Андрея, с меткой отката `site-before-dynamics`.
- Тесты: `node --test tests/` — все зелёные перед каждым коммитом.

## Review Focus

1. Помощник открыт весь день и сохраняет свой кеш — не должен стереть архив динамики (раньше `cacheSave` делал `st.clear()`). Тест — задача 3.
2. Одинаковые строки с разными ценами (швеллер — две строки на номер без серии, неподписанный блок профтрубы): сопоставлять по порядку; разное число одинаковых строк → «не сопоставлено», не в индекс. Тест — задача 1.
3. После подъёма `PARSER_VERSION` в будущем помощник не должен перекачивать архив и не должен ругаться «разобраны прежней версией» на архивные прайсы, которых у него больше нет. Тест — задача 2.
4. Два файла МС с одной датой прайса (перезалили в тот же день) — берётся новее по `modifiedTime`, не двоится в тренде. Тест — задача 1.
5. В папке один прайс МС / ни одного / прайс без даты в шапке — понятные пустые состояния, без исключений. Тест — задачи 1 и 4.

---

### Задача 1: ядро сравнения `dynamics-core.js`

**Files:**
- Create: `dynamics-core.js`
- Test: `tests/dynamics.test.mjs`

**Interfaces:**
- Consumes: позиции прайса МС из `McPriceCore.parseMcPrice` — поля `section`, `text`, `grade`, `cut`, `special`, `metal`, `variant`, `price`.
- Produces (`window.DynamicsCore` / `module.exports`):
  - `compact(items) → items` — копии только с полями `section, text, grade, cut, special, metal, variant, price` (для хранения архива).
  - `prices(archive) → [{ date: 'ГГГГ-ММ-ДД', fileId, fileName, modifiedTime, items }]` — по дате по возрастанию. `archive` — `{ id: { name, modifiedTime, parser, date, items, error } }`. Без даты или с `error` — не входят; одна дата у двух файлов — остаётся новее по `modifiedTime`.
  - `compare(oldItems, newItems) → { groups, total, appeared, gone }`:
    - `groups: [{ section, label, index: number|null, count, up, down, same, items: [{ text, grade, special, old, new, diff, pct }], unmatched: number }]`, сортировка по `|index|` убыв. (null — в конец); `items` — по `|pct|` убыв.
    - `total: number|null` — среднее `index` групп, где `index !== null`.
    - `appeared`, `gone: [{ section, text, grade, price }]`.
  - `trend(list) → [{ date, total }]` — для каждого прайса из `prices()` кроме первого: `total` из `compare(предыдущий, этот)`.
  - `label(section) → string` — подпись группы: первая буква заглавная, остальное строчными.

- [ ] **Шаг 1: падающие тесты** (`tests/dynamics.test.mjs`, данные — маленькие массивы позиций):
  - `compare`: позиция 50000→51000 → `pct === 2`, `diff === 1000`; в группе с позициями +2 % и −1 % `index === 0.5`, `up === 1`, `down === 1`.
  - `total` — среднее групп: группа А из одной позиции +4 %, группа Б из трёх позиций по 0 % → `total === 2` (не 1).
  - позиция со `special: 'уценка'` есть в `items` группы, но в `index`/`count` не входит.
  - тождество = `section+text+grade+cut+special+metal+variant`; две строки с одинаковым тождеством в обоих прайсах (цены 60000, 62000 → 61000, 63000) сопоставляются по порядку; если в новом таких строк три — все они `unmatched` (счётчик в группе = 3), в индекс не идут.
  - позиция только в новом → `appeared`, только в старом → `gone`; группа, где общих позиций нет → `index === null`, в `total` не входит.
  - `prices`: два файла с `date: '2026-12-17'` (`modifiedTime` 10:00 и 12:00) → остаётся 12:00; файл с `date: null` и файл с `error` пропущены; порядок по дате.
  - `trend` на трёх прайсах → две точки с датами второго и третьего.
  - `prices({})` → `[]`; `compare([], [])` → `{ groups: [], total: null, appeared: [], gone: [] }`.
- [ ] **Шаг 2:** `node --test tests/dynamics.test.mjs` — FAIL (`Cannot find module '../dynamics-core.js'`).
- [ ] **Шаг 3:** реализовать `dynamics-core.js` по интерфейсу выше, оформление — как `deals-core.js`. `pct` — `(new−old)/old×100`, без округления (округляет страница).
- [ ] **Шаг 4:** `node --test tests/` — PASS.
- [ ] **Шаг 5:** коммит `✨ feat: ядро динамики цен МС — индекс групп, позиции, тренд`.

### Задача 2: помощник качает только свежий прайс МС, план архива

**Files:**
- Modify: `sources-core.js` (`plan`, `outdated`, новый `planArchive`)
- Modify: `helper-settings.js` (добавить `dynamicsDays: 90` с комментарием)
- Test: `tests/sources.test.mjs`

**Interfaces:**
- Produces:
  - `SourcesCore.plan(driveFiles, cache, opts)` — при `opts.mcLatestOnly === true`: среди файлов `*.zip` текущий — с самым новым `modifiedTime`; остальные `.zip` — **не качаются**, а если лежат в `cache` — попадают в `drop`. Без `opts` поведение прежнее (тесты старые зелёные).
  - `SourcesCore.planArchive(driveFiles, archive, sinceIso) → { download: [id], keep: [id], drop: [id] }` — только `.zip` с `modifiedTime >= sinceIso`; в архиве есть с тем же `modifiedTime` и `parser === PARSER_VERSION` → `keep`, иначе `download`; id из архива, которых нет среди подходящих файлов папки → `drop`.
  - `SourcesCore.outdated(cache)` — не меняется по смыслу: после `mcLatestOnly` архивных записей в кеше помощника нет.

- [ ] **Шаг 1: падающие тесты** в `tests/sources.test.mjs`, `describe('plan: только свежий прайс МС')`:
  - папка: `metserv (2).zip` (15.12), `metserv 17.12.zip` (17.12), `СП.xlsx`; пустой кеш; `plan(files, {}, { mcLatestOnly: true }).download` = id `metserv 17.12.zip` и `СП.xlsx`.
  - то же, кеш содержит старый zip → он в `drop`.
  - кеш со старым `parser` у свежего zip → он в `download`, старый zip не качается (Review Focus 3).
  - `planArchive`: файлы с `modifiedTime` 2026-08-01 и 2026-12-15, `since = '2026-09-19'` → качается только второй; запись архива с прежним `parser` → `download`; запись архива для файла, которого нет в папке → `drop`.
- [ ] **Шаг 2:** `node --test tests/sources.test.mjs` — FAIL.
- [ ] **Шаг 3:** реализовать; `dynamicsDays: 90` в `helper-settings.js`.
- [ ] **Шаг 4:** `node --test tests/` — PASS.
- [ ] **Шаг 5:** коммит `✨ feat: помощник качает только свежий прайс МС; план архива для динамики`.

### Задача 3: общее хранилище `sources-store.js`, помощник на нём

**Files:**
- Create: `sources-store.js`
- Modify: `helper.html` (код `withDb`/`cacheLoad`/`cacheSave` ~строки 1246–1272 заменить вызовами хранилища; `refreshSources` — `SC.plan(files, sourceCache, { mcLatestOnly: true })`; подключить `<script src="sources-store.js"></script>` после `sources-core.js`)
- Test: `tests/sources-store.test.mjs`, `tests/helper-page.test.mjs`

**Interfaces:**
- Produces (`window.SourcesStore` / `module.exports`):
  - `cacheKey(folderId) → 'cache.v2.' + folderId`, `archiveKey(folderId) → 'archive.v1.' + folderId`.
  - `staleKeys(allKeys, folderId) → [key]` — ключи, которые надо удалить при записи: всё, кроме `cacheKey(folderId)` и `archiveKey(folderId)` (замена прежнего `st.clear()`).
  - `load(key) → Promise<{ files, syncedAt }>` (пусто при ошибке/отсутствии — как прежний `cacheLoad`).
  - `save(folderId, key, record) → Promise` — в одной транзакции удаляет `staleKeys`, пишет `record` под `key`; ошибки глотает (как прежний `cacheSave`).
  - База и хранилище — прежние: `DB_NAME = 'metal-price-helper'`, `DB_STORE = 'sources'` (кеш у менеджеров не теряется).

- [ ] **Шаг 1: падающие тесты:**
  - `tests/sources-store.test.mjs`: `staleKeys(['cache.v1', 'cache.v2.A', 'archive.v1.A', 'cache.v2.B', 'archive.v1.B'], 'A')` → `['cache.v1', 'cache.v2.B', 'archive.v1.B']` (Review Focus 1: архив своей папки не стирается).
  - `tests/helper-page.test.mjs`: в `helper.html` нет `st.clear()`, есть `<script src="sources-store.js">`, `refreshSources` вызывает `SC.plan(` с `mcLatestOnly: true`.
- [ ] **Шаг 2:** `node --test tests/` — новые FAIL.
- [ ] **Шаг 3:** реализовать `sources-store.js`, перевести `helper.html`; поведение помощника кроме `mcLatestOnly` не меняется.
- [ ] **Шаг 4:** `node --test tests/` — PASS.
- [ ] **Шаг 5:** коммит `♻️ refactor: хранилище источников в sources-store.js, архив динамики не стирается`.

### Задача 4: страница `dynamics.html` и ссылка из помощника

**Files:**
- Create: `dynamics.html`
- Modify: `helper.html` (в `#sources-card` — ссылка `<a href="dynamics.html" target="_blank" rel="noopener">Динамика цен МС</a>`)
- Modify: `tools/serve-local.mjs` (режим `--samples`: для `/dynamics.html` подставить архив из образцов)
- Test: `tests/dynamics-page.test.mjs`, `tests/serve-local.test.mjs`

**Interfaces:**
- Consumes: `DynamicsCore` (задача 1), `SourcesCore.planArchive`/`parseFile` и `HelperSettings.dynamicsDays` (задача 2), `SourcesStore` (задача 3), `Drive.signIn/list/download` (`drive.js`).
- Produces: страница. Архив: `SourcesStore.load(archiveKey)`; запись архива — `{ name, modifiedTime, parser, date, items: DynamicsCore.compact(...), error }`. Перед скачиванием файл ищется в кеше помощника (`cacheKey`) с тем же `modifiedTime` и `parser` — тогда берётся оттуда без скачивания. В режиме `--samples` сервер отдаёт `/__dynamics.js` = `window.__ARCHIVE = {…}` (все zip из папки образцов, разобранные `SourcesCore.parseFile`), страница при наличии `window.__ARCHIVE` берёт его вместо IndexedDB и показывает плашку «ЛОКАЛЬНЫЙ ЗАПУСК».

Состав страницы (тексты — точные):
- Заголовок «Динамика цен Металл Сервиса»; строка свежести как в помощнике; кнопка «Войти через Google и обновить»; статус загрузки «Загружаем N из M: имя…».
- «Сравнить: [select#dyn-new] с [select#dyn-old]» — даты прайсов `ДД.ММ.ГГГГ`; по умолчанию последний и предпоследний.
- Строка «Рынок в целом: +1,2 % ▲» (`total`, 1 знак, рост — класс `up`, падение — `down`, 0 — без стрелки).
- Таблица групп: Группа · Позиций · Индекс · Выросло / упало. Строка — `<details>`: внутри таблица позиций Позиция · Марка · Было, ₽/т · Стало, ₽/т · Разница, ₽/т · %; чекбокс «только изменившиеся» (включён); уценка — пометка `special` серым; «Не сопоставлено: N» если `unmatched`; свёрнутые «Появились (N)» / «Пропали (N)».
- «Индекс по прайсам»: строка дат с `total` к предыдущему.
- Пустые состояния: нет прайсов — «Прайсов МС пока нет — нажмите «Войти через Google и обновить»»; один — «Для сравнения нужен второй прайс — он появится после следующей загрузки. Старые прайсы не удаляйте из папки.»

- [ ] **Шаг 1: падающие тесты** `tests/dynamics-page.test.mjs` (статические, как `helper-page.test.mjs`): doctype/lang/viewport/noindex; подключены `dynamics-core.js`, `sources-core.js`, `sources-store.js`, `drive.js`, `helper-settings.js`; есть `dyn-new`, `dyn-old`, оба текста пустых состояний; вызываются `SC.planArchive(` и `HelperSettings.dynamicsDays`. `tests/helper-page.test.mjs`: ссылка на `dynamics.html` с `target="_blank"`. `tests/serve-local.test.mjs`: в режиме `--samples` `/dynamics.html` содержит плашку и `/__dynamics.js` отдаёт `window.__ARCHIVE`.
- [ ] **Шаг 2:** `node --test tests/` — новые FAIL.
- [ ] **Шаг 3:** сверстать страницу и связку; обновление — по образцу `refreshSources` помощника, но через `planArchive` (`since` = сегодня − `dynamicsDays`) и запись `SourcesStore.save(folderId, archiveKey, …)`.
- [ ] **Шаг 4:** `node --test tests/` — PASS.
- [ ] **Шаг 5:** коммит `✨ feat: страница «Динамика цен МС»`.

### Задача 5: проверка в Chrome, описание, подготовка к выкладке

**Files:**
- Modify: `CLAUDE.md` (раздел о `dynamics-core.js`, `sources-store.js`, `dynamics.html`; правило «старые прайсы МС в папке — история динамики, их не удаляют»; `mcLatestOnly` у помощника)

- [ ] **Шаг 1:** нужны минимум два реальных прайса МС в образцах: `WORK\samples\2-прайс-mc\metserv.zip` (10.12) есть; попросить Андрея положить туда `metserv (2).zip` и `metserv 17.12.zip` из общей папки (или проверить на двух, что есть).
- [ ] **Шаг 2:** `node tools/serve-local.mjs --samples C:\Users\boss\WORK\samples`, headless Chrome на `/dynamics.html`: скриншот в scratchpad; записать сколько позиций сопоставлено / не сопоставлено на паре реальных прайсов. Цель — «не сопоставлено» < 2 % строк; если больше — разобрать причину и поправить тождество в задаче 1 (тест на реальный случай).
- [ ] **Шаг 3:** `/helper.html` в том же режиме — подбор и «Выгодные СП» как раньше, ссылка на динамику открывается.
- [ ] **Шаг 4:** обновить `CLAUDE.md`; `node --test tests/` — PASS; коммит `📝 docs: динамика цен МС в описании проекта`.
- [ ] **Шаг 5:** показать Андрею скриншот и цифры; выкладка — только по его слову: метка `site-before-dynamics` на `main`, слияние, push, ожидание сборки Pages и сверка файлов сайта.
