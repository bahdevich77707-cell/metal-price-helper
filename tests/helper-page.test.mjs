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
    assert.match(html, /<tr class="match-row"><td colspan="7"><div class="lots" id="lots-' \+ row\.id \+ '"><\/div><div class="match" id="match-'/);
    assert.ok(!/<span class="match" id="match-/.test(html), 'в ячейке цены блока подбора больше нет');
  });

  // Решение Андрея 2026-12-16 (замечание с сайта): предложения под позицией — выпадающий список, свёрнутый по умолчанию,
  // чтобы не листать до следующей позиции; лимита «три» по-прежнему нет — внутри все предложения
  test('предложения под позицией — выпадающий список: заголовок с итогом, без лимита «три», группы внутри не свёрнуты', () => {
    assert.ok(!/similar\.slice\(0, 3\)/.test(html), 'срез до трёх убран');
    assert.ok(!/…и ещё похожих/.test(html));
    const block = html.slice(html.indexOf('function matchHtml'), html.indexOf('function mcButton'));
    assert.equal((block.match(/<details/g) || []).length, 1, 'один выпадающий список на позицию, группы внутри него не прячутся');
    assert.match(block, /<details class="vdrop s-' \+ view\.state/);
    assert.match(block, /esc\(view\.summaryLead\)/);
    assert.match(block, /VariantsCore\.view\(row\)/);
  });

  // Заголовок списка (замечание Андрея 2026-12-16): светло-голубая строка, подпись по-русски, понятно, что её можно нажать
  test('заголовок выпадающего списка: две части (что найдено / что в расчёте), подпись «Показать»/«Свернуть» по-русски, голубая заливка', () => {
    const block = html.slice(html.indexOf('function matchHtml'), html.indexOf('function mcButton'));
    assert.match(block, /<span class="vd-lead">' \+ esc\(view\.summaryLead\)/);
    assert.match(block, /<span class="vd-status">' \+ esc\(view\.summaryStatus\)/);
    assert.match(block, /<span class="vd-toggle"/);
    assert.match(html, /\.vdrop:not\(\[open\]\) \.vd-toggle::after \{ content: 'Показать ▼'; \}/);
    assert.match(html, /\.vdrop\[open\] \.vd-toggle::after \{ content: 'Свернуть ▲'; \}/);
    assert.match(html, /\.vdrop > summary \{[^}]*background: var\(--soft\)/);
    assert.match(html, /:root \{[^}]*--soft: #E6F2FB;/, 'в светлой теме — та же голубая заливка');
  });

  test('раскрыт или свёрнут — запоминается и переживает перерисовку; выбрал предложение — список сворачивается', () => {
    assert.match(html, /var openMatches = \{\};/);
    assert.match(html, /openMatches\[row\.id\] \? ' open' : ''/);
    assert.match(html, /addEventListener\('toggle', function \(e\) \{[\s\S]*?openMatches\[d\.getAttribute\('data-row'\)\] = d\.open;[\s\S]*?\}, true\);/);
    assert.match(html, /openMatches\[pickRowId\] = false;/);
  });

  test('у позиции без цены, но с предложениями — «точной цены нет» и кнопка «Выбрать из N предложений»', () => {
    assert.match(html, /data-open="' \+ row\.id \+ '">Выбрать из ' \+ row\.variants\.length/);
    assert.match(html, /'точной цены нет'/);
    assert.match(html, /var opener = e\.target\.closest\('\[data-open\]'\);/);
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

  // НБРБ не всегда отвечает (2026-12-16 не отвечал вовсе): запасной курс, повторы и кнопка
  test('курс НБРБ: до трёх попыток, первый отказ сразу включает сохранённый курс, удачный ответ запоминается, есть «Повторить запрос курса»', () => {
    assert.match(html, /NBRB_RETRY_DELAYS_MS = \[3000, 8000\]/);
    assert.match(html, /if \(state\.nbrb === 'loading'\) \{ state\.nbrb = 'failed'; renderNumbers\(\); \}/);
    assert.match(html, /localStorage\.setItem\(NBRB_SAVED_KEY, JSON\.stringify\(state\.nbrbSaved\)\)/);
    assert.match(html, /nbrb: 'loading', nbrbSaved: loadNbrbSaved\(\)/);
    assert.match(html, /<button[^>]*id="rate-retry"[^>]*hidden>Повторить запрос курса<\/button>/);
    assert.match(html, /window\.addEventListener\('online'/);
  });

  test('только свои скрипты по порядку зависимостей и существуют: ядра читают друг друга из window', () => {
    const srcs = [...html.matchAll(/<script[^>]*src="([^"?]*)/g)].map((m) => m[1]); // без номера версии ?v=
    assert.deepEqual(srcs, ['theme.js', 'calc-core.js', 'helper-settings.js', 'grades-core.js', 'parse-core.js', 'join-core.js', 'xls-core.js', 'zip-core.js', 'docx-core.js', 'scan-table-core.js',
      'mc-price-core.js', 'offer-core.js', 'market-core.js', 'ntpz-core.js', 'saryarka-core.js', 'mechel-core.js', 'match-core.js', 'butb-core.js', 'sources-core.js', 'sources-store.js', 'drive.js', 'helper-core.js', 'request-file-core.js', 'ocr.js',
      'pdf-core.js', 'pdf-reader.js', 'scan-reader.js', 'offer-scan.js', 'variants-core.js', 'deals-core.js', 'catalog-core.js', 'history-core.js', 'quote-core.js']);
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
    const order = ['order-card', 'rows', 'total', 'quote-card', 'history-card', 'sources-card', 'catalog-card', 'deals-card'];
    const at = order.map((id) => html.indexOf('id="' + id + '"'));
    at.forEach((i, k) => assert.ok(i > 0, order[k]));
    for (let k = 1; k < at.length; k++) assert.ok(at[k - 1] < at[k], order[k - 1] + ' выше ' + order[k]);
    assert.doesNotMatch(html, /<details[^>]*id="deals-card"[^>]*\sopen/, 'СП свёрнуты по умолчанию');
  });

  test('свежесть источников: строка времени сверки и кеш с ID папки в ключе', () => {
    assert.match(html, /<p[^>]*id="sources-fresh"[^>]*role="status"/);
    assert.ok(html.includes('CACHE_KEY = Store.cacheKey(S.driveFolderId)'));
    assert.ok(html.includes('SC.freshness('));
  });

  test('блок «Источники цен»: вход через Google, статус, список файлов', () => {
    assert.match(html, /<button[^>]*id="drive-sign"[^>]*>Войти через Google и обновить<\/button>/);
    assert.match(html, /id="sources-status"[^>]*role="status"/);
    assert.match(html, /<ul[^>]*id="sources-list"/);
    assert.ok(html.includes('Источники цен'));
  });

  test('заявка файлом: одна кнопка «Загрузить файл» для Excel, Word и картинок; подсказка про скриншот и Ctrl+V', () => {
    assert.match(html, /<button[^>]*id="load-file"[^>]*>Загрузить файл<\/button>/);
    assert.match(html, /<input[^>]*type="file"[^>]*id="request-file"[^>]*accept="\.xlsx,\.xls,\.docx,\.pdf,\.png,\.jpg,\.jpeg,\.bmp,\.gif,\.webp"/);
    assert.ok(!html.includes('id="load-excel"'), 'старая кнопка «Загрузить Excel» осталась');
    const hint = html.slice(html.indexOf('<textarea id="text"'), html.indexOf('id="parse"'));
    for (const w of ['Word', 'PDF', 'скриншот', 'Ctrl+V']) assert.ok(hint.includes(w), 'в подсказке нет «' + w + '»');
    assert.ok(!hint.includes('PDF пока не читаем'), 'подсказка всё ещё отказывает PDF');
    assert.match(html, /id="file-status"[^>]*role="status"/);
  });

  test('скриншот из буфера: перехватывается только картинка, обычный текст вставляется как раньше', () => {
    const at = html.indexOf("$('text').addEventListener('paste'");
    assert.ok(at >= 0, 'нет обработчика вставки в поле заявки');
    const paste = html.slice(at);
    const body = paste.slice(0, paste.indexOf('preventDefault'));
    assert.match(body, /type\.indexOf\('image\/'\) === 0/, 'до preventDefault нет проверки, что в буфере картинка');
  });

  test('пока распознаётся картинка, второй файл не запускается: «Дождитесь»', () => {
    assert.match(html, /if \(busy\)/);
    assert.match(html, /Дождитесь/);
  });

  test('распознавание: ход по страницам и клеткам, понятная ошибка загрузки, пустая картинка — «не нашлось текста»', () => {
    assert.match(html, /var RF = window\.RequestFile;/);
    assert.match(html, /RF\.pageProgress\(/);
    assert.match(html, /Не удалось запустить распознавание картинок/);
    assert.match(html, /не нашлось текста/);
    assert.match(html, /RF\.emptyText\(name, got\.recognized, got\.failed\)/, 'пустой итог — причина из ядра');
    assert.match(html, /skipped: r\.skipped, failed: got\.failed/, 'итог называет пропущенные и непрочитанные картинки');
  });

  test('PDF: страницы с текстом — текст как есть, скан — по клеткам; картинки и Ctrl+V — тем же распознаванием', () => {
    for (const s of ['PdfReader.open(', 'PdfCore.pageMode(', 'RF.hasPositions', '.paint()', 'PdfCore.lines(', 'ScanReader.read(', 'ScanReader.fromBytes(']) assert.ok(html.includes(s), s);
    const at = html.indexOf("$('text').addEventListener('paste'");
    assert.ok(html.slice(at, at + 2500).includes('recognizeBytes('), 'Ctrl+V идёт мимо распознавания таблиц');
    const rb = html.slice(html.indexOf('function recognizeBytes('));
    assert.ok(rb.slice(0, 800).includes('ScanReader.fromBytes('), 'recognizeBytes — через ScanReader');
    assert.ok(!/Ocr\.recognize\(/.test(html), 'страница зовёт Tesseract мимо ScanReader');
    assert.match(html, /if \(!window\.PdfReader\)/, 'старый браузер без import() — понятный отказ');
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
  test('КП клиенту: кнопка у итога, наценка, срок, таблица и печать; лист КП печатается один', () => {
    assert.match(html, /<button[^>]*id="quote-open"[^>]*>КП клиенту<\/button>/);
    for (const id of ['quote-card', 'quote-markup', 'quote-days', 'quote-rows', 'quote-total', 'quote-warnings', 'quote-print'])
      assert.ok(html.includes('id="' + id + '"'), id);
    assert.match(html, /<div class="quote-sheet" id="quote-sheet"/);
    assert.match(html, /@media print/);
    assert.ok(html.includes('body.print-quote > *:not(.quote-sheet)'), 'при печати КП всё остальное скрыто');
    assert.ok(html.includes('print-color-adjust: exact'), 'синяя плашка и тёмная шапка таблицы печатаются');
    assert.ok(html.includes('QuoteCore.clean('), 'КП из памяти и истории — через ядро');
    assert.ok(html.includes('ниже минимальной наценки') || html.includes('lowText'));
  });
});

// КП по форме БелСтальИмпорта (Андрей, 2026-12-17): поля формы, лист как в образце, реквизиты — только в браузере
describe('КП: поля и печатный лист по образцу', () => {
  const sheet = html.slice(html.indexOf('function sheetHtml'), html.indexOf('function renderQuote'));

  test('поля номера, адресата, оплаты, доставки; реквизиты — textarea', () => {
    ['quote-number', 'quote-to', 'quote-payment', 'quote-delivery'].forEach((id) => {
      assert.ok(html.includes('id="' + id + '"'), id);
    });
    assert.match(html, /<textarea[^>]*id="quote-requisites"/);
  });

  test('реквизиты живут в localStorage браузера, а не в коде: ни УНП с цифрами, ни номера счёта', () => {
    assert.ok(html.includes('metal-price-helper.requisites.v1'));
    assert.ok(!/УНП\s*\d/.test(html), 'УНП с номером в коде');
    assert.ok(!/BY\d{2}\s?[A-Z]{4}/.test(html), 'расчётный счёт в коде');
  });

  test('лист КП: колонки, итоги прописью, условия и подпись — как в образце', () => {
    ['Склад', 'Ставка НДС', 'Сумма НДС', 'Всего с НДС', 'Сумма Итого', 'В том числе НДС', 'Коммерческое предложение'].forEach((w) => {
      assert.ok(sheet.includes(w), w);
    });
    assert.match(sheet, /q\.sumWords/);
    assert.match(sheet, /q\.vatWords/);
    assert.match(sheet, /q\.footer/);
    assert.match(sheet, /esc\(/, 'текст реквизитов экранируется');
  });

  // Ревью 2026-12-17: лист брал реквизиты и менеджера из localStorage — при заблокированном хранилище (приватное окно) КП ушло бы
  // клиенту без УНП, р/с и подписи, а в полях они видны. Лист берёт то, что сейчас в полях; localStorage — только запоминание
  test('лист КП берёт реквизиты из поля страницы, а не из localStorage', () => {
    assert.ok(!/loadRequisites\(/.test(sheet), 'лист читает хранилище');
    assert.ok(sheet.includes("$('quote-requisites').value"));
  });

  // Ревью: ширина A4 с полями 12 мм — около 703 px, меньше 719: мобильные правила (таблица блоками) сработали бы в печати
  test('мобильные правила — только для экрана, в печать не попадают', () => {
    assert.ok(!/@media \(max-width: 719px\)/.test(html), 'есть @media без screen');
    assert.ok(html.includes('@media screen and (max-width: 719px)'));
  });

  // Андрей 2026-12-17: менеджер в КП не указывается — просто коммерческое предложение с контактами компании (они в шапке)
  test('менеджера в КП нет: ни полей, ни подписи «Ваш менеджер», ни хранения в браузере', () => {
    ['manager-name', 'manager-position', 'manager-phone', 'manager-email'].forEach((id) => assert.ok(!html.includes('id="' + id + '"'), id));
    assert.ok(!/MANAGER_KEY|loadManager|saveManager/.test(html));
    assert.ok(!sheet.includes('Ваш менеджер') && !/qs-sign/.test(html));
    assert.ok(sheet.includes('q.company') && sheet.includes('c.phones') && sheet.includes('c.email'), 'контакты компании — в шапке листа');
  });

  test('синей плашки и оговорки «ориентировочные» в печатном листе больше нет', () => {
    assert.ok(!html.includes('qs-band'));
    assert.ok(!sheet.includes('q.note'));
  });
});

describe('helper.html: строка шапки таблицы', () => {
  test('шапка — спокойным цветом и с объяснением, а не «впишите позицию»', () => {
    assert.match(html, /row\.status === 'nonMetal' \|\| row\.status === 'header' \? ' calm'/);
    assert.match(html, /Шапка таблицы — по ней поняты колонки, в расчёт не идёт\./);
  });
});

describe('helper.html: КП скачивается файлом', () => {
  test('кнопка «Скачать КП (PDF)», подсказка про «Сохранить как PDF», имя файла — из ядра КП', () => {
    assert.match(html, /<button[^>]*id="quote-print"[^>]*>Скачать КП \(PDF\)<\/button>/);
    assert.match(html, /«Сохранить как PDF»/);
    assert.match(html, /document\.title = window\.QuoteCore\.fileName\(q\)/);
  });
});

describe('helper.html: шапка таблицы скрыта', () => {
  test('список позиций рисуется без строк шапки', () => {
    assert.match(html, /r\.rows\.filter\(function \(row\) \{ return row\.status !== 'header' && row\.status !== 'text' && !row\.offCalc && row\.lotOf === undefined; \}\)/);
    // Партии из СП (Андрей 2026-12-23) — внутри позиции: «+ партия» у предложения, тонны и «✕» у партии
    assert.match(html, /data-lot="/);
    assert.match(html, /data-lot-tons="/);
    assert.match(html, /data-lot-del="/);
  });
});

describe('helper.html: список «Вне расчёта»', () => {
  test('под таблицей — блок со списком, кнопкой «Вернуть в расчёт» и копированием списка', () => {
    assert.match(html, /id="offcalc"/);
    assert.match(html, /data-keep="/);
    assert.match(html, /id="offcalc-copy"/);
  });
});
