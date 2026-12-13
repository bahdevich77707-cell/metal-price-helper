# Шаг 2: СП и прайс МС в заявке менеджера — план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
> В этом репо: **одна задача плана = один GitHub Issue = одна сессия** (см. CLAUDE.md). Номер issue — в заголовке задачи.

**Goal:** менеджер вставляет заявку — у каждой строки сначала спецпредложение (СП) поставщика, иначе цена из прайса Металл Сервиса (МС), сразу вход в РБ; файлы СП и прайса снабжение кладёт в общую папку Google Диска.

**Architecture:** новые ядра без DOM (UMD как `xls-core.js`: `window.X` в браузере, `module.exports` в Node): чтение .xlsx/.zip, разбор прайса МС, разбор СП, сопоставление, выбор файлов из папки. Позиции из прайса и СП получаются тем же `ParseCore.parseLine`, что и строки заявки, — поэтому ключи сравнимы. Страница `helper.html` только ходит в Google Drive API и показывает результат `HelperCore.evaluate`.

**Tech Stack:** чистый JS (ES5-стиль, как существующие ядра), `DecompressionStream('deflate-raw')` (есть и в браузере, и в Node 18+), Google Identity Services (token client) + Drive API v3 REST, тесты `node --test tests/`.

**Spec:** `docs/superpowers/specs/2026-12-13-special-offers-matching-design.md`

## Global Constraints

- Без своего сервера, без npm-зависимостей; всё своим кодом в браузере.
- **В репозиторий не попадают файлы и цены поставщиков.** Тестовые данные — перепечатанные строки/синтетические таблицы без реквизитов; настоящие образцы лежат в `C:\Users\boss\WORK\samples\` и читаются только локальным скриптом замера.
- Логика — в ядрах `*-core.js` с тестами; страница только показывает. Числа, которые может поменять Андрей, — в `helper-settings.js`.
- Ложное совпадение хуже «не найдено»: при сомнении — «похожее» без цены.
- Цена СП и МС — ₽/т с НДС; вход в РБ — существующий расчёт помощника (/1,22 → курс → доставка по тоннажу). Формулу «× 1,05» в помощник не переносим.
- Из прайса МС для заявок: `sortovojprokat`, `listovojprokat`, `truby`, `nerzhaveika`, `cvetmet`; остальные файлы архива игнорируются.
- Раскрой чёрного листа: 0,45–3 мм → 1250×2500, 4–120 мм → 1500×6000; к оцинковке и нержавейке не применяется.
- Равенство марок: группа Ст3 = {Ст3, Ст3сп, Ст3пс, Ст3кп, с цифрой категории, С245, С255}; С345 = 09Г2С; арматура S500 = А500С = А400 = «кл А3 А400;500»; S240 = А240 = А1 = «кл А1 А240». Остальные — только одинаковое написание после нормализации.
- Марка в заявке не указана → рядовая (Ст3; для арматуры А500) с подсказкой «Марка в заявке не указана — уточните у клиента; взята Ст3».
- Порядок цен в строке: СП → прайс МС → цена, вписанная вручную.
- Тексты для менеджера — по-русски, как в существующих `STATUS_TEXT`.
- Коммиты — в стиле репо: «эмодзи тип: описание по-русски» (скилл commit-message-writer).

## Review Focus

1. **Бесшовная труба в заявке ↔ электросварная в прайсе.** `parseLine` даёт `pipe:57×3` и для «бесшовной», и для «э/с»; самая дешёвая из МС — э/с. Ожидание: бесшовная (г/д, х/д, «бесшовн») совпадает только с бесшовной; вид трубы не указан → э/с с подсказкой. Тест — в Задаче 4.
2. **«Неконд», «уценка», «2 сорт», «обр», «н/обр» в марке МС.** Неконд по 9000 ₽/т — самый дешёвый «Ст3» листа 2,5. Ожидание: в совпадение не идёт, только «похожее». Тест — в Задаче 2 (флаг) и Задаче 4 (выбор цены).
3. **Оцинковка/х/к той же толщины, что г/к.** Ожидание: `sheet-zinc:` и `sheet-cold:` не совпадают с `sheet:`. Тест — в Задаче 4.
4. **Строки групп и складов между позициями СП** (ММК: «ТД ММК_Москва | 562,988 | …», «Итого»). Ожидание: не становятся позициями. Тест — в Задаче 3.
5. **Файл в папке, который не удалось разобрать** (битый, чужой формат, .pdf). Ожидание: виден в списке источников с пометкой «не разобран, пришлите образец», остальные файлы работают. Тест — в Задаче 5.

---

### Задача 1 (issue «Шаг 2.1»): чтение .xlsx и .zip

**Files:**
- Create: `zip-core.js` (UMD `window.ZipCore`)
- Test: `tests/zip.test.mjs`, `tests/helpers/make-zip.mjs` (собирает zip из `{имя: текст|байты}` через `node:zlib.deflateRawSync`, для тестов)

**Interfaces:**
- Consumes: `XlsCore.readXls(u8) → { sheets: [{ name, rows: (string|number|null)[][] }] }`
- Produces:
  - `ZipCore.readZip(u8: Uint8Array) → Promise<{ [path: string]: Uint8Array }>` — методы 0 (store) и 8 (deflate), имена в UTF-8 и CP866 (флаг бита 11).
  - `ZipCore.readXlsx(u8) → Promise<{ sheets: [{ name, rows }] }>` — та же форма, что `readXls`: плотные строки, пропуски `null`, числа числами; sharedStrings, inlineStr, `t="str"` (формулы со строкой), `t="b"`; ячейки по адресу (`r="D7"`), а не по порядку.
  - `ZipCore.readWorkbook(u8, fileName) → Promise<{ sheets }>` — по сигнатуре: `D0 CF 11 E0` → `readXls`, `PK` → `readXlsx`; иначе ошибка `'Не Excel: <имя>'`.

- [ ] Тесты (сначала красные): `readZip` распаковывает store и deflate; кириллическое имя; `readXlsx` — shared/inline строки, число `562.98800000000006` остаётся числом, пропуск колонки даёт `null` (ячейки A и D → `[a, null, null, d]`), лист с именем «Акция»; `readWorkbook` на .xls (байты из существующего теста `xls.test.mjs`) и на мусор → отказ с текстом.
- [ ] `node --test tests/` — зелёные, коммит.

### Задача 2 (issue «Шаг 2.2»): разбор прайса Металл Сервиса

**Files:**
- Create: `mc-price-core.js` (UMD `window.McPriceCore`)
- Test: `tests/mc-price.test.mjs` (синтетические `{ sheets }`, перепечатанные строки из образца 10.12.2026)

**Interfaces:**
- Consumes: `ParseCore.parseLine(text) → позиция { kind, key, name, grade, … } | null | { nonMetal }`
- Produces:
  - `McPriceCore.FILES = ['sortovojprokat','listovojprokat','truby','nerzhaveika','cvetmet']`
  - `McPriceCore.parseMcPrice(book: { sheets }, fileName: string) → { date: 'ГГГГ-ММ-ДД'|null, items: McItem[], skipped: number }`
  - `McItem = { key, kind, name, grade: string|null, variant: string|null, price: number /*₽/т с НДС*/, unit: 'т'|'теор.т', special: string|null, section: string, text: string }` — `special` — «неконд», «уценка», «2 сорт» и т. п. из марки; `variant` у труб: `'es'|'seamless'|'vgp'|'zinc'|'profile'|null`.

Устройство файла (образец): на листе две половины рядом — колонки 0–3 и 5–8, каждую читать отдельно; строка-раздел — одна непустая ячейка капсом («СТАЛЬ ЛИСТОВАЯ Г/К ОБЫЧ КАЧЕСТВА»); шапка раздела — `Марка|толщина|Ед.изм|Цена` или `Диаметр|стенка|…`, `Размер, марка|стенка|…`; дата — «Прайс-лист от 10.12.2026». Позиция = текст «<сортамент раздела> <первая колонка> <вторая колонка>» → `parseLine`. Таблица «раздел → слово сортамента + variant» — в ядре, по разделам из трёх образцов; раздел не из таблицы → его строки в `skipped`.

- [ ] Тесты: дата из шапки; «Ст3 н/обр | 2 | т | 55990» в разделе г/к листа → `key 'sheet:2 мм'`, grade группы Ст3, price 55990; правая половина строки читается тоже; «Ст3 неконд | 2.5 | т | 9000» → `special: 'неконд'`; «ДУ 15 черн | 2,8 | теор.т | 53590» → `vgp:15×2,8`, unit `'теор.т'`; арматура «кл А3 А400;500 | 16» → `rebar:16`; раздел ЭС-труб → `variant:'es'`, бесшовных → `'seamless'`; неизвестный раздел → `skipped > 0`, без исключения.
- [ ] Зелёные, коммит.

### Задача 3 (issue «Шаг 2.3»): разбор спецпредложения

**Files:**
- Create: `offer-core.js` (UMD `window.OfferCore`)
- Test: `tests/offer.test.mjs`

**Interfaces:**
- Consumes: `ParseCore.parseLine`
- Produces:
  - `OfferCore.parseOffer(book: { sheets }, fileName: string) → { supplier: string, period: { from, to }|null /*ISO*/, date: string|null, items: OfferItem[], parsed: boolean, reason: string|null }`
  - `OfferItem = { key, kind, name, grade, variant, price: number|null, priceNote: string|null, tons: number|null, row: number, text: string, cut: string|null }`
  - `OfferCore.SUPPLIER_RULES` — массив `{ id, test(fileName, firstRows) → bool, kindText: 'Лист г/к', columns: {...} }`; первое правило — ОВЧМ (нет названия: «Марка стали», «Толщина/Ширина/Длина», «Цена», «Остаток тн»).

Колонки по заголовкам (первые 15 строк, шапка может быть в 2 этажа): название — «Номенклатура», «Наименование»; доп. название — «Характеристика»; цена — «Цена», «Прайс» (не «МРЦ», если есть «Цена со скидкой»); тонны — «Остаток…тн», «Количество, тн». Позиция = название + доп. название (+ марка + размеры для правил) → `parseLine`. Строка без цены или без распознанного сортамента — не позиция. Цена < 1000 или единица не ₽/т → `price: null, priceNote`. Период «22.09.26 - 27.09.26» в шапке → `period`. Ничего не нашлось → `parsed:false, reason:'не разобран, пришлите образец'`.

- [ ] Тесты (перепечатанные строки трёх образцов, без вагонов/сертификатов): «Действующие скидки» — `*Лист г/к 3,00х1500х 6000 09Г2С …` → `sheet:3 мм 1,5×6`, 66330, 3,22 т, period 2026-09-22…27; ММК — название в двух колонках, строки «ТД ММК_Москва»/«Щелково»/«Лист г/к тонкий (до 12 мм вкл.)» не позиции, цена — «Цена со скидкой», а не МРЦ; ОВЧМ — правило поставщика, `СТ3СП | 60 | 1500 | 6000 | … | 60500 | 4,23` → `sheet:60 мм 1,5×6`, 60500, 4,23 т; строка «Итого» — не позиция; чужая таблица → `parsed:false`.
- [ ] Зелёные, коммит.

### Задача 4 (issue «Шаг 2.4»): правило совпадения

**Files:**
- Create: `match-core.js` (UMD `window.MatchCore`)
- Test: `tests/match.test.mjs`

**Interfaces:**
- Consumes: позиция строки заявки (`parseLine`), `McItem[]`, `OfferItem[]` (с полями `source: { type:'offer'|'mc', label, date, stale }`, добавляет вызывающий)
- Produces:
  - `MatchCore.gradeGroup(grade: string|null) → string|null` — нормализованная группа ('st3', '09g2s', 'a500', 'a240', иначе нормализованное написание).
  - `MatchCore.standardCut(thicknessMm) → '1,25×2,5'|'1,5×6'|null`.
  - `MatchCore.compare(want: позиция, item) → { level: 'match'|'similar'|null, diffs: string[], assumedGrade: string|null }`
  - `MatchCore.findFor(want, offers: OfferItem[], mc: McItem[]) → { offer: Item|null, offerOthers: Item[], mc: Item|null, similar: [{ item, diffs }], hint: string|null }` — `offer` — самое дешёвое совпадение среди не просроченных СП; `mc` — самое дешёвое совпадение без `special`.

Совпадение: тот же базовый ключ (вид+оцинк/х/к+размер; для листа — без раскроя), раскрой листа равен или оба стандартные для толщины (раскроя нет в заявке → стандарт), группа марки равна (марки нет → рядовая, `assumedGrade`), у трубы `variant` равен (в заявке «бесшовн», «г/д», «х/д» → seamless; иначе es). Иначе при том же базовом ключе — `similar` с `diffs` («марка 09Г2С вместо Ст3», «лист 1,5×3 — нестандарт», «неконд»).

**Дополнено после Задачи 2 (ревью 364bf00).** У `McItem` есть поля сверх плана: `metal` ('steel'|'stainless'|'aluminium'|'duralumin'|'brass'|'copper'|'bronze'), `cut` ('1,5×6'|null — раскрой из марки, в том же виде, что у СП), `variant` также 'rifled' и 'zinc' (оцинк. уголок, круг, э/с и профильная труба — ключ это не различает). Поэтому:
- `metal` и `variant` сравниваются для всех видов проката, не только у труб; в строке заявки их надо распознать («нерж», «AISI», «алюм», «рифл», «оцинк», «бесшовн»…). Не распознано → сталь, обычный вид; у позиции другой `metal`/`variant` → только `similar`.
- `grade: null` у позиции прайса — «марка не указана в прайсе»: для э/с труб, балок, уголков МС это норма (рядовая), для нержавейки и цветмета — только `similar`.
- Марку не сравнивать по префиксу: «Ст3сп5 полимер», «Ст3 ГОСТ 14637» — не рядовая Ст3 без явного правила.
- У швеллера в прайсе серия обычно не указана (`channel:10`), в заявке «10П» → `channel:10П`: сейчас «не найдено»; решить, давать ли `similar`.
- `special` теперь только качество (неконд, уценка, 2 сорт, б/у, немерная длина, резаная, след от строп, без сертификата, в изоляции); формат листа — в `cut`.

**Дополнено после Задачи 3.** `OfferItem` устроен как `McItem`: `key` листа без раскроя (`sheet:3 мм`), раскрой в `cut`; есть `variant`, `metal`, `special` (у СП: брак, неконд, 2 сорт, б/у, гнутый — «уценка» не special, СП ММК целиком называется уценкой). Поэтому:
- У строки заявки `parseLine` кладёт раскрой в ключ (`sheet:3 мм 1,5×6`) — перед сравнением отделить так же, как `offer-core.js` (`/^(\S+:\S+ мм)(?: (.+))?$/`).
- `cut: null` у СП — раскрой не указан или не разобран (ММК «01, Гл, 2 500, 1 400»): не считать стандартным молча — только `similar`.
- Профильная труба: `parseLine` не упорядочивает стороны — «40×60×2» и «60×40×2» дают разные ключи (в ММК встречается «40*60*2»). Нужна нормализация (большая сторона первой) на обеих сторонах сравнения.
- Цена СП бывает `null` с `priceNote` (цена не за тонну): такая позиция — не `offer`, а `similar` с пометкой.

- [ ] Тесты: Ст3 ↔ Ст3сп5 и С255 → match; Ст3 ↔ 09Г2С → similar «марка 09Г2С вместо Ст3»; С345 ↔ 09Г2С → match; S500 ↔ «кл А3 А400;500» → match; лист 4 мм без раскроя ↔ 4 мм 1,5×6 → match, ↔ 4 мм 1,5×3 → similar «нестандарт»; оцинк 0,7 ↔ г/к 0,7 → null; марка не указана ↔ Ст3 → match с `assumedGrade:'Ст3'` и подсказкой из Global Constraints; бесшовная 57×3 ↔ es 57×3 → similar; «Труба 57×3» ↔ es → match; неконд дешевле → `mc` — не он, он в `similar`; два СП → `offer` дешевле, второй в `offerOthers`; просроченное СП в `offer` не попадает.
- [ ] Зелёные, коммит.

### Задача 5 (issue «Шаг 2.5»): Google Диск — источники

**Files:**
- Create: `sources-core.js` (UMD `window.SourcesCore`) — решения без сети; `drive.js` — вход GIS + Drive REST (только браузер); `docs/google-drive-setup.md` — пошагово для Андрея
- Modify: `helper-settings.js` — `driveFolderId: ''`, `googleClientId: ''`, `offerStaleDays: 7`
- Test: `tests/sources.test.mjs`

**Interfaces:**
- Consumes: `ZipCore.readWorkbook`, `ZipCore.readZip`, `McPriceCore.parseMcPrice`, `McPriceCore.FILES`, `OfferCore.parseOffer`
- Produces:
  - `SourcesCore.plan(driveFiles: [{ id, name, modifiedTime }], cache: { [id]: { modifiedTime, result } }) → { download: id[], keep: id[], drop: id[] }`
  - `SourcesCore.parseFile(name, u8) → Promise<{ kind: 'mc'|'offer'|'skip', result, error: string|null }>` — `metserv.zip` или `<FILES>.xls` → прайс МС; прочие .xls/.xlsx → СП; иначе `skip` с пометкой.
  - `SourcesCore.summary(cache, today, cfg) → { offers: OfferItem[], mc: McItem[], list: [{ name, label, date, stale, error }] }` — дата СП: период/шапка, иначе `modifiedTime`; конец периода < сегодня → СП не в `offers`, но в `list` с «срок закончился»; старше `offerStaleDays` → `stale`.
  - `drive.js`: `Drive.signIn(clientId) → Promise<token>`, `Drive.list(folderId, token) → files`, `Drive.download(id, token) → Uint8Array`. Scope `https://www.googleapis.com/auth/drive.readonly`.

- [ ] Тесты: `plan` — новый/изменённый файл скачивается, неизменный из кеша, исчезнувший удаляется; `parseFile` — .pdf → skip с текстом «не разобран, пришлите образец», битый .xlsx → error, остальные файлы не страдают; `summary` — просроченное и старое СП, дата из `modifiedTime`, если в файле нет.
- [ ] `docs/google-drive-setup.md`: проект в Google Cloud на личном gmail Андрея → включить Drive API → экран согласия «External», режим Testing, внести 10–15 адресов в Test users → OAuth Client «Web», Authorized JavaScript origin `https://bahdevich77707-cell.github.io` → Client ID и ID папки в `helper-settings.js` → папку расшарить этим же адресам на чтение (не «всем по ссылке»); что увидит сотрудник при первом входе («приложение не проверено» → «Продолжить»).
- [ ] Зелёные, коммит.

### Задача 6 (issue «Шаг 2.6»): всё вместе в помощнике, заявка файлом Excel, замер

**Files:**
- Modify: `helper-core.js` (`SOURCES`, `evaluate`), `helper.html` (блок «Источники», кнопка входа, строка СП/МС/подсказки у позиции), `CLAUDE.md` (карта проекта: новые файлы)
- Create: `tools/measure-step2.mjs` (читает `C:\Users\boss\WORK\samples\…`, в репо — только код, путь — аргументом)
- Test: `tests/helper.test.mjs`, `tests/helper-page.test.mjs`

**Interfaces:**
- Consumes: `SourcesCore.summary(...)` → `state.sources = { offers, mc, list }`; `MatchCore.findFor`; `ZipCore.readWorkbook` (Задача 1)
- Produces: в `SOURCES` — `'offer': { label: 'спецпредложение', vat: true }`, `'mc-price': { label: 'прайс МС', vat: true }`; у строки результата `row.offer`, `row.offerOthers`, `row.mcPrice`, `row.similar`, `row.matchHint`, `row.priceFrom: 'offer'|'mc-price'|'mc-manual'|null`; в `edits[id].priceFrom` — выбор менеджера «взять цену МС вместо СП».

Цена в расчёт: вписанная сейчас вручную → она; иначе СП; иначе прайс МС; иначе память (как сейчас). Остаток СП меньше тонн строки → подсказка «в СП только N т». Дата цены — дата файла, `stale` по `priceStaleDays`. Расчёт по шагам и «Скопировать» показывают источник цены.

- [ ] Тесты через `evaluate`: строка с совпадением в СП и в МС → цена СП, `priceFrom:'offer'`; `edits.priceFrom='mc-price'` → цена МС; только МС → автоцена; только похожее → без цены, `similar` с diffs; ручная цена побеждает; «Лист 4 мм» без марки → подсказка про марку; остаток СП 1 т при заявке 5 т → «в СП только 1 т»; шаги называют источник.
- [ ] **Заявка файлом Excel** (добавлено Андреем 2026-12-13). `HelperCore.bookToText(book: { sheets }) → string`: все непустые строки всех листов, ячейки через табуляцию, пустые ячейки — пустые поля (колонки не съезжают), числа — с запятой без разрядов (как в `copy`). Шапка таблицы остаётся в тексте — её читает `Parse.tableHint`. Страница: перетащить .xlsx/.xls на поле заявки (и кнопка «Загрузить Excel») → `ZipCore.readWorkbook` → `bookToText` → в поле заявки, дальше как вставленный текст; не Excel (PDF, картинка) → сообщение «Пока читаем только Excel и текст; PDF и сканы — скопируйте текст». Тест: таблица как в образце «Заявка … арматура» (шапка «№ п/п | Наименование продукции | … | Ед. изм. | Кол-во», строка «1 | Арматура ф10 s500 | | кг | 13000») → `evaluate({ text: bookToText(book) })` даёт «Арматура 10», S500, 13 т; строки подписи («Мат.отв.лицо», телефоны) не становятся металлом.
- [ ] Страница: блок «Источники» (вход, список файлов с датами и пометками), подсказки у строк; проверка в браузере (Playwright) на синтетических данных, без входа в Google.
- [ ] `node tools/measure-step2.mjs C:\Users\boss\WORK\samples` — по каждому СП: позиций разобрано / пропущено; по строкам `tests/letters/`: с ценой СП / МС / похожее / ничего; список всех совпадений для ручной сверки — **ни одного ложного**. Итог — комментарием в issue.
- [ ] Зелёные, CLAUDE.md обновлён, коммит, push.
