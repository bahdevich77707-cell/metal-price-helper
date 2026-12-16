/* КП клиенту: результат помощника (HelperCore.evaluate) и решения менеджера → коммерческое предложение.
   Цена клиенту = вход в РБ строки (BYN/т, уже с доставкой) + наценка %, до quoteRoundTo BYN/т; всё без НДС.
   Наценка — на всю заявку, у позиции можно поставить свою; ниже минимальной — разрешено, но подсвечено.
   Менеджер отмечает, какие позиции идут в КП. Страница только показывает и печатает то, что вернуло ядро.
   Состояние КП { markup, days, rows: { id: { off, markup } } } хранится в заявке (order.quote) — и в истории.
   Браузер: window.QuoteCore, Node: module.exports. */
(function (root) {
  'use strict';

  var isNode = typeof module !== 'undefined' && module.exports;
  var DEFAULTS = isNode ? require('./helper-settings.js') : root.HelperSettings;
  var H = isNode ? require('./helper-core.js') : root.HelperCore;

  var isPlain = function (x) { return !!x && typeof x === 'object' && !Array.isArray(x); };
  var str = function (x) { return typeof x === 'string' ? x : ''; };
  var round2 = function (x) { return Math.round(x * 100) / 100; };
  var round3 = function (x) { return Math.round(x * 1000) / 1000; };

  var NOTE = 'Цены указаны без НДС, ориентировочные. Окончательная цена и наличие подтверждаются при заказе.';
  var LOW = 'ниже минимальной наценки';

  /** Наценка, как её пишет менеджер: «10», «12,5». Пусто → null (берётся общая), не число → NaN. */
  function parsePct(v) {
    var s = str(v).replace(/[\s %]/g, '').replace(',', '.');
    if (!s) return null;
    return /^\d+(\.\d+)?$/.test(s) ? parseFloat(s) : NaN;
  }

  /** Цена клиенту, BYN/т: вход + наценка, вверх до step BYN — наценка не опускается ниже заданной
      (решено Андреем 2026-12-15). Сначала до 1e-6 — чтобы 2 300 × 1,1 = 2 530 не стало 2 530,000…1 → 2 540 */
  function clientPrice(entry, pct, step) {
    var raw = Math.round(entry * (100 + pct) * 1e4) / 1e6;
    return Math.ceil(Math.round(raw / step * 1e6) / 1e6) * step;
  }

  /** «ГГГГ-ММ-ДД» + n дней → «ДД.ММ.ГГГГ». */
  function dayText(iso, plus) {
    var d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
    var t = new Date(Date.UTC(+d[1], d[2] - 1, +d[3] + (plus || 0)));
    var two = function (n) { return (n < 10 ? '0' : '') + n; };
    return two(t.getUTCDate()) + '.' + two(t.getUTCMonth() + 1) + '.' + t.getUTCFullYear();
  }

  function localToday() {
    var now = new Date(), two = function (n) { return (n < 10 ? '0' : '') + n; };
    return now.getFullYear() + '-' + two(now.getMonth() + 1) + '-' + two(now.getDate());
  }

  /** 1 лист, 2 листа, 5 листов; прочие единицы — как есть. */
  function unitText(qty, unit) {
    if (unit !== 'лист') return unit || '';
    var n = Math.abs(qty), d = n % 10, h = n % 100;
    if (n !== Math.floor(n)) return 'листа';
    return d === 1 && h !== 11 ? 'лист' : d >= 2 && d <= 4 && (h < 12 || h > 14) ? 'листа' : 'листов';
  }

  /** 1 день, 3 дня, 5 дней. */
  function daysWord(n) {
    var d = n % 10, h = n % 100;
    return d === 1 && h !== 11 ? 'день' : d >= 2 && d <= 4 && (h < 12 || h > 14) ? 'дня' : 'дней';
  }

  /** Почему позиция не может идти в КП; null — может. */
  function reasonOf(row) {
    if (row.price === null || row.price === undefined) return 'нет цены';
    if (row.entryPerTon === null || row.entryPerTon === undefined) return 'нет курса';
    if (row.tons === null) return 'нет веса';
    return null;
  }

  /** Результат evaluate + состояние КП → всё, что видит менеджер, и лист КП для печати.
      opts: { client, today «ГГГГ-ММ-ДД», settings }. */
  function build(result, quote, opts) {
    opts = opts || {};
    var cfg = Object.assign({}, DEFAULTS, opts.settings);
    var q = clean(quote);
    var today = opts.today || localToday();
    var warnings = [];

    var orderPct = parsePct(q.markup), markupBad = orderPct !== null && isNaN(orderPct);
    if (orderPct === null || markupBad) orderPct = cfg.quoteMarkupPct;
    if (markupBad) warnings.push('Наценка заявки не похожа на число — взята ' + H.numText(orderPct) + ' %');

    var days = q.days.trim() ? (/^\d+$/.test(q.days.trim()) ? parseInt(q.days, 10) : 0) : cfg.quoteValidDays;
    if (!(days >= 1)) {
      days = cfg.quoteValidDays;
      warnings.push('Срок действия — целое число дней, от 1; взято ' + days);
    }

    var rows = (result.rows || []).filter(function (row) { return row.metal && !row.deleted; }).map(function (row) {
      var mine = q.rows[row.id] || {};
      var own = parsePct(mine.markup), bad = own !== null && isNaN(own);
      var pct = own === null || bad ? orderPct : own;
      var reason = reasonOf(row);
      var x = { id: row.id, rowNo: row.no, name: H.positionName(row), qtyText: row.qty === null ? '' : H.numText(row.qty) + ' ' + unitText(row.qty, row.unit),
        tons: row.tons, entry: reason === 'нет цены' || reason === 'нет курса' ? null : row.entryPerTon,
        markupInput: str(mine.markup), markupPct: pct, markupOwn: own !== null && !bad, markupBad: bad,
        low: pct < cfg.quoteMinMarkupPct, lowText: pct < cfg.quoteMinMarkupPct ? LOW : null,
        available: reason === null, reason: reason, included: reason === null && !mine.off, price: null, sum: null, why: null,
        expiredNote: row.expiredNote || null, pickNote: row.pickNote && !row.pickMissing ? row.pickNote : null };
      if (x.entry !== null) {
        x.price = clientPrice(x.entry, pct, cfg.quoteRoundTo);
        var raw = Math.round(x.entry * (100 + pct) * 1e4) / 1e6;
        x.why = 'Вход ' + H.numText(x.entry) + ' + ' + H.numText(pct) + ' % = ' + H.numText(round2(raw)) + ' → ' + H.numText(x.price) + ' BYN/т';
      }
      if (x.price !== null && x.tons !== null) x.sum = round2(x.price * x.tons);
      return x;
    });

    var items = rows.filter(function (x) { return x.included; }).map(function (x, i) { return Object.assign({ no: i + 1 }, x); });
    var tons = 0, sum = 0;
    items.forEach(function (x) { tons += x.tons; sum += x.sum; });
    var low = items.filter(function (x) { return x.low; }).length;
    if (low) warnings.push('Наценка ниже минимальной (' + H.numText(cfg.quoteMinMarkupPct) + ' %) у ' + low + ' поз.');
    // Цена в КП из СП с истёкшим сроком: клиенту её не отдать, пока поставщик не подтвердил (текст — из ядра помощника)
    var expiredItems = items.filter(function (x) { return x.expiredNote; });
    if (expiredItems.length) warnings.push(expiredItems[0].expiredNote + ' — в КП у ' + expiredItems.length + ' поз.');
    // Курс не свежий: НБРБ не ответил, цена в КП посчитана по сохранённому на устройстве
    var rateInfo = result.rateInfo;
    if (rateInfo && rateInfo.source === 'nbrb-saved') {
      warnings.push('Цена в КП посчитана по сохранённому курсу НБРБ на ' + rateInfo.saved.date + ' — НБРБ не ответил; обновите курс до отправки клиенту');
    }
    // Менеджер сам выбрал предложение, которое не совпадает с заявкой точно (другой раскрой, ориентир): подтвердить до отправки
    var pickedItems = items.filter(function (x) { return x.pickNote; }).length;
    if (pickedItems) warnings.push('Цена в КП взята из вручную выбранного предложения, отличающегося от заявки (другой раскрой, ориентир и т. п.) — в КП у ' + pickedItems + ' поз. — подтвердите у поставщика');
    var client = str(opts.client).trim();
    if (!client) warnings.push('Клиент не указан — впишите его в поле «Клиент» у заявки');
    var left = rows.filter(function (x) { return !x.available; }).length;
    if (left) warnings.push('Не идут в КП (нет цены, курса или веса): ' + left + ' поз.');

    return { rows: rows, items: items, totals: { tons: round3(tons), sum: round2(sum), count: items.length },
      markupPct: orderPct, markupBad: markupBad, minMarkupPct: cfg.quoteMinMarkupPct, days: days,
      date: dayText(today), validUntil: dayText(today, days),
      validText: 'действительно до ' + dayText(today, days) + ' (' + days + ' ' + daysWord(days) + ')', client: client, company: cfg.company, note: NOTE,
      warnings: warnings, ready: items.length > 0 };
  }

  /** Состояние КП из памяти устройства или истории: только строки и флаг off, id строки — число. */
  function clean(q) {
    var out = { markup: '', days: '', rows: {} };
    if (!isPlain(q)) return out;
    out.markup = str(q.markup);
    out.days = str(q.days);
    if (isPlain(q.rows)) {
      Object.keys(q.rows).forEach(function (id) {
        var r = q.rows[id];
        if (!/^\d+$/.test(id) || !isPlain(r)) return;
        var c = {};
        if (r.off === true) c.off = true;
        if (typeof r.markup === 'string') c.markup = r.markup;
        out.rows[id] = c;
      });
    }
    return out;
  }

  var api = { build: build, clean: clean, clientPrice: clientPrice };
  if (isNode) module.exports = api;
  else root.QuoteCore = api;
})(this);
