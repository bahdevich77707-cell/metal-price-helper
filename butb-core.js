/* Биржевые отчёты БУТБ по чёрным металлам (Андрей 2026-12-24): разбор, проверки, дубликаты и динамика — без сети и DOM.
   Два отчёта за торговый день, оба с сайта биржи (Excel .xls, бывают пересохранены в .xlsx):
   - «Биржевая котировка по биржевым сделкам на черные металлы…» (сводка BM, type 'bm') — только сделки от 20 т:
     средневзвешенная цена за 1 т и та же цена «предыдущего торгового периода» (период — месяц, внизу отчёта);
   - «Ценовые итоги по биржевым сделкам с черными металлами…» (type 'results') — сделки до 20 т: объём, единица,
     число сделок, мин/макс/средневзвешенная, любые единицы (т, шт, м) и валюты (BYN, RUB).
   Колонки ищутся по словам шапки, дата — числом Excel над шапкой. Сравнивать можно только одну позицию:
   тот же отчёт, наименование, типоразмер, марка, условия поставки и оплаты, валюта, единица (`keyOf`).
   Браузер: window.ButbCore. Node (тесты): module.exports. */
(function (root) {
  'use strict';

  var isNode = typeof module !== 'undefined' && module.exports;

  var TYPES = {
    bm: { label: 'Биржевая котировка (сводка BM)', segment: 'сделки от 20 т' },
    results: { label: 'Итоги торгов', segment: 'сделки до 20 т' },
    // Андрей 2026-12-31: те же колонки, что у итогов, но другие торги — без отдельного типа вытесняли итоги за тот же день
    dvp: { label: 'Итоги торгов «поставка против платежа»', segment: 'поставка против платежа' },
  };

  // Колонки: id → как узнать по шапке (строчными, без пробелов и дефисов, латинская «m» → «м») и как назвать в ошибке
  var COLS = [
    { id: 'no', label: '№', test: function (h) { return h === '№'; } },
    { id: 'name', label: 'Наименование товара', test: function (h) { return h.indexOf('наименованиетовара') === 0; } },
    { id: 'size', label: 'Типоразмер', test: function (h) { return h.indexOf('типоразмер') === 0; } },
    { id: 'grade', label: 'Марка стали', test: function (h) { return h.indexOf('марка') === 0; } },
    { id: 'delivery', label: 'Условия поставки', test: function (h) { return h.indexOf('условияпоставки') === 0; } },
    { id: 'payment', label: 'Условия оплаты', test: function (h) { return h.indexOf('условияоплаты') === 0; } },
    { id: 'volume', label: 'Общий объем', test: function (h) { return h.indexOf('общийобъем') === 0; } },
    { id: 'unit', label: 'Ед. изм.', test: function (h) { return h.indexOf('ед.изм') === 0; } },
    { id: 'deals', label: 'Кол-во сделок', test: function (h) { return h.indexOf('колвосделок') === 0; } },
    { id: 'currency', label: 'Валюта', test: function (h) { return h.indexOf('валюта') === 0; } },
    { id: 'min', label: 'Мин. цена', test: function (h) { return h.indexOf('мин') === 0; } },
    { id: 'max', label: 'Макс. цена', test: function (h) { return h.indexOf('макс') === 0; } },
    { id: 'periodAvg', label: 'Средневзвешенная цена предыдущего периода', test: function (h) { return h.indexOf('средневзвеш') === 0 && h.indexOf('предыдущ') >= 0; } },
    { id: 'avg', label: 'Средневзвешенная цена', test: function (h) { return h.indexOf('средневзвеш') === 0; } },
    { id: 'change', label: 'Изменение средневзвешенной цены', test: function (h) { return h.indexOf('изменение') === 0; } },
  ];
  var REQUIRED = {
    bm: ['name', 'size', 'grade', 'delivery', 'payment', 'currency', 'avg', 'periodAvg'],
    results: ['name', 'size', 'grade', 'delivery', 'payment', 'volume', 'unit', 'deals', 'currency', 'min', 'max', 'avg'],
  };
  REQUIRED.dvp = REQUIRED.results;

  // Категория по началу наименования; пластик — не металл вовсе, нержавейка и цветные — не чёрный прокат
  var CATEGORIES = [
    ['Арматура', /^арматур/], ['Катанка', /^катанк/], ['Проволока', /^проволок/], ['Сетка', /^сетк/], ['Лист', /^лист/],
    ['Полоса', /^полос/], ['Лента', /^лент/], ['Круг', /^круг/], ['Квадрат', /^квадрат/], ['Шестигранник', /^шестигран/],
    ['Уголок', /^уголок/], ['Швеллер', /^швеллер/], ['Балка', /^(балк|двутавр)/], ['Трубы', /^труб/],
    ['Профиль гнутый', /^профиль/], ['Рельсы', /^рельс/], ['Лом', /^лом/],
  ];
  var PLASTIC = /пвх|полиэтилен|полипропилен|пластик/;
  var NOT_FERROUS = /нерж|алюмин|медн|латун|бронз|титан/;
  var OTHER = 'Прочее';

  function clean(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); }
  function headerWord(h) { return clean(h).toLowerCase().replace(/m/g, 'м').replace(/[\s\-]/g, ''); }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function round2(x) { return Math.round(x * 100) / 100; }

  function serialToIso(n) {
    var d = new Date(Date.UTC(1899, 11, 30) + Math.round(n) * 86400000);
    return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
  }
  function ruToIso(s) { var m = /(\d{2})\.(\d{2})\.(\d{4})/.exec(s); return m ? m[3] + '-' + m[2] + '-' + m[1] : null; }
  function isoToRu(iso) { return iso ? iso.slice(8, 10) + '.' + iso.slice(5, 7) + '.' + iso.slice(0, 4) : ''; }
  function dayNo(iso) { return Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 86400000; }
  function addDays(iso, n) { var d = new Date((dayNo(iso) + n) * 86400000); return d.toISOString().slice(0, 10); }

  /** Число из ячейки: число как есть; «+109,58», «1 234,5» — числом; «-», «─», пусто — null; иначе NaN */
  function num(v) {
    if (typeof v === 'number') return v;
    var s = clean(v).replace(/\s/g, '');
    if (s === '' || /^[-─—–]$/.test(s)) return null;
    s = s.replace(',', '.');
    return /^[+-]?\d+(\.\d+)?$/.test(s) ? Number(s) : NaN;
  }

  /** «10,00х1500х6000» → «10×1500×6000», «28,0х3,0» → «28×3», 16 → «16» */
  function normSize(v) {
    var s = clean(v);
    s = s.replace(/(\d)\s*[хХxX×*]\s*(?=\d)/g, '$1×');
    return s.replace(/\d+[.,]\d+/g, function (m) { return String(Number(m.replace(',', '.'))).replace('.', ','); });
  }
  function normGrade(v) { var s = clean(v); return /^[-─—–]$/.test(s) ? '' : s; }

  function categoryOf(name) {
    var n = clean(name).toLowerCase();
    if (PLASTIC.test(n)) return { category: OTHER, ferrous: false };
    for (var i = 0; i < CATEGORIES.length; i++) {
      if (CATEGORIES[i][1].test(n)) return { category: CATEGORIES[i][0], ferrous: !NOT_FERROUS.test(n) };
    }
    return { category: OTHER, ferrous: false };
  }

  /** Тождество позиции: сравниваются только строки с одинаковым ключом */
  function keyOf(x) {
    return [x.type, clean(x.name).toLowerCase(), normSize(x.size), normGrade(x.grade).toLowerCase(),
      clean(x.delivery).toLowerCase(), clean(x.payment).toLowerCase(), clean(x.currency).toUpperCase(), clean(x.unit).toLowerCase()].join('|');
  }

  // Отпечаток данных отчёта (FNV-1a, два прохода): одинаковые данные в .xls и пересохранённом .xlsx — одинаковый отпечаток
  function fingerprint(s) {
    function fnv(seed) {
      var h = seed >>> 0;
      for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
      return ('0000000' + h.toString(16)).slice(-8);
    }
    return fnv(2166136261) + fnv(0x9747b28c);
  }

  function rowsOf(book) { return (book && book.sheets && book.sheets[0] && book.sheets[0].rows) || []; }

  function findHeader(rows) {
    for (var i = 0; i < Math.min(rows.length, 40); i++) {
      var r = rows[i] || [];
      var words = r.map(headerWord);
      if (words.some(function (w) { return w.indexOf('наименованиетовара') === 0; }) &&
        words.some(function (w) { return w.indexOf('условияоплаты') === 0; })) return i;
    }
    return -1;
  }

  function topText(rows, upTo) {
    var out = [];
    for (var i = 0; i < upTo; i++) (rows[i] || []).forEach(function (v) { if (typeof v === 'string' && clean(v)) out.push(clean(v)); });
    return out;
  }

  /** Биржевой отчёт БУТБ (любой товарной секции) — по шапке и заголовку, без полного разбора */
  function isReport(book) {
    var rows = rowsOf(book);
    var h = findHeader(rows);
    if (h < 0) return false;
    return /итоги|котировк/i.test(topText(rows, h).join(' '));
  }

  /** Книга (ZipCore.readWorkbook) → отчёт:
      { ok, type, typeLabel, segment, title, date, prevPeriod, items, skipped, warnings, errors, hash }.
      opts.today (ГГГГ-ММ-ДД) — проверка «дата торгов позже сегодняшней» и выходного дня. Не бросает исключений. */
  function parseReport(book, fileName, opts) {
    opts = opts || {};
    var out = { ok: false, type: null, typeLabel: '', segment: '', title: '', date: null, prevPeriod: null,
      items: [], skipped: [], warnings: [], errors: [], hash: null };
    var rows = rowsOf(book);
    var h = findHeader(rows);
    var top = h >= 0 ? topText(rows, h) : [];
    var title = top.filter(function (t) { return /итоги|котировк/i.test(t); })[0] || '';
    if (h < 0 || !title) { out.errors.push('Это не биржевой отчёт БУТБ: нет шапки «Наименование товара … Условия оплаты» и заголовка итогов или котировки'); return out; }
    out.title = title;

    var header = rows[h].map(headerWord);
    var all = top.join(' ').toLowerCase();
    var ferrous = /черн/.test(all) || header.some(function (w) { return w === 'маркастали'; });
    if (/поставка\s+против\s+платежа/.test(all) && ferrous) out.type = 'dvp';
    else if (/котировк/i.test(title)) out.type = 'bm';
    else if (ferrous) out.type = 'results';
    else { out.errors.push('Это «' + title + '» — в биржевой аналитике только чёрные металлы'); return out; }
    if (out.type === 'bm' && !/черн/.test(all)) { out.errors.push('Это «' + title + '» — в биржевой аналитике только чёрные металлы'); return out; }
    out.typeLabel = TYPES[out.type].label;
    out.segment = out.type === 'dvp' ? TYPES.dvp.segment : /до\s*20\s*т/.test(all) ? 'сделки до 20 т' : /20\s*т\s*и\s*более/.test(all) ? 'сделки от 20 т' : TYPES[out.type].segment;

    // Колонки
    var col = {};
    header.forEach(function (w, i) {
      if (!w) return;
      for (var c = 0; c < COLS.length; c++) {
        if (col[COLS[c].id] === undefined && COLS[c].test(w)) { col[COLS[c].id] = i; break; }
      }
    });
    var missing = REQUIRED[out.type].filter(function (id) { return col[id] === undefined; });
    if (missing.length) {
      out.errors.push('Структура отчёта изменилась: нет колонки ' + missing.map(function (id) {
        return '«' + COLS.filter(function (c) { return c.id === id; })[0].label + '»';
      }).join(', '));
      return out;
    }

    // Дата торгов: число Excel над шапкой (в BM — рядом с «Торговый день», в итогах — само по себе)
    for (var i = 0; i < h && !out.date; i++) {
      (rows[i] || []).forEach(function (v) {
        if (out.date) return;
        if (typeof v === 'number' && v > 30000 && v < 80000) out.date = serialToIso(v);
        else if (typeof v === 'string' && /^\s*\d{2}\.\d{2}\.\d{4}\s*$/.test(v)) out.date = ruToIso(v);
      });
    }
    if (!out.date) { out.errors.push('В отчёте не найдена дата торгов'); return out; }

    // Строки
    var lastNo = null;
    for (var r = h + 1; r < rows.length; r++) {
      var row = rows[r] || [];
      var no = num(row[col.no === undefined ? 0 : col.no]);
      if (typeof no !== 'number' || isNaN(no)) {
        var text = row.map(clean).join(' ');
        var period = /Торговый период/i.test(text) && /(\d{2}\.\d{2}\.\d{4})\s*[-–—]\s*(\d{2}\.\d{2}\.\d{4})/.exec(text);
        if (period) out.prevPeriod = { from: ruToIso(period[1]), to: ruToIso(period[2]) };
        continue;
      }
      var get = function (id) { return col[id] === undefined ? undefined : row[col[id]]; };
      var name = clean(get('name'));
      var label = '№ ' + no + ' «' + [name, clean(get('size'))].filter(Boolean).join(' ') + '»';
      if (lastNo !== null && no !== lastNo + 1) out.warnings.push('Нумерация: после № ' + lastNo + ' идёт № ' + no);
      lastNo = no;
      var avg = num(get('avg'));
      if (!name) { out.skipped.push(label + ': нет наименования'); continue; }
      if (typeof avg !== 'number' || isNaN(avg) || avg <= 0) { out.skipped.push(label + ': нет средневзвешенной цены'); continue; }
      var it = {
        no: no, type: out.type, name: name, size: normSize(get('size')), sizeRaw: clean(get('size')), grade: normGrade(get('grade')),
        delivery: clean(get('delivery')), payment: clean(get('payment')), currency: clean(get('currency')).toUpperCase(),
        unit: out.type === 'bm' ? 'т' : clean(get('unit')),
        volume: null, deals: null, min: null, max: null, avg: avg, periodAvg: null, periodChange: null, periodChangePct: null,
      };
      if (out.type !== 'bm') {
        ['volume', 'deals', 'min', 'max'].forEach(function (id) { var v = num(get(id)); it[id] = typeof v === 'number' && !isNaN(v) ? v : null; });
        if (it.min === null || it.max === null) out.warnings.push(label + ': нет мин. или макс. цены');
        else if (it.min > it.max + 0.005) out.warnings.push(label + ': мин. цена больше макс.');
        else if (avg < it.min - 0.01 || avg > it.max + 0.01) out.warnings.push(label + ': средневзвешенная ' + avg + ' вне вилки ' + it.min + '–' + it.max);
        if (it.volume === null || it.volume <= 0) out.warnings.push(label + ': нет объёма');
        if (it.deals === null || it.deals < 1 || Math.round(it.deals) !== it.deals) out.warnings.push(label + ': неверное число сделок');
      } else {
        var pa = num(get('periodAvg'));
        it.periodAvg = typeof pa === 'number' && !isNaN(pa) ? pa : null;
        if (col.change !== undefined) {
          var ch = num(row[col.change]), pct = num(row[col.change + 1]);
          it.periodChange = typeof ch === 'number' && !isNaN(ch) ? ch : null;
          it.periodChangePct = typeof pct === 'number' && !isNaN(pct) ? pct : null;
        }
      }
      var cat = categoryOf(name);
      it.category = cat.category;
      it.ferrous = cat.ferrous;
      it.perTon = /^т\.?$/i.test(it.unit);
      it.key = keyOf(it);
      out.items.push(it);
    }
    if (!out.items.length) out.errors.push('В отчёте нет ни одной позиции с ценой');

    // Дата: имя файла, сегодня, выходной
    var fileDate = ruToIso(String(fileName || ''));
    if (fileDate && fileDate !== out.date) out.warnings.push('Дата: в имени файла ' + isoToRu(fileDate) + ', в отчёте ' + isoToRu(out.date) + ' — взята дата из отчёта');
    if (opts.today && out.date > opts.today) out.errors.push('Дата торгов ' + isoToRu(out.date) + ' позже сегодняшней (' + isoToRu(opts.today) + ') — проверьте файл');
    var wd = new Date(dayNo(out.date) * 86400000).getUTCDay();
    if (wd === 0 || wd === 6) out.warnings.push('Дата торгов ' + isoToRu(out.date) + ' — выходной (' + (wd === 6 ? 'суббота' : 'воскресенье') + '): проверьте, тот ли это отчёт');

    out.hash = fingerprint(JSON.stringify([out.type, out.date, out.items.map(function (x) {
      return [x.key, x.avg, x.min, x.max, x.volume, x.deals, x.periodAvg];
    })]));
    out.ok = out.errors.length === 0;
    return out;
  }

  function uploaded(f) { return f.createdTime || f.modifiedTime || ''; }

  /** Файлы папки с разобранными отчётами → что идёт в аналитику и журнал.
      files: [{ id, name, createdTime, modifiedTime, user, report }]. На один тип и дату торгов в аналитику идёт один файл:
      содержимое последней загрузки; те же данные ещё раз — «duplicate» (of: id первого такого), прежние данные — «replaced» (by). */
  function pick(files) {
    var log = [], used = [], groups = {};
    (files || []).forEach(function (f) {
      var rep = f.report;
      var entry = { id: f.id, name: f.name, createdTime: uploaded(f), user: f.user || null, status: 'error',
        type: rep && rep.type || null, date: rep && rep.date || null, count: rep && rep.items ? rep.items.length : 0,
        errors: rep && rep.errors || ['файл не прочитан'], warnings: rep && rep.warnings || [], of: null, by: null };
      log.push(entry);
      if (rep && rep.ok) { var g = rep.type + '|' + rep.date; (groups[g] = groups[g] || []).push({ f: f, e: entry }); }
    });
    Object.keys(groups).forEach(function (g) {
      var list = groups[g].sort(function (a, b) { return uploaded(a.f) < uploaded(b.f) ? -1 : uploaded(a.f) > uploaded(b.f) ? 1 : 0; });
      var current = list[list.length - 1].f.report.hash;
      var firstOf = {};
      list.forEach(function (x) { if (!firstOf[x.f.report.hash]) firstOf[x.f.report.hash] = x; });
      var main = firstOf[current];
      list.forEach(function (x) {
        var first = firstOf[x.f.report.hash];
        if (x === main) { x.e.status = 'used'; used.push(x.f); }
        else if (first !== x) { x.e.status = 'duplicate'; x.e.of = first.f.id; }
        else { x.e.status = 'replaced'; x.e.by = main.f.id; }
      });
    });
    log.sort(function (a, b) { return a.createdTime < b.createdTime ? 1 : a.createdTime > b.createdTime ? -1 : 0; });
    used.sort(function (a, b) { return a.report.date < b.report.date ? -1 : a.report.date > b.report.date ? 1 : 0; });
    return { used: used, log: log };
  }

  function reportsOf(list) { return (list || []).map(function (x) { return x && x.report ? x.report : x; }).filter(function (r) { return r && r.ok !== false; }); }

  /** Отчёты → Map(ключ → { …поля позиции, points: [{ date, avg, min, max, volume, deals, periodAvg, periodChange, periodChangePct }] по датам }) */
  function series(list) {
    var map = new Map();
    reportsOf(list).forEach(function (rep) {
      rep.items.forEach(function (x) {
        var s = map.get(x.key);
        if (!s) {
          s = { key: x.key, type: rep.type, name: x.name, size: x.size, sizeRaw: x.sizeRaw || x.size, grade: x.grade, delivery: x.delivery, payment: x.payment,
            currency: x.currency, unit: x.unit, category: x.category, ferrous: x.ferrous, perTon: x.perTon, points: [] };
          map.set(x.key, s);
        }
        var p = { date: rep.date, avg: x.avg, min: x.min == null ? null : x.min, max: x.max == null ? null : x.max,
          volume: x.volume == null ? null : x.volume, deals: x.deals == null ? null : x.deals, periodAvg: x.periodAvg == null ? null : x.periodAvg,
          periodChange: x.periodChange == null ? null : x.periodChange, periodChangePct: x.periodChangePct == null ? null : x.periodChangePct };
        var same = s.points.filter(function (q) { return q.date === p.date; })[0];
        if (!same) { s.points.push(p); return; }
        // Две строки одной позиции в одном отчёте: средняя по объёму, вилка — шире
        if (same.volume && p.volume) same.avg = round2((same.avg * same.volume + p.avg * p.volume) / (same.volume + p.volume));
        same.min = same.min == null ? p.min : p.min == null ? same.min : Math.min(same.min, p.min);
        same.max = same.max == null ? p.max : p.max == null ? same.max : Math.max(same.max, p.max);
        if (same.volume != null && p.volume != null) same.volume = round2(same.volume + p.volume);
        if (same.deals != null && p.deals != null) same.deals += p.deals;
      });
    });
    map.forEach(function (s) { s.points.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; }); });
    return map;
  }

  function diff(from, to) {
    var change = round2(to - from);
    return { change: change, changePct: from ? round2(change / from * 100) : null };
  }

  /** Последние торги отчёта type: { date, prevDate, rows, missing }.
      rows — позиции этого дня; prev — последняя сделка по той же позиции раньше (prevGap — не на прошлых торгах);
      missing — позиции, у которых в этот день сделок нет (за opts.missingDays дней, по умолчанию 30): дата и цена последней сделки. */
  function latest(list, type, opts) {
    opts = opts || {};
    var reps = reportsOf(list).filter(function (r) { return r.type === type && (!opts.date || r.date <= opts.date); });
    var dates = reps.map(function (r) { return r.date; }).filter(function (d, i, a) { return a.indexOf(d) === i; }).sort();
    if (!dates.length) return { date: null, prevDate: null, rows: [], missing: [] };
    var date = dates[dates.length - 1], prevDate = dates.length > 1 ? dates[dates.length - 2] : null;
    var all = series(reps), rows = [], missing = [];
    var since = addDays(date, -(opts.missingDays || 30));
    all.forEach(function (s) {
      var pts = s.points, last = pts[pts.length - 1];
      if (last.date === date) {
        var prev = pts.length > 1 ? pts[pts.length - 2] : null;
        var row = Object.assign({}, s, { points: undefined }, last, { prev: prev, change: null, changePct: null, prevGap: false });
        delete row.points;
        if (prev) { var d = diff(prev.avg, last.avg); row.change = d.change; row.changePct = d.changePct; row.prevGap = prev.date !== prevDate; }
        rows.push(row);
      } else if (last.date >= since) {
        var m = Object.assign({}, s, { lastDate: last.date, lastAvg: last.avg });
        delete m.points;
        missing.push(m);
      }
    });
    return { date: date, prevDate: prevDate, rows: rows, missing: missing };
  }

  /** Изменение за период: окно [asOf − days, asOf]; от первой сделки окна к последней, мин/макс средневзвешенной в окне.
      Дни без сделок не заполняются. Одна сделка — change null. Сделок в окне нет — null. */
  function periodChange(points, days, asOf) {
    var from = addDays(asOf, -days);
    var w = (points || []).filter(function (p) { return p.date >= from && p.date <= asOf; });
    if (!w.length) return null;
    var first = w[0], last = w[w.length - 1];
    var avgs = w.map(function (p) { return p.avg; });
    var out = { days: days, from: first, to: last, count: w.length, change: null, changePct: null,
      min: Math.min.apply(null, avgs), max: Math.max.apply(null, avgs) };
    if (w.length > 1) { var d = diff(first.avg, last.avg); out.change = d.change; out.changePct = d.changePct; }
    return out;
  }

  /** Даты торгов по типам отчёта, новые первыми */
  function dates(list) {
    var out = { bm: [], results: [], dvp: [], all: [] };
    reportsOf(list).forEach(function (r) {
      if (out[r.type] && out[r.type].indexOf(r.date) < 0) out[r.type].push(r.date);
      if (out.all.indexOf(r.date) < 0) out.all.push(r.date);
    });
    Object.keys(out).forEach(function (k) { out[k].sort().reverse(); });
    return out;
  }

  var PAY_ORDER = ['Отсрочка', 'Предоплата'];
  var CAT_ORDER = CATEGORIES.map(function (c) { return c[0]; }).concat([OTHER]);
  function sizeNums(s) { return (String(s).match(/\d+(?:,\d+)?/g) || []).map(function (n) { return Number(n.replace(',', '.')); }); }
  function bySize(a, b) {
    var x = sizeNums(a), y = sizeNums(b);
    for (var i = 0; i < Math.max(x.length, y.length); i++) {
      if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0);
    }
    return String(a).localeCompare(String(b), 'ru');
  }
  function sortedUniq(xs) { return xs.filter(function (x, i) { return x && xs.indexOf(x) === i; }).sort(function (a, b) { return a.localeCompare(b, 'ru'); }); }

  /** Экран «Последние торги»: одна строка на товар (наименование, размер, марка, поставка, валюта, единица),
      цены по условиям оплаты — в pay[оплата] (строка latest с prev/change). opts: { type, date, all, category, grade, size, query }.
      По умолчанию — чёрный прокат с ценой за тонну и любая сетка (её продают в м² и штуках); all — всё. categories/grades — для выбора, из строк до фильтров категории/марки. */
  function table(list, opts) {
    opts = opts || {};
    var l = latest(list, opts.type, { date: opts.date });
    var shown = function (x) { return opts.all || (x.ferrous && x.perTon) || x.category === 'Сетка'; };
    var base = l.rows.filter(shown);
    var cats = sortedUniq(base.map(function (x) { return x.category; })).sort(function (a, b) { return CAT_ORDER.indexOf(a) - CAT_ORDER.indexOf(b); });
    var grades = sortedUniq(base.map(function (x) { return x.grade; }));
    var size = opts.size ? normSize(opts.size).toLowerCase() : '';
    var wanted = queryMatch(opts.query);
    var hit = function (x) {
      if (opts.category && x.category !== opts.category) return false;
      if (opts.grade && x.grade !== opts.grade) return false;
      if (size && x.size.toLowerCase().indexOf(size) < 0) return false;
      var text = (x.name + ' ' + x.size + ' ' + x.sizeRaw + ' ' + x.grade).toLowerCase();
      return wanted(text);
    };
    var groups = {}, order = [], payments = [];
    base.filter(hit).forEach(function (x) {
      var g = [x.name, x.size, x.grade, x.delivery, x.currency, x.unit].join('|').toLowerCase();
      if (!groups[g]) {
        groups[g] = { name: x.name, size: x.size, grade: x.grade, delivery: x.delivery, currency: x.currency, unit: x.unit,
          category: x.category, ferrous: x.ferrous, perTon: x.perTon, pay: {}, volume: null, deals: null };
        order.push(g);
      }
      var r = groups[g];
      r.pay[x.payment] = x;
      if (x.volume != null) r.volume = round2((r.volume || 0) + x.volume);
      if (x.deals != null) r.deals = (r.deals || 0) + x.deals;
      if (payments.indexOf(x.payment) < 0) payments.push(x.payment);
    });
    var rank = function (p) { var i = PAY_ORDER.indexOf(p); return i < 0 ? 99 : i; };
    payments.sort(function (a, b) { return rank(a) - rank(b) || a.localeCompare(b, 'ru'); });
    var rows = order.map(function (g) { return groups[g]; }).sort(function (a, b) {
      return CAT_ORDER.indexOf(a.category) - CAT_ORDER.indexOf(b.category) || a.name.localeCompare(b.name, 'ru') ||
        bySize(a.size, b.size) || a.grade.localeCompare(b.grade, 'ru') || a.delivery.localeCompare(b.delivery, 'ru');
    });
    var missing = l.missing.filter(function (x) { return shown(x) && hit(x); });
    return { type: opts.type, date: l.date, prevDate: l.prevDate, payments: payments, rows: rows, missing: missing, categories: cats, grades: grades };
  }

  /** Поиск: слова внутри запроса — все сразу; несколько позиций — через «;» или запятую с пробелом
      (запятая без пробела — это дробь в размере: «12,7×0,8»). */
  function queryMatch(query) {
    var any = clean(query).toLowerCase().split(/;|,\s+|,$/).map(function (q) { return q.split(' ').filter(Boolean); }).filter(function (w) { return w.length; });
    return function (text) {
      return !any.length || any.some(function (words) { return words.every(function (w) { return text.indexOf(w) >= 0; }); });
    };
  }

  /** Экран «Объёмы за период» (Андрей 2027-01-02: сколько какой позиции продано, когда и как менялась цена).
      opts: { type, from, to, category, query, all }. Строка — товар, как в table(); объём, сделки и дни с торгами — суммой за период;
      pay[оплата] — средняя цена по объёму и изменение от первого дня периода с этой оплатой к последнему; history — каждая сделка по датам.
      Объёмы есть только в итогах (до 20 т и «против платежа»): в сводке BM биржа их не публикует. */
  function volumes(list, opts) {
    var reps = reportsOf(list).filter(function (r) {
      return r.type === opts.type && (!opts.from || r.date >= opts.from) && (!opts.to || r.date <= opts.to);
    }).sort(function (a, b) { return a.date < b.date ? -1 : 1; });
    var wanted = queryMatch(opts.query);
    var groups = {}, order = [], cats = [];
    reps.forEach(function (rep) {
      rep.items.forEach(function (x) {
        if (x.avg == null || !(opts.all || (x.ferrous && x.perTon) || x.category === 'Сетка')) return;
        cats.push(x.category);
        if (opts.category && x.category !== opts.category) return;
        var text = (x.name + ' ' + x.size + ' ' + (x.sizeRaw || '') + ' ' + x.grade).toLowerCase();
        if (!wanted(text)) return;
        var g = [x.name, x.size, x.grade, x.delivery, x.currency, x.unit].join('|').toLowerCase();
        if (!groups[g]) {
          groups[g] = { name: x.name, size: x.size, grade: x.grade, delivery: x.delivery, currency: x.currency, unit: x.unit,
            category: x.category, perTon: x.perTon, volume: 0, deals: 0, pay: {}, history: [] };
          order.push(g);
        }
        var r = groups[g];
        r.volume = round2(r.volume + (x.volume || 0));
        r.deals += x.deals || 0;
        r.history.push({ date: rep.date, payment: x.payment, avg: x.avg, min: x.min == null ? null : x.min, max: x.max == null ? null : x.max,
          volume: x.volume == null ? null : x.volume, deals: x.deals == null ? null : x.deals, change: null, changePct: null });
      });
    });
    var rank = function (p) { var i = PAY_ORDER.indexOf(p); return i < 0 ? 99 : i; };
    var payments = [];
    var rows = order.map(function (g) {
      var r = groups[g], by = {}, days = {};
      r.history.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : rank(a.payment) - rank(b.payment); });
      r.history.forEach(function (h) {
        days[h.date] = true;
        var p = by[h.payment] || (by[h.payment] = []), prev = p[p.length - 1];
        if (prev) { h.change = round2(h.avg - prev.avg); h.changePct = prev.avg ? round2(h.change / prev.avg * 100) : null; }
        p.push(h);
      });
      Object.keys(by).forEach(function (name) {
        var p = by[name], first = p[0], last = p[p.length - 1], weight = 0, sum = 0;
        p.forEach(function (h) { var w = h.volume || 0; weight += w; sum += h.avg * w; });
        var avg = weight ? sum / weight : p.reduce(function (s, h) { return s + h.avg; }, 0) / p.length;
        var change = p.length > 1 ? round2(last.avg - first.avg) : null;
        r.pay[name] = { avg: round2(avg), from: first.date, to: last.date, change: change,
          changePct: change != null && first.avg ? round2(change / first.avg * 100) : null };
        if (payments.indexOf(name) < 0) payments.push(name);
      });
      r.days = Object.keys(days).length;
      return r;
    });
    payments.sort(function (a, b) { return rank(a) - rank(b) || a.localeCompare(b, 'ru'); });
    // Тонны первыми: складывать и сравнивать м² с тоннами нельзя
    rows.sort(function (a, b) { return (b.perTon - a.perTon) || a.unit.localeCompare(b.unit, 'ru') || b.volume - a.volume || a.name.localeCompare(b.name, 'ru'); });
    var totals = [];
    rows.forEach(function (r) {
      var t = totals.filter(function (x) { return x.unit === r.unit; })[0];
      if (!t) totals.push(t = { unit: r.unit, volume: 0 });
      t.volume = round2(t.volume + r.volume);
    });
    return { dates: reps.map(function (r) { return r.date; }), rows: rows, payments: payments, totals: totals,
      deals: rows.reduce(function (s, r) { return s + r.deals; }, 0),
      categories: sortedUniq(cats).sort(function (a, b) { return CAT_ORDER.indexOf(a) - CAT_ORDER.indexOf(b); }) };
  }

  /** Точки ряда → куски линии графика: соседние точки соединяются, только если между ними не было торгов этого отчёта
      (торги были, а сделок по позиции нет — разрыв; выходные — не торги, линия не рвётся). tradeDays — даты отчётов этого типа */
  function segments(points, tradeDays) {
    var days = (tradeDays || []).slice().sort(), out = [], cur = [];
    (points || []).forEach(function (p) {
      if (cur.length) {
        var prev = cur[cur.length - 1];
        var between = days.some(function (d) { return d > prev.date && d < p.date; });
        if (between) { out.push(cur); cur = []; }
      }
      cur.push(p);
    });
    if (cur.length) out.push(cur);
    return out;
  }

  /** Отчёт загружен недавно: прошло меньше hours часов, суббота и воскресенье не считаются (как «НОВОЕ» у прайсов) */
  function isNew(createdIso, nowIso, hours) {
    var a = Date.parse(createdIso || ''), b = Date.parse(nowIso || '');
    if (isNaN(a) || isNaN(b) || b < a) return false;
    var ms = 0, step = 3600000;
    for (var t = a; t < b; t += step) {
      var wd = new Date(t).getUTCDay();
      if (wd !== 0 && wd !== 6) ms += Math.min(step, b - t);
    }
    return ms < hours * 3600000;
  }

  // Версия разбора: архив страницы exchange.html перечитывает файлы, разобранные прежней версией
  var VERSION = 2; // 2: «поставка против платежа» — отдельный тип (2026-12-31)

  var api = {
    VERSION: VERSION, dates: dates, table: table, segments: segments, isNew: isNew,
    TYPES: TYPES, parseReport: parseReport, isReport: isReport, volumes: volumes, categoryOf: categoryOf, keyOf: keyOf, normSize: normSize,
    pick: pick, series: series, latest: latest, periodChange: periodChange, isoToRu: isoToRu, addDays: addDays,
  };
  if (isNode) module.exports = api;
  else root.ButbCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
