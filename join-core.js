/* Склейка строк заявки: позиция, у которой количество (а иногда и характеристики) стоят на следующих строках письма —
   «Лист 10×2000×6000 ГОСТ 19903-2015  09Г2С ГОСТ 19281-2014 -» / «3,0 т» — становится одной строкой.
   Правила (ТЗ п. 5, решения Андрея 2026-12-16): тоннаж не терять, не переносить на соседнюю позицию и не создавать дубли;
   что неоднозначно — не склеивать и пометить для менеджера, ничего не угадывая.
   Склеиваем, только если а) строка — позиция без количества (или слово сортамента без размера), б) следующая строка —
   только количество или продолжение описания, не начало другой позиции, в) после склейки получается законченная позиция.
   Номер (id) склеенной позиции — номер её первой строки: правки менеджера и история привязаны к номерам строк и не сдвигаются.
   Работает в браузере (window.JoinCore, рядом parse-core.js) и в Node. */
(function (root) {
  'use strict';

  var isNode = typeof module !== 'undefined' && module.exports;
  var Parse = isNode ? require('./parse-core.js') : root.ParseCore;

  var MAX_JOIN = 3; // сколько строк после первой можно присоединить к позиции

  // Строка — только количество: «3,0 т», «- 56 т», «Количество: 5 тонн», «12 шт», «20 м.п.». Просто «6 м» — не количество
  // (так же пишут длину), «Итого: 300 т» — тоже нет: итог не относится ни к одной позиции
  var NUM = '\\d+(?:[\\s\\u00a0]\\d{3})*(?:[.,]\\d+)?';
  var QTY_ONLY = new RegExp('^[\\s\\-–—•*·.:;,]*(?:(?:кол(?:ичество|-во)?|вес)[.:\\s,]*)?[-–—=]?\\s*' + NUM +
    '\\s*(?:тонн[аы]?|тн|т|кг|штук[аи]?|шт|лист(?:а|ов)?|м\\.?\\s?п\\.?|п\\.\\s?м\\.?)\\.?[\\s.;,]*$', 'i');

  function qtyOnly(line) { return QTY_ONLY.test(String(line)); }

  // Продолжением описания позиции не бывает: итог, примечание, доставка и т. п. («Итого: 300 т» — не её количество), и голое
  // число с единицей, не похожей на количество («6 м» — длина, «10 м3» — бетон): после такой склейки позиция «законченная»,
  // но количество чужое
  var NOT_CONTINUATION = new RegExp('^[\\s\\-–—•*·.:;,]*(?:итого|всего|сумма|примечани|доставка|срок|оплата|цена|адрес|тел\\.?|контакт)', 'i');
  var BARE_NUMBER = new RegExp('^[\\s\\-–—•*·.:;,]*' + NUM + '\\s*[а-яёa-z.²³/]{1,6}\\s*$', 'i');
  function notContinuation(line) { return NOT_CONTINUATION.test(line) || BARE_NUMBER.test(line); }

  // Позиция законченная: есть количество (в любых единицах) или тонны. Не металл — не позиция для склейки
  function complete(pos) {
    return !!pos && !pos.nonMetal && ((pos.qty !== null && pos.qty !== undefined) || (pos.tons !== null && pos.tons !== undefined));
  }

  /** Непустые строки письма → группы { id, text, parts, orphanQty, ambiguous }. id — номер первой строки группы,
      parts — номера её строк, text — строки через пробел. orphanQty — строка похожа на количество, но ни к какой позиции
      не относится; ambiguous — у позиции количество стоит отдельной строкой, но из письма неясно, чьё оно */
  function group(lines) {
    var out = [], hint = null, i = 0;
    var single = function (extra) {
      var g = { id: i, text: lines[i], parts: [i], orphanQty: false, ambiguous: false };
      for (var k in extra) g[k] = extra[k];
      out.push(g);
      i++;
    };
    while (i < lines.length) {
      var line = lines[i];
      // Таблица с шапкой читается своими правилами (Parse.tableHint/tableRow) — как и в HelperCore.evaluate
      var found = Parse.tableHint(line);
      if (found) hint = found; else if (hint && hint.qtyCol !== undefined && line.indexOf('\t') < 0) hint = null;
      if (hint || found) { single(); continue; }
      if (qtyOnly(line)) { single({ orphanQty: true }); continue; }

      var pos = Parse.parseLine(line);
      var head = pos ? !pos.nonMetal && !complete(pos) : Parse.startsWithKind(line);
      if (!head) { single(); continue; }

      var joined = null;
      for (var k = 1; k <= MAX_JOIN && i + k < lines.length && !joined; k++) {
        var next = lines[i + k], isQty = qtyOnly(next);
        if (Parse.tableHint(next)) break;
        if (!isQty) {
          if (notContinuation(next)) break;
          var p2 = Parse.parseLine(next);
          // Другая позиция (слово сортамента или законченная строка) — продолжение закончилось
          if (Parse.startsWithKind(next) || (p2 && (p2.nonMetal || complete(p2)))) break;
        }
        var text = lines.slice(i, i + k + 1).join(' ');
        if (complete(Parse.parseLine(text))) joined = { k: k, text: text, lastIsQty: isQty };
        else if (isQty) break; // количество отдельной строкой не дало позиции — дальше не идём
      }
      // Перед позицией — строка с количеством, ни к какой позиции не привязанная: возможно, оно её же («5 т» / «Лист А»).
      // Количество могло стоять ПЕРЕД позицией: тогда «7 т» после «Листа А» — уже не её. Не склеиваем, помечаем
      var prev = out[out.length - 1];
      if (!joined) { single(prev && prev.orphanQty ? { ambiguous: true } : {}); continue; }
      if (joined.lastIsQty && prev && prev.orphanQty) { single({ ambiguous: true }); continue; }

      var parts = [];
      for (var j = 0; j <= joined.k; j++) parts.push(i + j);
      out.push({ id: i, text: joined.text, parts: parts, orphanQty: false, ambiguous: false });
      i += joined.k + 1;
    }
    return out;
  }

  var api = { group: group, qtyOnly: qtyOnly };
  if (isNode) module.exports = api;
  else root.JoinCore = api;
})(this);
