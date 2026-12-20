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

  var MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];

  /** «ГГГГ-ММ-ДД» → «17 декабря 2026 г.». */
  function dateLong(iso) {
    var d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
    return d ? (+d[3]) + ' ' + MONTHS[d[2] - 1] + ' ' + d[1] + ' г.' : '';
  }

  var ONES = [['', ''], ['один', 'одна'], ['два', 'две'], ['три', 'три'], ['четыре', 'четыре'], ['пять', 'пять'], ['шесть', 'шесть'],
    ['семь', 'семь'], ['восемь', 'восемь'], ['девять', 'девять']];
  var TEENS = ['десять', 'одиннадцать', 'двенадцать', 'тринадцать', 'четырнадцать', 'пятнадцать', 'шестнадцать', 'семнадцать', 'восемнадцать', 'девятнадцать'];
  var TENS = ['', '', 'двадцать', 'тридцать', 'сорок', 'пятьдесят', 'шестьдесят', 'семьдесят', 'восемьдесят', 'девяносто'];
  var HUNDREDS = ['', 'сто', 'двести', 'триста', 'четыреста', 'пятьсот', 'шестьсот', 'семьсот', 'восемьсот', 'девятьсот'];

  /** Слово по числу: 1 рубль, 2 рубля, 5 рублей; 11–14 — всегда третья форма. */
  function plural(n, forms) {
    var d = n % 10, h = n % 100;
    return d === 1 && h !== 11 ? forms[0] : d >= 2 && d <= 4 && (h < 12 || h > 14) ? forms[1] : forms[2];
  }

  /** Тройка цифр (0–999) словами; fem — женский род (тысяча: «одна», «две»). */
  function triple(n, fem) {
    var out = [HUNDREDS[Math.floor(n / 100)]], rest = n % 100;
    if (rest >= 10 && rest < 20) out.push(TEENS[rest - 10]);
    else { out.push(TENS[Math.floor(rest / 10)]); out.push(ONES[rest % 10][fem ? 1 : 0]); }
    return out.filter(Boolean).join(' ');
  }

  /** Сумма BYN прописью: «Девять тысяч семьсот пятьдесят четыре рубля 80 копеек». Копейки — цифрами, как в образце КП. */
  function moneyWords(amount) {
    var cents = Math.round(Math.abs(amount) * 100), rub = Math.floor(cents / 100), kop = cents % 100;
    var parts = [];
    [[1e6, null, ['миллион', 'миллиона', 'миллионов']], [1e3, true, ['тысяча', 'тысячи', 'тысяч']]].forEach(function (g) {
      var n = Math.floor(rub / g[0]) % 1000;
      if (n) parts.push(triple(n, g[1]) + ' ' + plural(n, g[2]));
    });
    var low = rub % 1000;
    if (low) parts.push(triple(low, false));
    var words = parts.length ? parts.join(' ') : 'ноль';
    return words.charAt(0).toUpperCase() + words.slice(1) + ' ' + plural(rub, ['рубль', 'рубля', 'рублей']) + ' ' +
      (kop < 10 ? '0' : '') + kop + ' ' + plural(kop, ['копейка', 'копейки', 'копеек']);
  }

  /** НДС с суммы по ставке, до копейки; считается в целых копейках — 0,05 × 20 % = 0,01 без хвоста. */
  function vatOf(sum, pct) { return Math.round(Math.round(sum * 100) * pct / 100) / 100; }

  /** Почему позиция не может идти в КП; null — может. */
  function reasonOf(row) {
    if (row.price === null || row.price === undefined) return 'нет цены';
    if (row.entryPerTon === null || row.entryPerTon === undefined) return 'нет курса';
    if (row.tons === null) return 'нет веса';
    return null;
  }

  /** Результат evaluate + состояние КП → всё, что видит менеджер, и лист КП для печати.
      opts: { client, today «ГГГГ-ММ-ДД», settings }. */
  var MARKET_NOTE = 'Цены ПСМ (Промстрой металл) — самовывоз со склада в Минске, без доставки, с надбавкой за малый объём; от 0,8–1 т у ПСМ скидка (размер в прайсе не указан)';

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

    var vatPct = typeof cfg.quoteVatPct === 'number' ? cfg.quoteVatPct : 20;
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
        expiredNote: row.expiredNote || null, gradeNote: row.gradeNote || null, pickNote: row.pickNote && !row.pickMissing ? row.pickNote : null };
      if (x.entry !== null) {
        x.price = clientPrice(x.entry, pct, cfg.quoteRoundTo);
        var raw = Math.round(x.entry * (100 + pct) * 1e4) / 1e6;
        x.why = 'Вход ' + H.numText(x.entry) + ' + ' + H.numText(pct) + ' % = ' + H.numText(round2(raw)) + ' → ' + H.numText(x.price) + ' BYN/т';
      }
      if (x.price !== null && x.tons !== null) x.sum = round2(x.price * x.tons);
      if (x.sum !== null) { x.vat = vatOf(x.sum, vatPct); x.total = round2(x.sum + x.vat); }
      // Прибыль строки (Андрей 2026-12-19) — от прихода: (цена клиенту − вход) × тонны, без НДС; клиент её не видит
      x.profit = x.sum !== null && x.entry !== null ? round2((x.price - x.entry) * x.tons) : null;
      // Ориентир рынка (Андрей 2026-12-20): Промстрой с надбавкой за объём, самовывоз; сравнение с нашей ценой клиенту без НДС.
      // Только на экране — в печатное КП не идёт
      x.market = row.market ? row.market.total : null;
      x.marketDiffPct = x.market && x.price !== null ? Math.round((x.price - x.market) / x.market * 1000) / 10 : null;
      // Подпись под позицией при галочке «Сравнить с ПСМ» (Андрей 2026-12-20: колонку справа не видно без прокрутки)
      x.marketAbove = x.marketDiffPct !== null && x.marketDiffPct > 0;
      var d = x.marketDiffPct;
      x.marketText = x.market === null ? 'ПСМ: такой позиции в прайсе нет'
        : 'ПСМ ' + H.numText(Math.round(x.market)) + ' BYN/т' + (d === null ? '' : ' · мы ' + (d > 0 ? '▲ на ' + H.numText(d) + ' % дороже'
          : d < 0 ? '▼ на ' + H.numText(-d) + ' % дешевле' : 'по той же цене'));
      // Количество в КП — тонны; просили в других единицах — это видно в названии
      x.printName = x.name + (row.unit && row.unit !== 'т' && row.qty !== null ? ' (в заявке: ' + x.qtyText.trim() + ')' : '');
      return x;
    });

    var items = rows.filter(function (x) { return x.included; }).map(function (x, i) { return Object.assign({ no: i + 1 }, x); });
    var tons = 0, sum = 0, vat = 0, profit = 0;
    items.forEach(function (x) { tons += x.tons; sum += x.sum; vat += x.vat; profit += x.profit; });
    var low = items.filter(function (x) { return x.low; }).length;
    var marketCount = items.filter(function (x) { return x.market !== null; }).length;
    var marketAbove = items.filter(function (x) { return x.marketDiffPct !== null && x.marketDiffPct > 0; }).length;
    if (low) warnings.push('Наценка ниже минимальной (' + H.numText(cfg.quoteMinMarkupPct) + ' %) у ' + low + ' поз.');
    // Цена в КП из СП с истёкшим сроком: клиенту её не отдать, пока поставщик не подтвердил (текст — из ядра помощника)
    var expiredItems = items.filter(function (x) { return x.expiredNote; });
    if (expiredItems.length) warnings.push(expiredItems[0].expiredNote + ' — в КП у ' + expiredItems.length + ' поз.');
    var noGrade = items.filter(function (x) { return x.gradeNote; }).length;
    if (noGrade) warnings.push('Марка в СП не указана — в КП у ' + noGrade + ' поз. цена как для рядовой стали; подтвердите марку у поставщика');
    // Курс не свежий: НБРБ не ответил, цена в КП посчитана по сохранённому на устройстве
    var rateInfo = result.rateInfo;
    if (rateInfo && rateInfo.source === 'nbrb-saved') {
      warnings.push('Цена в КП посчитана по сохранённому курсу НБРБ на ' + rateInfo.saved.date + ' — НБРБ не ответил; обновите курс до отправки клиенту');
    }
    // Менеджер сам выбрал предложение, которое не совпадает с заявкой точно (другой раскрой, ориентир): подтвердить до отправки
    var analogItems = items.filter(function (x) { return /^Взят аналог марки/.test(x.pickNote || ''); }).length;
    if (analogItems) warnings.push('В КП ' + analogItems + ' поз. по аналогу марки — марка клиента указана, цена по аналогу: подтвердите замену с клиентом');
    var pickedItems = items.filter(function (x) { return x.pickNote && !/^Взят аналог марки/.test(x.pickNote); }).length;
    if (pickedItems) warnings.push('Цена в КП взята из вручную выбранного предложения, отличающегося от заявки (другой раскрой, ориентир и т. п.) — в КП у ' + pickedItems + ' поз. — подтвердите у поставщика');
    var client = str(opts.client).trim();
    if (!client) warnings.push('Клиент не указан — впишите его в поле «Клиент» у заявки');
    var left = rows.filter(function (x) { return !x.available; }).length;
    if (left) warnings.push('Не идут в КП (нет цены, курса или веса): ' + left + ' поз.');

    var totalSum = round2(sum), totalVat = round2(vat), grand = round2(totalSum + totalVat);
    var terms = cfg.quoteTerms || {};
    var to = q.to.trim() || (client ? 'Руководителю ' + client : '');
    return { rows: rows, items: items, totals: { tons: round3(tons), sum: totalSum, vat: totalVat, total: grand, count: items.length,
      // Маржа — доля прибыли в сумме продажи без НДС, %
      profit: round2(profit), margin: totalSum ? Math.round(profit / totalSum * 1000) / 10 : null, marketCount: marketCount, marketAbove: marketAbove },
      marketNote: marketCount ? MARKET_NOTE : null,
      // «№» менеджер иногда вписывает сам — в шапке КП он уже есть, не двоим
      vatPct: vatPct, number: q.number.trim().replace(/^(?:№|No\.?)\s*/i, ''), to: to, payment: q.payment.trim() || str(terms.payment), delivery: q.delivery.trim() || str(terms.delivery),
      dateLong: dateLong(today), sumWords: moneyWords(grand), vatWords: moneyWords(totalVat), footer: cfg.quoteFooter || [],
      markupPct: orderPct, markupBad: markupBad, minMarkupPct: cfg.quoteMinMarkupPct, days: days,
      date: dayText(today), validUntil: dayText(today, days),
      daysText: days + ' ' + daysWord(days),
      validText: 'действительно до ' + dayText(today, days) + ' (' + days + ' ' + daysWord(days) + ')', client: client, company: cfg.company, note: NOTE,
      warnings: warnings, ready: items.length > 0 };
  }

  /** Состояние КП из памяти устройства или истории: только строки и флаг off, id строки — число. */
  function clean(q) {
    var out = { markup: '', days: '', number: '', to: '', payment: '', delivery: '', rows: {} };
    if (!isPlain(q)) return out;
    out.markup = str(q.markup);
    out.days = str(q.days);
    out.number = str(q.number);
    out.to = str(q.to);
    out.payment = str(q.payment);
    out.delivery = str(q.delivery);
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

  /**
   * Имя файла КП (Андрей, 2026-12-18: КП скачивается файлом, менеджер отправляет его сам — из Битрикса, The Bat, почты в браузере).
   * Браузер берёт имя PDF из заголовка страницы: «КП 010935 Стройтрест 18.12.2026». Знаки, которые Windows не пускает в имя, убраны.
   * q — результат build (number, client, date).
   */
  function fileName(q) {
    var tidy = function (s) { return String(s || '').replace(/[\\/]/g, '-').replace(/[:*?"<>|]/g, '').replace(/\s+/g, ' ').trim(); };
    var head = ['КП', tidy(q.number).replace(/^№\s*/, '')].filter(Boolean).join(' ');
    var date = String(q.date || ''), client = tidy(q.client);
    var room = 120 - head.length - date.length - 2;
    if (client.length > room) client = client.slice(0, Math.max(0, room)).trim();
    return [head, client, date].filter(Boolean).join(' ');
  }

  var api = { build: build, clean: clean, clientPrice: clientPrice, moneyWords: moneyWords, dateLong: dateLong, fileName: fileName };
  if (isNode) module.exports = api;
  else root.QuoteCore = api;
})(this);
