/* Сравнение поставщиков (Андрей 2026-12-21 — трубы; 2026-12-23 — и лист, швеллер, уголок, арматура, балка, полоса, круг, квадрат,
   шестигранник; страница suppliers.html): одна позиция — цены МС, НТПЗ, ПСМ и Сарыарки рядом.
   База — BYN/т без НДС: МС и НТПЗ — вход в РБ (÷ НДС РФ × курс) с доставкой dealsDeliveryPct, как в «Выгодных СП»; ПСМ и Сарыарка —
   цена прайса, самовывоз из Минска (у ПСМ без надбавки за малый объём). У каждого — самая дешёвая строка позиции. «По ТУ» дешевле
   ГОСТа, но это другой товар: показана рядом и самой дешёвой не считается. Браузер: window.CompareCore, в Node — module.exports. */
(function (root) {
  'use strict';

  var isNode = typeof module !== 'undefined' && module.exports;
  var Match = isNode ? require('./match-core.js') : root.MatchCore;
  var Helper = isNode ? require('./helper-core.js') : root.HelperCore;

  var SUPPLIERS = [
    { id: 'mc', title: 'МС', rub: true }, { id: 'ntpz', title: 'НТПЗ', rub: true },
    { id: 'psm', title: 'ПСМ' }, { id: 'saryarka', title: 'Сарыарка' }, { id: 'mechel', title: 'Мечел (СП)' }
  ];
  // kind и variant — как у позиции прайса; prefix — начало ключа (у листа х/к ключ «sheet-cold:», у горячекатаного — «sheet:», рифлёный
  // отличает variant); перечень составлен по тому, что есть в прайсах: у МС и ПСМ — всё, у НТПЗ — лист, балка, арматура и трубы, у Сарыарки — трубы и лист.
  // Оцинкованное, нержавейка, цветные и «неконд» не участвуют ни в одном виде. Швеллер П и У — разные товары (ключ целиком, не номер)
  var KINDS = [
    { kind: 'pipe-prof', title: 'Профильные', variant: 'profile' }, { kind: 'vgp', title: 'ВГП', variant: 'vgp' },
    { kind: 'pipe', title: 'Круглые электросварные', variant: 'es' },
    { kind: 'sheet', title: 'Лист г/к', variant: null, prefix: 'sheet:' }, { kind: 'sheet', title: 'Лист х/к', variant: null, prefix: 'sheet-cold:' },
    { kind: 'sheet', title: 'Лист рифлёный', variant: 'rifled', prefix: 'sheet:' },
    { kind: 'channel', title: 'Швеллер', variant: null, whole: true }, { kind: 'angle', title: 'Уголок', variant: null },
    { kind: 'rebar', title: 'Арматура', variant: null }, { kind: 'beam', title: 'Балка', variant: null },
    { kind: 'strip', title: 'Полоса', variant: null }, { kind: 'round', title: 'Круг', variant: null },
    { kind: 'square', title: 'Квадрат', variant: null }, { kind: 'hex', title: 'Шестигранник', variant: null }
  ];
  // Кнопка вида — по номеру, а не по «kind»: у листа три кнопки с одним kind
  KINDS.forEach(function (k) { k.id = k.prefix ? k.kind + (k.variant ? '-' + k.variant : '') + (k.prefix === 'sheet-cold:' ? '-cold' : '') : k.kind; });

  function numsOf(s) { return (String(s || '').match(/\d+(?:[.,]\d+)?/g) || []).map(function (x) { return parseFloat(x.replace(',', '.')); }); }
  function round1(x) { return Math.round(x * 10) / 10; }

  function supplierOf(item) {
    var src = item.source || {};
    // СП белорусского поставщика (Мечел Сервис Бел, 2026-12-24) — своя колонка, не ПСМ
    return src.type !== 'market' ? src.type : src.label === 'Сарыарка' ? 'saryarka' : src.offer ? 'mechel' : 'psm';
  }

  // Марки строки («Ст3сп, S235») → рядовая, если среди них есть рядовая; иначе первая
  function gradeOf(item) {
    var ordinary = Match.gradeGroup(Match.ordinaryText(item));
    var list = String(item.grade || '').split(/\s*,\s*/).filter(Boolean);
    if (!list.length || list.some(function (g) { return Match.gradeGroup(g) === ordinary; })) return { group: ordinary, name: Match.ordinaryText(item) };
    return { group: Match.gradeGroup(list[0]), name: list[0] };
  }

  /** sources (SourcesCore.summary), курс BYN за rateScale RUB (или null), настройки, opts { kind, size } →
      { rows: [{ size, grade, cells: { mc|ntpz|psm|saryarka: { value, price, rub, count, text, tu } }, best, spreadPct }], wins, single } */
  function build(sources, rate, cfg, opts) {
    var kind = KINDS.filter(function (k) { return k.id === opts.kind; })[0] || KINDS[0], by = {};
    var add = 1 + (cfg.dealsDeliveryPct || 0) / 100;
    [].concat(sources.mc || [], sources.ntpz || [], sources.market || []).forEach(function (item) {
      if (item.kind !== kind.kind || (item.variant || null) !== kind.variant || item.special || item.typoUsual || (item.metal || 'steel') !== 'steel') return;
      if (typeof item.price !== 'number' || /-zinc/.test(item.key)) return;
      if (kind.prefix && String(item.key).indexOf(kind.prefix) !== 0) return;
      var base = kind.whole ? item.key : Match.bucketOf(item.key), g = gradeOf(item), id = base + '|' + g.group, who = supplierOf(item);
      var rub = who === 'mc' || who === 'ntpz', entry = rub ? Helper.entryByn(item.price, rate, cfg) : item.price;
      var value = entry === null ? null : rub ? entry * add : entry;
      var row = by[id] = by[id] || { size: base.replace(/^[^:]*:/, ''), grade: g.name, cells: {} };
      var cell = row.cells[who] = row.cells[who] || { value: null, price: null, rub: null, count: 0, text: null, tu: null };
      if (Match.isTu(item.text)) {
        if (value !== null && (cell.tu === null || value < cell.tu)) cell.tu = value;
        return;
      }
      cell.count++;
      if (cell.price !== null && item.price >= cell.price) return;
      cell.price = item.price;
      cell.value = value;
      cell.rub = rub ? item.price : null;
      cell.text = item.text;
    });

    var wins = {}, single = 0, want = numsOf(opts.size);
    SUPPLIERS.forEach(function (s) { wins[s.id] = 0; });
    var priced = function (row) { return SUPPLIERS.filter(function (s) { return row.cells[s.id] && row.cells[s.id].count; }); };
    var rows = Object.keys(by).map(function (id) { return by[id]; }).filter(function (row) {
      var n = priced(row).length;
      if (n === 1) single++;
      return n > 1;
    }).filter(function (row) {
      var have = numsOf(row.size);
      return want.every(function (n) { return have.indexOf(n) >= 0; });
    });
    rows.forEach(function (row) {
      var list = priced(row), values = list.map(function (s) { return row.cells[s.id].value; });
      row.best = [];
      row.spreadPct = null;
      // Нет курса — рублёвые цены не посчитаны: «самый дешёвый» без них был бы неправдой
      if (values.indexOf(null) >= 0) return;
      var low = Math.round(Math.min.apply(null, values)), high = Math.round(Math.max.apply(null, values));
      row.best = list.filter(function (s) { return Math.round(row.cells[s.id].value) === low; }).map(function (s) { return s.id; });
      row.best.forEach(function (id) { wins[id]++; });
      row.spreadPct = round1((high - low) / low * 100);
    });
    rows.sort(function (a, b) {
      var x = numsOf(a.size), y = numsOf(b.size);
      for (var i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0);
      return a.grade === b.grade ? 0 : a.grade === 'Ст3' ? -1 : b.grade === 'Ст3' ? 1 : a.grade < b.grade ? -1 : 1;
    });
    return { rows: rows, wins: wins, single: single };
  }

  var api = { SUPPLIERS: SUPPLIERS, KINDS: KINDS, build: build };
  if (isNode) module.exports = api;
  else root.CompareCore = api;
})(this);
