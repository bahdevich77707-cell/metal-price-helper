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

  function round1(x) { return Math.round(x * 10) / 10; }
  function round2(x) { return Math.round(x * 100) / 100; }
  function numOf(s) { return parseFloat(String(s).replace(',', '.')); }
  function commaNum(x) { return String(x).replace('.', ','); }

  /** Толщина листа, мм → ходовая ли она */
  function commonThickness(t) {
    if (COMMON_THIN.indexOf(t) >= 0) return true;
    return t >= 1 && t <= MAX_THICKNESS && Math.abs(t - Math.round(t)) < 1e-9;
  }

  /** Чёрный лист: толщина и раскрой стандартны? → причины скрыть */
  function sheetFlags(sp) {
    var out = [];
    var m = /^sheet[^:]*:(\S+) мм$/.exec(sp.key || '');
    if (!m) return out;
    var t = numOf(m[1]);
    if (!commonThickness(t)) out.push('неходовая толщина ' + commaNum(t) + ' мм');
    var black = !/^sheet-zinc/.test(sp.key) && (sp.metal || 'steel') === 'steel' && sp.variant !== 'zinc';
    var std = black ? Match.standardCut(t) : null;
    if (std && sp.cut && sp.cut !== std) out.push('нестандартный раскрой ' + sp.cut);
    return out;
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
      var found = Match.mcFor(sp, mc);
      var row = {
        id: i, text: sp.text || sp.name || '', supplier: label, date: src.date || null, tons: sp.tons,
        price: sp.price, mcPrice: null, mcText: null, diffRub: null, pct: null,
        entryOffer: Helper.entryByn(sp.price, rate, cfg), entryMc: null, diffByn: null,
        priority: false, shown: true, hidden: [], notes: []
      };
      if (found.mc) {
        row.mcPrice = found.mc.price;
        row.mcText = found.mc.text || found.mc.name || '';
        row.diffRub = round2(row.mcPrice - row.price);
        row.pct = round1(row.diffRub / row.mcPrice * 100);
        row.entryMc = Helper.entryByn(row.mcPrice, rate, cfg);
        if (row.entryMc !== null && row.entryOffer !== null) row.diffByn = round2(row.entryMc - row.entryOffer);
        if (row.diffRub / row.mcPrice * 100 < minPct) row.hidden.push('выгода меньше ' + commaNum(minPct) + '%');
      } else {
        row.hidden.push('не с чем сравнить: ' + found.reason);
      }
      if (sp.tons === null || sp.tons === undefined) row.notes.push('остаток не указан');
      else if (sp.tons < minTons) row.hidden.push('меньше ' + commaNum(minTons) + ' т');
      else row.priority = sp.tons >= priorityTons;
      row.hidden = row.hidden.concat(sheetFlags(sp));
      if (opts.supplier && opts.supplier !== label) row.hidden.push('другой поставщик');
      if (src.stale) row.notes.push('СП старое');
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
