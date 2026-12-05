/* Ядро помощника менеджера: состояние заявки → всё, что видит менеджер.
   Без зависимостей кроме калькулятора веса и настроек: работает в браузере
   (window.HelperCore) и в Node (module.exports) для тестов. */
(function (root) {
  'use strict';

  var isNode = typeof module !== 'undefined' && module.exports;
  var Calc = isNode ? require('./calc-core.js') : root.CalcCore;
  var DEFAULTS = isNode ? require('./helper-settings.js') : root.HelperSettings;

  function num(s) { return parseFloat(String(s).replace(',', '.')); }
  function round3(x) { return Math.round(x * 1000) / 1000; }

  /** Число, как его набирает менеджер: «80 000», «3,65». Пусто или мусор → null. */
  function amount(v) {
    if (v === null || v === undefined) return null;
    var s = String(v).replace(/[\s ]/g, '').replace(',', '.');
    if (!/^\d+(\.\d+)?$/.test(s)) return null;
    var x = parseFloat(s);
    return x > 0 ? x : null;
  }

  // «Двутавр 30Б2 (12м) — 24 м»
  var BEAM = /^(?:двутавр|балка)\s+(\S+)(?:\s*\(\s*(\d+(?:[.,]\d+)?)\s*м\.?\s*\))?\s*[—–-]\s*(\d+(?:[.,]\d+)?)\s*м\.?$/i;

  /** Строка письма → позиция. Не узнали строку или размера нет в калькуляторе — «не распознано». */
  function parseLine(line) {
    var unknown = { status: 'unrecognized', key: null, name: null, source: line,
      length: null, qty: null, unit: null, exactTons: null };
    var m = line.match(BEAM);
    if (!m) return unknown;
    var kgm;
    try { kgm = Calc.kgPerMeter('beam', { size: m[1] }); } catch (e) { return unknown; }
    var qty = num(m[3]);
    return {
      status: 'ok', key: 'beam:' + m[1], name: 'Двутавр ' + m[1], source: line,
      length: m[2] ? num(m[2]) : null, qty: qty, unit: 'м',
      exactTons: kgm * qty / 1000
    };
  }

  /** Состояние заявки → строки, тонны, вход в РБ без НДС, BYN. */
  function evaluate(state) {
    var cfg = Object.assign({}, DEFAULTS, state.settings);
    var prices = state.prices || {};
    var rate = amount(state.rate);
    var rows = [], tons = 0, sum = 0;
    String(state.text || '').split(/\r?\n/).forEach(function (raw) {
      var line = raw.trim();
      if (!line) return;
      var p = parseLine(line);
      var row = {
        status: p.status, key: p.key, name: p.name, source: p.source,
        length: p.length, qty: p.qty, unit: p.unit,
        tons: p.exactTons === null ? null : round3(p.exactTons),
        price: p.key ? amount(prices[p.key]) : null, entryPerTon: null, sum: null
      };
      if (p.exactTons !== null) tons += p.exactTons;
      if (p.exactTons !== null && row.price !== null && rate !== null) {
        var perTon = row.price / cfg.vatDivisor * (rate / cfg.rateScale);
        var rowSum = perTon * p.exactTons;
        row.entryPerTon = Math.round(perTon);
        row.sum = Math.round(rowSum);
        sum += rowSum;
      }
      rows.push(row);
    });
    return { rows: rows, rate: rate, totals: { tons: round3(tons), sum: Math.round(sum) } };
  }

  var api = { evaluate: evaluate };
  if (isNode) module.exports = api;
  else root.HelperCore = api;
})(this);
