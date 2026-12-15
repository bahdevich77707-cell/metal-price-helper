/* История заявок менеджера на его устройстве: решения без браузера — что записать, как хранить
   список, что делать, когда хранилище переполнено, и выгрузка для Excel. Страница helper.html
   держит список в localStorage этого браузера; никуда он не отправляется.
   Браузер: window.HistoryCore, Node: module.exports. */
(function (root) {
  'use strict';

  var TITLE_MAX = 60;
  var isPlain = function (x) { return !!x && typeof x === 'object' && !Array.isArray(x); };
  var str = function (x) { return typeof x === 'string' ? x : ''; };

  // Пустая заявка — ни черновика, ни разобранного текста, ни клиента: в историю не идёт
  function isEmpty(order) {
    return !str(order.draft).trim() && !str(order.text).trim() && !str(order.client).trim();
  }

  // Название в списке: клиент, а без него — первая непустая строка заявки
  function titleOf(order) {
    var client = str(order.client).trim();
    if (client) return client;
    var line = (str(order.text) || str(order.draft)).split('\n').map(function (s) { return s.trim(); })
      .filter(Boolean)[0] || '';
    return line.length > TITLE_MAX ? line.slice(0, TITLE_MAX) + '…' : line;
  }

  // Запись: заявка как есть (текст, правки, вписанные цены, курс, регион) и итог из того же расчёта,
  // что видел менеджер. Цены СП и МС в заявку не входят — при открытии они берутся из источников заново
  function record(order, result, savedAt, id) {
    var t = result.totals;
    return { id: id, savedAt: savedAt, title: titleOf(order), client: str(order.client).trim(),
      tons: t.tons, sum: t.priced ? t.sum : null, rate: typeof result.rate === 'number' ? result.rate : null, order: order };
  }

  // Новая сверху; та же заявка (тот же id) — заменяется; сверх max — самые старые уходят
  function put(list, rec, max) {
    return [rec].concat(remove(list, rec.id)).slice(0, max);
  }
  function remove(list, id) {
    return list.filter(function (r) { return r.id !== id; });
  }

  // Из памяти устройства может прийти что угодно: оставляем только похожее на записи
  function clean(list) {
    if (!Array.isArray(list)) return [];
    return list.filter(function (r) {
      return isPlain(r) && typeof r.id === 'string' && typeof r.savedAt === 'string' && !isNaN(Date.parse(r.savedAt)) && isPlain(r.order);
    });
  }

  // Запись в хранилище: не влезло — убираем самую старую и пробуем снова. Возвращает то, что сохранилось
  function store(list, write) {
    for (var n = list.length; n >= 0; n--) {
      var part = list.slice(0, n);
      try { write(JSON.stringify(part)); return part; } catch (e) { /* не влезло — без самой старой */ }
    }
    return [];
  }

  var two = function (n) { return (n < 10 ? '0' : '') + n; };
  function dateText(iso) {
    var d = new Date(iso);
    return two(d.getDate()) + '.' + two(d.getMonth() + 1) + '.' + d.getFullYear() + ' ' + two(d.getHours()) + ':' + two(d.getMinutes());
  }

  // Ячейка CSV для Excel: «;», кавычки и перевод строки — в кавычках; формулу Excel не исполняет
  function cell(v) {
    var s = v === null || v === undefined ? '' : String(v);
    if (/^[=+\-@]/.test(s)) s = "'" + s;
    return /[;"\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  var num = function (x, d) {
    if (typeof x !== 'number') return '';
    var k = Math.pow(10, d);
    return String(Math.round(x * k) / k).replace('.', ',');
  };

  // Выгрузка: CSV с «;» и BOM — русский Excel открывает его двойным щелчком, числа — числами
  function toCsv(list) {
    var head = ['Дата', 'Клиент / заявка', 'Тоннаж, т', 'Вход в РБ без НДС, BYN', 'Курс, BYN за 100 RUB', 'Откуда', 'Заявка'];
    var rows = list.map(function (r) {
      return [dateText(r.savedAt), r.title, num(r.tons, 3), num(r.sum, 0), num(r.rate, 4),
        r.order.region === 'other' ? 'другой регион' : 'Москва и МО', str(r.order.text) || str(r.order.draft)].map(cell).join(';');
    });
    return '﻿' + [head.map(cell).join(';')].concat(rows).join('\r\n');
  }

  var api = { isEmpty: isEmpty, record: record, put: put, remove: remove, clean: clean, store: store, toCsv: toCsv, dateText: dateText };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.HistoryCore = api;
})(this);
