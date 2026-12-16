import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
const html = readFileSync(new URL('../helper.html', import.meta.url), 'utf8');

describe('страница помощника', () => {
  test('doctype, lang, viewport, noindex', () => {
    assert.ok(html.startsWith('<!DOCTYPE html>'));
    assert.ok(html.includes('<html lang="ru">'));
    assert.ok(html.includes('<meta name="viewport" content="width=device-width, initial-scale=1">'));
    assert.ok(html.includes('<meta name="robots" content="noindex, nofollow">'));
  });

  // Этап 5 (решения Андрея 2026-12-16): все найденные предложения — под позицией, на всю ширину, без лимита в три
  test('блок подбора — отдельная строка под позицией на всю ширину, а не в узкой ячейке цены', () => {
    assert.match(html, /<tr class="match-row"><td colspan="7"><div class="match" id="match-'/);
    assert.ok(!/<span class="match" id="match-/.test(html), 'в ячейке цены блока подбора больше нет');
  });

  test('предложений показывается сколько найдено: лимита «три» и свёрнутых групп нет', () => {
    assert.ok(!/similar\.slice\(0, 3\)/.test(html), 'срез до трёх убран');
    assert.ok(!/…и ещё похожих/.test(html));
    const block = html.slice(html.indexOf('function matchHtml'), html.indexOf('function mcButton'));
    assert.ok(!/<details/.test(block), 'группы не свёрнуты: другие предложения тоже раскрыты');
    assert.match(block, /VariantsCore\.view\(row\)/);
  });

  test('у предложения: файл со ссылкой, кнопки «Взять в расчёт» и «Вернуть автоматический выбор»', () => {
    const block = html.slice(html.indexOf('function variantHtml'), html.indexOf('function mcButton'));
    assert.match(block, /target="_blank" rel="noopener"/);
    assert.match(block, /Взять в расчёт/);
    assert.match(block, /Вернуть автоматический выбор/);
  });

  // Склеенная позиция занимает две строки письма: номер для показа — порядковый, а не «номер строки + 1», иначе в нём дыры
  test('номера позиций в таблице и КП — порядковые (row.no), а не по номеру строки письма', () => {
    assert.ok(!/row\.id \+ 1|x\.id \+ 1/.test(html), 'номер строки письма не показывается как номер позиции');
    assert.match(html, /var no = row\.no,/);
    assert.match(html, /склеено из ' \+ row\.joined \+ ' строк письма/);
  });

  test('только свои скрипты по порядку зависимостей и существуют: ядра читают друг друга из window', () => {
    const srcs = [...html.matchAll(/<script[^>]*src="([^"]*)"/g)].map((m) => m[1]);
    assert.deepEqual(srcs, ['calc-core.js', 'helper-settings.js', 'parse-core.js', 'join-core.js', 'xls-core.js', 'zip-core.js',
      'mc-price-core.js', 'offer-core.js', 'match-core.js', 'sources-core.js', 'drive.js', 'helper-core.js', 'variants-core.js', 'deals-core.js', 'history-core.js', 'quote-core.js']);
    for (const s of srcs) assert.ok(existsSync(new URL('../' + s, import.meta.url)), `нет файла ${s}`);
  });

  test('нет внешних ресурсов', () => {
    assert.ok(!/(src|href)="(https?:)?\/\//.test(html), 'есть ссылка на внешний ресурс');
    assert.ok(!html.includes('@import'));
  });

  test('подписи цены и курса, оговорка про ориентировочную цену', () => {
    assert.ok(html.includes('Цена, ₽/т с НДС'));
    assert.ok(html.includes('BYN за 100 RUB'));
    assert.ok(html.includes('Цена ориентировочная — окончательную подтверждает снабжение.'));
  });

  test('у цены напоминание «берите цену Москвы» и кнопка «Найти на mc.ru»', () => {
    assert.ok(html.includes('берите цену Москвы'));
    assert.ok(html.includes('Найти на mc.ru'));
  });

  test('раздел «Выгодные СП»: фильтры остатка, выгоды, поставщика, «показать скрытые» и таблица', () => {
    assert.match(html, /<details[^>]*id="deals-card"[^>]*>\s*<summary>Выгодные СП — дешевле прайса МС <span[^>]*id="deals-badge"/);
    for (const id of ['deal-tons', 'deal-pct', 'deal-supplier', 'deal-all', 'deal-count', 'deals']) assert.ok(html.includes('id="' + id + '"'), id);
    assert.ok(html.includes('Разница входа, BYN/т'));
  });

  test('ответ сразу под заявкой: позиции, итог и КП выше истории, источников и свёрнутых «Выгодных СП»', () => {
    const order = ['order-card', 'rows', 'total', 'quote-card', 'history-card', 'sources-card', 'deals-card'];
    const at = order.map((id) => html.indexOf('id="' + id + '"'));
    at.forEach((i, k) => assert.ok(i > 0, order[k]));
    for (let k = 1; k < at.length; k++) assert.ok(at[k - 1] < at[k], order[k - 1] + ' выше ' + order[k]);
    assert.doesNotMatch(html, /<details[^>]*id="deals-card"[^>]*\sopen/, 'СП свёрнуты по умолчанию');
  });

  test('свежесть источников: строка времени сверки и кеш с ID папки в ключе', () => {
    assert.match(html, /<p[^>]*id="sources-fresh"[^>]*role="status"/);
    assert.ok(html.includes("CACHE_KEY = 'cache.v2.' + S.driveFolderId"));
    assert.ok(html.includes('SC.freshness('));
  });

  test('блок «Источники цен»: вход через Google, статус, список файлов', () => {
    assert.match(html, /<button[^>]*id="drive-sign"[^>]*>Войти через Google и обновить<\/button>/);
    assert.match(html, /id="sources-status"[^>]*role="status"/);
    assert.match(html, /<ul[^>]*id="sources-list"/);
    assert.ok(html.includes('Источники цен'));
  });

  test('заявка файлом Excel: кнопка, поле выбора .xlsx/.xls, сообщение про PDF и сканы', () => {
    assert.match(html, /<button[^>]*id="load-excel"[^>]*>Загрузить Excel<\/button>/);
    assert.match(html, /<input[^>]*type="file"[^>]*id="excel-file"[^>]*accept="\.xlsx,\.xls"/);
    assert.ok(html.includes('PDF и сканы'));
    assert.match(html, /id="file-status"[^>]*role="status"/);
  });

  test('кнопка «Показать расчёт по шагам» раскрывает блок шагов', () => {
    assert.match(html, /<button[^>]*id="steps-toggle"[^>]*aria-expanded="false"[^>]*aria-controls="steps"[^>]*>Показать расчёт по шагам<\/button>/);
    assert.match(html, /<div[^>]*id="steps"[^>]*hidden/);
  });

  test('кнопки «Скопировать» у итога и «Новая заявка» у заявки', () => {
    assert.match(html, /<button[^>]*id="copy"[^>]*>Скопировать<\/button>/);
    assert.match(html, /<button[^>]*id="new-order"[^>]*>Новая заявка<\/button>/);
  });

  test('история заявок: поле клиента, список, выгрузка для Excel, очистка; хранится в своём ключе', () => {
    assert.match(html, /<input[^>]*id="client"/);
    assert.match(html, /<details[^>]*id="history-card"/);
    for (const id of ['history', 'history-count', 'history-export', 'history-clear']) assert.ok(html.includes('id="' + id + '"'), id);
    assert.ok(html.includes("HISTORY_KEY = 'metal-price-helper.history.v1'"));
    assert.ok(html.includes('HI.store('), 'переполнение — через HistoryCore.store');
  });

  test('переключатель «Откуда везём: Москва и МО / другой регион», по умолчанию Москва', () => {
    assert.ok(html.includes('Откуда везём'));
    assert.match(html, /<input type="radio" name="region" value="moscow" checked>\s*Москва и МО/);
    assert.match(html, /<input type="radio" name="region" value="other">\s*другой регион/);
  });
  test('КП клиенту: кнопка у итога, наценка, срок, менеджер, таблица и печать; лист КП печатается один', () => {
    assert.match(html, /<button[^>]*id="quote-open"[^>]*>КП клиенту<\/button>/);
    for (const id of ['quote-card', 'quote-markup', 'quote-days', 'manager-name', 'manager-phone', 'quote-rows', 'quote-total', 'quote-warnings', 'quote-print'])
      assert.ok(html.includes('id="' + id + '"'), id);
    assert.match(html, /<div class="quote-sheet" id="quote-sheet"/);
    assert.match(html, /@media print/);
    assert.ok(html.includes('body.print-quote > *:not(.quote-sheet)'), 'при печати КП всё остальное скрыто');
    assert.ok(html.includes('print-color-adjust: exact'), 'синяя плашка и тёмная шапка таблицы печатаются');
    assert.ok(html.includes("MANAGER_KEY = 'metal-price-helper.manager.v1'"), 'имя и телефон менеджера — в его браузере');
    assert.ok(html.includes('QuoteCore.clean('), 'КП из памяти и истории — через ядро');
    assert.ok(html.includes('ниже минимальной наценки') || html.includes('lowText'));
  });
});
