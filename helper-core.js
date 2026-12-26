/* Ядро помощника менеджера: состояние заявки → всё, что видит менеджер.
   Зависит только от своих файлов: ядра разбора (оно — от калькулятора веса), сопоставления с СП и прайсом МС
   (state.sources — то, что отдаёт SourcesCore.summary) и настроек. Работает в браузере
   (window.HelperCore) и в Node (module.exports) для тестов. */
(function (root) {
  'use strict';

  var isNode = typeof module !== 'undefined' && module.exports;
  var Parse = isNode ? require('./parse-core.js') : root.ParseCore;
  var DEFAULTS = isNode ? require('./helper-settings.js') : root.HelperSettings;
  var Market = isNode ? require('./market-core.js') : root.MarketCore;
  var Ntpz = isNode ? require('./ntpz-core.js') : root.NtpzCore;
  var Match = isNode ? require('./match-core.js') : root.MatchCore;
  var Join = isNode ? require('./join-core.js') : root.JoinCore;

  function round3(x) { return Math.round(x * 1000) / 1000; }
  /** До копейки. Каждый шаг расчёта входа округляется так, а следующий считается
      от округлённого — цифры в расчёте по шагам сходятся. */
  function round2(x) { return Math.round(x * 100) / 100; }

  /** Число, как его вписывает менеджер: «80 000», «3,65». Пусто, ноль или мусор → null. */
  function parseInput(v) {
    if (v === null || v === undefined) return null;
    var s = String(v).replace(/[\s ]/g, '').replace(',', '.');
    if (!/^\d+(\.\d+)?$/.test(s)) return null;
    var x = parseFloat(s);
    return x > 0 ? x : null;
  }

  function isBlank(v) { return v === null || v === undefined || String(v).trim() === ''; }

  /** Десятичное число так, как его пишет менеджер: 3.6621 → «3,6621». */
  function commaDecimal(x) { return String(x).replace('.', ','); }

  // Статус строки → подпись для менеджера; у строки, где всё понятно, подписи нет
  // ok — вес посчитан или взят из письма; unsure — тонны из письма, а размер не узнан точно;
  // needLength — штуки без длины хлыста; noWeight — металл, вес которого не определён
  var STATUS_TEXT = { ok: null, unsure: 'неуверенное сопоставление', needLength: 'уточните длину',
    noWeight: 'вес не определён', nonMetal: 'не металл', unrecognized: 'не распознано',
    header: 'шапка таблицы', text: 'текст письма', extra: 'вне расчёта' };

  /** Строка, которую помощник не понял: показываем как есть, в расчёт не идёт. */
  function unrecognizedRow(line) {
    return { status: 'unrecognized', statusText: null, key: null, name: null, source: line, length: null, lengthText: null,
      qty: null, unit: null, grade: null, gost: null, beamGost: null, note: null, tons: null, kg: null,
      price: null, priceInfo: null, hint: null, priceNote: null, entryPerTon: null, entryPerM2: null, priceM2: null, areaM2: null, mesh: null, sum: null, mcLink: null,
      priceFrom: null, market: null, saryarka: null, localOffers: [], ntpz: null, supplierNote: null, offer: null, offerOthers: [], mcPrice: null, mcRange: null, similar: [], matchHint: null, stockNote: null,
      expiredNote: null, gradeNote: null, vatNote: null, variants: [], pickId: null, usedId: null, pickNote: null, pickMissing: false, picked: null, offerName: null,
      no: null, joined: 1, orphanQty: false };
  }

  // Количество — отдельной строкой письма, но чьё оно, неясно (JoinCore не склеивает, а помечает)
  var QTY_ORPHAN = 'похоже на количество, но к позиции не привязано — чьё оно, из письма неясно: впишите количество у нужной позиции';
  var QTY_AMBIGUOUS = 'рядом стоит строка с количеством, но чьё оно — этой позиции или соседней, из письма неясно: впишите количество вручную';

  var UNITS = ['м', 'м²', 'шт', 'лист', 'т'];
  var LINE_EDITS = ['name', 'qty', 'unit', 'length'];

  /** Длина хлыста так, как её показать в поле: «12», «6–12»; нет — пусто. */
  function lengthInputOf(pos) { return pos.lengthText ? pos.lengthText.replace(/ м$/, '') : ''; }

  /** Правка позиции, количества, единицы или длины хлыста → строка, как если бы её так написал
      клиент: «Двутавр 35Б2 С245 ГОСТ 27772-2021 (12 м) — 24 м». Чего менеджер не правил — из
      письма. Правок нет → null. qty без единицы в строку не попадает: unitMissing. */
  function editedLine(line, edit) {
    if (!LINE_EDITS.some(function (f) { return edit[f] !== undefined; })) return null;
    var pos = Parse.parseLine(line);
    var fromLetter = pos && !pos.nonMetal ? pos : {};
    var name = edit.name !== undefined ? String(edit.name).trim() : fromLetter.name || '';
    var qty = edit.qty !== undefined ? parseInput(edit.qty) : fromLetter.qty;
    var unit = edit.unit !== undefined ? edit.unit : fromLetter.unit;
    var typed = edit.length !== undefined ? parseInput(edit.length) : undefined;
    var length = typed === undefined ? lengthInputOf(fromLetter) : typed === null ? '' : commaDecimal(typed);
    // Марка и ГОСТ из письма — про ту позицию: другой сортамент — не про него, а свои марка
    // или ГОСТ в новой позиции главнее (так менеджер и меняет ГОСТ, по которому масса балки)
    var named = Parse.parseLine(name) || {};
    var parts = [name];
    if (named.kind === fromLetter.kind) {
      if (!named.grade && fromLetter.grade) parts.push(fromLetter.grade);
      if (!named.gost && fromLetter.gost) parts.push(fromLetter.gost);
    }
    if (length) parts.push('(' + length + ' м)');
    var unitMissing = !!qty && UNITS.indexOf(unit) < 0;
    if (qty && !unitMissing) parts.push('— ' + commaDecimal(qty) + ' ' + unit);
    return { line: parts.join(' '), qty: qty, unitMissing: unitMissing };
  }

  /** Строка письма и правки менеджера → строка таблицы с тоннами в 3 знака, как их видит
      менеджер: по ним и суммы. Тонн нет (null), если строку не узнали или вес не определён
      (почему — в note): это металл без веса. */
  function parseLine(line, edit, hint) {
    var row = unrecognizedRow(line);
    // Строка таблицы — как её понял заголовок (тонны в последней колонке); в таблице видна исходная
    var text = Parse.tableRow(line, hint);
    var edited = editedLine(text, edit);
    var pos = Parse.parseLine(edited ? edited.line : text);
    if (pos && pos.nonMetal) row.status = 'nonMetal';
    if (!pos || pos.nonMetal) return row;
    ['kind', 'key', 'name', 'length', 'lengthText', 'qty', 'unit', 'grade', 'gost', 'beamGost', 'note', 'kg', 'mesh'].forEach(function (f) { row[f] = pos[f]; });
    // Для подбора по СП и прайсу МС: позиция и строка, как её поняли (нержавейку, бесшовную, оцинковку ключ не различает)
    // Не перечисляется: это не то, что видит менеджер, и строка таблицы с табуляцией не должна отличать строку от такой же в письме
    Object.defineProperty(row, 'want', { value: Object.assign({ text: edited ? edited.line : text }, pos), enumerable: false });
    // Количество вписано без единицы — показываем его и просим единицу, вес не угадываем
    if (edited && edited.unitMissing && pos.qty === null) {
      row.qty = edited.qty;
      row.note = 'выберите единицу количества';
    }
    if (pos.tons === null) {
      row.status = pos.note === Parse.NEED_LENGTH ? 'needLength' : 'noWeight';
      return row;
    }
    row.status = pos.note ? 'unsure' : 'ok';
    row.tons = round3(pos.tons);
    return row;
  }

  /** Ставка доставки BYN/т по тоннажу заявки (как его видит менеджер, 3 знака) и региону,
      и почему она такая. rate: null — ставки нет, доставку уточнить у снабжения. */
  function deliveryFor(tons, region, cfg) {
    var delivery = { region: region, tons: tons, rate: null, reason: null };
    if (region !== 'moscow') { delivery.reason = 'регион не Москва и МО'; return delivery; }
    // От большего порога к меньшему, в каком бы порядке ступени ни лежали в настройках
    var steps = cfg.deliveryRates.slice().sort(function (a, b) { return b.fromTons - a.fromTons; });
    for (var i = 0; i < steps.length; i++) {
      if (tons < steps[i].fromTons) continue;
      delivery.rate = steps[i].rate;
      delivery.reason = 'от ' + commaDecimal(steps[i].fromTons) + (i ? ' до ' + commaDecimal(steps[i - 1].fromTons) : '') + ' т';
      return delivery;
    }
    delivery.reason = 'меньше ' + commaDecimal(steps[steps.length - 1].fromTons) + ' т';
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
    return { rate: rate, text: commaDecimal(rate), date: date[3] + '.' + date[2] + '.' + date[1] };
  }

  // Пока курса НБРБ нет — что сказать менеджеру, по статусу запроса
  var NBRB_WAIT = { loading: 'Загружаем курс НБРБ…', failed: 'НБРБ не ответил — впишите курс вручную' };

  /** Курс в расчёте и всё о нём для поля курса. state.nbrb: нет — запроса к НБРБ не было
      (тесты), 'loading' — ждём, 'failed' — не ответил, иначе ответ api.nbrb.by как есть;
      ответ, не похожий на курс рубля, — как отказ. Свой курс — всё, что вписал менеджер,
      кроме того же числа, что у НБРБ. missing — почему курса нет, null — курс есть. */
  /** Сохранённый на устройстве последний ответ НБРБ { resp, savedAt } → курс, если он годится: ответ похож на курс рубля и
      не старше nbrbSavedMaxDays дней. Иначе null (мусор из памяти устройства не берём). */
  function savedRate(saved, today, cfg) {
    var n = saved && typeof saved === 'object' ? nbrbRate(saved.resp, cfg) : null;
    if (!n) return null;
    var age = daysBetween(n.date.split('.').reverse().join('-'), today);
    return age <= cfg.nbrbSavedMaxDays ? n : null;
  }

  /** Курс НБРБ к прошлому: ответ api.nbrb.by/exrates/rates/dynamics (массив { Date, Cur_OfficialRate } до дня курса nbrb
      включительно) → изменение к последнему курсу, который отличался от сегодняшнего. На выходные НБРБ курс не меняет:
      в понедельник сравнение с пятницей, а не «без изменений» к воскресенью. В истории нет дня курса — null (не с чем
      сверить масштаб: в динамике нет Cur_Scale). dir: 'up' — рубль дороже (вход из РФ дороже), 'down' — дешевле, 'same'. */
  // Курс и его изменение — всегда с одним числом знаков: «0,0630», а не «0,063» рядом с «0,0248»
  function fixedComma(x, digits) { return x.toFixed(digits).replace('.', ','); }

  // Динамика НБРБ → дни по порядку { iso, official } и день курса nbrb; дня курса в ней нет — null
  function nbrbDays(resp, nbrb) {
    if (!nbrb || !Array.isArray(resp)) return null;
    var iso = nbrb.date.split('.').reverse().join('-'), days = [];
    resp.forEach(function (x) {
      var d = x && /^(\d{4}-\d{2}-\d{2})/.exec(x.Date);
      if (d && x.Cur_OfficialRate > 0 && d[1] <= iso) days.push({ iso: d[1], official: x.Cur_OfficialRate });
    });
    days.sort(function (a, b) { return a.iso < b.iso ? -1 : a.iso > b.iso ? 1 : 0; });
    var today = days.filter(function (x) { return x.iso === iso; })[0];
    return today ? { iso: iso, days: days, today: today, factor: nbrb.rate / today.official } : null;
  }

  /** График курса: та же динамика → точки { date «ДД.ММ.ГГГГ», rate } за выбранный период (days из rateChartPeriods,
      не из списка — первый) до дня курса включительно, в BYN за rateScale RUB; меньше двух точек — null (рисовать нечего).
      change — изменение за период: от первой точки к последней. */
  function rateHistory(resp, nbrb, cfg, days) {
    var n = nbrbDays(resp, nbrb);
    if (!n) return null;
    var periods = cfg.rateChartPeriods;
    var period = periods.filter(function (p) { return p.days === days; })[0] || periods[0];
    var from = new Date(utcDay(n.iso) - (period.days - 1) * 86400000).toISOString().slice(0, 10);
    var points = n.days.filter(function (x) { return x.iso >= from; }).map(function (x) {
      return { date: x.iso.slice(8, 10) + '.' + x.iso.slice(5, 7) + '.' + x.iso.slice(0, 4),
        rate: Math.round(x.official * n.factor * 1e6) / 1e6 };
    });
    if (points.length < 2) return null;
    var rates = points.map(function (p) { return p.rate; });
    var first = rates[0], last = rates[rates.length - 1];
    var delta = Math.round((last - first) * 1e4) / 1e4, pct = Math.round((last / first - 1) * 1e4) / 100;
    var sign = delta > 0 ? '+' : delta < 0 ? '−' : '';
    return { days: period.days, label: period.label, points: points, min: Math.min.apply(null, rates), max: Math.max.apply(null, rates),
      change: { dir: delta > 0 ? 'up' : delta < 0 ? 'down' : 'same', delta: delta, pct: pct,
        text: 'с ' + points[0].date + ': ' + (delta === 0 ? 'без изменений'
          : (delta > 0 ? '▲ ' : '▼ ') + sign + fixedComma(Math.abs(delta), 4) + ' (' + sign + fixedComma(Math.abs(pct), 2) + ' %) — рубль '
            + (delta > 0 ? 'дороже' : 'дешевле')) } };
  }

  function rateTrend(resp, nbrb, cfg) {
    var n = nbrbDays(resp, nbrb);
    if (!n) return null;
    var iso = n.iso, days = n.days, today = n.today;
    var factor = n.factor, prev = null, since = iso;
    for (var i = days.length - 1; i >= 0; i--) {
      if (days[i].iso >= iso) continue;
      if (days[i].official !== today.official) { prev = days[i]; break; }
      since = days[i].iso;
    }
    var dm = function (d) { return d.slice(8, 10) + '.' + d.slice(5, 7); };
    if (!prev) return { dir: 'same', text: 'без изменений с ' + dm(since) };
    var prevRate = Math.round(prev.official * factor * 1e6) / 1e6;
    var delta = Math.round((nbrb.rate - prevRate) * 1e4) / 1e4;
    var pct = Math.round((nbrb.rate / prevRate - 1) * 1e4) / 100;
    var dir = delta > 0 ? 'up' : 'down', sign = dir === 'up' ? '+' : '−';
    return { dir: dir, delta: delta, pct: pct, prevRate: prevRate, prevDate: dm(prev.iso),
      text: (dir === 'up' ? '▲ ' : '▼ ') + sign + fixedComma(Math.abs(delta), 4) + ' (' + sign + fixedComma(Math.abs(pct), 2) + ' %) к '
        + dm(prev.iso) + ' (' + fixedComma(prevRate, 4) + ') — рубль ' + (dir === 'up' ? 'дороже' : 'дешевле') };
  }

  function rateFor(state, cfg) {
    var nbrb = nbrbRate(state.nbrb, cfg);
    var status = nbrb ? 'ok' : state.nbrb === 'loading' ? 'loading'
      : state.nbrb === null || state.nbrb === undefined ? null : 'failed';
    var typed = parseInput(state.rate);
    var manual = !isBlank(state.rate) && !(nbrb && typed === nbrb.rate);
    // НБРБ не ответил — последний сохранённый курс (state.nbrbSaved). Пока ответа ждём, его не подставляем
    var saved = !nbrb && status === 'failed' ? savedRate(state.nbrbSaved, state.today || localToday(), cfg) : null;
    var rate = manual ? typed : nbrb ? nbrb.rate : saved ? saved.rate : null;
    var wait = NBRB_WAIT[status] || null;
    var label = !manual ? (nbrb ? 'Курс НБРБ на ' + nbrb.date
      : saved ? 'Курс НБРБ на ' + saved.date + ' — сохранён на этом устройстве: НБРБ сейчас не отвечает' : wait || '')
      : 'Свой курс' + (nbrb ? ' · НБРБ на ' + nbrb.date + ': ' + nbrb.text : status === 'failed' ? ' · НБРБ не ответил' : '');
    var missing = rate !== null ? null : manual ? 'Курс не похож на число — пример: 3,65' : wait || 'Впишите курс НБРБ';
    return { rate: rate, missing: missing, info: {
      source: manual ? 'manual' : nbrb ? 'nbrb' : saved ? 'nbrb-saved' : null, nbrbStatus: status, nbrb: nbrb, saved: saved, label: label,
      // Курс НБРБ к прошлому (state.nbrbDynamics — ответ НБРБ о динамике как есть); нет ответа — null, строка не видна
      trend: rateTrend(state.nbrbDynamics, nbrb, cfg),
      // Курс НБРБ для графика за выбранный период (state.ratePeriod — дней); нет динамики — null, графика нет
      history: rateHistory(state.nbrbDynamics, nbrb, cfg, state.ratePeriod),
      // Подпись красная, когда курса нет и ждать нечего, и когда взят сохранённый, а не свежий
      alert: (rate === null && status !== 'loading') || (!manual && !!saved),
      canRestoreNbrb: manual && nbrb !== null,
      // НБРБ не ответил — можно повторить запрос
      canRetry: status === 'failed'
    } };
  }

  // Откуда цена. vat: цена с НДС России — на делитель НДС делятся только такие.
  // Новый источник (спецпредложение, прайс) — новая строка здесь, расчёт не меняется
  var SOURCES = { 'mc-manual': { label: 'mc.ru вручную', vat: true }, 'offer': { label: 'спецпредложение', vat: true },
    'mc-price': { label: 'прайс МС', vat: true }, 'ntpz': { label: 'НТПЗ', vat: true },
    // Поставщик в Беларуси (ПСМ, Сарыарка): BYN/т без НДС, самовывоз — ни НДС РФ, ни курса, ни доставки из РФ
    'local': { label: 'поставщик в Беларуси', vat: false, byn: true } };

  // Позиция источника → ключ SOURCES
  function sourceOf(item) {
    var t = item.source && item.source.type;
    return t === 'market' ? 'local' : t === 'offer' || t === 'ntpz' ? t : 'mc-price';
  }

  /** «ГГГГ-ММ-ДД» → миллисекунды UTC, или null, если такого дня нет (2026-13-45). */
  function utcDay(iso) {
    var d = typeof iso === 'string' && /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
    if (!d) return null;
    var ms = Date.UTC(+d[1], d[2] - 1, +d[3]);
    return new Date(ms).toISOString().slice(0, 10) === iso ? ms : null;
  }

  /** Цена { value, date «ГГГГ-ММ-ДД», source } как есть или null, если она испорчена:
      из памяти устройства может прийти что угодно. */
  function storedPrice(p) {
    var ok = p && typeof p === 'object' && typeof p.value === 'number' && p.value > 0 &&
      utcDay(p.date) !== null && Object.prototype.hasOwnProperty.call(SOURCES, p.source);
    return ok ? { value: p.value, date: p.date, source: p.source } : null;
  }

  /** Цена позиции в заявке → { value, date, source } или null. Строка — то, что менеджер
      вписал сейчас: цена сегодняшняя, с mc.ru вручную. Объект — цена из памяти,
      которую менеджер подтвердил: со своей датой. */
  function orderPrice(entry, today) {
    if (typeof entry !== 'string') return storedPrice(entry);
    var value = parseInput(entry);
    return value === null ? null : { value: value, date: today, source: 'mc-manual' };
  }

  /** Целое с пробелами между разрядами: 92000 → «92 000» (неразрывный пробел). */
  function groupThousands(x) { return String(Math.round(x)).replace(/\B(?=(\d{3})+$)/g, ' '); }

  /** Число с разрядами и запятой: 65573.77 → «65 573,77» (неразрывный пробел). digits — сколько
      знаков после запятой показать всегда (копейки — 2, тонны — 3); без него — сколько есть. */
  function numText(x, digits) {
    var p = (digits === undefined ? String(x) : x.toFixed(digits)).split('.');
    return groupThousands(+p[0]) + (p[1] ? ',' + p[1] : '');
  }

  var STALE = 'цена устарела, проверьте';
  // Срок из шапки СП истёк, а файл лежит в общей папке: цена показана и идёт в расчёт, но с этим предупреждением
  // (решение Андрея 2026-12-16; текст — дословно из ТЗ)
  var EXPIRED = 'Срок действия, указанный в спецпредложении, истёк. Файл остаётся в общей папке. Необходимо подтвердить актуальность цены у поставщика';

  /** Дней от даты до сегодня, обе «ГГГГ-ММ-ДД». */
  function daysBetween(from, to) { return Math.round((utcDay(to) - utcDay(from)) / 86400000); }

  /** Цена → всё, что о ней видит менеджер. Устарела — старше срока из настроек; у СП возраст файла не считается:
      лежит в общей папке — значит действует. */
  function priceInfo(price, today, cfg) {
    var d = price.date.split('-');
    return { value: price.value, date: price.date, dateText: d[2] + '.' + d[1],
      source: price.source, sourceLabel: price.label || SOURCES[price.source].label, itemText: price.text || null,
      // Белорусские прайсы стареют по своим срокам (Сарыарка меняет цены раз в несколько недель) — их знает SourcesCore
      stale: price.source === 'local' ? !!price.stale : price.source !== 'offer' && daysBetween(price.date, today) > cfg.priceStaleDays };
  }

  /** Цена из памяти → подсказка у поля цены: «92 000, вписана 05.12». */
  function hintFor(price, today, cfg) {
    var hint = priceInfo(price, today, cfg);
    hint.text = groupThousands(price.value) + ', вписана ' + hint.dateText + (hint.stale ? ' — ' + STALE : '');
    return hint;
  }

  /** Память цен после этой заявки: целые записи памяти, поверх — цены, которые есть
      в заявке. Стёртая цена память не трогает. */
  function rememberPrices(memory, prices, today) {
    var next = {};
    Object.keys(memory).forEach(function (key) {
      var p = storedPrice(memory[key]);
      if (p) next[key] = p;
    });
    Object.keys(prices).forEach(function (key) {
      var p = orderPrice(prices[key], today);
      if (p) next[key] = p;
    });
    return next;
  }

  /** Кнопка «Найти на mc.ru»: что открыть и что положить в буфер. Есть шаблон ссылки
      поиска — сразу поиск по позиции; нет — главная mc.ru и название позиции в буфер. */
  function mcLinkFor(name, cfg) {
    if (cfg.mcSearchUrl) return { url: cfg.mcSearchUrl.replace('{query}', encodeURIComponent(name)), copy: null };
    return { url: cfg.mcUrl, copy: name };
  }

  /** «без 1 позиции», «без 2 позиций», «без 21 позиции». */
  function positionsGenitive(n) { return n % 10 === 1 && n % 100 !== 11 ? 'позиции' : 'позиций'; }

  /** Сегодня «ГГГГ-ММ-ДД» по часам устройства. */
  function localToday() {
    var now = new Date(), pad = function (n) { return (n < 10 ? '0' : '') + n; };
    return now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate());
  }

  /** Непустые строки письма без пробелов по краям: номер в этом списке — id строки заявки. */
  function nonEmptyLines(text) {
    return String(text || '').split(/\r?\n/).map(function (s) { return s.trim(); }).filter(Boolean);
  }

  /** Позиция СП или прайса → то, что видит менеджер: текст, цена, остаток, откуда и от какой даты. Дата не «ГГГГ-ММ-ДД» —
      сегодняшняя. Устарела — как у любой цены: старше priceStaleDays или файл помечен устаревшим. */
  /** Id позиции в источниках: файл:номер позиции в файле. Нет файла (тесты, ручная цена) — null: такую не выбрать */
  function itemId(item) {
    var src = item.source || {};
    return src.fileId && item.fileIdx !== undefined ? src.fileId + ':' + item.fileIdx : null;
  }

  function itemView(item, today, cfg) {
    var src = item.source || {};
    var date = utcDay(src.date) !== null ? src.date : today, d = date.split('-');
    var offer = src.type === 'offer';
    return { id: itemId(item), text: item.text, label: src.label || SOURCES[sourceOf(item)].label,
      price: item.price === undefined ? null : item.price, tons: item.tons === undefined ? null : item.tons,
      date: date, dateText: d[2] + '.' + d[1],
      stale: offer || src.type === 'market' ? !!src.stale : !!src.stale || daysBetween(date, today) > cfg.priceStaleDays,
      expired: offer && !!src.expired, validTo: offer && src.validTo ? src.validTo : null,
      priceNote: item.priceNote || null, vatNote: item.vatNote || null };
  }

  // Раскрой в СП не указан (решение Андрея 2026-12-16): цена показана как ориентир и в расчёт сама не идёт; текст — из ТЗ
  var REFERENCE = 'В прайсе не указан раскрой. Цена предоставлена как ориентир. Формат листа требует уточнения';

  /** Вариант из MatchCore.findFor → то, что видит менеджер: поставщик, марка, размер, раскрой, цена, файл и ссылка на него,
      дата, срок, остаток, тип и предупреждения. id — файл:номер позиции в файле (стабилен, пока файл не заменили) */
  function variantView(v, today, cfg) {
    var item = v.item, view = itemView(item, today, cfg), src = item.source || {};
    var warnings = v.type === 'reference' ? [REFERENCE] : v.diffs.slice();
    if (view.expired) warnings.push(EXPIRED);
    if (view.vatNote) warnings.push(view.vatNote);
    if (item.weightNote) warnings.push(item.weightNote.charAt(0).toUpperCase() + item.weightNote.slice(1));
    if (src.type !== 'offer' && view.stale && (v.type === 'exact' || v.type === 'ntpz' || src.type === 'market')) warnings.push(STALE);
    if (src.type === 'market') [item.requestNote, item.surchargeText, src.terms].filter(Boolean).forEach(function (w) { warnings.push(w.charAt(0).toUpperCase() + w.slice(1)); });
    return { id: view.id, type: v.type, kind: src.type === 'offer' || src.type === 'ntpz' || src.type === 'market' ? src.type : 'mc',
      label: view.label, sheet: /^sheet/.test(item.key || ''), size: String(item.key || '').replace(/^[^:]*:/, ''), grade: item.grade || null,
      cut: item.cut || null, price: view.price, currency: src.type === 'market' ? 'BYN/т' : '₽/т', text: item.text, fileName: src.fileName || null,
      // Даты в файле нет — её не выдумываем: у остальных видов itemView подставляет сегодняшнюю, здесь это была бы неправда
      fileUrl: src.fileUrl || null, date: utcDay(src.date) !== null ? view.date : null,
      dateText: utcDay(src.date) !== null ? view.dateText : null, validTo: view.validTo, expired: view.expired,
      tons: view.tons, count: v.count, warnings: warnings, diffs: v.diffs, inCalc: false, cheapest: false,
      // СП белорусского поставщика (Мечел): цены нет — «по запросу», остаток в штуках — текстом
      onRequest: !!item.onRequest, stockText: item.stockText || null };
  }

  /** Варианты строки с отметками: inCalc — какой идёт в расчёт (chosen — позиция источника, взятая в расчёт; null — цена
      вписана руками или её нет), cheapest — самая выгодная цена внутри своего типа (разные типы не сравниваются: точное
      не смешивается с альтернативным и ориентиром) */
  function variantViews(found, chosen, today, cfg) {
    var list = found.variants.map(function (v) {
      var x = variantView(v, today, cfg);
      x.inCalc = !!chosen && v.items.indexOf(chosen) >= 0;
      return x;
    });
    var low = {};
    list.forEach(function (x) {
      if (x.price !== null && (low[x.type] === undefined || x.price < low[x.type])) low[x.type] = x.price;
    });
    list.forEach(function (x) { x.cheapest = x.price !== null && x.price === low[x.type]; });
    return list;
  }

  /** Позиция СП или прайса, взятая в расчёт, → цена в том же виде, что вписанная: { value, date, source, label, text } */
  function autoPrice(view, source) {
    return { value: view.price, date: view.date, source: source, label: view.label, text: view.text, stale: view.stale };
  }

  // Выбор менеджера (edit.pick — id варианта): почему цена из него требует внимания. Точное предложение — без предупреждения
  var PICK_MISSING = 'Выбранное вами предложение не найдено в источниках (файл заменён или удалён) — расчёт по автоматическому подбору';
  // У партии автоматического подбора нет: её предложение пропало — партия без цены, а не чужое предложение (ревью 2026-12-23)
  var LOT_MISSING = 'Предложение партии не найдено в источниках (файл заменён или удалён) — партия без цены: уберите её или добавьте другую';

  function pickNoteFor(v, row) {
    var diffs = v.diffs.join('; ');
    if (v.type === 'alt-cut') {
      // Лист считается в штуках по запрошенному формату: у другого раскроя другая масса листа
      var pieces = row.kind === 'sheet' && row.unit !== 'т' ? '. Вес посчитан по запрошенному формату листа — количество листов может измениться' : '';
      return 'Выбран альтернативный раскрой вместо запрошенного (' + diffs + ') — цена не для формата из заявки, подтвердите у поставщика и клиента' + pieces;
    }
    if (v.type === 'reference') return 'Выбран ценовой ориентир: ' + REFERENCE;
    // Аналог марки (иностранная марка, Андрей 2026-12-18): исходную марку не подменяем — говорим, что взят аналог
    if (v.type === 'analog') return 'Взят ' + v.diffs.join('; ') + ' — уточните у клиента, подходит ли аналог';
    if (v.type === 'local-tu') return 'Выбрана труба ' + diffs + ' — уточните у клиента, подходит ли';
    if (v.type === 'other') return 'Выбрано предложение, отличающееся от заявки (' + diffs + ') — подтвердите у поставщика';
    return null;
  }

  /** Раскрой листа в одном виде: «1500х6000» → «1,5×6», «6×2» → «2×6»; не два числа — как есть */
  function cutText(cut) {
    var n = String(cut).replace(/\s/g, '').split(/[×xх*]/i).map(function (x) { return parseFloat(x.replace(',', '.')); });
    if (n.length !== 2 || n.some(isNaN)) return String(cut);
    if (n[0] > 100) n = n.map(function (x) { return x / 1000; });
    return n.sort(function (a, b) { return a - b; }).map(commaDecimal).join('×');
  }

  /** Название позиции так, как её продаёт поставщик (Андрей 2026-12-23): выбран другой раскрой листа — раскрой из СП
      вместо запрошенного («Лист 6 мм 1,5×6» → «Лист 6 мм 2×6»), в заявке раскроя не было — дописывается. Иначе null */
  function offerNameFor(v, item, row) {
    if (!v || v.type !== 'alt-cut' || row.kind !== 'sheet' || !row.name || !item || !item.cut) return null;
    var cut = cutText(item.cut), tail = /\s\d+(?:,\d+)?×\d+(?:,\d+)?$/;
    return tail.test(row.name) ? row.name.replace(tail, ' ' + cut) : row.name + ' ' + cut;
  }

  /** Строка заявки и источники → что нашлось (СП, остальные СП, МС, похожее, подсказка) и какая цена идёт в расчёт.
      Цена, вписанная менеджером, главнее; затем вариант, который он выбрал (edit.pick); иначе СП; иначе прайс МС
      (или он, если менеджер так выбрал). Альтернативные раскрои, ориентиры и прочее сами в расчёт не идут. */
  function pickPrice(row, typed, edit, sources, today, cfg) {
    var found = row.want && Match ? Match.findFor(row.want, sources.offers || [], sources.mc || [], sources.ntpz || [], sources.market || [])
      : { ntpz: [], offer: null, offerOthers: [], mc: null, mcRange: null, similar: [], hint: null, variants: [] };
    // ПСМ берёт надбавку за малый объём: цена предложения — уже с ней, по тоннам строки
    found.variants.forEach(function (v) {
      if (v.type !== 'local' && v.type !== 'local-tu') return;
      v.items = v.items.map(function (i) {
        var sc = surchargeFor(i.group, row.tons, cfg);
        return typeof i.price !== 'number' ? i : Object.assign({}, i, { price: round2(i.price + sc.add), surchargeText: sc.text });
      });
      v.item = v.items[0];
    });
    var view = function (item) { return item && itemView(item, today, cfg); };
    row.offer = view(found.offer);
    row.offerOthers = found.offerOthers.map(view);
    row.mcPrice = view(found.mc);
    row.mcRange = found.mcRange || null;
    row.similar = found.similar.map(function (s) {
      var v = itemView(s.item, today, cfg);
      v.diffs = s.diffs;
      return v;
    });
    row.matchHint = found.hint;
    // Вариант, выбранный менеджером: у него есть цена за тонну. Нет такого (файл заменили) — расчёт автоматический
    var pickedV = null;
    if (!typed && edit.pick) {
      pickedV = found.variants.filter(function (v) {
        return typeof v.item.price === 'number' && v.items.some(function (i) { return itemId(i) === String(edit.pick); });
      })[0] || null;
    }
    var viaMc = edit.priceFrom === 'mc-price' && row.mcPrice;
    // Вариант может склеивать одинаковые строки одного файла (тот же товар и цена, разные остатки): в расчёте — именно выбранная
    // строка, с её остатком (Андрей 2026-12-19: «В заявку» у второй такой строки цеплялся к первой)
    var pickedItem = pickedV ? pickedV.items.filter(function (i) { return itemId(i) === String(edit.pick); })[0] || pickedV.item : null;
    var chosen = typed ? null : pickedItem ? pickedItem : edit.lot ? null : found.offer && !viaMc ? found.offer : found.mc;
    var chosenView = chosen && view(chosen);
    var price = typed || (chosen ? autoPrice(chosenView, sourceOf(chosen)) : null);
    row.pickMissing = !typed && !!edit.pick && !pickedV;
    row.pickNote = pickedV ? pickNoteFor(pickedV, row) : row.pickMissing ? (edit.lot ? LOT_MISSING : PICK_MISSING) : null;
    row.pickId = pickedItem ? itemId(pickedItem) : null;
    row.offerName = pickedV ? offerNameFor(pickedV, pickedItem, row) : null;
    // Чья цена в расчёте — выбранная менеджером или подобранная сама: списки СП отмечают предложение взятым (Андрей 2026-12-21)
    // Взяли кнопкой, а цену потом вписали свою — предложение всё равно взято
    row.usedId = price && chosen ? itemId(chosen) : typed && edit.pick ? String(edit.pick) : null;
    // Остаток СП меньше нужного — цена на всё количество не обещана (у выбранного предложения — его остаток)
    row.stockNote = price && price.source === 'offer' && chosenView.tons !== null && row.tons !== null && chosenView.tons < row.tons
      ? 'в СП только ' + commaDecimal(round3(chosenView.tons)) + ' т' : null;
    // Цена идёт в расчёт из СП, у которого срок из шапки истёк, — предупреждение у строки, в шагах, в копии и в КП
    row.expiredNote = price && price.source === 'offer' && chosenView.expired ? EXPIRED : null;
    // СП стали без марки взято как рядовая сталь (Андрей 2026-12-20) — подтвердить марку у поставщика
    row.gradeNote = price && price.source === 'offer' && chosen && !chosen.grade && (chosen.metal || 'steel') === 'steel'
      ? 'Марка в СП не указана — взята как ' + Match.ordinaryText(chosen) + ', уточните у поставщика' : null;
    // В файле СП цена без НДС (счёт на экспорт): в расчёт она идёт, умноженная на НДС России — менеджер видит, откуда число
    row.vatNote = price && price.source === 'offer' && chosenView.vatNote ? chosenView.vatNote : null;
    row.ntpz = ntpzView(found.ntpz, row, price ? chosen : null, today, cfg);
    row.supplierNote = price && price.source === 'ntpz' ? 'НТПЗ: ' + [Ntpz.TERMS, chosen.weightNote].filter(Boolean).join('; ')
      : price && price.source === 'local' ? chosenView.label + ': ' + [chosen.source.terms, chosen.surchargeText].filter(Boolean).join('; ') : null;
    row.supplierTerms = price && price.source === 'local' ? chosen.source.terms || null : null;
    row.variants = variantViews(found, chosen, today, cfg);
    row.picked = pickedV ? row.variants.filter(function (x) { return x.inCalc; })[0] || null : null;
    return price;
  }

  /** Точные строки НТПЗ (от дешёвой) → цена рядом с МС (Андрей 2026-12-21) или null. Длина хлыста названа в заявке и такая
      у НТПЗ есть — показываем её цену: 6 и 12 м стоят по-разному. pct — на сколько % дешевле цены МС (минус — дороже) */
  function ntpzView(items, row, chosen, today, cfg) {
    if (!items.length) return null;
    var sameLength = row.length ? items.filter(function (i) { return i.length === row.length; }) : [];
    // Выбрана одна из точных строк — подпись о ней
    var item = items.indexOf(chosen) >= 0 ? chosen : sameLength[0] || items[0];
    var v = itemView(item, today, cfg), mc = row.mcPrice && row.mcPrice.price;
    return { id: v.id, price: v.price, text: v.text, dateText: v.dateText, stale: v.stale, weightNote: item.weightNote || null, terms: Ntpz.TERMS,
      pct: mc ? Math.round((mc - v.price) / mc * 1000) / 10 : null, count: items.length, to: items[items.length - 1].price, inCalc: item === chosen };
  }

  // Надбавка ПСМ; у Сарыарки групп надбавок нет
  function surchargeFor(group, tons, cfg) {
    return Market && group ? Market.surcharge(group, tons, cfg.psmetSurcharges) : { add: 0, text: null };
  }

  /** Цена белорусского поставщика у строки (ПСМ, Сарыарка): BYN/т без НДС, самовывоз; у ПСМ надбавка за малый объём — по тоннам
      строки. Сама на цену, вход и итог не влияет — в расчёт только кнопкой (id — для edits.pick) */
  function marketView(row, market, cfg) {
    var found = row.want && Match && Match.marketFor ? Match.marketFor(row.want, market) : null;
    if (!found) return null;
    var it = found.item, src = it.source || {};
    var sc = surchargeFor(it.group, row.tons, cfg);
    return { id: itemId(it), inCalc: row.priceFrom === 'local' && row.pickId === itemId(it), terms: src.terms || null, supplier: src.label || it.supplier || 'Промстрой', group: it.group, price: it.price, surcharge: sc.add, surchargeText: sc.text,
      total: round2(it.price + sc.add), from: found.from, to: found.to, count: found.count, date: src.date || null,
      stale: !!src.stale, cutAssumed: /^sheet/.test(it.key) };
  }

  /** СП поставщиков в Беларуси у строки (Мечел Сервис Бел, Андрей 2026-12-24) → [вид как у marketView, по поставщику]. Точное совпадение с ценой —
      самое дешёвое, в расчёт кнопкой; цены нет («по запросу ниже рынка») — onRequest, total null, кнопки нет */
  function localOfferViews(row, items, cfg) {
    if (!row.want || !items.length) return [];
    var by = {};
    items.forEach(function (i) { var l = (i.source || {}).label || i.supplier; (by[l] = by[l] || []).push(i); });
    return Object.keys(by).map(function (label) {
      var priced = marketView(row, by[label], cfg);
      if (priced) return Object.assign(priced, { onRequest: false, stockText: null });
      var req = by[label].filter(function (i) { return i.onRequest && Match.compare(row.want, i).level === 'match'; })[0];
      if (!req) return null;
      var src = req.source || {};
      return { id: null, inCalc: false, terms: src.terms || null, supplier: label, group: null, price: null, surcharge: 0, surchargeText: null,
        total: null, from: null, to: null, count: 1, date: src.date || null, stale: false, cutAssumed: false, onRequest: true, note: req.requestNote };
    }).filter(Boolean);
  }

  /** Ориентир биржи БУТБ у строки (Андрей 2026-12-24) → { date, stale, segs: [{ type, label, pays: [{ payment, from, to, count, date, old, changePct, prevDate, periodChangePct }] }] } или null.
      Только точное совпадение (как у ПСМ). Крупные (от 20 т) и мелкие (до 20 т) партии и условия оплаты — раздельно: цены у них разные.
      Несколько строк биржи (поставка, марка-синоним) — вилка от–до. old — сделка не на последних торгах (её дата видна). На расчёт не влияет */
  var EX_TYPES = [['bm', 'от 20 т'], ['results', 'до 20 т']], EX_PAY = ['Отсрочка', 'Предоплата'];
  function exchangeView(row, items) {
    if (!row.want || !Match || !Match.compare || !items || !items.length) return null;
    var hits = items.filter(function (it) { return Match.compare(row.want, it).level === 'match'; });
    if (!hits.length) return null;
    var segs = [], date = null, stale = false;
    EX_TYPES.forEach(function (t) {
      var mine = hits.filter(function (it) { return it.exchange.type === t[0]; });
      if (!mine.length) return;
      var pays = {};
      mine.forEach(function (it) {
        var e = it.exchange, p = pays[e.payment] || (pays[e.payment] = { payment: e.payment, from: it.price, to: it.price, count: 0, date: e.date, latest: e.latest, items: [] });
        p.from = Math.min(p.from, it.price); p.to = Math.max(p.to, it.price); p.count++; p.items.push(it);
        if (e.date > p.date) p.date = e.date;
        if (!date || e.latest > date) date = e.latest;
        if (it.source && it.source.stale) stale = true;
      });
      var rank = function (p) { var i = EX_PAY.indexOf(p.payment); return i < 0 ? 9 : i; };
      segs.push({ type: t[0], label: t[1], pays: Object.keys(pays).map(function (k) {
        var p = pays[k], one = p.count === 1 ? p.items[0].exchange : null;
        return { payment: p.payment, from: p.from, to: p.to, count: p.count, date: p.date, old: p.date < p.latest,
          changePct: one ? one.changePct : null, prevDate: one ? one.prevDate : null, periodChangePct: one ? one.periodChangePct : null };
      }).sort(function (a, b) { return rank(a) - rank(b); }) });
    });
    return { date: date, stale: stale, segs: segs };
  }

  /** Цена рынка за тонну для другого тоннажа (объединённая позиция КП): надбавка — по сумме тонн, а не строки */
  function marketTotalFor(view, tons, table) {
    return Market && view.group ? round2(view.price + Market.surcharge(view.group, tons, table).add) : view.total;
  }

  /** Строка — металл: позиция с весом или без, а не «не металл» и не «не распознано». */
  function isMetal(row) { return row.status !== 'nonMetal' && row.status !== 'unrecognized' && row.status !== 'header' && row.status !== 'text' && row.status !== 'extra'; }

  // Число с единицей количества: «3 т», «12 шт», «6,5м», «20 м.п.»; «5 тыс», «20 декабря» — не количество
  var QTY_IN_LINE = /\d\s*(?:тн|тонн[а-яё]*|т|шт[а-яё]*|лист[а-яё]*|метр[а-яё]*|м[2²]|м\.?\s?п|п\.?\s?м|мп|м|кг|pcs)(?![A-Za-zА-Яа-яЁё\d])/i;
  /** Строка письма, которую не узнали, — не позиция, а текст («Добрый день!», просьба, срок, подпись, телефон), если в ней нет ничего,
      что похоже на позицию: количества с единицей, числа в ячейке табличной строки и начала названия металла.
      Сомневаемся — строка остаётся «не распознано»: позицию лучше показать лишний раз, чем потерять молча (Андрей, 2026-12-22). */
  function isLetterText(line) {
    if (QTY_IN_LINE.test(line) || Parse.startsWithKind(line)) return false;
    if (line.indexOf('\t') >= 0 && line.split('\t').some(function (c) { return /^\s*\d+(?:[.,]\d+)?\s*$/.test(c); })) return false;
    return true;
  }

  /** BYN в шагах — до копеек: 2393.44 → «2 393,44». */
  function bynText(x) { return numText(x, 2); }

  /** Тонны — 3 знака: 15 → «15,000 т». */
  function tonsText(x) { return numText(x, 3) + ' т'; }

  /** Шаг «вес»: сколько тонн и как получены — по калькулятору, по длине хлыста, из письма, вручную. */
  function weightStep(row) {
    if (row.tons === null) return 'Вес не определён: ' + (row.note || 'нет количества') + ' — в тоннаж и сумму не идёт';
    var t = tonsText(row.tons);
    if (row.weightSource === 'manual') {
      return 'Вес: ' + t + ' — вписан вручную' + (row.calcTons === null ? ''
        : (row.unit === 'т' ? ', в письме ' : ', по расчёту ') + tonsText(row.calcTons));
    }
    if (row.weightSource === 'letter') return 'Вес: ' + t + ' — из письма';
    var kg = numText(round3(row.kg));
    var gost = row.beamGost ? ' (' + row.beamGost + ')' : '';
    // В м² (сетка, лист): масса 1 м²; сетка в штуках — карта ширина × длина (Андрей, 2026-12-22)
    if (row.unit === 'м²') return 'Вес: ' + numText(row.qty) + ' м² × ' + kg + ' кг/м² = ' + t + (row.kind === 'mesh' ? ' — по формуле массы сетки' : ' — по толщине листа');
    if (row.kind === 'mesh' && row.mesh && row.mesh.card) return 'Вес: ' + numText(row.qty) + ' ' + row.unit + ' × ' + numText(row.mesh.card.w) + ' × ' + numText(row.mesh.card.l) + ' м × ' + kg + ' кг/м² = ' + t + ' — по формуле массы сетки';
    if (row.kind === 'sheet') return 'Вес: ' + numText(row.qty) + ' × ' + kg + ' кг за лист = ' + t + ' — по калькулятору веса';
    var qty = numText(row.qty) + ' ' + row.unit;
    if (row.unit === 'м') return 'Вес: ' + qty + ' × ' + kg + ' кг/м = ' + t + ' — по калькулятору веса' + gost;
    var length = numText(row.length) + ' м';
    return 'Вес: ' + qty + ' × ' + length + ' × ' + kg + ' кг/м = ' + t + ' — по длине хлыста ' + length + gost;
  }

  /** Шаги входа одной строки — откуда каждая цифра. BYN — до копеек; каждый шаг считается
      от уже округлённого предыдущего, поэтому цифры сходятся. calc — что посчитал evaluate. */
  /** Сетка: цена и вход показываются за м², расчёт идёт по массе (₽/т-эквивалент) — шаг связывает одно с другим. */
  function meshStep(calc) {
    var row = calc.row;
    if (!row.mesh || !row.mesh.kgM2 || !calc.price || row.priceM2 === null) return null;
    return 'Сетка — цена и вход за м²: ' + numText(row.priceM2, 2) + ' ₽/м² с НДС (масса 1 м² ' + numText(row.mesh.kgM2, 2) + ' кг → ' + numText(row.price) + ' ₽/т); ' +
      (row.entryPerM2 === null || row.entryPerM2 === undefined ? 'курса нет — вход не посчитан'
        : 'вход ' + numText(row.entryPerM2, 2) + ' BYN/м²' + (row.areaM2 !== null && row.areaM2 !== undefined ? ', площадь ' + numText(row.areaM2, 2) + ' м²' : ''));
  }

  function rowSteps(calc, ctx) {
    return priceSteps(calc, ctx).concat([meshStep(calc), calc.row.matchHint, calc.row.stockNote, calc.row.expiredNote, calc.row.gradeNote, calc.row.vatNote, calc.row.supplierNote, calc.row.pickNote].filter(Boolean));
  }

  function priceSteps(calc, ctx) {
    var row = calc.row, price = calc.price, cfg = ctx.cfg, d = ctx.delivery, lines = [];
    if (!price) {
      lines.push('Цены нет — в сумму не идёт, цену уточнить у снабжения' +
        (row.hint ? ' (в памяти: ' + row.hint.text + ', не подтверждена)' : ''));
      return lines.concat(weightStep(row));
    }
    if (SOURCES[price.source].byn) {
      lines.push('Цена: ' + numText(price.value) + ' BYN/т без НДС, от ' + row.priceInfo.dateText + ' (' + row.priceInfo.sourceLabel + '): «' + row.priceInfo.itemText + '»' +
        (row.priceInfo.stale ? ' — ' + STALE : ''));
      lines.push('Вход: ' + bynText(calc.perTon) + ' BYN/т — поставщик в Беларуси, самовывоз: без курса и доставки из РФ', weightStep(row));
      if (row.tons !== null) lines.push('Сумма: ' + bynText(calc.perTon) + ' × ' + tonsText(row.tons) + ' = ' + bynText(calc.sum) + ' BYN');
      return lines;
    }
    var vat = SOURCES[price.source].vat;
    // Цена вписана менеджером или взята из СП/прайса: у второй — дата файла и позиция в нём
    var typed = price.source === 'mc-manual';
    lines.push('Цена: ' + numText(price.value) + ' ₽/т ' + (vat ? 'с НДС' : 'без НДС') + (typed ? ', вписана ' : ', от ') +
      row.priceInfo.dateText + ' (' + row.priceInfo.sourceLabel + ')' + (typed ? '' : ': «' + row.priceInfo.itemText + '»') +
      (row.priceInfo.stale ? ' — ' + STALE : ''));
    lines.push(vat ? 'Без НДС России: ' + numText(price.value) + ' / ' + commaDecimal(cfg.vatDivisor) + ' = ' + bynText(calc.noVat) + ' ₽/т'
      : 'Цена без НДС — на ' + commaDecimal(cfg.vatDivisor) + ' не делится: ' + bynText(calc.noVat) + ' ₽/т');
    if (ctx.rate === null) {
      lines.push('В BYN: курса нет — вход не посчитан');
      return lines.concat(weightStep(row));
    }
    lines.push('В BYN: ' + bynText(calc.noVat) + ' × ' + commaDecimal(ctx.rate) + ' / ' + cfg.rateScale + ' = ' + bynText(calc.converted) + ' BYN/т');
    lines.push(d.rate === null ? 'Доставка: ставки нет (' + d.reason + ') — вход без доставки: ' + bynText(calc.perTon) + ' BYN/т'
      : 'Доставка: ' + bynText(calc.converted) + ' + ' + bynText(d.rate) + ' = ' + bynText(calc.perTon) + ' BYN/т');
    lines.push(weightStep(row));
    if (row.tons !== null) lines.push('Сумма: ' + bynText(calc.perTon) + ' × ' + tonsText(row.tons) + ' = ' + bynText(calc.sum) + ' BYN');
    return lines;
  }

  /** «НБРБ не ответил…» остаётся как есть, «Впишите курс» → «впишите курс»: для середины фразы. */
  function midSentence(s) { return /^[А-ЯЁ][а-яё]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s; }

  /** Шаг «курс»: какой курс в расчёте, чей он и на какую дату; нет курса — почему. */
  function rateStep(rated, cfg) {
    var info = rated.info, per = ' BYN за ' + cfg.rateScale + ' RUB';
    if (rated.rate === null) return 'Курса нет: ' + midSentence(rated.missing);
    if (info.source === 'nbrb') return 'Курс НБРБ на ' + info.nbrb.date + ': ' + info.nbrb.text + per + ' — подставлен сам';
    if (info.source === 'nbrb-saved') return 'Сохранённый курс НБРБ на ' + info.saved.date + ': ' + info.saved.text + per + ' — НБРБ не ответил, взят последний сохранённый';
    return 'Курс свой, вписан вручную: ' + commaDecimal(rated.rate) + per + (info.nbrb ? ' (НБРБ на ' + info.nbrb.date + ': ' + info.nbrb.text + ')'
      : info.nbrbStatus === 'failed' ? ' (НБРБ не ответил)' : '');
  }

  /** Шаг «тоннаж»: от него ставка доставки; неполный — у скольких позиций нет веса. */
  function tonnageStep(tons, noWeight, localTons) {
    return 'Тоннаж заявки: ' + tonsText(tons) + (localTons ? ', из РФ — ' + tonsText(round3(tons - localTons)) + ' (от них ставка доставки)' : '') + ' — металл с известным весом, с ценой и без' +
      (noWeight ? '; неполный: нет веса у ' + noWeight + ' поз., ставка может измениться' : '');
  }

  /** Шаг «доставка»: ставка и почему она — или почему её нет. */
  /** Почему ставка доставки такая или её нет: «тоннаж от 10 т», «регион не Москва и МО». */
  function deliveryWhy(d) { return d.region === 'moscow' ? 'тоннаж ' + d.reason : d.reason; }

  function deliveryStep(d) {
    if (d.local) return 'Доставка из РФ: нет — весь металл у поставщиков в Беларуси, самовывоз';
    var why = deliveryWhy(d);
    return d.rate === null ? 'Доставка: ставки нет — ' + why + '; уточнить у снабжения, вход посчитан без доставки'
      : 'Доставка: ' + bynText(d.rate) + ' BYN/т — ' + why + ', Москва и МО';
  }

  /** Шаг «итог»: суммы строк до копеек, их сложение и итог целыми. */
  function totalStep(calcs, sum, sumNote) {
    var sums = calcs.filter(function (c) { return c.sum !== undefined; }).map(function (c) { return bynText(c.sum); });
    var note = sumNote ? ' (' + sumNote + ')' : '';
    if (!sums.length) return 'Итого: суммы нет' + note;
    return 'Итого: ' + (sums.length > 1 ? sums.join(' + ') + ' = ' : '') + bynText(round2(sum)) + ' BYN, целыми — ' +
      groupThousands(sum) + ' BYN' + note;
  }

  // Текст для копирования: колонки таблицы и оговорка под сводкой
  var COPY_HEAD = ['Позиция', 'Количество', 'Тонны', 'Цена, ₽/т с НДС', 'Источник цены', 'Вход, BYN/т', 'Сумма, BYN'];
  var COPY_NOTE = 'Цена ориентировочная, окончательную подтверждает снабжение.';

  /** Ячейка для Excel: число без разрядов и с запятой — «15,000», «80000»; нет числа — пустая. */
  function cell(x, digits) { return x === null || x === undefined ? '' : commaDecimal(digits ? x.toFixed(digits) : x); }

  /** Позиция в таблице для снабжения: название, хлыст, марка, ГОСТ — «Двутавр 30Б2 (12 м) С245 ГОСТ 27772-2021». */
  function copyName(row) {
    // Выбран аналог марки — клиент видит и свою марку, и чем её заменили (ревью 2026-12-19: иначе «Q355D» по цене 09Г2С)
    var grade = row.grade && row.picked && row.picked.type === 'analog' ? row.grade + ' (аналог: ' + (row.picked.grade || 'рядовая') + ')' : row.grade;
    return [row.offerName || row.name, row.lengthText && '(' + row.lengthText + ')', grade, row.gost].filter(Boolean).join(' ');
  }

  /** Строка сводки «курс»: какой курс в расчёте и чей; нет курса — так и сказано, почему — в предупреждениях. */
  function rateSummary(rated, cfg) {
    var info = rated.info;
    if (rated.rate === null) return 'Курс: нет';
    var rate = 'Курс: ' + commaDecimal(rated.rate) + ' BYN за ' + cfg.rateScale + ' RUB';
    if (info.source === 'nbrb-saved') return rate + ' — сохранённый НБРБ на ' + info.saved.date + ' (НБРБ не ответил)';
    return info.source === 'nbrb' ? rate + ' — НБРБ на ' + info.nbrb.date : rate + ' — свой, вписан вручную';
  }

  /** Строка сводки «доставка»: ставка или «уточнить у снабжения» и почему. */
  function deliverySummary(d) {
    if (d.local) return 'Доставка из РФ: нет — металл у поставщиков в Беларуси, самовывоз';
    var why = deliveryWhy(d);
    return d.rate === null ? 'Доставка: уточнить у снабжения — ' + why + ', вход посчитан без доставки'
      : 'Доставка: ' + commaDecimal(d.rate) + ' BYN/т — ' + why + ', Москва и МО, во входе';
  }

  /** «Скопировать»: таблица через табуляцию (ложится по колонкам в Excel и письмо), под ней сводка:
      курс, доставка, предупреждения, оговорка. Металла в заявке нет — копировать нечего, null.
      Предупреждения — с «•», а не с «-»: строку с минуса Excel принимает за формулу. */
  function clipboardText(metal, totals, ctx) {
    if (!metal.length) return null;
    // Сетка — в м² (Андрей, 2026-12-22): цена и вход за м², остальное — за тонну; заголовок говорит об этом, только если сетка в таблице есть
    var hasMesh = metal.some(function (row) { return row.mesh && row.mesh.kgM2; });
    var head = hasMesh ? COPY_HEAD.map(function (h, i) { return i === 3 ? 'Цена, ₽/т с НДС (сетка — ₽/м²)' : i === 5 ? 'Вход, BYN/т (сетка — BYN/м²)' : h; }) : COPY_HEAD;
    var table = [head].concat(metal.map(function (row) {
      var m2 = !!(row.mesh && row.mesh.kgM2);
      return [copyName(row), row.qty === null ? '' : commaDecimal(row.qty) + ' ' + (row.unit || ''), cell(row.tons, 3),
        // Колонка цены — в рублях с НДС: цена в BYN стоит рядом с поставщиком, а не в ней
        m2 ? cell(row.priceM2, 2) : cell(row.currency === 'BYN' ? null : row.price), row.priceInfo ? row.priceInfo.sourceLabel + ', ' + (row.currency === 'BYN' ? commaDecimal(row.price) + ' BYN/т без НДС, ' : '') + row.priceInfo.dateText : '',
        m2 ? cell(row.entryPerM2, 2) : cell(row.entryPerTon), cell(row.sum)];
    }), [['Итого', '', cell(totals.tons, 3), '', '', '', totals.priced ? cell(totals.sum) : '']]);
    var summary = [rateSummary(ctx.rated, ctx.cfg), deliverySummary(ctx.delivery)];
    if (ctx.warnings.length) summary = summary.concat('Предупреждения:', ctx.warnings.map(function (w) { return '• ' + w; }));
    return table.map(function (r) { return r.join('\t'); }).concat('', summary, '', COPY_NOTE).join('\n');
  }

  /** Состояние заявки → строки, тонны, доставка, вход в РБ без НДС, BYN, предупреждения.
      state.edits — правки менеджера по id строки (номер непустой строки письма): { name, qty, unit,
      length } — позиция, количество, единица, длина хлыста; { tons } — вес вручную; { deleted }. */
  function evaluate(state) {
    var cfg = Object.assign({}, DEFAULTS, state.settings);
    var prices = state.prices || {}, memory = state.memory || {};
    var today = state.today || localToday();
    var rated = rateFor(state, cfg), rate = rated.rate;
    // calcs — шаги входа по каждой металлической строке, для расчёта по шагам
    var rows = [], metal = [], weighed = [], calcs = [], tons = 0, sum = 0, priced = 0;
    var edits = state.edits || {};

    var shown = 0; // номер позиции для показа: шапка таблицы не считается (Андрей, 2026-12-18)
    var hint = null; // что сказал заголовок таблицы о колонках: 'tons' — последняя колонка тонны
    // Строки письма → группы: позиция и её количество на следующей строке склеены (JoinCore). id строки — номер первой
    // строки позиции в письме (правки и история привязаны к нему), no — порядковый номер для показа
    Join.group(nonEmptyLines(state.text)).forEach(function (group, n) {
      var id = group.id, line = group.text;
      var edit = edits[id] || {};
      var found = Parse.tableHint(line);
      if (found) hint = found;
      // Таблица с колонкой «Кол-во» кончилась на текстовой строке: следующая таблица читается по своей шапке
      else if (hint && hint.qtyCol !== undefined && line.indexOf('\t') < 0) hint = null;
      var row = parseLine(line, edit, hint);
      // Строка шапки таблицы («Наименование | ГОСТ | … | вес, тн») — не позиция и не ошибка: по ней поняты колонки (Андрей, 2026-12-18)
      if (found && row.status === 'unrecognized') row.status = 'header';
      // «Добрый день!», просьба, срок, подпись: в позиции и в счётчики не идёт (Андрей, 2026-12-22)
      else if (row.status === 'unrecognized' && isLetterText(line)) row.status = 'text';
      // Не металл и металл не из калькулятора веса без тонн в письме (заглушка, саморез, крепёж) — «вне расчёта»: отдельным списком,
      // в тоннаж, предупреждения и КП не идут (Андрей, 2026-12-22: «а то они открыты, и нам сложно закрыть заявку»). «Вернуть в расчёт» — edits.keep
      // Остаётся в расчёте, если менеджер уже взялся за строку: вписал вес или цену либо нажал «Вернуть в расчёт» (сетку с ручным весом так и считают)
      if (row.status === 'noWeight' && row.kind === 'other' && row.tons === null && !edit.keep && parseInput(edit.tons) === null &&
        orderPrice(prices[row.key], today) === null) row.status = 'extra';
      row.offCalc = row.status === 'extra' || row.status === 'nonMetal';
      row.offReason = row.status === 'extra' ? 'нет в калькуляторе веса: вес и цену по такой позиции помощник не считает' : row.status === 'nonMetal' ? 'не металл' : null;
      row.id = id;
      row.no = row.status === 'header' || row.status === 'text' || row.offCalc ? null : ++shown;
      row.joined = group.parts.length;
      // Количество стоит отдельной строкой, а к какой позиции оно относится, из письма неясно — не угадываем, говорим менеджеру
      if (group.orphanQty) { row.orphanQty = true; row.note = QTY_ORPHAN; }
      else if (group.ambiguous && row.tons === null) row.note = QTY_AMBIGUOUS;
      row.deleted = !!edit.deleted;
      row.statusText = STATUS_TEXT[row.status] || null;
      row.metal = isMetal(row);
      // Длина хлыста — у проката; у листа и металла не из калькулятора её нет
      row.lengthEditable = row.metal && row.kind !== 'sheet' && row.kind !== 'other';
      row.lengthInput = lengthInputOf(row);
      if (row.name) row.mcLink = mcLinkFor(row.name, cfg);
      // Вес, вписанный менеджером, заменяет посчитанный — только у металла. Посчитанный
      // остаётся виден рядом: после правки количества видно, что ручной вес с ним разошёлся
      row.calcTons = row.tons;
      row.weightSource = row.tons === null ? null : row.unit === 'т' ? 'letter' : 'calc';
      var manual = row.metal ? parseInput(edit.tons) : null;
      if (manual !== null) { row.tons = round3(manual); row.weightSource = 'manual'; }
      // Сетка продаётся и считается в м²: площадь — из количества или из веса (штуки с размером карты, тонны)
      if (row.mesh && row.mesh.kgM2 && row.tons !== null) {
        var exact = row.weightSource === 'manual' || row.qty === null ? null : row.unit === 'м²' ? row.qty
          : (row.unit === 'шт' || row.unit === 'лист') && row.mesh.card ? row.qty * row.mesh.card.w * row.mesh.card.l : null;
        row.areaM2 = exact !== null ? round3(exact) : round3(row.tons * 1000 / row.mesh.kgM2);
      }
      rows.push(row);
      // Партии из СП (Андрей 2026-12-23): позиция набирается несколькими предложениями со своими тоннами. Сама позиция в расчёт
      // не идёт — идёт каждая партия, отдельной строкой сразу после неё (id «<id>.<n>», n постоянный: удаление соседней не сдвигает)
      // Одно предложение — одна партия, номер — целый и без повторов (Андрей 2026-12-23: «+ партия» нажимали много раз — партии множились)
      var seenPick = {}, seenN = {};
      var lots = row.metal && Array.isArray(edit.lots) ? edit.lots.filter(function (l) {
        if (!l || !l.pick || !Number.isInteger(l.n) || l.n <= 0 || seenPick[l.pick] || seenN[l.n]) return false;
        seenPick[l.pick] = seenN[l.n] = true;
        return true;
      }) : [];
      if (lots.length) {
        row.lotsParent = true;
        row.lots = lots.map(function (l) { return { n: l.n, id: id + '.' + l.n, pick: String(l.pick), tonsInput: l.tons === undefined ? '' : String(l.tons) }; });
        lots.forEach(function (l, k) {
          var t = parseInput(l.tons);
          t = t === null ? null : round3(t);
          var lot = Object.assign({}, row, { id: id + '.' + l.n, no: row.no + '.' + (k + 1), lotOf: id, lotN: l.n, lotPick: String(l.pick),
            lotsParent: false, lots: null, qty: t, unit: 'т', tons: t, calcTons: t, weightSource: t === null ? null : 'lot', note: null,
            areaM2: row.mesh && row.mesh.kgM2 && t !== null ? round3(t * 1000 / row.mesh.kgM2) : null });
          // Запрос к источникам (неперечисляемый, Object.assign его не копирует) — тот же, что у позиции
          Object.defineProperty(lot, 'want', { value: row.want, enumerable: false });
          rows.push(lot);
          if (lot.deleted) return;
          metal.push(lot);
          if (t === null) return;
          weighed.push(lot);
          tons += t;
        });
        return;
      }
      // Удалённая строка видна (её можно вернуть), но в расчёт не идёт
      if (!row.metal || row.deleted) return;
      metal.push(row);
      if (row.tons === null) return;
      weighed.push(row);
      tons += row.tons;
    });

    // Цена — у всего металла в заявке: её можно вписать и до веса. Вход за тонну без веса
    // посчитать можно, сумму — нет
    var sources = state.sources || {};
    var bySupplier = function (label) { return (sources.market || []).filter(function (i) { return ((i.source || {}).label || i.supplier) === label; }); };
    // СП белорусских поставщиков (Мечел Сервис Бел, source.offer) — своя строка у позиции, не «ПСМ»: иначе КП сравнивало бы с ПСМ цену Мечела
    var isLocalOffer = function (i) { return !!(i.source || {}).offer; };
    var saryarka = bySupplier('Сарыарка'), localOffers = (sources.market || []).filter(isLocalOffer);
    var psm = (sources.market || []).filter(function (i) { return saryarka.indexOf(i) < 0 && !isLocalOffer(i); });
    var picked = metal.map(function (row) {
      // Партия — всегда своё предложение: цена, вписанная к позиции, её не подменяет
      var price = row.lotOf !== undefined ? pickPrice(row, null, { pick: row.lotPick, lot: true }, sources, today, cfg)
        : pickPrice(row, orderPrice(prices[row.key], today), edits[row.id] || {}, sources, today, cfg);
      row.priceFrom = price && price.source;
      return price;
    });
    // Позиция с партиями: предложения нужны, чтобы добавлять партии, но своей цены и пометок о цене у неё нет
    rows.filter(function (row) { return row.lotsParent && !row.deleted; }).forEach(function (row) {
      pickPrice(row, null, {}, sources, today, cfg);
      ['usedId', 'pickId', 'picked', 'pickNote', 'offerName', 'stockNote', 'expiredNote', 'gradeNote', 'vatNote', 'supplierNote'].forEach(function (k) { row[k] = null; });
      row.variants.forEach(function (v) { v.inCalc = false; });
      var mine = rows.filter(function (x) { return x.lotOf === row.id; });
      row.lotsTons = round3(mine.reduce(function (s, x) { return s + (x.tons || 0); }, 0));
      var got = commaDecimal(row.lotsTons) + ' т', diff = row.tons === null ? 0 : round3(row.lotsTons - row.tons);
      row.lotsNote = row.tons === null ? 'Набрано ' + got : !diff ? 'Набрано ' + got + ' — как в заявке'
        : 'Набрано ' + got + ' из ' + commaDecimal(row.tons) + ' т — ' + (diff > 0 ? 'больше' : 'меньше') + ' на ' + commaDecimal(Math.abs(diff)) + ' т';
      row.lotsOff = !!diff;
      // Сколько не хватает до заявки: минус — набрано больше; заявленного тоннажа нет — null (индикатор у количества)
      row.lotsLeft = row.tons === null ? null : diff ? -diff : 0;
    });
    // Ставка доставки — по тоннам, которые едут из РФ: купленное в Беларуси (Андрей 2026-12-21) в них не входит
    var isLocal = function (row) { return row.priceFrom === 'local'; };
    var localTons = round3(metal.filter(isLocal).reduce(function (s, row) { return s + (row.tons || 0); }, 0));
    var delivery = deliveryFor(round3(tons - localTons), state.region || 'moscow', cfg);
    if (metal.length && metal.every(isLocal)) { delivery.rate = null; delivery.reason = 'весь металл у поставщиков в Беларуси'; delivery.local = true; }
    metal.forEach(function (row, n) {
      var price = picked[n];
      row.market = marketView(row, psm, cfg);
      row.saryarka = marketView(row, saryarka, cfg);
      row.localOffers = localOfferViews(row, localOffers, cfg);
      row.exchange = exchangeView(row, sources.exchange);
      row.currency = isLocal(row) ? 'BYN' : 'RUB';
      row.priceInfo = price && priceInfo(price, today, cfg);
      row.price = price && price.value;
      // Цены в заявке нет — подсказываем из памяти; в расчёт она идёт, только когда менеджер её подтвердит
      var remembered = price ? null : storedPrice(memory[row.key]);
      row.hint = remembered && hintFor(remembered, today, cfg);
      row.priceNote = !price ? 'нет цены' : row.priceInfo.stale ? STALE : null;
      // Цена поставщика без НДС России — снабжение вносит её в 1С (Андрей 2026-12-26); у белорусских цен НДС РФ нет
      row.priceNoVat = price && !isLocal(row) && SOURCES[price.source].vat ? round2(row.price / cfg.vatDivisor) : null;
      var calc = { row: row, price: price };
      calcs.push(calc);
      if (!price) return;
      if (isLocal(row)) {
        calc.perTon = round2(row.price);
      } else {
      calc.noVat = round2(SOURCES[price.source].vat ? row.price / cfg.vatDivisor : row.price);
      if (rate === null) return;
      calc.converted = round2(calc.noVat * rate / cfg.rateScale);
      calc.perTon = round2(calc.converted + (delivery.rate || 0));
      }
      row.entryPerTon = Math.round(calc.perTon);
      // Сетка: цена и вход — за м² (Андрей, 2026-12-22); расчёт идёт по весу (₽/т-эквивалент), доставка — по тоннажу
      if (row.mesh && row.mesh.kgM2) { row.priceM2 = round2(row.price * row.mesh.kgM2 / 1000); if (row.priceNoVat !== null) row.priceM2NoVat = round2(row.priceM2 / cfg.vatDivisor); row.entryPerM2 = round3(calc.perTon * row.mesh.kgM2 / 1000); }
      if (row.tons === null) return;
      calc.sum = round2(calc.perTon * row.tons);
      row.sum = Math.round(calc.sum);
      sum += calc.sum;
      priced++;
    });

    var recognized = weighed.length;
    var warnings = [];
    if (rated.missing) warnings.push(rated.missing);
    if (rated.info.source === 'nbrb-saved') {
      warnings.push('НБРБ не ответил — расчёт по сохранённому курсу на ' + rated.info.saved.date + ': проверьте курс (кнопка «Повторить запрос курса») или впишите свой');
    }
    // Источники давно не обновлялись (SourcesCore.freshness) — цена из СП и МС может быть не та, что у коллег
    if (sources.warning) warnings.push(sources.warning);
    // Без цены и с устаревшей ценой — весь металл в расчёте, и с весом, и без
    var unpriced = metal.filter(function (row) { return row.price === null; }).length;
    var noWeight = metal.filter(function (row) { return row.tons === null; }).length;
    if (noWeight) warnings.push('Тоннаж неполный (нет веса у ' + noWeight + ' поз.), ставка доставки может измениться');
    var offCalc = rows.filter(function (row) { return row.offCalc && !row.deleted; }).length;
    if (offCalc) warnings.push('Вне расчёта: ' + offCalc + ' поз. (не металл или нет в калькуляторе веса) — в сумму и КП не вошли, цену по ним дайте отдельно');
    var localStale = metal.filter(function (row) { return isLocal(row) && row.priceInfo.stale; }).length;
    if (localStale) warnings.push('Прайс поставщика в Беларуси устарел у ' + localStale + ' поз. — уточните цену у него');
    var stale = metal.filter(function (row) { return !isLocal(row) && row.priceInfo && row.priceInfo.stale; }).length;
    if (stale) warnings.push('Цена устарела у ' + stale + ' поз. — проверьте на mc.ru' + (metal.some(function (row) { return row.priceFrom === 'ntpz' && row.priceInfo.stale; }) ? ' и ntpz.ru' : ''));
    var ntpzRows = metal.filter(function (row) { return row.priceFrom === 'ntpz'; }).length;
    if (ntpzRows) warnings.push('Взята цена НТПЗ у ' + ntpzRows + ' поз.: ' + Ntpz.TERMS);
    ['Промстрой', 'Сарыарка'].forEach(function (label) {
      var mine = metal.filter(function (row) { return isLocal(row) && row.priceInfo.sourceLabel === label; });
      if (mine.length) warnings.push('Взята цена ' + label + ' у ' + mine.length + ' поз.: ' + [mine[0].supplierTerms, 'доставка до клиента во вход не включена'].filter(Boolean).join('; '));
    });
    var shortStock = metal.filter(function (row) { return row.stockNote; }).length;
    if (shortStock) warnings.push('Остатка СП не хватает у ' + shortStock + ' поз. — проверьте наличие у поставщика');
    var expiredRows = metal.filter(function (row) { return row.expiredNote; }).length;
    if (expiredRows) warnings.push(EXPIRED + ' — у ' + expiredRows + ' поз.');
    var noGradeRows = metal.filter(function (row) { return row.gradeNote; }).length;
    if (noGradeRows) warnings.push('Марка в СП не указана — цена взята как для рядовой стали у ' + noGradeRows + ' поз., уточните у поставщика');
    // Менеджер выбрал вручную предложение, которое не совпадает с заявкой точно (другой раскрой, ориентир и т. п.)
    var pickedRows = metal.filter(function (row) { return row.pickNote && !row.pickMissing; }).length;
    if (pickedRows) warnings.push('Выбраны вручную предложения, отличающиеся от заявки (другой раскрой, ориентир и т. п.) — у ' + pickedRows + ' поз. — подтвердите у поставщика');
    var pickMissing = metal.filter(function (row) { return row.pickMissing && row.lotOf === undefined; }).length;
    var lotMissing = metal.filter(function (row) { return row.pickMissing && row.lotOf !== undefined; }).length;
    if (lotMissing) warnings.push('Предложение партии не найдено у ' + lotMissing + ' поз. — партия без цены, уберите её или добавьте другую');
    if (pickMissing) warnings.push('Выбранное предложение не найдено в источниках у ' + pickMissing + ' поз. — расчёт по автоматическому подбору');
    var lotsOff = rows.filter(function (row) { return row.lotsOff && !row.deleted; }).length;
    if (lotsOff) warnings.push('Партии набраны не на заявленный тоннаж у ' + lotsOff + ' поз. — согласуйте количество с клиентом');
    if (delivery.rate === null && !delivery.local) warnings.push('Доставку уточнить у снабжения — вход посчитан без доставки');

    var sumNote = unpriced ? 'без ' + unpriced + ' ' + positionsGenitive(unpriced) + ', цену уточнить у снабжения' : null;
    var ctx = { cfg: cfg, rate: rate, delivery: delivery };
    // Расчёт по шагам: откуда каждая цифра. BYN — до копеек, итог — целыми, тонны — 3 знака
    var steps = {
      rate: rateStep(rated, cfg),
      tonnage: tonnageStep(round3(tons), noWeight, localTons),
      delivery: deliveryStep(delivery),
      rows: calcs.map(function (calc) {
        return { id: calc.row.id, title: calc.row.no + '. ' + (calc.row.offerName || calc.row.name), lines: rowSteps(calc, ctx) };
      }),
      total: totalStep(calcs, sum, sumNote),
      // Всё, что делает цифру ненадёжной, — в одном месте, в том числе свой курс и позиции без цены
      warnings: (rated.info.source === 'manual' && rate !== null ? ['Курс вписан вручную, а не взят у НБРБ'] : []).concat(warnings,
        sumNote ? [sumNote.charAt(0).toUpperCase() + sumNote.slice(1)] : [])
    };
    var totals = { tons: round3(tons), sum: Math.round(sum), recognized: recognized, priced: priced, noWeight: noWeight,
      sumNote: sumNote };
    return {
      rows: rows, units: UNITS, rate: rate, rateInfo: rated.info, warnings: warnings, delivery: delivery, steps: steps,
      memory: rememberPrices(memory, prices, today), totals: totals,
      // Цены заявки для автосохранения — с датой, когда вписаны: после обновления страницы
      // вчерашняя цена остаётся вчерашней. Стёртые и испорченные не сохраняются
      orderPrices: rememberPrices({}, prices, today),
      // В копию — те же предупреждения, что в расчёте по шагам: всё, что делает цифру ненадёжной
      copy: clipboardText(metal, totals, { cfg: cfg, rated: rated, delivery: delivery, warnings: steps.warnings })
    };
  }

  /** Ячейка книги Excel → текст для заявки: число — с запятой, без разрядов и без шума плавающей
      точки (562.98800000000006 → «562,988»); переводы строки и табуляции внутри ячейки — пробелом. */
  function bookCell(v) {
    if (v === null || v === undefined) return '';
    if (typeof v === 'number') return commaDecimal(parseFloat(v.toPrecision(12)));
    return String(v).replace(/\s+/g, ' ').trim();
  }

  /** Книга Excel { sheets: [{ rows }] } → текст заявки: все непустые строки всех листов, ячейки через
      табуляцию, пустые ячейки — пустые поля (колонки не съезжают), хвост из пустых ячеек отрезан.
      Шапка таблицы остаётся в тексте — её читает Parse.tableHint. */
  function bookToText(book) {
    var out = [];
    ((book && book.sheets) || []).forEach(function (sheet) {
      (sheet.rows || []).forEach(function (row) {
        var cells = (row || []).map(bookCell);
        while (cells.length && !cells[cells.length - 1]) cells.pop();
        if (cells.length) out.push(cells.join('\t'));
      });
    });
    return out.join('\n');
  }

  /** Вход за тонну без доставки, BYN: цена с НДС России → без НДС (до копейки) → в BYN по курсу (до копейки).
      Те же шаги, что у строки заявки в evaluate; курса нет — null */
  function entryByn(price, rate, cfg) {
    cfg = cfg || DEFAULTS;
    if (rate === null || rate === undefined || price === null || price === undefined) return null;
    return round2(round2(price / cfg.vatDivisor) * rate / cfg.rateScale);
  }

  // numText и copyName — для КП (quote-core.js): те же разряды и то же название позиции, что видит менеджер
  var api = { evaluate: evaluate, bookToText: bookToText, entryByn: entryByn, numText: numText, positionName: copyName, marketTotalFor: marketTotalFor };
  if (isNode) module.exports = api;
  else root.HelperCore = api;
})(this);
