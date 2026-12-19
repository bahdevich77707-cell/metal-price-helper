# Иностранные марки стали — план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** помощник узнаёт иностранную марку (Q355D, S355J2, 1.0577 …), не подменяет её и не считает Ст3, а показывает стандарт и аналоги со степенью; предложения по аналогам — только по выбору менеджера.

**Architecture:** справочник — новое ядро `grades-core.js` (марки и пары аналогов с причинами); разбор берёт из него марку, подбор (`match-core`) — степень аналога и новый тип варианта `analog`, который в расчёт сам не идёт; `variants-core` и `helper-core` показывают группу «Аналоги марки», подсказку и предупреждение выбора.

**Tech Stack:** чистый JS (UMD), `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-18-foreign-steel-grades-design.md`

## Global Constraints

- Исходная марка в строке — как в заявке; аналог её не подменяет.
- Иностранная марка никогда не получает рядовую Ст3; цена сама — только у позиции с тем же написанием марки.
- Пара аналогов есть в справочнике, только если у неё есть `degree` и `why`; пары симметричны.
- Таблица справочника — как в спеке (раздел «Справочник»), ничего сверх неё.
- `PARSER_VERSION` → 7; `grades-core.js` входит в хеш сторожа версии разбора и в номера версий файлов (`node tools/stamp-versions.mjs`).
- В `main` — только по слову Андрея.

## Review Focus

1. Марка в строке СП/прайса МС — те же правила: «Лист S355J2 …» в СП — марка S355J2, а не «лишние числа» (регресс 8 594 позиций — ключи не меняются, марки могут только появиться).
2. Латиница в русских марках («C245», «09G2S») не должна узнаваться как иностранная.
3. Слово «A36» внутри размеров или ГОСТов («ГОСТ 8732», «A3» класс арматуры) — не марка ASTM: только отдельным словом.
4. Выбранный аналог — предупреждение и в КП.
5. Неизвестная иностранная марка — пометка, без цены.

---

### Task 1: справочник `grades-core.js`
Files: `grades-core.js`, `tests/grades.test.mjs`.
Interfaces: `GradesCore.find(text) → { grade, standard, country, known } | null`; `GradesCore.analogs(grade) → [{ grade, standard, degree, why }]`; `GradesCore.isForeign(grade) → boolean`; `GradesCore.info(grade) → запись GRADES | null`.
- [ ] тесты: написания («Q355D», «q355d», «S355J2H», «1.0577», «A572 Gr.50», «A572 Gr 50», «St52-3», «SS400», «SM490B»); `find` в строке примера Андрея; неизвестные («Q345R», «S460M») → `known: false`; «C245», «09G2S», «А3», «ГОСТ 8732» → null; симметрия и причины пар; Q420 — аналогов нет; степени Q355D по таблице.
- [ ] реализация, тесты зелёные, commit.

### Task 2: разбор — марка из справочника, «pcs», бесшовная профильная
Files: `parse-core.js`, `match-core.js` (variant у pipe-prof), `sources-core.js`, `helper.html` (скрипт), тесты.
- [ ] тесты: пример Андрея → pipe-prof 90×90×10, grade «Q355D», length 6, qty 20 шт, без «лишних чисел»; «Лист 10 мм S355J2 - 3 т» → grade S355J2; «x 20 pcs», «20 pcs.»; вариант seamless у профильной трубы.
- [ ] реализация, `PARSER_VERSION` 7, сторож, номера версий; регресс ключей образцов; commit.

### Task 3: подбор — тип `analog`, без Ст3, подсказка, предупреждение выбора
Files: `match-core.js`, `helper-core.js`, `variants-core.js`, `helper.html` (если нужно), тесты.
- [ ] тесты: Q355D против МС 09Г2С → вариант `analog` (близкий) не в расчёте; против МС Ст3 → не `exact`; S355J2 ↔ S355J2 в СП → `exact`; неизвестная → пометка; выбор аналога → `pickNote` с «вместо Q355D»; группа «Аналоги марки» в `variants-core`.
- [ ] реализация, commit.

### Task 4: проверка в Chrome, CLAUDE.md, ревью
- [ ] стенд: пример Андрея и «Лист 10 мм S355J2 - 3 т» на образцах (serve-local --samples); регресс заявок; CLAUDE.md; финальное ревью свежим ревьюером.
