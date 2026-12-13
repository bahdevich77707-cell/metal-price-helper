/* Разбор прайса Металл Сервиса (mc.ru) в позиции с ценой ₽/т с НДС. Книга приходит из
   ZipCore.readWorkbook: { sheets: [{ name, rows }] }. Позиция получается тем же ParseCore.parseLine,
   что и строка заявки, — поэтому ключи сравнимы.

   Устройство файла (образец 10.12.2026): лист разбит на страницы, между страницами — несколько
   пустых строк. На странице две половины таблицы рядом: колонки 0–3 и 5–8. Читаются как газета:
   левая половина сверху вниз, затем правая; правая продолжает раздел, на котором кончилась левая.
   Раздел — строка с одним названием капсом («СТАЛЬ ЛИСТОВАЯ Г/К ОБЫЧ КАЧЕСТВА»), за ней шапка
   «Марка | толщина | Ед.изм | Цена» — по ней понятно, что в первых двух колонках. Во второй колонке
   бывает список размеров («5 ; 6; 8»), а строка без цены с пустой первой колонкой продолжает список
   предыдущей строки. Работает в браузере (window.McPriceCore, рядом parse-core.js) и в Node. */
(function (root) {
  'use strict';

  var isNode = typeof module !== 'undefined' && module.exports;
  var Parse = isNode ? require('./parse-core.js') : root.ParseCore;

  // Файлы архива metserv.zip, из которых берутся цены для заявок; остальные игнорируются
  var FILES = ['sortovojprokat', 'listovojprokat', 'truby', 'nerzhaveika', 'cvetmet'];

  // Раздел → с какого слова начать строку для parseLine. Первое совпадение по названию раздела.
  // word: null — раздел знаем, но цены из него в подбор не берём: parseLine не отличит его от
  // соседнего сортамента (гнутый швеллер от горячекатаного, кровельную сталь от оцинковки) или
  // не разберёт размер (катанка, проволока, отводы). variant — вид, который ключ не различает.
  var SECTIONS = [
    { re: /ОТВОД|ПРОВОЛОК|КАТАНК|ГНУТ|ОВАЛ|ПРОСЕЧН|КРОВЕЛ|ПРОФИЛЬ|ЛЕНТ|ШИН/, word: null },
    // pair: размер трубы — из двух колонок (диаметр и стенка); шапка с одним размером не подходит
    { re: /ВОДОГАЗ.*ОЦИНК/, word: 'Труба ВГП оцинкованная', variant: 'vgp', du: true, pair: true },
    { re: /ВОДОГАЗ/, word: 'Труба ВГП', variant: 'vgp', du: true, pair: true },
    { re: /ТРУБ.*КВАДРАТ/, word: 'Труба профильная', variant: 'profile', square: true, pair: true },
    { re: /ТРУБ.*ПРЯМОУГ/, word: 'Труба профильная', variant: 'profile', pair: true },
    { re: /ТРУБ.*(?:БЕСШ|Г\/Д|Х\/Д)/, word: 'Труба', variant: 'seamless', pair: true },
    { re: /ТРУБ.*СВАР/, word: 'Труба', variant: 'es', pair: true },
    { re: /ТРУБ/, word: 'Труба', variant: null, pair: true },
    { re: /ЛИСТ.*ОЦИНК/, word: 'Лист оцинкованный' },
    { re: /ЛИСТ.*РИФЛ/, word: 'Лист', variant: 'rifled' },
    { re: /ЛИСТ.*Х\/К/, word: 'Лист х/к' },
    { re: /ЛИСТ|ПЛИТ/, word: 'Лист' },
    { re: /АРМАТУР/, word: 'Арматура' },
    { re: /УГОЛ/, word: 'Уголок' },
    { re: /ШВЕЛЛЕР/, word: 'Швеллер' },
    { re: /БАЛК|ДВУТАВР/, word: 'Балка' },
    { re: /ШЕСТИГР/, word: 'Шестигранник' },
    { re: /КРУГ/, word: 'Круг' },
    { re: /КВАДРАТ/, word: 'Квадрат' },
    { re: /ПОЛОС/, word: 'Полоса' }
  ];

  // Металл: нержавейка — по файлу, цветной — по названию раздела. Ключ у них тот же, что у чёрной
  // стали (лист 2 мм), отличает их это поле и марка
  var NONFERROUS = [
    [/АЛЮМ/, 'aluminium'], [/ДЮРАЛ/, 'duralumin'], [/ЛАТУН/, 'brass'], [/МЕДН/, 'copper'], [/БРОНЗ/, 'bronze']
  ];

  // Не рядовая позиция: в совпадение не идёт, только «похожее». Опечатки — как в образце
  // («непкондиция», «неклндиция»)
  var SPECIAL = [
    [/не[а-яё]{0,3}ндиц|неконд/i, 'неконд'],
    [/уценк/i, 'уценка'],
    [/2\s*сорт/i, '2 сорт'],
    [/б\/у/i, 'б/у'],
    [/след\s+от\s+строп/i, 'след от строп'],
    [/без\s+сертиф/i, 'без сертификата'],
    [/(?:^|\s)н\/д(?=\s|$)|немерн/i, 'немерная длина'],
    [/(?:^|\s)рез(?:ан+ая|\.)?(?=\s|$)/i, 'резаная'],
    [/ППУ|изоляц/i, 'в изоляции']
  ];
  // Формат листа в марке в метрах («Ст08пс обр 1.5x3», «пас1,5х3,0») — нестандартный раскрой.
  // Ширина 1–3 м, длина до 12 м, после — не буква и не цифра; иначе это марка: «08Х18Н10», «20Х13»
  var FORMAT = /(?:^|[^\d.,])([1-3](?:[.,]\d+)?)\s*[xхXХ]\s*(\d{1,2}(?:[.,]\d+)?)(?![\d.,A-Za-zА-ЯЁа-яё])/;
  // Вторая колонка строки-продолжения — только список размеров: «12 ; 14», «; Б2; Б2»
  var SIZE_ITEM = '\\s*(?:[\\d.,]+[А-ЯЁ\\d]*|[А-ЯЁ]{1,2}\\d?)?\\s*';
  var SIZE_LIST = new RegExp('^' + SIZE_ITEM + '(?:;' + SIZE_ITEM + ')*$');
  var EXTRA_NUMBERS = /лишние числа/;

  // Из марки убираются кромка, УЗК, длина, «мотки» и пометки из SPECIAL — остаётся марка как в прайсе
  var GRADE_NOISE = [/н\/\s*обр\.?/gi, /2\s*сорт/gi, /след\s+от\s+строп/gi, /без\s+сертиф[а-яё.]*/gi];
  var GRADE_DROP = /^(?:обр\.?|узк|мотки|оцинк|рез\.?|резан+ая|н\/д|уценка|ппу|пэ|\d+(?:[.,]\d+)?м|\d+-\d+|\d+(?:[.,]\d+)?[xх]\d+(?:[.,]\d+)?|не[а-яё]{0,3}ндиц[а-яё]*|неконд[а-яё]*)$/i;

  var PAGE_GAP = 3; // столько пустых строк подряд — граница страницы (внутри страницы бывает 1–2)

  function str(c) { return c === null || c === undefined ? '' : String(c).trim(); }
  function squash(s) { return s.replace(/\s+/g, ' ').trim(); }

  function priceOf(c) {
    if (typeof c === 'number') return c > 0 ? c : null;
    var s = str(c).replace(/\s/g, '').replace(',', '.');
    return /^\d+(?:\.\d+)?$/.test(s) && +s > 0 ? +s : null;
  }

  function unitOf(c) {
    var u = str(c).toLowerCase().replace(/\s/g, '');
    return u === 'т' ? 'т' : u === 'теор.т' ? 'теор.т' : null;
  }

  function dateOf(rows) {
    for (var r = 0; r < Math.min(rows.length, 10); r++) {
      var row = rows[r] || [];
      for (var c = 0; c < row.length; c++) {
        var m = /Прайс-лист\s+от\s+(\d{1,2})\.(\d{1,2})\.(\d{4})/i.exec(str(row[c]));
        if (m) return m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2);
      }
    }
    return null;
  }

  function isEmptyRow(row) {
    return !row || row.every(function (c) { return str(c) === ''; });
  }

  // Страницы: границы — PAGE_GAP пустых строк подряд
  function pagesOf(rows) {
    var pages = [], cur = [], gap = 0;
    rows.forEach(function (row) {
      if (isEmptyRow(row)) {
        gap++;
        if (gap === PAGE_GAP && cur.length) { pages.push(cur); cur = []; }
        return;
      }
      gap = 0;
      cur.push(row);
    });
    if (cur.length) pages.push(cur);
    return pages;
  }

  function titleOf(h) {
    var s = str(h[0]);
    if (!/^[А-ЯЁ]{3,}/.test(s) || str(h[1]) || str(h[2]) || str(h[3])) return null;
    return squash(s.replace(/\(продолжение\)/i, ''));
  }

  // Шапка раздела → что в первых двух колонках. null — шапка незнакомая, строки раздела пропускаем
  function layoutOf(h) {
    if (!/ед\.?\s*изм/i.test(str(h[2])) || !/цена/i.test(str(h[3]))) return undefined;
    var a = str(h[0]).toLowerCase(), b = str(h[1]).toLowerCase();
    if (!/^(?:толщина|стенка|диаметр|размер|хар-ка)$/.test(b)) return null;
    if (/^марка,\s*(?:ширина|диаметр)$/.test(a)) return { cols: 'grade-dim', gradeCol: true };
    if (a === 'размеры' && b === 'хар-ка') return { cols: 'dim-series' };
    if (/^(?:диаметр|размер|размер,\s*марка|размеры|полка)$/.test(a)) return { cols: 'dim' };
    if (a === '' || a === 'марка') return { cols: 'grade', gradeCol: true };
    if (/^(?:наименование|тех\.?\s*хар)$/.test(a)) return { cols: 'grade', gradeCol: false };
    return null;
  }

  function sectionOf(title, metalOfFile) {
    var sec = SECTIONS.filter(function (s) { return s.re.test(title); })[0];
    if (!sec || !sec.word) return null;
    var metal = metalOfFile;
    if (metal === 'nonferrous') {
      var nf = NONFERROUS.filter(function (n) { return n[0].test(title); })[0];
      if (!nf) return null;
      metal = nf[1];
    }
    return { word: sec.word, variant: sec.variant || null, du: !!sec.du, square: !!sec.square, pair: !!sec.pair,
      metal: metal };
  }

  function specialOf(text, gradeCol) {
    var sp = SPECIAL.filter(function (s) { return s[0].test(text); })[0];
    if (sp) return sp[1];
    var f = gradeCol && FORMAT.exec(text);
    return f ? 'формат ' + f[1].replace('.', ',') + 'x' + f[2].replace('.', ',') : null;
  }

  function cleanGrade(text) {
    GRADE_NOISE.forEach(function (re) { text = text.replace(re, ' '); });
    var seen = [];
    text.split(/\s+/).forEach(function (t) {
      if (t && !GRADE_DROP.test(t) && seen.indexOf(t) < 0) seen.push(t);
    });
    return seen.length ? seen.join(' ') : null;
  }

  // Размер из первой колонки: «ДУ 15 черн» → Ду15, «63x40 6м» → 63х40, «159 Ст20» → 159
  function leadDim(text, du) {
    var m = du ? /^ДУ\s*(\d+(?:[.,]\d+)?)\s*(.*)$/i.exec(text)
      : /^(\d+(?:[.,]\d+)?(?:\s*[xхXХ*]\s*\d+(?:[.,]\d+)?)*)(?![\d.,])\s*(.*)$/.exec(text);
    if (!m) return null;
    return { dim: (du ? 'Ду' : '') + m[1].replace(/\s/g, '').replace(/[xXХ*]/g, 'х'), rest: m[2] };
  }

  // «Ст3 16 рез» → марка «Ст3 рез», размер 16 (марка — до первого отдельного числа)
  function gradeDim(text) {
    var m = /^(.*?)(?:^|\s)(\d+(?:[.,]\d+)?)(?=\s|$)(.*)$/.exec(text);
    return m ? { dim: m[2], rest: squash(m[1] + ' ' + m[3]) } : null;
  }

  function sizesOf(cell, keepEmpty) {
    var seen = [];
    str(cell).split(';').forEach(function (s) {
      s = s.replace(/\s/g, '');
      if ((s || keepEmpty) && seen.indexOf(s) < 0) seen.push(s);
    });
    return seen;
  }

  /** Одна строка прайса (половина строки листа) → позиции, по одной на размер из второй колонки */
  function itemsOfRow(st, c0, c1, unit, price) {
    var sec = st.sec, lay = st.layout;
    var sizes = sizesOf(c1, lay && lay.cols === 'dim-series');
    if (!sec || !lay || !unit || (sec.pair && lay.cols === 'grade')) {
      return { items: [], skipped: Math.max(sizes.length, 1) };
    }
    var text0 = squash(c0), items = [], skipped = 0;
    var lead = lay.cols === 'dim' || lay.cols === 'dim-series' ? leadDim(text0, sec.du)
      : lay.cols === 'grade-dim' ? gradeDim(text0) : { dim: null, rest: text0 };
    if (!lead) return { items: [], skipped: Math.max(sizes.length, 1) };
    var special = specialOf(text0, lay.gradeCol);
    var zinc = /оцинк/i.test(text0);
    sizes.forEach(function (size) {
      var body = lay.cols === 'grade' ? size
        : lay.cols === 'dim-series' ? lead.dim + size
        : (sec.square ? lead.dim + 'х' : '') + lead.dim + 'х' + size;
      var pos = Parse.parseLine(sec.word + ' ' + body);
      if (!pos || !pos.key || EXTRA_NUMBERS.test(pos.note || '')) { skipped++; return; }
      var grade;
      if (lay.gradeCol) grade = cleanGrade(lead.rest);
      else if (lay.cols === 'grade') grade = null;
      else {
        var g = lead.rest && Parse.parseLine(sec.word + ' ' + body + ' ' + lead.rest);
        grade = g && g.grade ? g.grade : null;
      }
      // Оцинковка, которую ключ не различает (у листа и ВГП она в ключе: sheet-zinc, vgp-zinc)
      var variant = zinc && pos.key.indexOf('-zinc:') < 0 ? 'zinc' : sec.variant;
      items.push({ key: pos.key, kind: pos.kind, name: pos.name, grade: grade, variant: variant,
        metal: sec.metal, price: price, unit: unit, special: special, section: st.title,
        text: st.title + ': ' + squash(text0 + ' ' + size) });
    });
    return { items: items, skipped: skipped };
  }

  function metalOfFile(fileName) {
    var f = String(fileName || '').toLowerCase();
    return /nerzh/.test(f) ? 'stainless' : /cvetmet/.test(f) ? 'nonferrous' : 'steel';
  }

  /** Книга прайса МС → { date: 'ГГГГ-ММ-ДД'|null, items, skipped } — skipped: строки с ценой,
      которые не стали позициями (раздел не из таблицы, цена не за тонну, размер не разобран) */
  function parseMcPrice(book, fileName) {
    var out = { date: null, items: [], skipped: 0 };
    var metal = metalOfFile(fileName);
    (book && book.sheets || []).forEach(function (sheet) {
      var rows = sheet.rows || [];
      if (!out.date) out.date = dateOf(rows);
      var st = { sec: null, title: null, layout: null, last: null };
      pagesOf(rows).forEach(function (page) {
        [0, 5].forEach(function (from) {
          page.forEach(function (row) {
            var h = row.slice(from, from + 4);
            if (h.every(function (c) { return str(c) === ''; })) return;
            var title = titleOf(h);
            if (title) {
              if (title !== st.title) {
                st.title = title;
                st.sec = sectionOf(title, metal);
              }
              st.layout = null;
              st.last = null;
              return;
            }
            var lay = layoutOf(h);
            if (lay !== undefined) { st.layout = lay; return; }
            var price = priceOf(h[3]), r;
            if (price === null) {
              // Продолжение списка размеров предыдущей строки: «| 12 ; 14 | | |»
              if (!str(h[0]) && SIZE_LIST.test(str(h[1])) && str(h[1]) && st.last) {
                r = itemsOfRow(st, st.last.c0, h[1], st.last.unit, st.last.price);
                out.items = out.items.concat(r.items);
                out.skipped += r.skipped;
              }
              return;
            }
            var unit = unitOf(h[2]);
            st.last = { c0: str(h[0]), unit: unit, price: price };
            r = itemsOfRow(st, str(h[0]), h[1], unit, price);
            out.items = out.items.concat(r.items);
            out.skipped += r.skipped;
          });
        });
      });
    });
    return out;
  }

  var api = { FILES: FILES, parseMcPrice: parseMcPrice };
  if (isNode) module.exports = api;
  else root.McPriceCore = api;
})(this);
