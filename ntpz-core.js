/* Прайс НТПЗ (ntpz.ru, Ногинск) — альтернативный поставщик рядом с прайсом МС (Андрей 2026-12-21, спека
   docs/superpowers/specs/2026-12-21-ntpz-supplier-design.md). На сайте только PDF из 1С; в общую папку его кладёт скрипт Google
   (tools/ntpz-apps-script.gs). Цены — ₽/т с НДС, формула та же, что у МС. Сам НТПЗ в расчёт не идёт — только по кнопке.

   Устройство листа (образец 21.12.2026): шесть пар колонок «Размер | Цена»; внутри пары сверху вниз — разделы (строки без цены:
   «Труба квадратная» / «ГОСТ 30245, 8639») и позиции («40х40x3,0 ГК 6м» | «48 500»). Колонка куска текста — по границам цен.
   Вход — items страницы pdf.js ({ str, transform, width }). Работает в браузере (window.NtpzCore) и в Node. */
(function (root) {
  'use strict';

  var isNode = typeof module !== 'undefined' && module.exports;
  var Parse = isNode ? require('./parse-core.js') : root.ParseCore;

  var SUPPLIER = 'НТПЗ';
  var TERMS = 'цена при 100% предоплате; вскрытие пачки +1000 ₽';
  var LAYOUT = 'раскладка прайса НТПЗ изменилась';
  var ROW_GAP = 2;          // куски одной строки: разница по высоте, пт (между строками 4–6,6)
  var MAX_SKIPPED = 0.2;    // не понята большая доля строк — вёрстка другая, файлу не верим целиком
  var PRICE = /^\d{2,3}\s\d{3}$/;

  // word: null — раздел знаем, но в подбор не берём: швеллер ГОСТ 8278 гнутый, с горячекатаным номером он совпал бы ложно
  var SECTIONS = [
    { re: /^Швеллер/i, word: null },
    { re: /^Труба (?:квадратная|прямоугольная|профильная)/i, word: 'Труба профильная', variant: 'profile' },
    { re: /^Труба ВГП/i, word: 'Труба ВГП', variant: 'vgp' },
    { re: /^Труба электросварная/i, word: 'Труба', variant: 'es' },
    { re: /^Лист х\/к/i, word: 'Лист х/к', sheet: true },
    { re: /^Лист г\/к.*ГОСТ 8568/i, word: 'Лист', variant: 'rifled', sheet: true },
    { re: /^Лист г\/к/i, word: 'Лист', sheet: true },
    { re: /^Двутавр/i, word: 'Балка' },
    { re: /^Арматура/i, word: 'Арматура' }
  ];
  var GRADE = /09Г2С|08пс|С\d{3}(?!\d)|А\d{3}С?(?!\d)|Ст\s?[1-9]\d?(?:сп|пс)?(?!\d)|гр\.\s?[А-Д]/i;

  function squash(s) { return String(s).replace(/\s+/g, ' ').trim(); }
  function mid(p) { return p.x + p.w / 2; }

  function partsOf(items) {
    return (items || []).filter(function (it) { return it && typeof it.str === 'string' && it.str.trim(); })
      .map(function (it) { return { x: it.transform[4], y: it.transform[5], w: it.width, s: squash(it.str) }; });
  }

  /** Текст PDF — прайс НТПЗ: сайт и слово «Прайс-лист». Имя файла не важно */
  function isNtpz(items) {
    var text = partsOf(items).map(function (p) { return p.s; }).join(' ');
    return /ntpz\.ru/i.test(text) && /Прайс-лист/i.test(text);
  }

  // Шапка → колонки слева направо: { center — середина цены } и высота шапки
  function columnsOf(parts) {
    var heads = parts.filter(function (p) { return p.s === 'Цена'; }).sort(function (a, b) { return a.x - b.x; });
    var sizes = parts.filter(function (p) { return p.s === 'Размер'; });
    if (!heads.length || heads.length !== sizes.length) throw new Error(LAYOUT);
    return { y: heads[0].y, list: heads.map(function (h) { return { center: mid(h) }; }) };
  }

  // Колонка → строки сверху вниз: { name, price }
  function rowsOf(parts, col) {
    var rows = [];
    parts.sort(function (a, b) { return b.y - a.y; }).forEach(function (p) {
      var row = rows[rows.length - 1];
      if (!row || row.y - p.y > ROW_GAP) rows.push(row = { y: p.y, names: [], price: null });
      if (PRICE.test(p.s) && Math.abs(mid(p) - col.center) < 10) row.price = +p.s.replace(/\s/g, '');
      else row.names.push(p);
    });
    return rows.map(function (r) {
      return { price: r.price, name: squash(r.names.sort(function (a, b) { return a.x - b.x; }).map(function (p) { return p.s; }).join(' ')) };
    });
  }

  function gradeIn(text) {
    var m = GRADE.exec(text);
    return m ? squash(m[0]).replace(/^ст\s?/i, 'Ст') : null;
  }

  /** Строка прайса → позиция или null (не поняли или не сравниваем) */
  function itemOf(sec, title, name, price) {
    if (!sec || !sec.word) return null;
    var size = /^(?:Ду\s*|Дн\s*)?(\d[\dхx*×,.КШБ]*)/i.exec(name);
    if (!size) return null;
    var zinc = sec.sheet && /(?:^|\s)ОЦ(?:\s|$)/.test(name);
    var dims = size[1].split(/[хx*×]/i);
    var noLength = sec.sheet && dims.length === 2; // «2,0х1250» — рулон или мерный, длины в прайсе нет
    // «30х15x1,2 ПО» в электросварных — плоскоовальная: не круглая труба
    if (sec.variant === 'es' && dims.length !== 2) return null;
    var grade = gradeIn(name.slice(size[0].length)) || gradeIn(title.replace(/ГОСТ\s?[\d, ]+/g, ' '));
    var pos = Parse.parseLine((zinc ? 'Лист оцинкованный' : sec.word) + ' ' + (sec.variant === 'vgp' ? 'Ду' : '') +
      (noLength ? dims[0] : dims.join('х')) + (grade ? ' ' + grade : ''), { vgpBySize: false });
    if (!pos || !pos.key) return null;
    var sheet = /^(sheet\S*:\S+ мм)(?: (.+))?$/.exec(pos.key);
    var phys = /(?:^|\s)физ(?:\s|$)/i.test(name), len = /(?:^|\s)(\d{1,2}(?:[.,]\d)?)\s?м(?![а-яё])/i.exec(name + ' ' + title);
    return { supplier: SUPPLIER, section: title, text: title + ': ' + name, key: sheet ? sheet[1] : pos.key, kind: pos.kind, name: pos.name,
      grade: grade, variant: zinc ? null : sec.variant || null, metal: 'steel', cut: sheet && sheet[2] || null,
      special: /(?:^|\s)меб(?:\s|$)/i.test(name) ? 'мебельная труба' : noLength ? 'длина листа не указана' : null,
      length: len ? parseFloat(len[1].replace(',', '.')) : null,
      weightNote: !sec.sheet ? null : phys ? 'цена за тонну физического веса' : 'цена за тонну теоретического веса', price: price };
  }

  /** items страницы прайса → { supplier, date, items, skipped }. Вёрстка другая — Error: половина цен хуже, чем ни одной */
  function parseNtpz(items) {
    var parts = partsOf(items), cols = columnsOf(parts), out = [], skipped = 0, unknown = 0, total = 0;
    var date = /от\s+(\d{2})\.(\d{2})\.(\d{4})/.exec(parts.filter(function (p) { return p.y > cols.y; }).map(function (p) { return p.s; }).join(' '));
    if (!date) throw new Error(LAYOUT);
    var body = parts.filter(function (p) { return p.y < cols.y - ROW_GAP; }), placed = 0;
    cols.list.forEach(function (col, i) {
      var left = i ? cols.list[i - 1].center + 10 : -Infinity, right = col.center + 10;
      var mine = body.filter(function (p) { return mid(p) > left && mid(p) <= right; });
      placed += mine.filter(function (p) { return PRICE.test(p.s); }).length;
      var title = '', open = false, sec = null;
      rowsOf(mine, col).forEach(function (r) {
        if (r.price === null) {
          title = open ? title + ' ' + r.name : r.name;
          open = true;
          sec = SECTIONS.filter(function (s) { return s.re.test(title); })[0] || null;
          return;
        }
        open = false;
        total++;
        var item = itemOf(sec, title, r.name, r.price);
        if (item) out.push(item);
        else { skipped++; if (!sec || sec.word) unknown++; }
      });
    });
    // Каждая цена листа должна найти свою строку: лишняя или потерянная — колонки съехали
    var prices = body.filter(function (p) { return PRICE.test(p.s); }).length;
    if (!out.length || placed !== prices || total !== prices || unknown > total * MAX_SKIPPED) throw new Error(LAYOUT);
    return { supplier: SUPPLIER, date: date[3] + '-' + date[2] + '-' + date[1], items: out, skipped: skipped };
  }

  var api = { SUPPLIER: SUPPLIER, TERMS: TERMS, isNtpz: isNtpz, parseNtpz: parseNtpz };
  if (isNode) module.exports = api;
  else root.NtpzCore = api;
})(this);
