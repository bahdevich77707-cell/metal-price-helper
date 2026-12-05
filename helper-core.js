/* Ядро помощника менеджера: состояние заявки → всё, что видит менеджер.
   Зависит только от своих файлов: калькулятора веса и настроек. Работает в браузере
   (window.HelperCore) и в Node (module.exports) для тестов. */
(function (root) {
  'use strict';

  var isNode = typeof module !== 'undefined' && module.exports;
  var Calc = isNode ? require('./calc-core.js') : root.CalcCore;
  var DEFAULTS = isNode ? require('./helper-settings.js') : root.HelperSettings;

  function round3(x) { return Math.round(x * 1000) / 1000; }

  /** Число из строки письма, уже проверенное регуляркой: «24», «11,7». */
  function decimalFromLine(s) { return parseFloat(s.replace(',', '.')); }

  /** Число, как его вписывает менеджер: «80 000», «3,65». Пусто, ноль или мусор → null. */
  function parseInput(v) {
    if (v === null || v === undefined) return null;
    var s = String(v).replace(/[\s ]/g, '').replace(',', '.');
    if (!/^\d+(\.\d+)?$/.test(s)) return null;
    var x = parseFloat(s);
    return x > 0 ? x : null;
  }

  function isBlank(v) { return v === null || v === undefined || String(v).trim() === ''; }

  // «Двутавр 30Б2 (12м) — 24 м»
  var BEAM = /^(?:двутавр|балка)\s+(\S+)(?:\s*\(\s*(\d+(?:[.,]\d+)?)\s*м\.?\s*\))?\s*[—–-]\s*(\d+(?:[.,]\d+)?)\s*м\.?$/i;

  /** Строка, которую помощник не понял: показываем как есть, в расчёт не идёт. */
  function unrecognizedRow(line) {
    return { status: 'unrecognized', key: null, name: null, source: line, length: null,
      qty: null, unit: null, tons: null, price: null, entryPerTon: null, sum: null };
  }

  /** Строка письма → строка таблицы и точные тонны (null, если строку не узнали
      или размера нет в калькуляторе веса). */
  function parseLine(line) {
    var m = line.match(BEAM);
    if (!m) return { row: unrecognizedRow(line), exactTons: null };
    var size = m[1].toUpperCase();
    var kgPerMeter;
    try { kgPerMeter = Calc.kgPerMeter('beam', { size: size }); }
    catch (e) { return { row: unrecognizedRow(line), exactTons: null }; }
    var qty = decimalFromLine(m[3]);
    var exactTons = kgPerMeter * qty / 1000;
    var row = unrecognizedRow(line);
    row.status = 'ok';
    row.key = 'beam:' + size;
    row.name = 'Двутавр ' + size;
    row.length = m[2] ? decimalFromLine(m[2]) : null;
    row.qty = qty;
    row.unit = 'м';
    row.tons = round3(exactTons);
    return { row: row, exactTons: exactTons };
  }

  /** Состояние заявки → строки, тонны, вход в РБ без НДС, BYN, предупреждения. */
  function evaluate(state) {
    var cfg = Object.assign({}, DEFAULTS, state.settings);
    var prices = state.prices || {};
    var rate = parseInput(state.rate);
    var rows = [], tons = 0, sum = 0, recognized = 0, priced = 0;

    String(state.text || '').split(/\r?\n/).forEach(function (raw) {
      var line = raw.trim();
      if (!line) return;
      var parsed = parseLine(line), row = parsed.row;
      rows.push(row);
      if (parsed.exactTons === null) return;
      recognized++;
      tons += parsed.exactTons;
      row.price = parseInput(prices[row.key]);
      if (row.price === null || rate === null) return;
      var perTon = row.price / cfg.vatDivisor * (rate / cfg.rateScale);
      var rowSum = perTon * parsed.exactTons;
      row.entryPerTon = Math.round(perTon);
      row.sum = Math.round(rowSum);
      sum += rowSum;
      priced++;
    });

    var warnings = [];
    if (isBlank(state.rate)) warnings.push('Впишите курс НБРБ');
    else if (rate === null) warnings.push('Курс не похож на число — пример: 3,65');
    else if (priced < recognized) warnings.push('Без цены ' + (recognized - priced) + ' поз. — цену уточнить у снабжения');

    return {
      rows: rows, rate: rate, warnings: warnings,
      totals: { tons: round3(tons), sum: Math.round(sum), recognized: recognized, priced: priced }
    };
  }

  var api = { evaluate: evaluate };
  if (isNode) module.exports = api;
  else root.HelperCore = api;
})(this);
