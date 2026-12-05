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

  /** Строка письма → строка таблицы и точные тонны. Тонн нет (null), если строку
      не узнали или размера нет в калькуляторе веса: это металл, вес не определён. */
  function parseLine(line) {
    var m = line.match(BEAM);
    if (!m) return { row: unrecognizedRow(line), exactTons: null };
    var size = m[1].toUpperCase();
    var row = unrecognizedRow(line);
    row.key = 'beam:' + size;
    row.name = 'Двутавр ' + size;
    row.length = m[2] ? decimalFromLine(m[2]) : null;
    row.qty = decimalFromLine(m[3]);
    row.unit = 'м';
    var kgPerMeter;
    try { kgPerMeter = Calc.kgPerMeter('beam', { size: size }); }
    catch (e) { row.status = 'noWeight'; return { row: row, exactTons: null }; }
    var exactTons = kgPerMeter * row.qty / 1000;
    row.status = 'ok';
    row.tons = round3(exactTons);
    return { row: row, exactTons: exactTons };
  }

  /** Ставка доставки BYN/т по тоннажу заявки (как его видит менеджер, 3 знака) и региону,
      и почему она такая. rate: null — ставки нет, доставку уточнить у снабжения. */
  function deliveryFor(tons, region, cfg) {
    var delivery = { region: region, tons: tons, rate: null, reason: null };
    if (region !== 'moscow') { delivery.reason = 'регион не Москва и МО'; return delivery; }
    // От большего порога к меньшему, в каком бы порядке ступени ни лежали в настройках
    var steps = cfg.deliveryRates.slice().sort(function (a, b) { return b.fromTons - a.fromTons; });
    var tonsText = function (x) { return String(x).replace('.', ','); };
    for (var i = 0; i < steps.length; i++) {
      if (tons < steps[i].fromTons) continue;
      delivery.rate = steps[i].rate;
      delivery.reason = 'от ' + tonsText(steps[i].fromTons) + (i ? ' до ' + tonsText(steps[i - 1].fromTons) : '') + ' т';
      return delivery;
    }
    delivery.reason = 'меньше ' + tonsText(steps[steps.length - 1].fromTons) + ' т';
    return delivery;
  }

  /** Ответ api.nbrb.by (RUB, parammode=2) → курс BYN за rateScale RUB и дата «ДД.ММ.ГГГГ».
      Ответ не похож на курс рубля → null. */
  function nbrbRate(resp, cfg) {
    if (!resp || typeof resp !== 'object' || resp.Cur_Abbreviation !== 'RUB') return null;
    var official = resp.Cur_OfficialRate, scale = resp.Cur_Scale;
    var date = /^(\d{4})-(\d{2})-(\d{2})/.exec(resp.Date);
    if (!(official > 0) || !(scale > 0) || !date) return null;
    var rate = Math.round(official / scale * cfg.rateScale * 1e6) / 1e6;
    return { rate: rate, text: String(rate).replace('.', ','), date: date[3] + '.' + date[2] + '.' + date[1] };
  }

  /** Подпись под полем курса: чей курс в расчёте и на какую дату курс НБРБ. */
  function rateLabel(manual, nbrb, noNbrb) {
    if (!manual) return nbrb ? 'Курс НБРБ на ' + nbrb.date : noNbrb || '';
    if (nbrb) return 'Свой курс · НБРБ на ' + nbrb.date + ': ' + nbrb.text;
    return 'Свой курс' + (noNbrb === NBRB_FAILED ? ' · НБРБ не ответил' : '');
  }

  var NBRB_LOADING = 'Загружаем курс НБРБ…';
  var NBRB_FAILED = 'НБРБ не ответил — впишите курс вручную';

  /** Почему курса НБРБ нет — для менеджера. null: запроса к НБРБ не было (тесты, старые состояния).
      Всё, что не похоже на курс рубля, — как отказ НБРБ. */
  function noNbrbText(raw) {
    if (raw === null || raw === undefined) return null;
    return raw === 'loading' ? NBRB_LOADING : NBRB_FAILED;
  }

  /** Состояние заявки → строки, тонны, доставка, вход в РБ без НДС, BYN, предупреждения. */
  function evaluate(state) {
    var cfg = Object.assign({}, DEFAULTS, state.settings);
    var prices = state.prices || {};
    var nbrb = nbrbRate(state.nbrb, cfg);
    var manual = !isBlank(state.rate);
    var noNbrb = nbrb ? null : noNbrbText(state.nbrb);
    var rate = manual ? parseInput(state.rate) : (nbrb && nbrb.rate);
    var rateInfo = {
      source: manual ? 'manual' : nbrb ? 'nbrb' : null,
      nbrbRate: nbrb && nbrb.rate, nbrbText: nbrb && nbrb.text, nbrbDate: nbrb && nbrb.date,
      label: rateLabel(manual, nbrb, noNbrb)
    };
    var rows = [], weighed = [], tons = 0, sum = 0, priced = 0;

    String(state.text || '').split(/\r?\n/).forEach(function (raw) {
      var line = raw.trim();
      if (!line) return;
      var parsed = parseLine(line);
      rows.push(parsed.row);
      if (parsed.exactTons === null) return;
      weighed.push(parsed);
      tons += parsed.exactTons;
    });

    // Ставка доставки зависит от общего тоннажа, поэтому вход считается, когда он известен
    var delivery = deliveryFor(round3(tons), state.region || 'moscow', cfg);
    weighed.forEach(function (parsed) {
      var row = parsed.row;
      row.price = parseInput(prices[row.key]);
      if (row.price === null || rate === null) return;
      var perTon = row.price / cfg.vatDivisor * (rate / cfg.rateScale) + (delivery.rate || 0);
      var rowSum = perTon * parsed.exactTons;
      row.entryPerTon = Math.round(perTon);
      row.sum = Math.round(rowSum);
      sum += rowSum;
      priced++;
    });

    var recognized = weighed.length;
    var warnings = [];
    if (rate === null && !manual) warnings.push(noNbrb || 'Впишите курс НБРБ');
    else if (rate === null) warnings.push('Курс не похож на число — пример: 3,65');
    else if (priced < recognized) warnings.push('Без цены ' + (recognized - priced) + ' поз. — цену уточнить у снабжения');
    var noWeight = rows.filter(function (row) { return row.status === 'noWeight'; }).length;
    if (noWeight) warnings.push('Тоннаж неполный (нет веса у ' + noWeight + ' поз.), ставка доставки может измениться');
    if (delivery.rate === null) warnings.push('Доставку уточнить у снабжения — вход посчитан без доставки');

    return {
      rows: rows, rate: rate, rateInfo: rateInfo, warnings: warnings, delivery: delivery,
      totals: { tons: round3(tons), sum: Math.round(sum), recognized: recognized, priced: priced, noWeight: noWeight }
    };
  }

  var api = { evaluate: evaluate };
  if (isNode) module.exports = api;
  else root.HelperCore = api;
})(this);
