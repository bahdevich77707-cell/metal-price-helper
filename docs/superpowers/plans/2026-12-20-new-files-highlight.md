# Подсветка новых файлов — план

Спека: `docs/superpowers/specs/2026-12-20-new-files-highlight-design.md`.

1. `drive.js` — `createdTime` в полях и в файле списка; тест `tests/drive.test.mjs`.
2. `sources-core.js` — `summary(..., now)`: `isNew`, порядок, `newLabels`; `helper-settings.js` — `newFileHours: 24`; тест `tests/sources-new.test.mjs`
   (СП 3 ч назад — новое и первое; СП 30 ч — нет; старый `modifiedTime`, свежий `createdTime` — новое; ПСМ свежий — нет; без now — нет; несобранный файл свежий — новое).
3. `helper.html` — кеш хранит `createdTime` (и обновляет у оставленных), `applySources` передаёт now, метка и заголовок; CSS на переменных.
4. stamp-versions, тесты, проверка в браузере, выкладка.
