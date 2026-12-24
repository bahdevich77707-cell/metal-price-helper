/* Спецпредложение Мечел Сервис Бел (Минск, Андрей 2026-12-24) — поставщик в Беларуси: цены BYN/т без НДС, самовывоз.
   Как ПСМ и Сарыарка (решение Андрея): позиции идут в sources.market, в расчёт — только кнопкой «Взять в расчёт», вход = цена
   без ÷1,22, курса и доставки из РФ.

   Устройство файла (образец «мечел сервис бел спецпредложение от 25.12.2026.xlsx»): шапки с колонками нет. Первая строка —
   «Мечел сервис Бел ( беларусь Минск)», дальше вся позиция — одна ячейка текста:
   «Полоса СТ3СП-2; 6х60х6000; МД; 2ГП, без т/о; ГОСТ 103-2006; ГОСТ 535-2005  - 13,340тн - 1900» — название; размер; … - остаток - цена.
   Остаток бывает в штуках («- 1 шт. - 3800»). Цены нет — «по запросу ниже рынка» в соседней ячейке (у двутавров): позиция видна без цены.
   «С255-12», «СТ3СП-2» — сталь с категорией: категорию отрезаем, иначе «12» становится номером двутавра. «50Ш1х12000», «ф22х11700» —
   размер и длина хлыста в мм: длина уходит в «дл.», как в заявке. Браузер: window.MechelCore, в Node — module.exports. */
(function (root) {
  'use strict';

  var isNode = typeof module !== 'undefined' && module.exports;
  var Parse = isNode ? require('./parse-core.js') : root.ParseCore;

  var SUPPLIER = 'Мечел Сервис Бел';
  var TERMS = 'спецпредложение, самовывоз, Минск';
  var ON_REQUEST = 'по запросу — цена ниже рынка, уточните у поставщика';
  var HEAD_ROWS = 5;
  // «… - 13,340тн - 1900», «… - 1 шт. - 3800»: остаток с единицей, затем цена — в конце строки
  var TAIL = /\s+-\s*(\d+(?:[.,]\d+)?)\s*(тн|тонн\S*|т|шт)\.?\s*-\s*(\d[\d\s]*(?:[.,]\d+)?)\s*$/i;
  var REQUEST = /по\s+запрос/i;

  function str(c) { return c === null || c === undefined ? '' : String(c).trim(); }
  function squash(s) { return s.replace(/\s+/g, ' ').trim(); }
  function num(s) { return parseFloat(String(s).replace(/\s/g, '').replace(',', '.')); }

  function cellsOf(row) { return (row || []).map(str).filter(Boolean); }

  /** Книга СП Мечел Сервис Бел? — по содержимому: имя поставщика в первых строках (имя файла не важно) */
  function isMechel(book) {
    var sheet = book && book.sheets && book.sheets[0];
    if (!sheet) return false;
    return (sheet.rows || []).slice(0, HEAD_ROWS).some(function (row) { return /мечел\s*сервис\s*бел/i.test(cellsOf(row).join(' ')); });
  }

  // Строка поставщика → строка для parseLine: категория стали прочь, длина хлыста в мм — «дл.»
  function lineFor(body) {
    var s = body.replace(/(^|[\s;])((?:С|C)\d{3}|СТ\d\S*?|Ст\d\S*?)-\d{1,2}(?=[;\s]|$)/g, '$1$2');
    if (!/^\s*лист/i.test(s)) s = s.replace(/[хx×*](\d{4,5})(?=[;\s]|$)/i, ' дл.$1');
    return squash(s.replace(/;/g, ' '));
  }

  function dateOf(fileName, text) {
    var m = /(\d{1,2})\.(\d{1,2})\.(\d{4})/.exec(fileName || '') || /(\d{1,2})\.(\d{1,2})\.(\d{4})/.exec(text || '');
    return m ? m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2) : null;
  }

  /** Книга → { supplier, date, terms, offer: true, items, skipped }. Позиция — поля как у позиций ПСМ (key, kind, name, grade, variant,
      metal, special, cut, price, currency) плюс tons, stockText (остаток в штуках), onRequest и requestNote (цены нет — по запросу; не priceNote: его подбор читает как «цена не за тонну») */
  function parseMechel(book, fileName) {
    var rows = (book && book.sheets && book.sheets[0] && book.sheets[0].rows) || [];
    var items = [], skipped = 0, head = '';
    rows.forEach(function (row, r) {
      var cells = cellsOf(row);
      if (!cells.length) return;
      var text = cells.join(' ');
      if (r < HEAD_ROWS && /мечел/i.test(text)) { head += text + ' '; return; }
      var name = cells[0], m = TAIL.exec(name), onRequest = !m && cells.slice(1).some(function (c) { return REQUEST.test(c); });
      if (!m && !onRequest) return; // подпись, пустая или неизвестная строка — не позиция
      var body = m ? name.slice(0, m.index) : name;
      var pos = Parse.parseLine(lineFor(body), { vgpBySize: false });
      if (!pos || !pos.key || pos.nonMetal || pos.kind === 'other') { skipped++; return; }
      var sheet = /^(sheet\S*:\S+ мм)(?: (.+))?$/.exec(pos.key);
      var qty = m ? num(m[1]) : null, inTons = m && !/шт/i.test(m[2]);
      items.push({ supplier: SUPPLIER, section: null, group: null, text: squash(body.replace(/\s*-\s*$/, '')) + (onRequest ? ' — по запросу' : ''),
        key: sheet ? sheet[1] : pos.key, kind: pos.kind, name: pos.name, grade: pos.grade || null, variant: null, metal: 'steel', special: null,
        cut: sheet && sheet[2] || null, price: m ? num(m[3]) : null, currency: 'BYN/т',
        tons: inTons ? qty : null, stockText: m && !inTons ? 'остаток ' + String(m[1]).replace('.', ',') + ' шт.' : null,
        onRequest: onRequest, requestNote: onRequest ? ON_REQUEST : null, row: r + 1 });
    });
    return { supplier: SUPPLIER, date: dateOf(fileName, head), terms: TERMS, offer: true, items: items, skipped: skipped };
  }

  var api = { SUPPLIER: SUPPLIER, TERMS: TERMS, ON_REQUEST: ON_REQUEST, isMechel: isMechel, parseMechel: parseMechel };
  if (isNode) module.exports = api;
  else root.MechelCore = api;
})(this);
