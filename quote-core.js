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
  var MARKET_NOTE = 'Цены ПСМ (Промстрой металл) — самовывоз со склада в Минске, без доставки, с надбавкой за малый объём; от 0,8–1 т у ПСМ скидка (размер в прайсе не указан). Сарыарка — самовывоз из Минска, предоплата 100%';

  /** Цена клиенту, сумма, НДС и всего — из входа, тонн и наценки; entry или tons нет → всё null. Общее для
      обычной строки и объединённой (Андрей 2026-12-21). */
  function priceOf(entry, tons, pct, cfg, vatPct) {
    var out = { price: null, why: null, sum: null, vat: null, total: null };
    if (entry === null) return out;
    out.price = clientPrice(entry, pct, cfg.quoteRoundTo);
    var raw = Math.round(entry * (100 + pct) * 1e4) / 1e6;
    out.why = 'Вход ' + H.numText(entry) + ' + ' + H.numText(pct) + ' % = ' + H.numText(round2(raw)) + ' → ' + H.numText(out.price) + ' BYN/т';
    if (tons !== null) out.sum = round2(out.price * tons);
    if (out.sum !== null) { out.vat = vatOf(out.sum, vatPct); out.total = round2(out.sum + out.vat); }
    return out;
  }

  /** Сетка: цена клиенту за м², сумма — по площади (Андрей, 2026-12-22). Вход и цена — BYN/м², вверх до quoteRoundM2 (копейка). */
  function priceOfM2(entryM2, area, pct, cfg, vatPct) {
    var out = { price: null, why: null, sum: null, vat: null, total: null };
    if (entryM2 === null || entryM2 === undefined) return out;
    var step = cfg.quoteRoundM2 || 0.01, raw = entryM2 * (100 + pct) / 100;
    out.price = Math.round(Math.ceil(Math.round(raw / step * 1e6) / 1e6) * step * 1e4) / 1e4;
    out.why = 'Вход ' + H.numText(round2(entryM2)) + ' + ' + H.numText(pct) + ' % = ' + H.numText(round2(raw)) + ' → ' + H.numText(out.price) + ' BYN/м²';
    if (area !== null && area !== undefined) out.sum = round2(out.price * area);
    if (out.sum !== null) { out.vat = vatOf(out.sum, vatPct); out.total = round2(out.sum + out.vat); }
    return out;
  }

  /** Ориентир рынка (Промстрой) для строки или объединённой позиции: сравнение с ценой клиенту. Только на
      экране, в печатное КП не идёт. */
  function marketOf(name, market, price, loaded, taken) {
    var d = taken ? null : market && price !== null ? Math.round((price - market) / market * 1000) / 10 : null;
    return { market: market, marketDiffPct: d, marketAbove: d !== null && d > 0,
      marketText: market === null ? (loaded === false ? name + ': прайс не загружен' : name + ': такой позиции в прайсе нет')
        : name + ' ' + H.numText(Math.round(market)) + ' BYN/т' + (taken ? ' — ' + (name === 'ПСМ' ? 'взят' : 'взята') + ' в расчёт' : d === null ? '' : ' · мы ' + (d > 0 ? '▲ на ' + H.numText(d) + ' % дороже'
          : d < 0 ? '▼ на ' + H.numText(-d) + ' % дешевле' : 'по той же цене')) };
  }

  // Сарыарка делает трубы: у другого металла её строка — только если позиция в прайсе нашлась (лист)
  var TUBES = { pipe: true, 'pipe-prof': true, vgp: true };
  function saryarkaOf(row, price, opts) {
    var total = row && row.saryarka ? row.saryarka.total : null;
    if (!row || total === null && !TUBES[row.kind]) return { saryarkaText: null, saryarkaAbove: false };
    var m = marketOf('Сарыарка', total, price, opts.saryarkaLoaded, takenFrom(row, 'Сарыарка'));
    return { saryarkaText: m.marketText, saryarkaAbove: m.marketAbove };
  }
  /** Биржа БУТБ рядом с ПСМ (Андрей 2026-12-24): ориентир рынка РБ, только на экране. Сравнивается позиция того же объёма —
      от 20 т котировка BM (крупные партии), меньше — итоги (мелкие); нужного вида торгов нет — другой, с пометкой. Оплата — отсрочка
      (у нас по умолчанию оплата после поставки), её нет — что есть; остальные оплаты — рядом. Несколько строк биржи — сравнение с нижней */
  var EXCHANGE_NONE = { exchange: null, exchangeDiffPct: null, exchangeAbove: false, exchangeText: null };
  function exchangeOf(row, price, tons) {
    var x = row && row.exchange;
    if (!x || !x.segs || !x.segs.length) return EXCHANGE_NONE;
    var want = tons !== null && tons !== undefined && tons >= 20 ? 'bm' : 'results';
    var seg = x.segs.filter(function (g) { return g.type === want; })[0] || x.segs[0];
    var p = seg.pays.filter(function (q) { return q.payment === 'Отсрочка'; })[0] || seg.pays[0];
    if (!p) return EXCHANGE_NONE;
    var d = price !== null && price !== undefined ? Math.round((price - p.from) / p.from * 1000) / 10 : null;
    var num = function (v) { return H.numText(Math.round(v)); };
    var head = 'Биржа БУТБ ' + p.date.slice(8, 10) + '.' + p.date.slice(5, 7) + ' (' + seg.label + ', ' + p.payment.toLowerCase() +
      (seg.type !== want ? '; ' + (want === 'bm' ? 'от 20 т' : 'до 20 т') + ' сделок нет' : '') + ') ' +
      num(p.from) + (p.to !== p.from ? '–' + num(p.to) : '') + ' BYN/т' +
      seg.pays.filter(function (q) { return q !== p; }).map(function (q) { return '; ' + q.payment.toLowerCase() + ' ' + num(q.from); }).join('') +
      (x.stale ? ' · торги устарели' : '');
    return { exchange: p.from, exchangeDiffPct: d, exchangeAbove: d !== null && d > 0,
      exchangeText: head + (d === null ? '' : ' · мы ' + (d > 0 ? '▲ на ' + H.numText(d) + ' % дороже' : d < 0 ? '▼ на ' + H.numText(-d) + ' % дешевле' : 'по той же цене')) };
  }
  function takenFrom(row, label) { return !!row && row.priceFrom === 'local' && row.priceInfo.sourceLabel === label; }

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
    // Наценка, цена клиенту, сумма и рынок — общее для обычной строки и объединённой (Андрей 2026-12-21).
    // available/reason/included задаёт вызывающий код: у объединённой строки они всегда «доступна»,
    // у обычной — как решит reasonOf (веса может не быть, а цена за тонну при этом всё равно посчитана)
    var rowFor = function (id, name, tons, entry, mine, marketTotal, source) {
      var own = parsePct(mine.markup), bad = own !== null && isNaN(own);
      var pct = own === null || bad ? orderPct : own;
      // Сетка — в м²: вход, цена и количество за м², сумма по площади; вес остаётся для ставки доставки
      var m2 = source && source.mesh && source.mesh.kgM2 && source.areaM2 !== null && source.areaM2 !== undefined && entry !== null && source.entryPerM2 !== null && source.entryPerM2 !== undefined ? source : null;
      var pr = m2 ? priceOfM2(m2.entryPerM2, m2.areaM2, pct, cfg, vatPct) : priceOf(entry, tons, pct, cfg, vatPct);
      var mk = marketOf('ПСМ', marketTotal, pr.price, opts.marketLoaded, takenFrom(source, 'Промстрой'));
      return Object.assign({ id: id, name: name, tons: tons, entry: entry,
        markupInput: str(mine.markup), markupPct: pct, markupOwn: own !== null && !bad, markupBad: bad,
        low: pct < cfg.quoteMinMarkupPct, lowText: pct < cfg.quoteMinMarkupPct ? LOW : null,
        // Прибыль (Андрей 2026-12-19) — от прихода: (цена клиенту − вход) × тонны, без НДС; клиент её не видит
        profit: pr.sum !== null ? round2(m2 ? (pr.price - m2.entryPerM2) * m2.areaM2 : (pr.price - entry) * tons) : null,
        perM2: !!m2, area: m2 ? m2.areaM2 : null, entryM2: m2 ? m2.entryPerM2 : null }, pr, mk, m2 ? { saryarkaText: null, saryarkaAbove: false } : saryarkaOf(source, pr.price, opts),
        m2 ? EXCHANGE_NONE : exchangeOf(source, pr.price, tons));
    };
    var rows = (result.rows || []).filter(function (row) { return row.metal && !row.deleted && !row.lotsParent; }).map(function (row) {
      var reason = reasonOf(row);
      var entry = reason === 'нет цены' || reason === 'нет курса' ? null : row.entryPerTon;
      var mine = q.rows[row.id] || {};
      var x = rowFor(row.id, H.positionName(row), row.tons, entry, mine, row.market ? row.market.total : null, row);
      x.available = reason === null;
      x.reason = reason;
      x.included = reason === null && !mine.off;
      x.rowNo = row.no;
      x.qtyText = row.qty === null ? '' : H.numText(row.qty) + ' ' + unitText(row.qty, row.unit);
      x.expiredNote = row.expiredNote || null;
      x.gradeNote = row.gradeNote || null;
      x.pickNote = row.pickNote && !row.pickMissing ? row.pickNote : null;
      // Количество в КП — тонны; просили в других единицах — это видно в названии
      // Сетка — в КП в м² (количество и цена за м²), «в заявке» не пишем; остальное — тонны и «(в заявке: 120 м)»
      x.printName = x.name + (!x.perM2 && row.unit && row.unit !== 'т' && row.qty !== null ? ' (в заявке: ' + x.qtyText.trim() + ')' : '');
      x.merged = false;
      x.memberIds = null;
      x.mergeCandidate = null;
      return x;
    });

    // Объединение одинаковых позиций (Андрей 2026-12-21): клиент заказал то же самое (марка, раскрой, толщина — то
    // есть то же название в КП) несколькими строками заявки — обычно из-за разных партий/СП с разной ценой. В КП это
    // одна позиция: тонны складываются, вход — среднее, взвешенное по тоннам каждой строки (так общая стоимость не
    // меняется от того, что было несколько строк), наценку менеджер ставит уже на объединённую позицию.
    var byId = {};
    rows.forEach(function (r) { byId[r.id] = r; });
    var mergedOut = [], usedIds = {};
    rows.forEach(function (r) {
      if (usedIds[r.id]) return;
      var group = q.merged.filter(function (g) { return g.indexOf(r.id) >= 0; })[0];
      var members = group && group.every(function (id) { return byId[id] && byId[id].available && !byId[id].perM2 && byId[id].name === r.name; })
        ? group.map(function (id) { return byId[id]; }) : null;
      if (!members) { mergedOut.push(r); return; }
      members.forEach(function (m) { usedIds[m.id] = true; });
      var ids = members.map(function (m) { return m.id; });
      var tons = round3(members.reduce(function (s, m) { return s + m.tons; }, 0));
      var entry = round2(members.reduce(function (s, m) { return s + m.entry * m.tons; }, 0) / tons);
      var mergedId = 'm' + ids.join(',');
      // Надбавка ПСМ за малый объём — по сумме тонн: клиент берёт всё вместе (Андрей 2026-12-21)
      var marketRow = (result.rows || []).filter(function (row) { return ids.indexOf(row.id) >= 0 && row.market; })[0];
      var marketTotal = marketRow ? H.marketTotalFor(marketRow.market, tons, cfg.psmetSurcharges) : null;
      // Объединены строки разных поставщиков — «взята в расчёт» верно, только если у всех один
      var sourceRows = (result.rows || []).filter(function (row) { return ids.indexOf(row.id) >= 0; });
      var sameSource = sourceRows.every(function (row) { return row.priceFrom === sourceRows[0].priceFrom && (row.priceInfo || {}).sourceLabel === (sourceRows[0].priceInfo || {}).sourceLabel; });
      var x = rowFor(mergedId, r.name, tons, entry, q.rows[mergedId] || {}, marketTotal, sameSource ? sourceRows[0] : Object.assign({}, sourceRows[0], { priceFrom: null }));
      x.available = true;
      x.reason = null;
      x.included = !(q.rows[mergedId] || {}).off;
      // Номер в заголовке и в подписи — один и тот же (Андрей 2026-12-21: видел «2+4+5…» в заголовке и «№№ 1, 3, 4…»
      // в подписи — номер строки (id) на единицу меньше отображаемого номера позиции (rowNo), принял за то, что
      // объединились разные позиции). Везде — rowNo, как в таблице «Позиции»; внутренний id — только в data-unmerge
      var rowNos = members.map(function (m) { return m.rowNo; });
      x.rowNo = rowNos.join('+');
      x.qtyText = 'объединено ' + members.length + ' строк заявки: №№ ' + rowNos.join(', ');
      x.expiredNote = members.map(function (m) { return m.expiredNote; }).filter(Boolean)[0] || null;
      x.gradeNote = members.map(function (m) { return m.gradeNote; }).filter(Boolean)[0] || null;
      x.pickNote = members.map(function (m) { return m.pickNote; }).filter(Boolean)[0] || null;
      x.printName = x.name;
      x.merged = true;
      x.memberIds = ids;
      x.mergeCandidate = null;
      mergedOut.push(x);
    });
    rows = mergedOut;

    // Подсказка «можно объединить»: та же позиция (точное совпадение названия в КП) встречается больше одного раза,
    // ещё не объединена и идёт в КП — у каждой такой строки видно, с чем и сколько тонн получится вместе
    var byName = {};
    // Партии из СП (id «0.3») не объединяются: каждая — своя строка КП (Андрей 2026-12-23)
    rows.forEach(function (r) { if (!r.merged && !r.perM2 && r.available && r.included && Number.isInteger(r.id)) (byName[r.name] = byName[r.name] || []).push(r); });
    Object.keys(byName).forEach(function (name) {
      var group = byName[name];
      if (group.length < 2) return;
      var ids = group.map(function (r) { return r.id; }), tons = round3(group.reduce(function (s, r) { return s + r.tons; }, 0));
      group.forEach(function (r) { r.mergeCandidate = { ids: ids, tons: tons }; });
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

  /** Состояние КП из памяти устройства или истории: строки, флаг off, объединения.
      id строки — число; id объединённой строки — «m» и id исходных строк через запятую («m9,10»),
      своя наценка и флаг «не в КП» у неё хранятся под этим же ключом. */
  function clean(q) {
    var out = { markup: '', days: '', number: '', to: '', payment: '', delivery: '', rows: {}, merged: [] };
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
        // «0.3» — партия из СП (Андрей 2026-12-23)
        if (!/^(?:\d+(?:\.\d+)?|m\d+(?:,\d+)+)$/.test(id) || !isPlain(r)) return;
        var c = {};
        if (r.off === true) c.off = true;
        if (typeof r.markup === 'string') c.markup = r.markup;
        out.rows[id] = c;
      });
    }
    // Объединённые группы (Андрей 2026-12-21): каждая — ≥2 разных целых id строк; один и тот же id дважды
    // (повреждённое состояние) — вторая группа с ним отбрасывается
    var seen = {};
    if (Array.isArray(q.merged)) {
      q.merged.forEach(function (g) {
        if (!Array.isArray(g)) return;
        var ids = g.filter(function (id) { return Number.isInteger(id) && id >= 0; });
        ids = ids.filter(function (id, i) { return ids.indexOf(id) === i; }).sort(function (a, b) { return a - b; });
        if (ids.length < 2 || ids.some(function (id) { return seen[id]; })) return;
        ids.forEach(function (id) { seen[id] = true; });
        out.merged.push(ids);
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
