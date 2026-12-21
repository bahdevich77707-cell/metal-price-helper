/* Прайс Сарыарки (saryarka.by, производитель труб, Минск) — поставщик в Беларуси рядом с Промстроем (Андрей 2026-12-21, спека
   docs/superpowers/specs/2026-12-21-suppliers-compare-design.md). PDF в общую папку кладёт скрипт Google (tools/saryarka-apps-script.gs).
   Цены — BYN/т без НДС, теоретический вес, самовывоз из Минска: делитель НДС, курс и доставка из РФ к ним не применяются.

   Устройство (образец 03.12.2026, 3 страницы): колонки «Размер | Толщина стенки | Цена за 1 тн | Вес кг/п.м. | Цена за метр», между
   ними строки разделов. Размер — объединённая ячейка: текст стоит посередине своих строк, а не в каждой. Новый размер начинается там,
   где толщина стенки перестала расти; группа, разрезанная страницей, — одна. Проверка — вес метра из прайса против размера: не
   сошлось — строку не берём, таких много — вёрстка другая, файлу не верим. Работает в браузере (window.SaryarkaCore) и в Node. */
(function (root) {
  'use strict';

  var isNode = typeof module !== 'undefined' && module.exports;
  var Parse = isNode ? require('./parse-core.js') : root.ParseCore;

  var SUPPLIER = 'Сарыарка';
  var TERMS = 'самовывоз, Минск, ул. Радиальная 11/б; предоплата 100%';
  var LAYOUT = 'раскладка прайса Сарыарки изменилась';
  var ROW_GAP = 2;          // куски одной строки, пт (между строками 11)
  var LABEL_GAP = 8;        // размер группы, разрезанной страницей, стоит чуть выше или ниже её строк
  var WEIGHT_TOLERANCE = 0.06;
  var MAX_SKIPPED = 0.1;
  var PRICE = /^\d{0,2}\s?\d{3}$/;
  var SIZE = /^(?:Ду|Ø)?\s*\d[\d,.]*(?:\s?[хx×*]\s?\d[\d,.]*){0,2}$/i;

  var SECTIONS = [
    { re: /водогазопровод/i, word: 'Труба ВГП Ду', variant: 'vgp' },
    { re: /электросварн/i, word: 'Труба ', variant: 'es' },
    { re: /квадратн|прямоугольн|профильн/i, word: 'Труба профильная ', variant: 'profile' },
    { re: /^Лист\S* горячекатан/i, word: 'Лист ', sheet: true }
  ];

  function squash(s) { return String(s).replace(/\s+/g, ' ').trim(); }
  function num(s) { return parseFloat(String(s).replace(/\s/g, '').replace(',', '.')); }

  function partsOf(items) {
    return (items || []).filter(function (it) { return it && typeof it.str === 'string' && it.str.trim(); })
      .map(function (it) { return { mid: it.transform[4] + it.width / 2, y: it.transform[5], s: squash(it.str) }; });
  }

  /** Первая страница PDF — прайс Сарыарки: сайт и слово «Прайс-лист». Имя файла не важно */
  function isSaryarka(items) {
    var text = partsOf(items).map(function (p) { return p.s; }).join(' ');
    return /saryarka\.by/i.test(text) && /прайс-лист/i.test(text);
  }

  // Шапка первой страницы → середины колонок
  function columnsOf(parts) {
    var at = function (re) {
      var hit = parts.filter(function (p) { return re.test(p.s); })[0];
      if (!hit) throw new Error(LAYOUT);
      return hit.mid;
    };
    return { size: at(/^Размер$/), wall: at(/^Толщина стенки/), price: at(/^Цена за 1 тн без НДС/), weight: at(/^Вес кг/) };
  }

  // Страницы → строки прайса по порядку { page, y, wall, price, weight, title }; новый раздел — новый title
  function rowsOf(pages, col) {
    var out = [], title = null;
    pages.forEach(function (parts, page) {
      var near = function (p, c) { return Math.abs(p.mid - c) < 20; };
      var marks = parts.filter(function (p) { return near(p, col.price) && PRICE.test(p.s); }).map(function (p) { return { y: p.y, price: num(p.s) }; })
        .concat(parts.filter(function (p) { return /^(?:Труб|Лист)\S*\s/i.test(p.s) && p.s.length > 20; }).map(function (p) { return { y: p.y, title: p.s }; }));
      marks.sort(function (a, b) { return b.y - a.y; }).forEach(function (m) {
        if (m.title) { title = m.title; return; }
        var cell = function (c) {
          var hit = parts.filter(function (p) { return near(p, c) && Math.abs(p.y - m.y) <= ROW_GAP; })[0];
          return hit ? hit.s : null;
        };
        out.push({ page: page, y: m.y, price: m.price, title: title, wall: cell(col.wall), weight: cell(col.weight), size: null });
      });
    });
    return out;
  }

  // Размер → строкам его объединённой ячейки
  function putSizes(rows, pages, col) {
    var groups = [], prev = null;
    rows.forEach(function (r) {
      var same = prev && prev.title === r.title && num(r.wall) > num(prev.wall);
      if (same) groups[groups.length - 1].push(r); else groups.push([r]);
      prev = r;
    });
    groups.forEach(function (g) {
      var labels = [];
      pages.forEach(function (parts, page) {
        var ys = g.filter(function (r) { return r.page === page; }).map(function (r) { return r.y; });
        if (!ys.length) return;
        var low = Math.min.apply(null, ys) - LABEL_GAP, high = Math.max.apply(null, ys) + LABEL_GAP;
        parts.forEach(function (p) {
          if (Math.abs(p.mid - col.size) < 20 && SIZE.test(p.s) && p.y > low && p.y < high) labels.push({ page: page, y: p.y, s: p.s });
        });
      });
      g.forEach(function (r) {
        var best = null, far = function (l) { return Math.abs(l.page - r.page) * 1000 + Math.abs(l.y - r.y); };
        labels.forEach(function (l) { if (!best || far(l) < far(best)) best = l; });
        r.size = best && best.s;
      });
    });
  }

  // Теоретический вес метра, кг: круглая и профильная труба (профильная — со скруглёнными углами, ГОСТ 30245)
  function weightOf(sec, dims, wall) {
    if (sec.variant === 'es') return (dims[0] - wall) * wall * 0.02466;
    return 0.0157 * wall * (dims[0] + dims[1] - 2.86 * wall);
  }

  function itemOf(r) {
    var sec = SECTIONS.filter(function (s) { return s.re.test(r.title || ''); })[0];
    if (!sec || !r.size) return null;
    var size = r.size.replace(/^(?:Ду|Ø)\s*/i, '').replace(/\s?[xх×*]\s?/gi, 'х'), dims = size.split('х').map(num), grade = 'Ст3', text;
    if (sec.sheet) {
      if (dims.length !== 3) return null;
      grade = r.wall || null;
      text = size;
    } else {
      var wall = num(r.wall), kg = num(r.weight);
      if (!(wall > 0) || !(kg > 0) || dims.length !== (sec.variant === 'profile' ? 2 : 1)) return null;
      if (sec.variant !== 'vgp' && Math.abs(weightOf(sec, dims, wall) / kg - 1) > WEIGHT_TOLERANCE) return null;
      text = size + 'х' + r.wall;
    }
    var pos = Parse.parseLine(sec.word + text + (grade ? ' ' + grade : ''), { vgpBySize: false });
    if (!pos || !pos.key) return null;
    var sheet = /^(sheet\S*:\S+ мм)(?: (.+))?$/.exec(pos.key);
    return { supplier: SUPPLIER, section: r.title, group: null, text: r.title + ': ' + text, key: sheet ? sheet[1] : pos.key, kind: pos.kind, name: pos.name,
      grade: grade, variant: sec.variant || null, metal: 'steel', special: null, cut: sheet && sheet[2] || null, price: r.price, currency: 'BYN/т' };
  }

  /** Страницы прайса (items каждой) → { supplier, date, terms, items, skipped }. Вёрстка другая — Error */
  function parseSaryarka(pagesItems) {
    var pages = (pagesItems || []).map(partsOf), first = pages[0] || [];
    var col = columnsOf(first);
    var date = first.map(function (p) { return /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(p.s); }).filter(Boolean)[0];
    if (!date) throw new Error(LAYOUT);
    var rows = rowsOf(pages, col);
    putSizes(rows, pages, col);
    var items = rows.map(itemOf).filter(Boolean), skipped = rows.length - items.length;
    if (!items.length || skipped > rows.length * MAX_SKIPPED) throw new Error(LAYOUT);
    return { supplier: SUPPLIER, date: date[3] + '-' + date[2] + '-' + date[1], terms: TERMS, items: items, skipped: skipped };
  }

  var api = { SUPPLIER: SUPPLIER, TERMS: TERMS, isSaryarka: isSaryarka, parseSaryarka: parseSaryarka };
  if (isNode) module.exports = api;
  else root.SaryarkaCore = api;
})(this);
