/* Выгрузка биржевой аналитики в Excel (Андрей 2027-01-02): CSV с «;» и BOM — русский Excel открывает двойным щелчком,
   числа остаются числами. Что именно выгружать (фильтры), решает страница: сюда приходят готовые ButbCore.volumes / table. */
(function (root) {
  'use strict';

  // Ячейка: «;», кавычки и перевод строки — в кавычках; текст из файла не станет формулой Excel
  function text(v) {
    var s = v === null || v === undefined ? '' : String(v);
    if (/^[=+\-@]/.test(s)) s = "'" + s;
    return /[;"\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  // Числа (и отрицательные изменения) — без защиты от формул, иначе Excel примет их за текст
  function cell(v) { return typeof v === 'number' ? String(Math.round(v * 1000) / 1000).replace('.', ',') : text(v); }
  function csv(rows) { return '\uFEFF' + rows.map(function (r) { return r.map(cell).join(';'); }).join('\r\n'); }
  function ru(iso) { return iso ? iso.slice(8, 10) + '.' + iso.slice(5, 7) + '.' + iso.slice(0, 4) : ''; }
  function title(r) { return r.size ? r.name + ' ' + r.size : r.name; }
  function id(r) { return [r.name, r.size, r.grade, r.delivery, r.currency, r.unit].join('|'); }
  function per(payments, make) { return payments.reduce(function (out, p) { return out.concat(make(p)); }, []); }

  /** Только отмеченные позиции (ids: { id: true }); ничего не отмечено — всё, что пришло. */
  function pick(result, ids) {
    if (!Object.keys(ids || {}).length) return result;
    var rows = result.rows.filter(function (r) { return ids[id(r)]; });
    var payments = result.payments.filter(function (p) { return rows.some(function (r) { return r.pay[p]; }); });
    return Object.assign({}, result, { rows: rows, payments: payments });
  }

  function summaryCsv(v) {
    var head = ['Позиция', 'Марка', 'Поставка', 'Категория', 'Ед.', 'Валюта', 'Продано', 'Сделок', 'Дней с торгами'].concat(per(v.payments, function (p) {
      var n = p.toLowerCase();
      return ['Средняя, ' + n, 'Изменение, ' + n, 'Изменение %, ' + n, 'С даты, ' + n, 'По дату, ' + n];
    }));
    return csv([head].concat(v.rows.map(function (r) {
      return [title(r), r.grade, r.delivery, r.category, r.unit, r.currency, r.volume, r.deals, r.days].concat(per(v.payments, function (p) {
        var c = r.pay[p];
        return c ? [c.avg, c.change, c.changePct, ru(c.from), ru(c.to)] : ['', '', '', '', ''];
      }));
    })));
  }

  function dealsCsv(v) {
    var out = [['Дата', 'Позиция', 'Марка', 'Поставка', 'Категория', 'Оплата', 'Ед.', 'Продано', 'Сделок', 'Средняя цена', 'Мин', 'Макс', 'Изменение', 'Изменение %', 'Валюта']];
    v.rows.forEach(function (r) {
      r.history.forEach(function (h) {
        out.push([ru(h.date), title(r), r.grade, r.delivery, r.category, h.payment, r.unit, h.volume, h.deals, h.avg, h.min, h.max, h.change, h.changePct, r.currency]);
      });
    });
    return csv(out);
  }

  function latestCsv(t) {
    var head = ['Дата торгов', 'Позиция', 'Марка', 'Поставка', 'Категория', 'Ед.', 'Валюта'].concat(per(t.payments, function (p) {
      var n = p.toLowerCase();
      return ['Цена, ' + n, 'Изменение, ' + n, 'Изменение %, ' + n, 'Прошлая сделка, ' + n];
    }), ['Объём', 'Сделок']);
    return csv([head].concat(t.rows.map(function (r) {
      return [ru(t.date), title(r), r.grade, r.delivery, r.category, r.unit, r.currency].concat(per(t.payments, function (p) {
        var x = r.pay[p];
        return x ? [x.avg, x.prev ? x.change : '', x.prev ? x.changePct : '', x.prev ? ru(x.prev.date) : ''] : ['', '', '', ''];
      }), [r.volume, r.deals]);
    })));
  }

  var api = { id: id, pick: pick, summaryCsv: summaryCsv, dealsCsv: dealsCsv, latestCsv: latestCsv };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ButbExport = api;
})(this);
