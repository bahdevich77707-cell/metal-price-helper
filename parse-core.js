/* Ядро разбора заявки: строка письма → позиция (сортамент, размер, длина хлыста, количество,
   единица, марка и ГОСТ как текст) и её вес в тоннах по калькулятору веса. По правилам, без
   языковой модели: что не узнано точно, не угадывается. Работает в браузере (window.ParseCore)
   и в Node (module.exports) для тестов. */
(function (root) {
  'use strict';

  var isNode = typeof module !== 'undefined' && module.exports;
  var Calc = isNode ? require('./calc-core.js') : root.CalcCore;

  // Число из письма: «12», «1,5», «0.5»
  var NUM = '\\d+(?:[.,]\\d+)?';
  // Знак размера между числами: «×», «*», «х» и «x» — русская и латинская
  var BY = '\\s*[×*xхXХ]\\s*';
  // Буква кириллицы: \b в JS кириллицу не понимает, границы слов — через неё
  var CYR = 'А-ЯЁа-яё';
  // Единицы количества, длинные формы раньше коротких
  var UNIT = 'тонн[аы]?|тн|т|м\\.?\\s?п\\.?|п\\.?\\s?м\\.?|мп|пм|м|штук[аи]?|шт|лист(?:ов|а)?';

  function num(s) { return parseFloat(s.replace(',', '.')); }
  /** Число так, как его пишет менеджер: 1.5 → «1,5». */
  function commaText(x) { return String(x).replace('.', ','); }

  function unitOf(s) {
    var u = s.toLowerCase().replace(/[\s.]/g, '');
    if (/^т/.test(u)) return 'т';
    if (/^шт/.test(u)) return 'шт';
    if (/^лист/.test(u)) return 'лист';
    return 'м';
  }

  // Сортамент — по первому слову строки (после номера строки таблицы). id — как в калькуляторе веса
  // zinc — как назвать оцинкованную: у неё своя цена, поэтому и своя позиция
  var KINDS = [
    { id: 'vgp', name: 'Труба ВГП', zinc: 'оцинкованная',
      re: /^(?:труб[аы]?\s+(?:[а-яё]+\s+)?(?:вгп|водогазопроводн[а-яё]*)|вгп)/i },
    { id: 'pipe-prof', name: 'Труба профильная',
      re: /^(?:труб[аы]?\s+(?:профильн|квадратн|прямоугольн)[а-яё]*|(?:профильн|квадратн|прямоугольн)[а-яё]*\s+труб[а-яё]*|профил[ьи](?![а-яё])|профтруб[а-яё]*)/i },
    { id: 'pipe', name: 'Труба', re: /^труб[аы]?(?:\s+(?:электросварн|бесшовн|стальн|кругл)[а-яё]*)*(?![а-яё])/i },
    { id: 'beam', name: 'Двутавр', re: /^(?:двутавр[а-яё]*|балк[аи](?:\s+двутавров[а-яё]*)?)/i },
    { id: 'channel', name: 'Швеллер', re: /^швеллер[а-яё]*/i },
    { id: 'angle', name: 'Уголок', re: /^угол(?:ок|ки)(?:\s+(равнополочн|неравнополочн)[а-яё]*)?/i },
    { id: 'rebar', name: 'Арматура', re: /^арматур[а-яё]*/i },
    { id: 'round', name: 'Круг', re: /^круг(?![а-яё])/i },
    { id: 'square', name: 'Квадрат', re: /^квадрат(?![а-яё])/i },
    { id: 'hex', name: 'Шестигранник', re: /^шестигранник[а-яё]*/i },
    { id: 'strip', name: 'Полоса', re: /^полос[аы](?![а-яё])/i },
    { id: 'sheet', name: 'Лист', zinc: 'оцинкованный', re: /^лист(?:ы|ов)?(?![а-яё])/i }
  ];
  function kindById(id) { return KINDS.filter(function (k) { return k.id === id; })[0]; }

  // ГОСТы двутавров в калькуляторе — так, как их пишет разбор: «ГОСТ Р 57837-2017»
  var BEAM_GOSTS = Calc.TYPES.filter(function (t) { return t.id === 'beam'; })[0].series
    .map(function (s) { return s.gost; }).filter(function (g, i, a) { return a.indexOf(g) === i; });
  var VGP = Calc.TYPES.filter(function (t) { return t.id === 'vgp'; })[0];
  // Серия ВГП словом в строке — индекс в VGP.series
  var VGP_SERIES_WORDS = [/л[её]гк/i, /об(?:ыкн|ычн)/i, /усил/i];

  /** Строка, в которой найденный кусок заменён пробелами: места остальных кусков не сдвигаются. */
  function blank(s, start, length) { return s.slice(0, start) + new Array(length + 1).join(' ') + s.slice(start + length); }

  /** Все совпадения re (с флагом g) в work: each(m) получает совпадение, кусок стирается.
      group — номер группы, которую стирать (по умолчанию всё совпадение). */
  function cut(work, re, each, group) {
    var found = [], m;
    re.lastIndex = 0;
    while ((m = re.exec(work))) {
      var part = group ? m[group] : m[0];
      found.push({ m: m, start: m.index + m[0].lastIndexOf(part), length: part.length });
      if (!m[0].length) re.lastIndex++;
    }
    found.forEach(function (f) { each(f.m, f.start); work = blank(work, f.start, f.length); });
    return work;
  }

  var GOST = /(?:ГОСТ|GOST)\s*(Р\s*)?(\d+(?:\.\d+)?)(?:\s*[-–]\s*(\d{1,4}))?/gi;
  // Марка стали: С245, С 345, 09Г2С, 10ХСНД, Ст3сп
  var GRADES = [
    new RegExp('(?:^|[^' + CYR + '\\w])([СC]\\s?\\d{3}(?:[А-ЯЁ]\\d?)?)(?![\\d' + CYR + '])', 'g'),
    new RegExp('(?:^|[^' + CYR + '\\w-])(\\d{2}[ГХСНДТЮФ]\\d?[ГХСНДТЮФ][А-ЯЁ\\d]*)(?![\\d' + CYR + '])', 'g'),
    new RegExp('(?:^|[^' + CYR + '])((?:сталь|ст)\\.?\\s?\\d{1,2}(?:\\s?(?:сп|пс|кп)\\d?)?)(?![\\d' + CYR + '])', 'gi')
  ];
  // Класс арматуры: А500С, A400, А-III — марка, а не размер
  var REBAR_CLASS = new RegExp('(?:^|[^' + CYR + '\\w])([АA]\\s?-?\\s?(?:\\d{3}[СC]?|I{1,3}V?|IV))(?![\\d' + CYR + '\\w])', 'g');
  // Знак диаметра перед числом: Ø12, ф12, d12
  var DIAMETER = new RegExp('(^|[^' + CYR + '\\w])(?:[фФdD]\\.?|[Øø⌀])\\s*(?=\\d)', 'g');
  var DATE =/\d{1,2}\.\d{1,2}\.\d{2,4}/g;
  var ROW_NUMBER = /^\s*(?:№\s*)?\d{1,3}\s*[.)]?\s+(?=[А-ЯЁа-яёA-Za-z])/;
  var PARENS = /\([^()]*\)/g;
  var BY_PIECE = new RegExp('по\\s*(' + NUM + ')\\s*м(?![' + CYR + '])\\.?', 'gi');
  var PURE_LENGTH = new RegExp('^\\(\\s*(' + NUM + ')(?:\\s*[-–—]\\s*(' + NUM + '))?\\s*(?:м\\.?\\s?п|п\\.?\\s?м|мп|пм|м)\\.?\\s*\\)$', 'i');
  // Хлыст без скобок перед количеством: «6 м.п.», «6–12 м»
  var BARE_LENGTH = new RegExp('(^|\\s)(' + NUM + ')(?:\\s*[-–—]\\s*(' + NUM + '))?\\s*(?:м\\.?\\s?п|п\\.?\\s?м|мп|пм|м)(?![' + CYR + '])\\.?', 'gi');
  var LENGTH_WORD =new RegExp('длин(?:ой|а)\\s*(' + NUM + ')\\s*(мм|м)(?![' + CYR + '])\\.?', 'gi');
  var QTY_AFTER = new RegExp('(' + NUM + ')\\s*(' + UNIT + ')(?![' + CYR + '])\\.?[\\s.,;]*$', 'i');
  var QTY_BEFORE = new RegExp('(?:^|[^' + CYR + '])(' + UNIT + ')(?![' + CYR + '])\\.?\\s+(' + NUM + ')[\\s.,;]*$', 'i');
  var DIMS = new RegExp(NUM + '(?:' + BY + NUM + ')*', 'g');

  /** Количество в конце строки: «— 24 м», «2,253 т.», «10 шт.» или колонками «м ⇥ 12». */
  function findQty(work) {
    var m = QTY_AFTER.exec(work);
    if (m) return { qty: num(m[1]), unit: unitOf(m[2]), start: m.index, length: m[0].length };
    m = QTY_BEFORE.exec(work);
    if (m) {
      var start = m.index + m[0].indexOf(m[1]);
      return { qty: num(m[2]), unit: unitOf(m[1]), start: start, length: m[0].length - (start - m.index) };
    }
    return null;
  }

  /** Числа размера по группам: «16 1,5*3» → [[16], [1.5, 3]]. */
  function dimGroups(area) {
    var groups = [];
    (area.match(DIMS) || []).forEach(function (g) { groups.push(g.split(new RegExp(BY)).map(num)); });
    return groups;
  }

  // Размер по сортаменту: { size — как в названии, key — для калькулятора, params } или null
  var SIZES = {
    // Номер и серия: «30Б2», «40Ш1», «35К1,5», «20» (с уклоном полок). ГОСТ балки в строке —
    // масса по нему, а не по ГОСТу по умолчанию (у 30Б2 по ГОСТ 26020-83 она другая)
    beam: function (area, ctx) {
      var m = /(\d{1,3})\s?([ДдБбШшКкСсМмBbKkCcMm]{1,2})?(\d{1,2}(?:,5)?)?(?![\d\wА-ЯЁа-яё])/.exec(area);
      if (!m) return null;
      var letters = (m[2] || '').toUpperCase().replace(/B/g, 'Б').replace(/K/g, 'К').replace(/C/g, 'С').replace(/M/g, 'М');
      var size = m[1] + letters + (m[3] || '');
      var gost = BEAM_GOSTS.filter(function (g) { return ctx.gosts.indexOf(g) >= 0; })[0];
      return { size: size, params: { size: size, gost: gost } };
    },
    channel: function (area) {
      var m = /(\d{1,2}(?:[.,]5)?)\s?(а)?\s?([УуПп])?(?![А-ЯЁа-яё\d])/.exec(area);
      if (!m) return null;
      var size = m[1].replace(',', '.') + (m[2] ? 'а' : '') + (m[3] ? m[3].toUpperCase() : '');
      // «Швеллер 16» — с уклоном (У) или параллельными гранями (П)? Не угадываем
      return { size: commaText(size), key: size, note: m[3] ? null : 'не указана серия швеллера (У или П)' };
    },
    pipe: function (area) {
      var d = dimGroups(area)[0];
      if (d && d.length === 3) { var prof = SIZES['pipe-prof'](area); prof.kind = 'pipe-prof'; return prof; }
      if (!d || d.length !== 2) return null;
      return { size: d.map(commaText).join('×'), params: { d: d[0], s: d[1] } };
    },
    // По Ду («Ду 20», «20») или наружному Ø («26,8»), серия — по стенке или словом
    vgp: function (area, ctx) {
      var d = dimGroups(area.replace(/Ду\.?\s*/gi, ' '))[0];
      if (!d || d.length > 2) return null;
      var row = VGP.sizes.filter(function (x) { return x.du === String(d[0]); })[0] ||
        VGP.sizes.filter(function (x) { return x.d === d[0]; })[0];
      var written = { size: d.map(commaText).join('×') };
      if (!row) { written.note = NO_SIZE; return written; }
      var series = -1;
      VGP_SERIES_WORDS.forEach(function (re, i) { if (series < 0 && re.test(ctx.line)) series = i; });
      if (d.length === 2) series = row.walls.indexOf(d[1]);
      if (series < 0) {
        written.note = d.length === 2 ? NO_SIZE : 'не указана стенка или серия трубы ВГП';
        return written;
      }
      return { size: row.du + '×' + commaText(row.walls[series]),
        params: { du: row.du, series: VGP.series[series][0], zinc: ctx.zinc } };
    },
    angle: function (area, ctx) {
      var d = dimGroups(area)[0];
      if (!d || d.length < 2 || d.length > 3) return null;
      if (d.length === 2) d = [d[0], d[0], d[1]];
      var equal = d[0] === d[1];
      var size = equal ? d[0] + '×' + d[2] : d.join('×');
      var said = ctx.match[1] && ctx.match[1].toLowerCase();
      // «равнополочный 100×63» или «неравнополочный 50×50» — противоречие: не угадываем, какой
      var conflict = said && (said === 'равнополочн') !== equal;
      return { size: commaText(size).replace(/\./g, ','), key: size, type: equal ? 'angle' : 'angle-uneq',
        note: conflict ? 'размер не сходится с видом уголка' : null };
    },
    'pipe-prof': function (area) {
      var d = dimGroups(area)[0];
      if (!d || d.length < 2 || d.length > 3) return null;
      if (d.length === 2) d = [d[0], d[0], d[1]]; // «120*4» — квадратная 120×120×4
      return { size: d.map(commaText).join('×'), params: { a: d[0], b: d[1], s: d[2] } };
    },
    rebar: function (area) {
      var d = dimGroups(area)[0];
      return d && d.length === 1 ? { size: commaText(d[0]), key: String(d[0]) } : null;
    },
    round: function (area) {
      var d = dimGroups(area)[0];
      return d && d.length === 1 ? { size: commaText(d[0]), params: { d: d[0] } } : null;
    },
    square: function (area) { // «20» или «20х20»
      var d = dimGroups(area)[0];
      return d && (d.length === 1 || d.length === 2 && d[0] === d[1]) ? { size: commaText(d[0]), params: { a: d[0] } } : null;
    },
    hex: function (area) { // размер под ключ
      var d = dimGroups(area)[0];
      return d && d.length === 1 ? { size: commaText(d[0]), params: { s: d[0] } } : null;
    },
    strip: function (area) { // ширина × толщина в любом порядке
      var d = dimGroups(area)[0];
      if (!d || d.length !== 2) return null;
      var b = Math.max(d[0], d[1]), t = Math.min(d[0], d[1]);
      return { size: commaText(b) + '×' + commaText(t), params: { b: b, t: t } };
    },
    sheet: function (area) {
      var g = dimGroups(area), d;
      if (g[0] && g[0].length === 3) d = g[0];
      else if (g[0] && g[0].length === 1) d = g[1] && g[1].length === 2 ? [g[0][0]].concat(g[1]) : g[0];
      if (!d) return null;
      // Ширина и длина листа — в метрах; больше 20 — значит, написаны в миллиметрах
      var wl = d.slice(1).map(function (x) { return x > 20 ? x / 1000 : x; });
      return { size: commaText(d[0]) + ' мм' + (wl.length ? ' ' + wl.map(commaText).join('×') : ''),
        params: { t: d[0], w: wl[0], l: wl[1] } };
    }
  };

  var NO_SIZE = 'размера нет в калькуляторе веса';

  /** Масса 1 м, кг, или одного листа — по калькулятору веса; размера в нём нет → null. */
  function weightOf(kind, s) {
    try {
      if (kind.id === 'sheet') return s.params.w ? Calc.sheetKg(s.params.t, s.params.w, s.params.l) : null;
      if (kind.id === 'angle') return Calc.kgPerMeter(s.type, { size: s.key });
      if (s.params) return Calc.kgPerMeter(kind.id, s.params);
      return Calc.kgPerMeter(kind.id, { size: s.key });
    } catch (e) { return null; }
  }

  /** Строка письма → позиция или null, если сортамент не узнан. tons — точные тонны или null. */
  function parseLine(line) {
    var work = line.replace(DATE, function (d) { return new Array(d.length + 1).join(' '); });
    var lead = ROW_NUMBER.exec(work);
    if (lead) work = blank(work, 0, lead[0].length);
    var start = work.search(/\S/), kind = null;
    for (var i = 0; i < KINDS.length && !kind && start >= 0; i++) {
      var km = KINDS[i].re.exec(work.slice(start));
      if (km) kind = { id: KINDS[i].id, name: KINDS[i].name, zinc: KINDS[i].zinc, match: km, end: start + km[0].length };
    }
    if (!kind) return null;
    work = blank(work, 0, kind.end);

    var gosts = [], grades = [];
    work = cut(work, GOST, function (m) {
      var g = 'ГОСТ ' + (m[1] ? 'Р ' : '') + m[2] + (m[3] ? '-' + m[3] : '');
      if (gosts.indexOf(g) < 0) gosts.push(g);
    });
    (kind.id === 'rebar' ? [REBAR_CLASS] : []).concat(GRADES).forEach(function (re) {
      work = cut(work, re, function (m) {
        // «С 245» и латинские A, C — к одному написанию, остальное — как в письме
        var g = m[1].replace(/^[СC]\s+(?=\d)/, 'С').replace(/^A/, 'А').replace(/^C/, 'С').replace(/(\d)C$/, '$1С');
        if (grades.indexOf(g) < 0) grades.push(g);
      }, 1);
    });

    // Длина хлыста: «по 12 м» в скобках или «(12м)», «(6-12м)» до количества
    var byPiece = null, pure = [];
    work = cut(work, BY_PIECE, function (m) { if (byPiece === null) byPiece = { from: num(m[1]) }; });
    work = cut(work, PARENS, function (m, at) {
      var p = PURE_LENGTH.exec(m[0]);
      if (p) pure.push({ at: at, from: num(p[1]), to: p[2] ? num(p[2]) : null });
    });
    var q = findQty(work);
    if (q) work = blank(work, q.start, q.length);
    var end = q ? q.start : work.length;
    var length = byPiece;
    work = cut(work, LENGTH_WORD, function (m) {
      if (!length) length = { from: m[2].toLowerCase() === 'мм' ? num(m[1]) / 1000 : num(m[1]) };
    });
    if (!length) length = pure.filter(function (p) { return p.at < end; })[0] || null;
    // У листа «1,5×3 м» — размер, а не хлыст
    if (!length && kind.id !== 'sheet') {
      BARE_LENGTH.lastIndex = 0;
      var bare = BARE_LENGTH.exec(work);
      if (bare && bare.index < end) {
        length = { from: num(bare[2]), to: bare[3] ? num(bare[3]) : null };
        work = blank(work, bare.index + bare[1].length, bare[0].length - bare[1].length);
      }
    }

    var area = work.slice(kind.end, end).replace(/(\d)\s*мм\.?/g, '$1 ').replace(DIAMETER, '$1 ');
    var zinc = !!kind.zinc && /оцинк/i.test(line);
    var s = SIZES[kind.id](area, { match: kind.match, line: line, zinc: zinc, gosts: gosts });
    if (!s) return null;
    if (s.kind) kind = kindById(s.kind);
    var name = kind.name + (zinc ? ' ' + kind.zinc : '') + ' ' + s.size;

    var pos = { kind: kind.id, key: kind.id + (zinc ? '-zinc' : '') + ':' + s.size, name: name,
      qty: q ? q.qty : null, unit: q ? q.unit : null,
      length: length && !length.to ? length.from : null,
      lengthText: length ? commaText(length.from) + (length.to ? '–' + commaText(length.to) : '') + ' м' : null,
      grade: grades.length ? grades.join(', ') : null, gost: gosts.length ? gosts.join(', ') : null,
      tons: null, note: null };
    var w = weigh(kind, s, q, pos.length);
    pos.tons = w.tons;
    pos.note = w.note;
    return pos;
  }

  /** Тонны позиции и пометка, почему вес не определён или в чём сомнение. Размер не узнан
      точно — вес не угадываем; но тонны из письма — как есть, вес известен и так. */
  function weigh(kind, s, q, length) {
    var kg = s.note ? null : weightOf(kind, s);
    var doubt = s.note || (kg === null ? NO_SIZE : null);
    if (!q) return { tons: null, note: 'не указано количество' };
    if (q.unit === 'т') return { tons: q.qty, note: doubt };
    if (doubt) return { tons: null, note: doubt };
    if (kind.id === 'sheet') {
      return q.unit === 'м' ? { tons: null, note: 'лист считается в штуках или тоннах' } : { tons: kg * q.qty / 1000, note: null };
    }
    if (q.unit === 'м') return { tons: kg * q.qty / 1000, note: null };
    if (q.unit === 'лист') return { tons: null, note: 'в листах считается только лист' };
    if (length === null) return { tons: null, note: 'уточните длину хлыста' };
    return { tons: kg * length * q.qty / 1000, note: null };
  }

  var api = { parseLine: parseLine };
  if (isNode) module.exports = api;
  else root.ParseCore = api;
})(this);
