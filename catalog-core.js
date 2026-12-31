/* «Что есть в СП» (Андрей 2026-12-18: «Клиент спрашивает, есть ли лист? Менеджер смотрит — всё из СП»):
   все позиции загруженных спецпредложений по виду металла, без сравнения с МС и без скрытия. Кнопки — только виды,
   что есть в СП, с числом позиций; поле «Размер» — позиция подходит, если введённое число есть среди чисел её размера
   («6» → лист 6 мм, но не 16 и не 0,65). Сортировка — по размеру, затем по цене.
   Работает в браузере (window.CatalogCore) и в Node. Без сети и DOM. */
(function (root) {
  'use strict';

  var isNode = typeof module !== 'undefined' && module.exports;
  // Названия видов — как в parse-core (KINDS); двутавр менеджеры зовут балкой
  var NAMES = { 'rebar-smooth': 'Арматура А240 (гладкая)', sheet: 'Лист', pipe: 'Труба', 'pipe-prof': 'Труба профильная', vgp: 'Труба ВГП', beam: 'Балка (двутавр)',
    channel: 'Швеллер', angle: 'Уголок', rebar: 'Арматура А500 (рифлёная)', round: 'Круг', square: 'Квадрат', hex: 'Шестигранник', strip: 'Полоса', mesh: 'Сетка сварная (цена за м²)' };
  // Порядок кнопок видов, которых нет в СП (как разделы прайса МС)
  var KIND_ORDER = ['sheet', 'pipe', 'pipe-prof', 'vgp', 'rebar', 'rebar-smooth', 'angle', 'channel', 'beam', 'round', 'square', 'hex', 'strip', 'mesh'];

  // Вид для кнопок: арматура делится на рифлёную (А500С, А400, А3, без класса — рядовая А500) и гладкую (А1, А240) —
  // Андрей 2026-12-19: в СП была только гладкая А1, и рифлёной из МС не было видно
  var SMOOTH = /(?:^|[^0-9A-Za-zА-Яа-я])(?:[AА]-?I(?![IV])|[AА]1(?!\d)|[AА]240)/;
  function kindOf(x) { return x.kind === 'rebar' && SMOOTH.test(String(x.grade || '')) ? 'rebar-smooth' : x.kind; }

  function numsOf(s) {
    return (String(s || '').match(/\d+(?:[.,]\d+)?/g) || []).map(function (x) { return parseFloat(x.replace(',', '.')); });
  }
  function sizeOf(item) { var k = String(item.key || ''), i = k.indexOf(':'); return i < 0 ? '' : k.slice(i + 1); }
  function cmpNums(a, b) {
    for (var i = 0; i < Math.max(a.length, b.length); i++) {
      if (a[i] === undefined) return -1;
      if (b[i] === undefined) return 1;
      if (a[i] !== b[i]) return a[i] - b[i];
    }
    return 0;
  }

  // СП поставщиков в Беларуси (Мечел Сервис Бел, Андрей 2026-12-25) приходят отдельным списком; их номер — «L0», «L1»…, чтобы не путать с номером в offers
  function rowOf(x, i, mc, local) {
    var s = x.source || {};
    return { name: x.name || x.text || '', text: x.text || '', grade: x.grade || null, cut: x.cut || null, special: x.special || null,
      tons: x.tons === undefined ? null : x.tons, price: x.price === undefined ? null : x.price, priceNote: x.priceNote || x.requestNote || null,
      // BYN/т без НДС, самовывоз; «по запросу» — цены нет; остаток в штуках — текстом
      local: !!local, currency: local ? 'BYN' : 'RUB', onRequest: !!x.onRequest, stockText: x.stockText || null,
      // Для кнопки «В заявку»: строка заявки без количества и id варианта (как HelperCore itemId) — выбрать именно это предложение
      line: [x.name || x.text || '', x.grade || '', x.meshClass || ''].join(' ').trim(),
      // Сетка (Андрей, 2026-12-22): цена в прайсе за м², в заявку идёт в м²; price остаётся ₽/т по массе 1 м² — по нему считается вход
      unit: x.kind === 'mesh' ? 'м²' : 'т', priceM2: x.priceM2 || null, kgM2: x.kgM2 || null, width: x.width || null,
      // Похожа на опечатку в прайсе МС — без «В заявку»
      typoUsual: x.typoUsual || null,
      variantId: !x.typoUsual && s.fileId && x.fileIdx !== undefined ? s.fileId + ':' + x.fileIdx : null,
      // idx — номер позиции в offers (или в mc у строк МС): по нему страница берёт вход и цену МС из DealsCore
      idx: local ? 'L' + i : i, mc: !!mc, supplier: s.label || (mc ? 'Прайс МС' : 'СП'), date: s.date || null, expired: !!s.expired,
      fileUrl: s.fileUrl || null, fileName: s.fileName || null, nums: numsOf(sizeOf(x)) };
  }

  /** Позиции СП (SourcesCore.summary().offers), { kind, size } и позиции прайса МС (summary().mc) →
      { kinds: [{ id, name, count }], kind, from: 'offer'|'mc', rows }. Кнопки (Андрей 2026-12-19) — все виды из СП и из прайса МС:
      сначала виды СП по числу позиций, потом виды МС, которых в СП нет (count 0). Вид без СП — позиции МС, чтобы ответить клиенту по рынку */
  function build(offers, opts, mc, local) {
    opts = opts || {};
    var counts = {}, order = [];
    (offers || []).concat(local || []).forEach(function (x) {
      if (!x || !kindOf(x)) return;
      if (!counts[kindOf(x)]) { counts[kindOf(x)] = 0; order.push(kindOf(x)); }
      counts[kindOf(x)]++;
    });
    var kinds = order.map(function (id) { return { id: id, name: NAMES[id] || id, count: counts[id] }; })
      .sort(function (a, b) { return b.count - a.count; });
    var mcOrder = [];
    (mc || []).forEach(function (x) { if (x && kindOf(x) && !counts[kindOf(x)] && mcOrder.indexOf(kindOf(x)) < 0) mcOrder.push(kindOf(x)); });
    mcOrder.sort(function (a, b) { return KIND_ORDER.indexOf(a) - KIND_ORDER.indexOf(b); });
    kinds = kinds.concat(mcOrder.map(function (id) { return { id: id, name: NAMES[id] || id, count: 0 }; }));
    if (!kinds.length) return { kinds: [], kind: null, from: null, rows: [] };
    var known = kinds.some(function (k) { return k.id === opts.kind; });
    var kind = known ? opts.kind : kinds[0].id, fromMc = !counts[kind];
    var want = numsOf(opts.size);
    var pool = ((fromMc ? mc : offers) || []).map(function (x, i) { return { x: x, i: i, local: false }; });
    if (!fromMc) pool = pool.concat((local || []).map(function (x, i) { return { x: x, i: i, local: true }; }));
    var rows = pool.filter(function (p) {
      if (!p.x || kindOf(p.x) !== kind) return false;
      var have = numsOf(sizeOf(p.x));
      return want.every(function (n) { return have.indexOf(n) >= 0; });
    }).map(function (p) { return rowOf(p.x, p.i, fromMc, p.local); }).sort(function (a, b) {
      // У цен МС неконд и уценка — в конце своего размера: иначе первой стоит самая дешёвая некондиция
      return cmpNums(a.nums, b.nums) || (fromMc ? !!(a.special || a.typoUsual) - !!(b.special || b.typoUsual) : 0) || (a.price === null) - (b.price === null) || (a.price || 0) - (b.price || 0);
    });
    rows.forEach(function (r) { delete r.nums; });
    return { kinds: kinds, kind: kind, from: fromMc ? 'mc' : 'offer', rows: rows };
  }

  /** Позиция СП по номеру в offers → строка для «В заявку», как в build; нет такой — null. Для «Выгодных СП» (id строки DealsCore — тот же номер) */
  function offerRow(offers, i, local) {
    var m = /^L(\d+)$/.exec(String(i));
    if (m) return local && local[+m[1]] ? rowOf(local[+m[1]], +m[1], false, true) : null;
    return offers && offers[i] ? rowOf(offers[i], i, false) : null;
  }

  /** Строки заявки (HelperCore.evaluate().rows) → { id варианта: [{ id строки, no, qty, unit, tons }] } — что из списка уже взято
      в заявку: кнопкой (pickId) или помощник сам взял эту цену для позиции из письма (usedId); удалённые строки не считаются.
      Для отметки «✓ в заявке» и поля тонн в обоих списках СП */
  function taken(rows) {
    var out = {};
    (rows || []).forEach(function (r) {
      var key = r && !r.deleted ? r.pickId || r.usedId : null;
      if (!key) return;
      var or = function (v) { return v === undefined ? null : v; };
      (out[key] = out[key] || []).push({ id: r.id, no: or(r.no), qty: or(r.qty), unit: or(r.unit), tons: or(r.tons) });
    });
    return out;
  }

  /** Строки заявки на одно предложение (taken) и его остаток → на сколько тонн взято больше остатка, или null */
  function over(t, stock) {
    if (!t || stock === null || stock === undefined) return null;
    var extra = Math.round((t.reduce(function (s, r) { return s + (r.tons || 0); }, 0) - stock) * 1000) / 1000;
    return extra > 0 ? extra : null;
  }

  /** Расчёт заявки → полоска внизу: { count — позиций металла, tons, sum — вход BYN, если есть позиции с ценой, иначе null } */
  function summary(r) {
    var rows = (r && r.rows) || [], t = (r && r.totals) || {};
    var count = rows.filter(function (x) { return x && !x.deleted && !x.lotsParent && (x.status === 'ok' || x.status === 'unsure'); }).length;
    return { count: count, tons: t.tons || 0, sum: t.priced ? t.sum : null };
  }

  var api = { build: build, offerRow: offerRow, taken: taken, over: over, summary: summary };
  if (isNode) module.exports = api;
  else root.CatalogCore = api;
})(this);
