/* Прайс белорусского поставщика как ориентир рынка (Андрей 2026-12-20): первым — Промстрой металл (psmet.by,
   https://psmet.by/upload/pricelist.xlsx; каждое утро его кладёт в общую папку скрипт Google — tools/psmet-apps-script.gs).
   Цена — BYN за тонну без НДС, уже в РБ: формула «÷ 1,22 × курс + доставка» к ней не применяется. В расчёт, во вход
   и в КП клиенту она не идёт — только показывается рядом с нашей ценой.

   Устройство файла (образец 19.12.2026): металл — листы «Арматура Круг Проволока», «Сортовой металлопрокат», «Стальная
   труба». Строка раздела: B — название («Лист г/к»), J — «Цена без НДС», M — «Цена с НДС». Строка позиции: B — размер,
   E — марка («Ст3сп5», «А1; А240; А240С; S240», «08пс/08кп», «По запросу» — марка не указана), J — цена числом
   («По запросу» / «Под заказ» — текстом). Между ними подзаголовки марки без цены («ст3», «09Г2С»). Дата — на листе
   «Оглавление»: «Указанные цены актуальны на» | «19.12.2026». Надбавки за малый объём — лист «Надбавки к прайсу».
   Позиция получается тем же ParseCore.parseLine, что и строка заявки, — ключи сравнимы с заявкой и прайсом МС.
   Работает в браузере (window.MarketCore, рядом parse-core.js) и в Node. */
(function (root) {
  'use strict';

  var isNode = typeof module !== 'undefined' && module.exports;
  var Parse = isNode ? require('./parse-core.js') : root.ParseCore;
  // Источник цен: вид трубы задаёт раздел, ВГП по размеру не угадываем (Андрей, 2026-12-20 — правило только для заявки)
  function parseSource(s) { return Parse.parseLine(s, { vgpBySize: false }); }

  var SUPPLIER = 'Промстрой';
  // Купить можно и у него (Андрей 2026-12-21): условия — у взятой в расчёт цены
  var TERMS = 'самовывоз со склада в Минске';
  var METAL_SHEETS = /^(?:Арматура|Сортовой|Стальная труба)/i;
  var PRICE_HEAD = 'Цена без НДС';
  var COL = { name: 1, grade: 4, price: 9 };

  // Раздел → слово для parseLine, вид (то, что ключ не различает — как в mc-price-core) и группа надбавки.
  // word: null — раздел знаем, но в подбор не берём (катанка, проволока, просечно-вытяжной лист: parseLine их не отличит).
  // «Профиль гнутый сварной» — замкнутый сварной профиль, т. е. профильная труба (ГОСТ 30245)
  // Ревью 2026-12-20 (прайсы 24.03 и 16.10): «Круг оц.» читался чёрным кругом, «Швеллер гнутый» — горячекатаным швеллером
  // (ключ channel:4П), «в изоляции» — обычной трубой. Неизвестная оцинковка, гнутое и изолированное — не в подбор: ложный ориентир хуже, чем никакого
  var SECTIONS = [
    { re: /^ПРОФИЛЬ ГНУТ\S* СВАР/, word: 'Труба профильная', variant: 'profile', group: 'pipe' },
    { re: /КАТАНК|ПРОВОЛОК|ПВЛ|ПРОСЕЧН|ГНУТ|ИЗОЛЯЦ/, word: null },
    { re: /^ТРУБА ВГП ОЦ/, word: 'Труба ВГП оцинкованная', variant: 'vgp', du: true, group: 'pipe' },
    { re: /^ТРУБА ВГП/, word: 'Труба ВГП', variant: 'vgp', du: true, group: 'pipe' },
    { re: /^ТРУБА ЭЛ\/СВ ОЦ/, word: 'Труба', variant: 'zinc', group: 'pipe' },
    { re: /^ЛИСТ ОЦ/, word: 'Лист оцинкованный', group: 'long' },
    { re: /(?:^|\s)ОЦ(?:\.|ИНК|\s|$)/, word: null },
    { re: /^ТРУБА ПРОФ/, word: 'Труба профильная', variant: 'profile', group: 'pipe' },
    { re: /^ТРУБА Б\/Ш/, word: 'Труба', variant: 'seamless', group: 'pipe' },
    { re: /^ТРУБА ЭЛ\/СВ/, word: 'Труба', variant: 'es', group: 'pipe' },
    { re: /^ЛИСТ РИФЛ/, word: 'Лист', variant: 'rifled', group: 'long' },
    { re: /^ЛИСТ Х\/К/, word: 'Лист х/к', group: 'long' },
    { re: /^ЛИСТ Г\/К/, word: 'Лист', group: 'heavy' },
    { re: /^АРМАТУРА/, word: 'Арматура', group: 'rebar' },
    { re: /^УГОЛОК/, word: 'Уголок', group: 'heavy' },
    { re: /^ШВЕЛЛЕР/, word: 'Швеллер', group: 'heavy' },
    { re: /^БАЛКА/, word: 'Балка', group: 'heavy' },
    { re: /^ШЕСТИГР/, word: 'Шестигранник', group: 'long' },
    { re: /^КРУГ/, word: 'Круг', group: 'long' },
    { re: /^КВАДРАТ/, word: 'Квадрат', group: 'long' },
    { re: /^ПОЛОС/, word: 'Полоса', group: 'long' }
  ];
  // Не рядовая позиция: в совпадение не идёт (match-core сравнивает special)
  var SPECIAL = [[/бухт/i, 'в бухтах']];
  var NO_GRADE = /^(?:по\s+запросу|под\s+заказ)$/i;
  var GROUP_ORDER = ['rebar', 'long', 'heavy', 'pipe', 'pipeProfile'];

  function str(v) { return v === null || v === undefined ? '' : String(v).trim(); }
  function squash(s) { return String(s).replace(/\s+/g, ' ').trim(); }

  function allText(book) {
    return (book.sheets || []).map(function (s) {
      return (s.rows || []).map(function (r) { return (r || []).map(str).join(' '); }).join('\n');
    }).join('\n');
  }

  /** Книга — прайс Промстроя: есть лист «Надбавки к прайсу», а в тексте — psmet.by. Имя файла не важно */
  function isPsmet(book) {
    if (!book || !book.sheets) return false;
    var has = book.sheets.some(function (s) { return /^Надбавки к прайсу$/i.test(str(s.name)); });
    return has && /psmet\.by/i.test(allText(book));
  }

  function dateOf(book) {
    var toc = (book.sheets || []).filter(function (s) { return /Оглавление/i.test(s.name); })[0];
    var m = toc && /актуальны на[^\d]*(\d{1,2})\.(\d{1,2})\.(\d{4})/i.exec(allText({ sheets: [toc] }));
    if (!m) return null;
    var p = function (n) { return (n.length < 2 ? '0' : '') + n; };
    return m[3] + '-' + p(m[2]) + '-' + p(m[1]);
  }

  function sectionOf(title) {
    var t = title.toUpperCase();
    return SECTIONS.filter(function (s) { return s.re.test(t); })[0] || null;
  }

  // Марка из колонки E: «А1; А240; А240С; S240» и «08пс/08кп» — список равнозначных, через запятую (так match-core
  // сравнивает «совпала любая»); «, в бухтах» — признак позиции, не марка; число («20», «45») — сталь из подзаголовка
  function gradeOf(cell, subGrade) {
    var g = squash(str(cell).replace(/,?\s*в\s+бухтах/i, ''));
    // «По запросу» или пусто — сталь из подзаголовка («09Г2С»), иначе подбор принял бы её за рядовую (ревью 2026-12-20)
    if (!g || NO_GRADE.test(g)) return subGrade && !NO_GRADE.test(subGrade) ? gradeOf(subGrade, null) : null;
    if (/^\d{1,2}$/.test(g)) return 'Ст' + g;
    return g.split(/\s*[;\/]\s*/).filter(Boolean).join(', ') || subGrade || null;
  }

  // Числа надбавок из листа — по порядку; сверяются с настройками
  function surchargeNumbers(book) {
    var sh = (book.sheets || []).filter(function (s) { return /^Надбавки к прайсу$/i.test(str(s.name)); })[0];
    var out = [];
    (sh && sh.rows || []).forEach(function (r) {
      var v = r && r[13];
      if (typeof v === 'number') out.push(v);
    });
    return out;
  }

  function settingsNumbers(table) {
    var out = [];
    GROUP_ORDER.forEach(function (g) { (table && table[g] || []).forEach(function (s) { out.push(s[1]); }); });
    return out;
  }

  function defaultTable() {
    var S = isNode ? require('./helper-settings.js') : root.HelperSettings;
    return S && S.psmetSurcharges;
  }

  /** Книга прайса Промстроя → { supplier, date, items, skipped, surchargeNote }.
      items: { supplier, section, group, text, key, kind, name, grade, variant, metal, special, cut, price, currency } */
  function parsePsmet(book, table) {
    table = table || defaultTable();
    var items = [], skipped = 0;
    (book.sheets || []).forEach(function (sheet) {
      if (!METAL_SHEETS.test(str(sheet.name))) return;
      var sec = null, title = '', subGrade = null;
      (sheet.rows || []).forEach(function (r) {
        r = r || [];
        var name = str(r[COL.name]), price = r[COL.price];
        if (str(price) === PRICE_HEAD) { title = name; sec = sectionOf(name); subGrade = null; return; }
        if (!name || /^К Оглавлению$/i.test(name) || !title) return;
        if (price === null || price === undefined || str(price) === '') {
          // Подзаголовок марки («ст3», «09Г2С») — без цены
          subGrade = name;
          return;
        }
        if (!sec || !sec.word) { skipped++; return; }
        if (typeof price !== 'number') { skipped++; return; }
        var grade = gradeOf(r[COL.grade], subGrade);
        // Арматура без марки («По запросу») — класс из названия раздела («Арматура А800»): иначе подбор принял бы её за рядовую А500
        if (!grade && sec.group === 'rebar') { var cls = /([АA]\d{1,4})/i.exec(title); grade = cls ? cls[1] : null; }
        var size = name.replace(/[xXх*]/g, 'х');
        var body = sec.word + ' ' + (sec.du ? 'Ду' : '') + size;
        var pos = parseSource(body + (grade ? ' ' + grade.split(', ')[0] : ''));
        if (!pos || !pos.key) { skipped++; return; }
        var full = squash(name + ' ' + str(r[COL.grade]));
        var special = SPECIAL.filter(function (s) { return s[0].test(title + ' ' + full); })[0];
        items.push({ supplier: SUPPLIER, section: title, group: sec.group, text: title + ': ' + full,
          key: pos.key, kind: pos.kind, name: pos.name, grade: grade, variant: sec.variant || null, metal: 'steel',
          special: special ? special[1] : null, cut: null, price: price, currency: 'BYN/т' });
      });
    });
    var inFile = surchargeNumbers(book), mine = settingsNumbers(table);
    var same = inFile.length === mine.length && inFile.every(function (v, i) { return v === mine[i]; });
    return { supplier: SUPPLIER, date: dateOf(book), items: items, skipped: skipped,
      surchargeNote: same ? null : 'Промстрой изменил надбавки за объём — проверьте psmetSurcharges в настройках' };
  }

  function numText(x) { return String(x).replace('.', ','); }

  /** Надбавка за малый объём по группе позиции и тоннам строки → { add, text }. Тонн нет — 0 и подпись */
  function surcharge(group, tons, table) {
    table = table || defaultTable();
    if (tons === null || tons === undefined || !(tons > 0)) return { add: 0, text: 'надбавка зависит от объёма' };
    var step = (table && table[group] || []).filter(function (s) { return tons <= s[0] + 1e-9; })[0];
    if (!step) return { add: 0, text: null };
    return { add: step[1], text: '+' + step[1] + ' BYN/т за объём до ' + numText(step[0]) + ' т' };
  }

  var api = { SUPPLIER: SUPPLIER, TERMS: TERMS, isPsmet: isPsmet, parsePsmet: parsePsmet, surcharge: surcharge };
  if (isNode) module.exports = api;
  else root.MarketCore = api;
})(this);
