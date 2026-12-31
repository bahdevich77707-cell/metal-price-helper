/* Динамика цен Металл Сервиса: два прайса МС → индекс изменения по группам (разделам прайса), позиции группы,
   появившиеся и пропавшие позиции; тренд общего индекса по всем прайсам архива.
   Правила (дизайн 2026-12-18, решения Андрея): индекс группы — среднее изменение в % по позициям, которые есть в
   обоих прайсах, без уценки/неконда (special); общий индекс — среднее индексов групп поровну (иначе трубы с сотнями
   размеров перевешивают всё). Одинаковые строки (швеллер без серии — по две на номер) сопоставляются по порядку;
   если их число изменилось (партии, склады: «Ст3 н/обр 4» — 2 строки, стало 3), сравнивается «цена от» — самая
   низкая строка до и после, у позиции rows: [было строк, стало]. Поле группы unmatched оставлено (всегда 0).
   Работает в браузере (window.DynamicsCore) и в Node. Без сети и DOM. */
(function (root) {
  'use strict';

  var isNode = typeof module !== 'undefined' && module.exports;
  var FIELDS = ['section', 'text', 'grade', 'cut', 'special', 'metal', 'variant', 'price'];

  /** Позиции прайса → копии только с полями динамики (для хранения архива) */
  function compact(items) {
    return (items || []).map(function (x) {
      var c = {};
      FIELDS.forEach(function (f) { c[f] = x[f] === undefined ? null : x[f]; });
      return c;
    });
  }

  /** Архив { id: { name, modifiedTime, date, items, error } } → прайсы по дате; одна дата — новее по modifiedTime */
  function prices(archive) {
    var byDate = {};
    Object.keys(archive || {}).forEach(function (id) {
      var r = archive[id];
      if (!r || r.error || !r.date || !(r.items || r.light)) return;
      var cur = byDate[r.date];
      if (cur && String(cur.modifiedTime) >= String(r.modifiedTime)) return;
      byDate[r.date] = { date: r.date, fileId: id, fileName: r.name, modifiedTime: r.modifiedTime, items: r.items || null };
    });
    return Object.keys(byDate).sort().map(function (d) { return byDate[d]; });
  }

  /** Файлы архива, не попавшие в сравнение, → ['имя — причина'] (без даты в шапке, ошибка разбора) */
  function skipped(archive) {
    var out = [];
    Object.keys(archive || {}).forEach(function (id) {
      var r = archive[id];
      if (!r) return;
      if (r.error) out.push(r.name + ' — ' + r.error);
      else if (!r.date) out.push(r.name + ' — нет даты прайса в шапке');
    });
    return out;
  }

  // Позиция — раздел и исходный текст строки прайса (2026-12-20): марка, раскрой, «неконд» выводятся из текста разбором, который
  // меняется вместе с разбором заявок; текст — нет. На реальных прайсах 15.12/18.12 совпадает с прежним полным ключом (5258 общих)
  function identity(x) {
    return [x.section, x.text].map(function (v) { return v == null ? '' : v; }).join('\u0001');
  }

  function bucket(items) {
    var out = {}, order = [];
    items.forEach(function (x) {
      var k = identity(x);
      if (!out[k]) { out[k] = []; order.push(k); }
      out[k].push(x);
    });
    return { map: out, order: order };
  }

  function label(section) {
    var s = String(section || '').toLowerCase();
    return s.charAt(0).toUpperCase() + s.slice(1);
  }

  function minPrice(xs) { return Math.min.apply(null, xs.map(function (x) { return x.price; })); }
  function mean(xs) { return xs.length ? xs.reduce(function (a, b) { return a + b; }, 0) / xs.length : null; }
  function byAbs(f) { return function (a, b) { return Math.abs(f(b)) - Math.abs(f(a)); }; }
  function brief(x) { return { section: x.section, text: x.text, grade: x.grade, price: x.price }; }

  // Изменение больше чем в TYPO_CHANGE раз — опечатка в одном из прайсов (между пятью прайсами декабря 2026 честных таких не было):
  // позиция видна с пометкой, в индекс и «выросло / упало» не входит. RULES — номер правила для сохранённых итогов тренда
  var TYPO_CHANGE = 2, RULES = 2;

  /** Старый и новый прайс → { groups, total, appeared, gone, typos } */
  function compare(oldItems, newItems) {
    var olds = bucket(oldItems || []), news = bucket(newItems || []);
    var groups = {}, groupOrder = [], appeared = [], gone = [], typos = 0;
    function group(section) {
      if (!groups[section]) {
        groups[section] = { section: section, label: label(section), index: null, count: 0, up: 0, down: 0, same: 0,
          items: [], unmatched: 0, pcts: [] };
        groupOrder.push(section);
      }
      return groups[section];
    }
    news.order.forEach(function (k) {
      var n = news.map[k], o = olds.map[k];
      if (!o) { n.forEach(function (x) { group(x.section); appeared.push(brief(x)); }); return; }
      var g = group(n[0].section), pairs;
      if (o.length === n.length) pairs = n.map(function (x, i) { return [o[i].price, x, null]; });
      else pairs = [[minPrice(o), { text: n[0].text, grade: n[0].grade, special: n[0].special, price: minPrice(n) }, [o.length, n.length]]];
      pairs.forEach(function (p) {
        var was = p[0], x = p[1], diff = x.price - was, pct = was ? diff / was * 100 : 0;
        var row = { text: x.text, grade: x.grade, special: x.special, old: was, new: x.price, diff: diff, pct: pct };
        if (p[2]) row.rows = p[2];
        g.items.push(row);
        if (x.special) return;
        if (was && (x.price > was * TYPO_CHANGE || x.price * TYPO_CHANGE < was)) { row.typo = true; typos++; return; }
        g.pcts.push(pct);
        g.count++;
        if (diff > 0) g.up++; else if (diff < 0) g.down++; else g.same++;
      });
    });
    olds.order.forEach(function (k) {
      if (news.map[k]) return;
      olds.map[k].forEach(function (x) { group(x.section); gone.push(brief(x)); });
    });
    var list = groupOrder.map(function (s) {
      var g = groups[s];
      g.index = mean(g.pcts);
      delete g.pcts;
      g.items.sort(byAbs(function (x) { return x.pct; }));
      return g;
    });
    list.sort(function (a, b) {
      if (a.index === null || b.index === null) return (a.index === null) - (b.index === null);
      return Math.abs(b.index) - Math.abs(a.index);
    });
    var total = mean(list.filter(function (g) { return g.index !== null; }).map(function (g) { return g.index; }));
    return { groups: list, total: total, appeared: appeared, gone: gone, typos: typos };
  }

  /** Прайсы по дате → [{ date, total }] — общий индекс каждого прайса к предыдущему */
  function trend(list) {
    var out = [];
    for (var i = 1; i < (list || []).length; i++) {
      out.push({ date: list[i].date, total: compare(list[i - 1].items, list[i].items).total });
    }
    return out;
  }

  // Вся история архива (Андрей 2026-12-24): прайс МС в браузере — ~1,5 МБ, год — ~375 МБ. Поэтому у каждого прайса хранится итог его
  // пары с предыдущим (trend: { prev, prevFile, total }), а позиции целиком — только у свежих (trim). Облегчённая запись — light: true, items: null

  /** Тренд по всей истории: итог пары соседних прайсов берётся сохранённым у нового прайса, а если пара другая (между ними появился
      прайс, сменился файл той же даты) — считается, когда у обоих есть позиции, и сохраняется в archive.
      → { points: [{ date, total }], need: [id файлов] } — need: у кого нужны позиции, чтобы досчитать пару (total у неё null) */
  function settleTrend(archive) {
    var list = prices(archive), need = {}, points = [];
    for (var i = 1; i < list.length; i++) {
      var a = list[i - 1], b = list[i], rec = archive[b.fileId], t = rec.trend;
      var paired = t && t.prevFile === a.fileId && t.prev === a.date;
      // Итог по прежнему правилу пересчитываем, пока позиции обоих прайсов на месте; нет их — остаётся прежний
      if (!paired || (t.rules !== RULES && a.items && b.items)) {
        if (a.items && b.items) rec.trend = t = { prev: a.date, prevFile: a.fileId, total: compare(a.items, b.items).total, rules: RULES };
        else {
          if (!a.items) need[a.fileId] = true;
          if (!b.items) need[b.fileId] = true;
          points.push({ date: b.date, total: null });
          continue;
        }
      }
      points.push({ date: b.date, total: t.total });
    }
    return { points: points, need: Object.keys(need) };
  }

  /** Убрать позиции у прайсов старше keepSince ('ГГГГ-ММ-ДД'), чьи обе пары уже посчитаны; самый новый не трогается.
      Файл, не попавший в прайсы (вторая копия той же даты), облегчается сразу. → сколько облегчено */
  function trim(archive, keepSince) {
    var list = prices(archive), used = {}, n = 0;
    var paired = function (rec, prev) { return rec.trend && rec.trend.prevFile === prev.fileId && rec.trend.prev === prev.date; };
    var light = function (rec) { rec.items = null; rec.light = true; n++; };
    list.forEach(function (p, i) {
      used[p.fileId] = true;
      var rec = archive[p.fileId], next = list[i + 1], prev = list[i - 1];
      if (!rec.items || !next || p.date >= keepSince) return;
      if (paired(archive[next.fileId], p) && (!prev || paired(rec, prev))) light(rec);
    });
    Object.keys(archive).forEach(function (id) {
      var rec = archive[id];
      if (!used[id] && rec && rec.items && rec.items.length && rec.date && rec.date < keepSince) light(rec);
    });
    return n;
  }

  var api = { compact: compact, prices: prices, skipped: skipped, compare: compare, trend: trend, settleTrend: settleTrend, trim: trim, label: label };
  if (isNode) module.exports = api;
  else root.DynamicsCore = api;
})(this);
