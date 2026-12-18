/* «Что есть в СП» (Андрей 2026-12-18: «Клиент спрашивает, есть ли лист? Менеджер смотрит — всё из СП»):
   все позиции загруженных спецпредложений по виду металла, без сравнения с МС и без скрытия. Кнопки — только виды,
   что есть в СП, с числом позиций; поле «Размер» — позиция подходит, если введённое число есть среди чисел её размера
   («6» → лист 6 мм, но не 16 и не 0,65). Сортировка — по размеру, затем по цене.
   Работает в браузере (window.CatalogCore) и в Node. Без сети и DOM. */
(function (root) {
  'use strict';

  var isNode = typeof module !== 'undefined' && module.exports;
  // Названия видов — как в parse-core (KINDS); двутавр менеджеры зовут балкой
  var NAMES = { sheet: 'Лист', pipe: 'Труба', 'pipe-prof': 'Труба профильная', vgp: 'Труба ВГП', beam: 'Балка (двутавр)',
    channel: 'Швеллер', angle: 'Уголок', rebar: 'Арматура', round: 'Круг', square: 'Квадрат', hex: 'Шестигранник', strip: 'Полоса' };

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

  /** Позиции СП (SourcesCore.summary().offers) и { kind, size } → { kinds: [{ id, name, count }], kind, rows } */
  function build(offers, opts) {
    opts = opts || {};
    var counts = {}, order = [];
    (offers || []).forEach(function (x) {
      if (!x || !x.kind) return;
      if (!counts[x.kind]) { counts[x.kind] = 0; order.push(x.kind); }
      counts[x.kind]++;
    });
    var kinds = order.map(function (id) { return { id: id, name: NAMES[id] || id, count: counts[id] }; })
      .sort(function (a, b) { return b.count - a.count; });
    if (!kinds.length) return { kinds: [], kind: null, rows: [] };
    var kind = counts[opts.kind] ? opts.kind : kinds[0].id;
    var want = numsOf(opts.size);
    // idx — номер позиции в offers: по нему страница берёт вход и цену МС из DealsCore (у его строк id — тот же номер)
    var rows = (offers || []).map(function (x, i) { return { x: x, i: i }; }).filter(function (p) {
      if (!p.x || p.x.kind !== kind) return false;
      var have = numsOf(sizeOf(p.x));
      return want.every(function (n) { return have.indexOf(n) >= 0; });
    }).map(function (p) {
      var x = p.x, i = p.i, s = x.source || {};
      return { name: x.name || x.text || '', text: x.text || '', grade: x.grade || null, cut: x.cut || null, special: x.special || null,
        tons: x.tons === undefined ? null : x.tons, price: x.price === undefined ? null : x.price, priceNote: x.priceNote || null,
        // Для кнопки «В заявку»: строка заявки без количества и id варианта (как HelperCore itemId) — выбрать именно это предложение
        line: [x.name || x.text || '', x.grade || ''].join(' ').trim(),
        variantId: s.fileId && x.fileIdx !== undefined ? s.fileId + ':' + x.fileIdx : null,
        idx: i, supplier: s.label || 'СП', date: s.date || null, expired: !!s.expired, fileUrl: s.fileUrl || null, fileName: s.fileName || null,
        nums: numsOf(sizeOf(x)) };
    }).sort(function (a, b) {
      return cmpNums(a.nums, b.nums) || (a.price === null) - (b.price === null) || (a.price || 0) - (b.price || 0);
    });
    rows.forEach(function (r) { delete r.nums; });
    return { kinds: kinds, kind: kind, rows: rows };
  }

  var api = { build: build };
  if (isNode) module.exports = api;
  else root.CatalogCore = api;
})(this);
