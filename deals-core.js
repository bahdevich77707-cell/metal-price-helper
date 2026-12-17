/* Экран снабжения «СП дешевле прайса МС»: каждая позиция спецпредложения → аналог в прайсе Металл Сервиса
   (то же правило совпадения, что у заявки, MatchCore.mcFor) → выгода в ₽ и %, вход в BYN у обеих цен.
   Отбор (правила Андрея 2026-12-15): объём от dealsMinTons, выгода от dealsMinBenefitPct % от цены МС,
   лист — только ходовой толщины и стандартного раскроя. Скрытое не выбрасывается: у строки причина,
   страница может показать всё. Без аналога — «не с чем сравнить», дельта не выдумывается.
   Работает в браузере (window.DealsCore, рядом match-core.js и helper-core.js) и в Node. */
(function (root) {
  'use strict';

  var isNode = typeof module !== 'undefined' && module.exports;
  var Match = isNode ? require('./match-core.js') : root.MatchCore;
  var Helper = isNode ? require('./helper-core.js') : root.HelperCore;
  var DEFAULTS = isNode ? require('./helper-settings.js') : root.HelperSettings;

  // Ходовые толщины листа меньше 1 мм и дробные — остальные ходовые целые от 1 до 120 мм
  var COMMON_THIN = [0.5, 0.8, 1.2, 1.5, 1.8];
  var MAX_THICKNESS = 120;
  // Нестандартный раскрой от 1,5×3 и больше — предлагаем с пометкой; меньше — скрыт
  var MIN_CUT = [1.5, 3];

  function round1(x) { return Math.round(x * 10) / 10; }
  function round2(x) { return Math.round(x * 100) / 100; }
  function numOf(s) { return parseFloat(String(s).replace(',', '.')); }
  function commaNum(x) { return String(x).replace('.', ','); }

  /** Толщина листа, мм → ходовая ли она */
  function commonThickness(t) {
    if (COMMON_THIN.indexOf(t) >= 0) return true;
    return t >= 1 && t <= MAX_THICKNESS && Math.abs(t - Math.round(t)) < 1e-9;
  }

  // Раскрой в одном виде: меньшая сторона первой — «6×1,5» = «1,5×6»
  function sides(cut) {
    var n = String(cut).split(/[×xх*]/).map(numOf);
    return n.length === 2 && !isNaN(n[0]) && !isNaN(n[1]) ? n.sort(function (a, b) { return a - b; }) : null;
  }
  function cutText(n) { return n.map(function (x) { return commaNum(Math.round(x * 1000) / 1000); }).join('×'); }

  /** Лист СП: толщина и раскрой (правила Андрея 2026-12-15) → { hidden, notes, cutOffer, cutStd, asStd }.
      Чёрный лист без раскроя — как стандартный, с пометкой; раскрой от 1,5×3 — сравнивается и со
      стандартным листом МС (asStd — позиция с раскроем стандарта), раскрой меньше — скрыт */
  function sheetInfo(sp) {
    var out = { hidden: [], notes: [], cutOffer: null, cutStd: null, asStd: null };
    var m = /^sheet[^:]*:(\S+) мм$/.exec(sp.key || '');
    if (!m) return out;
    var t = numOf(m[1]);
    if (!commonThickness(t)) out.hidden.push('неходовая толщина ' + commaNum(t) + ' мм');
    var black = !/^sheet-zinc/.test(sp.key) && (sp.metal || 'steel') === 'steel' && sp.variant !== 'zinc';
    var std = black ? Match.standardCut(t) : null;
    if (!std) return out;
    var asStd = {};
    for (var k in sp) if (Object.prototype.hasOwnProperty.call(sp, k)) asStd[k] = sp[k];
    asStd.cut = std;
    if (!sp.cut) {
      out.cutStd = std;
      out.asStd = asStd;
      out.notes.push('в СП раскрой не указан — уточните у поставщика; сравнили со стандартным ' + std);
      return out;
    }
    var n = sides(sp.cut), have = n ? cutText(n) : String(sp.cut);
    if (have === std) return out;
    out.cutOffer = have;
    out.cutStd = std;
    if (n && n[0] >= MIN_CUT[0] && n[1] >= MIN_CUT[1]) {
      out.asStd = asStd;
      out.notes.push('раскрой отличается от стандарта: в СП ' + have + ', стандарт ' + std);
    } else {
      out.hidden.push('раскрой ' + have + ' меньше ' + cutText(MIN_CUT));
    }
    return out;
  }

  /** Вход за тонну, BYN, с доставкой: процент от входа (в среднем на 20 т) — dealsDeliveryPct */
  function entryOf(price, rate, cfg) {
    var e = Helper.entryByn(price, rate, cfg);
    return e === null ? null : round2(e * (1 + (cfg.dealsDeliveryPct || 0) / 100));
  }

  function setting(opts, name, cfgName, cfg) {
    return opts[name] !== undefined && opts[name] !== null ? opts[name] : cfg[cfgName];
  }

  /** sources (SourcesCore.summary: offers, mc), курс BYN за rateScale RUB (или null), настройки и
      opts { minTons, minPct, supplier } → { rows, suppliers, counts }. Строки: показанные первыми —
      сначала объём от dealsPriorityTons, внутри — по выгоде; дальше скрытые, у каждой причина */
  function build(sources, rate, cfg, opts) {
    cfg = cfg || DEFAULTS;
    opts = opts || {};
    var minTons = setting(opts, 'minTons', 'dealsMinTons', cfg);
    var minPct = setting(opts, 'minPct', 'dealsMinBenefitPct', cfg);
    var priorityTons = cfg.dealsPriorityTons;
    var mc = Match.mcIndex((sources && sources.mc) || []);
    var suppliers = [];
    var rows = ((sources && sources.offers) || []).map(function (sp, i) {
      var src = sp.source || {};
      var label = src.label || 'СП';
      if (suppliers.indexOf(label) < 0) suppliers.push(label);
      var sheet = sheetInfo(sp);
      // Лист без раскроя — только как стандартный; нестандартный — сначала такой же в МС, иначе стандартный
      // Позиция без марки сравнивается как рядовая сталь с пометкой (решение Андрея 2026-12-17: у СП Металлоторга почти нет марок)
      var ASSUME = { assumeOrdinary: true };
      var found = sheet.asStd && !sp.cut ? Match.mcFor(sheet.asStd, mc, ASSUME) : Match.mcFor(sp, mc, ASSUME);
      if (!found.mc && sheet.asStd && sp.cut) found = Match.mcFor(sheet.asStd, mc, ASSUME);
      var row = {
        id: i, text: sp.text || sp.name || '', supplier: label, date: src.date || null, tons: sp.tons,
        price: sp.price, mcPrice: null, mcText: null, diffRub: null, pct: null,
        entryOffer: entryOf(sp.price, rate, cfg), entryMc: null, diffByn: null,
        cutOffer: sheet.cutOffer, cutStd: sheet.cutStd,
        priority: false, shown: true, hidden: [], notes: sheet.notes.slice(), gradeAssumed: null
      };
      if (found.mc && found.assumed) {
        row.gradeAssumed = found.assumed;
        row.notes.push('марка в СП не указана — сравнено ' + (/^Ст/.test(found.assumed) ? 'со ' : 'с ') + found.assumed + ', уточните у поставщика');
      }
      if (found.mc) {
        row.mcPrice = found.mc.price;
        row.mcText = found.mc.text || found.mc.name || '';
        row.diffRub = round2(row.mcPrice - row.price);
        row.pct = round1(row.diffRub / row.mcPrice * 100);
        row.entryMc = entryOf(row.mcPrice, rate, cfg);
        if (row.entryMc !== null && row.entryOffer !== null) row.diffByn = round2(row.entryMc - row.entryOffer);
        if (row.diffRub / row.mcPrice * 100 < minPct) row.hidden.push('выгода меньше ' + commaNum(minPct) + '%');
      } else {
        row.hidden.push('не с чем сравнить: ' + found.reason);
      }
      if (sp.tons === null || sp.tons === undefined) row.notes.push('остаток не указан');
      else if (sp.tons < minTons) row.hidden.push('меньше ' + commaNum(minTons) + ' т');
      else row.priority = sp.tons >= priorityTons;
      row.hidden = row.hidden.concat(sheet.hidden);
      if (opts.supplier && opts.supplier !== label) row.hidden.push('другой поставщик');
      if (src.stale) row.notes.push('СП старое');
      if (src.expired) row.notes.push('срок СП истёк' + (src.validTo ? ' (до ' + src.validTo.split('-').reverse().join('.') + ')' : ''));
      if (sp.special) row.notes.push(sp.special);
      row.shown = row.hidden.length === 0;
      return row;
    });
    rows.sort(function (a, b) {
      if (a.shown !== b.shown) return a.shown ? -1 : 1;
      if (a.priority !== b.priority) return a.priority ? -1 : 1;
      var x = a.pct === null ? -Infinity : a.pct, y = b.pct === null ? -Infinity : b.pct;
      if (x !== y) return y - x;
      return a.id - b.id;
    });
    suppliers.sort();
    return {
      rows: rows, suppliers: suppliers,
      counts: {
        total: rows.length,
        shown: rows.filter(function (r) { return r.shown; }).length,
        compared: rows.filter(function (r) { return r.mcPrice !== null; }).length
      }
    };
  }

  var api = { build: build, commonThickness: commonThickness };
  if (isNode) module.exports = api;
  else root.DealsCore = api;
})(this);
