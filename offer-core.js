/* Разбор спецпредложения (СП) поставщика в позиции с ценой ₽/т с НДС и остатком. Книга приходит
   из ZipCore.readWorkbook: { sheets: [{ name, rows }] }. Позиция получается тем же ParseCore.parseLine,
   что и строка заявки, — поэтому ключи сравнимы с заявкой и прайсом МС (McPriceCore).

   Колонки ищутся по словам в шапке (первые 15 строк): название («Номенклатура», «Наименование»),
   доп. название («Характеристика»), цена («Цена», «Прайс»; «Цена со скидкой» важнее МРЦ), остаток
   в тоннах. Шапка бывает в несколько этажей: «Остаток» над «тн», «Габариты листа» над «Толщина».
   Если названия нет (ОВЧМ: марка и габариты) — сортамент даёт правило поставщика в SUPPLIER_RULES.
   Строка без цены (склад, группа, «Итого») — не позиция. Работает в браузере (window.OfferCore,
   рядом parse-core.js) и в Node. */
(function (root) {
  'use strict';

  var isNode = typeof module !== 'undefined' && module.exports;
  var Parse = isNode ? require('./parse-core.js') : root.ParseCore;
  // Источник цен: вид трубы задаёт раздел или название, ВГП по размеру не угадываем (Андрей, 2026-12-20 — правило только для заявки)
  function parseSource(s) { return Parse.parseLine(s, { vgpBySize: false }); }
  var Settings = isNode ? require('./helper-settings.js') : root.HelperSettings;

  var HEAD_ROWS = 15;
  var NOT_PARSED = 'не разобран, пришлите образец';
  var VAT_DIVISOR = (Settings && Settings.vatDivisor) || 1.22; // цена без НДС → с НДС России (то же число, на которое помощник делит цены с НДС)
  var LOW_PRICE = 1000; // ₽ — дешевле тонна не бывает: цена за кг, метр или штуку

  // Нестандартные раскладки — правилом в коде (решение Андрея: новый поставщик присылает файл,
  // правило добавляется сюда и работает у всех). kindText — с чего начать строку для parseLine;
  // columns — слова шапки для марки и размеров (цена и остаток ищутся как у всех)
  var SUPPLIER_RULES = [
    {
      id: 'ovchm',
      supplier: 'ОВЧМ',
      test: function (fileName, firstRows) {
        return /овчм/i.test(fileName) || firstRows.some(function (row) {
          return row.some(function (c) { return /габариты\s+листа/i.test(str(c)); });
        });
      },
      kindText: 'Лист г/к',
      columns: { grade: /марка/, t: /толщин/, w: /ширин/, l: /длин/ }
    }
  ];

  // Поставщик по имени файла или шапке; иначе — имя файла без даты и «Копия»
  var SUPPLIERS = [[/НЛМК/, 'НЛМК'], [/ММК/, 'ММК'], [/ОВЧМ/, 'ОВЧМ'], [/северстал/i, 'Северсталь'], [/евраз/i, 'Евраз']];

  // Не рядовая позиция: в совпадение не идёт, только «похожее». Уценку не считаем — бывает,
  // что всё СП называется «уценка» (ММК: по сроку хранения), а металл обычный
  var SPECIAL = [
    [/брак/i, 'брак'],
    [/не[а-яё]{0,3}ндиц|неконд/i, 'неконд'],
    [/2\s*сорт/i, '2 сорт'],
    [/б\/у/i, 'б/у'],
    [/гнут/i, 'гнутый']
  ];
  var METALS = [
    [/нерж|AISI|\d{2}Х1[378]Н/i, 'stainless'], [/алюмин|АМг|АД31|АД0/i, 'aluminium'], [/дюрал|Д16/i, 'duralumin'],
    [/латун/i, 'brass'], [/медн|медь/i, 'copper'], [/бронз/i, 'bronze']
  ];
  // Единица «тонны» в счёте из скана: «тн», «т», «тонн», а распознавание даёт и «TH», «Til»
  var TONS_UNIT = /^(?:т|тн|тонн\S*|t|th|til)\.?$/i;
  var SEAMLESS = /бесшов|г\/д|х\/д|873[24]/i;
  var WELDED = /э\/?св?(?![а-яё])|электросвар|1070[45]|20295/i;
  // То же слово узнают parse-core.js (ZINC_WORD) и match-core.js — править все три вместе (#27)
  var ZINC = /оцинк|(?:^|[^А-ЯЁа-яё])цинк|(?:^|[^А-ЯЁа-яё])(?:ГЦ|оц)\.?(?![А-ЯЁа-яё])|Zn\d|Z\d{3}/i;
  var RIFLED = /рифл|ромб|чечевиц/i;
  var COATING = /(^|[^А-ЯЁа-яё])(?:ПП|ПЭ|ПВХ)(?![А-ЯЁа-яё])/g;

  function str(c) { return c === null || c === undefined ? '' : String(c).trim(); }
  function squash(s) { return s.replace(/\s+/g, ' ').trim(); }
  function isNumberCell(c) { return typeof c === 'number' || /^\d+(?:[.,]\d+)?$/.test(str(c)); }

  function numOf(c) {
    if (typeof c === 'number') return isFinite(c) ? c : null;
    var s = str(c).replace(/\s/g, '').replace(',', '.');
    return /^\d+(?:\.\d+)?$/.test(s) ? +s : null;
  }

  function iso(d, m, y) {
    if (y.length === 2) y = '20' + y;
    return y + '-' + ('0' + m).slice(-2) + '-' + ('0' + d).slice(-2);
  }

  function rowsText(rows) {
    return rows.map(function (r) { return (r || []).map(str).join(' '); }).join('\n');
  }

  // «22.09.26 - 27.09.26» → { from, to }
  function periodOf(text) {
    var m = /(\d{1,2})\.(\d{1,2})\.(\d{4}|\d{2})\s*[-–—]\s*(\d{1,2})\.(\d{1,2})\.(\d{4}|\d{2})(?!\d)/.exec(text);
    return m ? { from: iso(m[1], m[2], m[3]), to: iso(m[4], m[5], m[6]) } : null;
  }

  // Дата: «Период: 03.12.2026» или «от …» в шапке, затем дата в имени файла, затем начало периода
  function dateOf(text, fileName, period) {
    var m = /(?:период|от)\s*:?\s*(\d{1,2})\.(\d{1,2})\.(\d{4})/i.exec(text);
    if (m) return iso(m[1], m[2], m[3]);
    m = /(\d{4})-(\d{2})-(\d{2})/.exec(fileName);
    if (m) return m[0];
    m = /(\d{1,2})\.(\d{1,2})\.(\d{4})/.exec(fileName);
    if (m) return iso(m[1], m[2], m[3]);
    return period ? period.from : null;
  }

  function supplierOf(rule, fileName, text) {
    if (rule) return rule.supplier;
    var known = SUPPLIERS.filter(function (s) { return s[0].test(fileName) || s[0].test(text); })[0];
    if (known) return known[1];
    var name = String(fileName || '').replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '')
      .replace(/^копия\s+/i, '').replace(/\(\d+\)/g, ' ')
      .replace(/\d{4}-\d{2}-\d{2}|\d{1,2}\.\d{1,2}\.\d{2,4}|\d{1,2}-\d{2}(?!\d)/g, ' ');
    return squash(squash(name).replace(/(?:^|\s)от$/i, '').replace(/^[\s\-–]+|[\s\-–]+$/g, '')) || null;
  }

  // Строка шапки: только текст, без чисел (числа — уже данные или итог по складу)
  function isLabelRow(row) {
    var cells = (row || []).filter(function (c) { return str(c) !== ''; });
    return cells.length > 0 && cells.every(function (c) { return !isNumberCell(c); });
  }

  // Строка номеров колонок «1 | 2 | 3 …» под шапкой
  function isNumberingRow(row) {
    var any = false;
    var ok = (row || []).every(function (c, i) {
      if (str(c) === '') return true;
      any = true;
      return numOf(c) === i + 1;
    });
    return any && ok;
  }

  /** Шапка листа → { labels, dataFrom } или null. Строка с «Цена»/«Прайс» — основная; над ней до трёх
      строк текста (ММК: «Подразделение / Склад / УНГ / Номенклатура»), под ней — второй этаж
      (ОВЧМ: «тн | шт», «Толщина | Ширина | Длина»), если первая колонка пустая */
  function headerOf(rows) {
    for (var hr = 0; hr < Math.min(rows.length, HEAD_ROWS); hr++) {
      var row = rows[hr] || [];
      if (!row.some(function (c) { return /^(?:цена|прайс)/i.test(str(c)); })) continue;
      var from = hr, to = hr;
      while (from > 0 && hr - from < 3 && isLabelRow(rows[from - 1])) from--;
      var next = rows[hr + 1];
      if (next && !str(next[0]) && isLabelRow(next)) to = hr + 1;
      var dataFrom = to + 1;
      if (isNumberingRow(rows[dataFrom])) dataFrom++;
      var labels = [];
      for (var r = from; r <= to; r++) {
        (rows[r] || []).forEach(function (c, i) {
          var s = str(c).toLowerCase();
          if (s) labels[i] = labels[i] ? labels[i] + ' ' + s : s;
        });
      }
      return { labels: labels, dataFrom: dataFrom };
    }
    return null;
  }

  function colOf(labels, re, not) {
    for (var i = 0; i < labels.length; i++) {
      if (labels[i] && re.test(labels[i]) && !(not && not.test(labels[i]))) return i;
    }
    return -1;
  }

  /** Подписи шапки → номера колонок. Цена: «со скидкой» важнее; МРЦ, вход и цена МС — не цена СП */
  function columnsOf(labels, rule) {
    var notPrice = /мрц|вход|(?:^|[^а-яё])мс(?![а-яё])|разниц/;
    var price = colOf(labels, /(?:цена|прайс).*скидк|скидк.*(?:цена|прайс)/, notPrice);
    // «Цена без НДС» берём, только если колонки с НДС нет: тогда цена пересчитывается на НДС России (vatOf)
    if (price < 0) price = colOf(labels, /цена|прайс/, new RegExp(notPrice.source + '|без\\s*ндс'));
    if (price < 0) price = colOf(labels, /цена|прайс/, notPrice);
    var cols = {
      name: colOf(labels, /номенклатур|наименован/),
      extra: colOf(labels, /характеристик/),
      price: price,
      tons: colOf(labels, /(?:остат|количеств|кол-?во).*(?:тн|тонн)|(?:тн|тонн).*(?:остат|количеств)/),
      grade: -1, t: -1, w: -1, l: -1
    };
    if (rule) {
      Object.keys(rule.columns).forEach(function (k) { cols[k] = colOf(labels, rule.columns[k]); });
    }
    return cols;
  }

  // Единица цены по подписи колонки: не ₽/т с НДС — цену не берём
  function priceUnitNote(label) {
    if (/(?:^|[^а-яё])кг(?![а-яё])/.test(label)) return 'цена за кг — в расчёт не берём, нужна цена за тонну';
    if (/(?:^|[^а-яё])шт|(?:^|[^а-яё])м\.?п|за\s+м(?![а-яё])/.test(label)) return 'цена не за тонну — в расчёт не берём';
    return null;
  }

  // Цена в файле без НДС (счёт на экспорт с НДС 0% и т. п.): цена с НДС России = цена × делитель, дальше всё по формуле помощника
  function vatOf(label) { return /без\s*ндс/.test(label || ''); }

  // Счёт из скана («Наименование товара … Сумма …»): распознавание путает знаки. Чистим только такие таблицы:
  // в обычном СП «З» и «О» в названии — настоящие буквы
  function isInvoice(labels) {
    return labels.some(function (l) { return /наименование\s+товара/.test(l || ''); }) && labels.some(function (l) { return /сумма/.test(l || ''); });
  }

  function invoiceName(name) {
    // шум скана («‘», «З», «О») чистит разбор строки, как и в заявке; «А» в конце строки — отметка склада, а не серия швеллера или класс
    return Parse.scanNoise(name).replace(/\s+А-?\s*$/, '');
  }

  // Сверка счёта: цена × количество = одна из денежных колонок строки (сумма без НДС или с НДС), допуск 0,5 % и 1 ₽ на округление.
  // true — сходится, false — нет, null — проверить нечем (нет количества или других сумм). Цену со скана читает распознавание:
  // потерянная цифра дала бы цену на порядок мимо, а сумма в строке рядом — свидетель
  function sumCheck(row, cols, price) {
    if (cols.qty < 0) return null;
    var q = numOf(row[cols.qty]);
    if (q === null || q <= 0) return null;
    var want = price * q, seen = false, hit = false;
    row.forEach(function (c, i) {
      if (i === cols.price || i === cols.qty) return;
      var v = numOf(c);
      if (v === null || v < 1) return;
      seen = true;
      if (Math.abs(v - want) <= Math.max(1, v * 0.005)) hit = true;
    });
    return seen ? hit : null;
  }

  function firstOf(list, text) {
    var hit = list.filter(function (x) { return x[0].test(text); })[0];
    return hit ? hit[1] : null;
  }

  function variantOf(pos, text) {
    if (ZINC.test(text) && pos.key.indexOf('-zinc:') < 0) return 'zinc';
    if (pos.kind === 'pipe') return SEAMLESS.test(text) ? 'seamless' : WELDED.test(text) ? 'es' : null;
    if (pos.kind === 'pipe-prof') return 'profile';
    if (pos.kind === 'vgp') return 'vgp';
    if (pos.kind === 'sheet' && RIFLED.test(text)) return 'rifled';
    return null;
  }

  function recognized(pos) {
    return pos && !pos.nonMetal && pos.key && pos.kind !== 'other' ? pos : null;
  }

  /** Строка данных → OfferItem, 'skip' (цена есть, сортамент не узнан) или null (не позиция) */
  function itemOfRow(row, r, cols, rule, unitNote, noVat) {
    var price = numOf(row[cols.price]);
    if (price === null || price <= 0) return null;
    var cell = function (i) { return i >= 0 ? str(row[i]) : ''; };
    var name = cell(cols.name).replace(/^\*+\s*/, ''), extra = cell(cols.extra), line, text;
    if (cols.invoice) name = invoiceName(name);
    if (name) {
      line = squash(name + ' ' + extra);
      text = squash(name) + (extra ? ' / ' + squash(extra) : '');
    } else if (rule && cell(cols.t)) {
      var dims = [cell(cols.t), cell(cols.w), cell(cols.l)].filter(Boolean).join('х');
      line = squash(rule.kindText + ' ' + dims + ' ' + cell(cols.grade));
      text = line;
    } else {
      return null;
    }
    // «Лист ГЦ … -НР-ПП»: ПП/ПЭ в характеристике ММК — покрытие и упаковка, а parseLine видит
    // пластик. Если одно название — металл, разбираем строку без этих пометок, иначе — одно название
    var pos = recognized(parseSource(line));
    if (!pos && extra && recognized(parseSource(squash(name)))) {
      pos = recognized(parseSource(line.replace(COATING, '$1 '))) || recognized(parseSource(squash(name)));
    }
    if (!pos) return 'skip';
    var key = pos.key, cut = null;
    var m = pos.kind === 'sheet' && /^(\S+:\S+ мм)(?: (.+))?$/.exec(key);
    if (m) { key = m[1]; cut = m[2] || null; }
    var all = row.map(str).join(' ');
    var check = cols.invoice ? sumCheck(row, cols, price) : null;
    var priceNote = unitNote || (check === false ? 'цена не сошлась с суммой в счёте (скан прочитан с ошибкой?) — проверьте по файлу' : null) ||
      (price < LOW_PRICE ? 'цена меньше ' + LOW_PRICE + ' ₽ — похоже, не за тонну; уточните у снабжения' : null);
    // единица «тн» на скане часто теряется: пустая единица и сошедшаяся сумма — цена за тонну, значит количество в тоннах
    var unitOk = cols.tonsUnit === undefined || TONS_UNIT.test(cell(cols.tonsUnit)) || (cell(cols.tonsUnit) === '' && check === true);
    return {
      key: key, kind: pos.kind, name: pos.name,
      grade: pos.grade || (cell(cols.grade) || null),
      variant: variantOf(pos, all), metal: firstOf(METALS, all) || 'steel', special: firstOf(SPECIAL, all),
      price: priceNote ? null : noVat ? Math.round(price * VAT_DIVISOR * 100) / 100 : price, priceNote: priceNote,
      vatNote: noVat && !priceNote ? 'В файле цена без НДС: пересчитана на НДС России (× ' + String(VAT_DIVISOR).replace('.', ',') + ')' : null,
      tons: cols.tons >= 0 && unitOk ? numOf(row[cols.tons]) : null,
      row: r + 1, text: text, cut: cut
    };
  }

  /** Книга СП → { supplier, period, date, items, parsed, reason, skipped } — skipped: строки с ценой,
      у которых сортамент не узнан (рулон, проволока, лента) */
  function parseOffer(book, fileName) {
    fileName = String(fileName || '');
    var out = { supplier: null, period: null, date: null, items: [], parsed: false, reason: NOT_PARSED, skipped: 0 };
    var headText = '', rule = null;
    (book && book.sheets || []).forEach(function (sheet) {
      var rows = sheet.rows || [];
      var first = rows.slice(0, HEAD_ROWS).map(function (row) { return row || []; });
      headText += rowsText(first) + '\n';
      var head = headerOf(rows);
      if (!head) return;
      var sheetRule = SUPPLIER_RULES.filter(function (x) { return x.test(fileName, first); })[0] || null;
      var cols = columnsOf(head.labels, sheetRule);
      if (cols.price < 0 || (cols.name < 0 && !(sheetRule && cols.t >= 0))) return;
      if (sheetRule) rule = sheetRule;
      var unitNote = priceUnitNote(head.labels[cols.price]);
      var noVat = vatOf(head.labels[cols.price]);
      cols.invoice = isInvoice(head.labels);
      // Счёт: остаток — колонка «Кол-во», если единица в «Ед.изм» — тонны (иначе это штуки или метры, не остаток в тоннах)
      if (cols.invoice) {
        var qtyCol = colOf(head.labels, /^(?:кол-?во|количество)/), unitCol = colOf(head.labels, /ед\.?\s*изм/);
        cols.qty = qtyCol;
        if (cols.tons < 0 && qtyCol >= 0 && unitCol >= 0) { cols.tons = qtyCol; cols.tonsUnit = unitCol; }
      }
      for (var r = head.dataFrom; r < rows.length; r++) {
        var it = itemOfRow(rows[r] || [], r, cols, sheetRule, unitNote, noVat);
        if (it === 'skip') out.skipped++;
        else if (it) out.items.push(it);
      }
    });
    out.period = periodOf(headText);
    out.date = dateOf(headText, fileName, out.period);
    out.supplier = supplierOf(rule, fileName, headText);
    if (out.items.length) { out.parsed = true; out.reason = null; }
    return out;
  }

  /** Текст таблицы со скана PDF (ScanReader: строки — перевод строки, ячейки — табуляция) → книга для parseOffer.
      Заголовок колонок распознаётся с ошибками: «НДС» выходит «НЛС», «HAC» — а по «без НДС» решается, пересчитывать ли цену
      на НДС России, поэтому в строке шапки (там, где «Наименование» и «Цена») «НДС» исправляется; в названиях позиций ничего не трогаем */
  function bookFromScanText(text) {
    var rows = String(text || '').split(/\r?\n/).map(function (l) { return l.split('\t'); })
      .filter(function (r) { return r.some(function (c) { return str(c) !== ''; }); });
    rows.forEach(function (r) {
      var line = r.join(' ');
      if (!/наименован/i.test(line) || !/цена|прайс/i.test(line)) return;
      r.forEach(function (c, i) { r[i] = String(c).replace(/(без|с)\s+[НнHh][ДдЛлАаAa][СсCc](?![А-Яа-яЁё])/g, '$1 НДС'); });
    });
    return { sheets: [{ name: 'скан', rows: rows }] };
  }

  var api = { SUPPLIER_RULES: SUPPLIER_RULES, parseOffer: parseOffer, bookFromScanText: bookFromScanText, NOT_PARSED: NOT_PARSED };
  if (isNode) module.exports = api;
  else root.OfferCore = api;
})(this);
