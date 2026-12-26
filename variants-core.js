/* Блок подбора в строке заявки: что показать менеджеру из row.variants (HelperCore.evaluate). Без DOM: страница только
   рисует то, что отдаёт view(row). Все найденные предложения — без лимита и без свёрнутых групп, по типам:
   точные, просроченные СП, альтернативные раскрои, ценовые ориентиры, другие. У предложения — цена, поставщик, марка,
   формат, файл со ссылкой, дата, срок, остаток, предупреждения и что с ним можно сделать (взять в расчёт / вернуть
   автоматический выбор). Работает в браузере (window.VariantsCore) и в Node. */
(function (root) {
  'use strict';

  // Порядок и подписи групп. note — одно предложение о том, что значит группа и идёт ли она в расчёт
  var GROUPS = [
    { type: 'exact', title: 'Точные совпадения', note: 'Совпали марка, размер и раскрой.' },
    { type: 'expired', title: 'Просроченные спецпредложения',
      note: 'Срок из шапки истёк, файл остаётся в общей папке: цена идёт в расчёт, подтвердите её у поставщика.' },
    { type: 'ntpz', title: 'НТПЗ — альтернатива Металл Сервису',
      note: 'Совпали марка, размер и раскрой. В расчёт сами не идут — выбор за вами. Цены при 100% предоплате, вскрытие пачки +1000 ₽.' },
    { type: 'local', title: 'Поставщики в Беларуси',
      note: 'Совпали марка и размер. Цены в BYN/т без НДС, самовывоз из Минска: без курса и доставки из РФ. В расчёт сами не идут — выбор за вами.' },
    { type: 'local-tu', title: 'Поставщики в Беларуси — по ТУ',
      note: 'Дешевле, но изготовлено по ТУ, а не по ГОСТ. В расчёт сами не идут — уточните у клиента.' },
    { type: 'analog', title: 'Аналоги марки',
      note: 'Марка из заявки иностранная или иностранная у поставщика: это аналог по справочнику, степень и почему — у предложения. В расчёт сами не идут — выбор за вами, исходную марку уточните у клиента.' },
    { type: 'alt-cut', title: 'Альтернативные раскрои', note: 'Отличается только раскрой. В расчёт сами не идут — выбор за вами.' },
    { type: 'reference', title: 'Ценовые ориентиры',
      note: 'Раскрой в прайсе не указан — цена как ориентир. В расчёт сама не идёт — выбор за вами.' },
    { type: 'other', title: 'Другие предложения',
      note: 'Отличаются маркой, видом, покрытием и т. п. В расчёт сами не идут — выбор за вами.' }
  ];

  var NBSP = ' ';

  // Как назвать группу в заголовке выпадающего списка: «точных 3», «альтернативных раскроев 6»
  var COUNT_NAME = { exact: 'точных', expired: 'просроченных', ntpz: 'НТПЗ', local: 'в Беларуси', 'local-tu': 'в Беларуси по ТУ', analog: 'аналогов марки', 'alt-cut': 'альтернативных раскроев', reference: 'ориентиров', other: 'других' };

  /** 80000 → «80 000» (неразрывный пробел), 0.024 → «0,024»: до трёх знаков, лишние нули не нужны */
  function num(x) {
    var p = String(Math.round(x * 1000) / 1000).split('.');
    return p[0].replace(/\B(?=(\d{3})+$)/g, NBSP) + (p[1] ? ',' + p[1] : '');
  }

  // Деньги до копеек: 55 319,67; целые — без «,00»
  function money(x) {
    var c = Math.round(x * 100), r = String(Math.floor(c / 100)).replace(/\B(?=(\d{3})+$)/g, NBSP);
    return c % 100 ? r + ',' + String(c % 100).padStart(2, '0') : r;
  }
  var Settings = typeof module !== 'undefined' && module.exports ? require('./helper-settings.js') : root.HelperSettings;
  var VAT_DIVISOR = (Settings && Settings.vatDivisor) || 1.22; // цена с НДС России → без НДС: то же число, что в расчёте

  function dayText(iso) {
    return iso ? iso.slice(8, 10) + '.' + iso.slice(5, 7) + '.' + iso.slice(0, 4) : '';
  }

  // Ссылка на файл — только https: из файла поставщика в href ничего другого не попадёт
  function safeUrl(url) {
    return typeof url === 'string' && /^https:\/\/[^\s"'<>]+$/.test(url) ? url : null;
  }

  function formatText(v) {
    if (!v.sheet) return null;
    if (v.cut) return 'раскрой ' + v.cut;
    return v.kind === 'mc' ? 'формат стандартный (в прайсе МС его не пишут)' : 'раскрой не указан';
  }

  function validText(v) {
    if (!v.validTo) return null;
    return (v.expired ? 'срок истёк ' : 'действует до ') + dayText(v.validTo);
  }

  /** Строка заявки (результат HelperCore.evaluate) → { total, groups: [{ type, title, note, items }] } */
  function view(row) {
    var variants = (row && row.variants) || [];
    var groups = [];
    GROUPS.forEach(function (g) {
      var list = variants.filter(function (v) { return v.type === g.type; });
      if (!list.length) return;
      var priced = list.filter(function (v) { return v.price !== null; }).length;
      groups.push({ type: g.type, title: g.title, note: g.note, items: list.map(function (v) {
        var picked = !!row.pickId && v.id === row.pickId;
        var badges = [];
        if (picked) badges.push('выбрано вами'); else if (v.inCalc) badges.push('в расчёте');
        // «Самая выгодная» — когда в группе есть из чего выбирать; разные группы между собой не сравниваются
        if (v.cheapest && priced > 1) badges.push('самая выгодная');
        return { id: v.id, type: v.type, kind: v.kind, label: v.label, grade: v.grade, size: v.size, cut: v.cut,
          formatText: formatText(v), price: v.price,
          // Цена в ₽ — с НДС России; снабжению нужна и без НДС для 1С (Андрей 2026-12-26). BYN у поставщиков в Беларуси уже без НДС
          noVatText: v.price === null || (v.currency && v.currency !== '₽/т') ? null : 'без НДС ' + money(v.price / VAT_DIVISOR) + NBSP + '₽/т', priceText: v.price === null ? (v.onRequest ? 'по запросу (ниже рынка)' : 'без цены') : num(v.price) + NBSP + (v.currency || '₽/т'),
          file: { name: v.fileName || null, url: safeUrl(v.fileUrl) }, dateText: v.dateText, validText: validText(v),
          stockText: v.tons === null || v.tons === undefined ? v.stockText || null : 'остаток ' + num(v.tons) + ' т',
          countText: v.count > 1 ? 'таких строк в файле: ' + v.count : null, text: v.text, warnings: v.warnings.slice(),
          badges: badges, inCalc: !!v.inCalc, picked: picked,
          canPick: !!v.id && v.price !== null && !v.inCalc, canUnpick: picked,
          // Партия из СП (Андрей 2026-12-23): любое предложение с ценой можно добавить к позиции своими тоннами
          canLot: !!v.id && v.price !== null };
      }) });
    });
    var total = groups.reduce(function (n, g) { return n + g.items.length; }, 0);
    // Заголовок выпадающего списка под позицией: сколько предложений, что в расчёте и нужно ли выбирать. Список свёрнут, чтобы
    // не листать до следующей позиции, — поэтому состояние выбора должно быть видно из заголовка
    var inCalc = null, state = total ? 'none' : 'empty';
    groups.forEach(function (g) { g.items.forEach(function (it) { if (it.inCalc && !inCalc) inCalc = it; }); });
    if (inCalc) state = inCalc.picked ? 'picked' : 'auto';
    // Позиция собрана из партий СП (Андрей 2026-12-23): в расчёте партии, выбирать ничего не нужно
    var lots = row && row.lotsParent && row.lots ? row.lots.length : 0;
    if (lots) state = 'picked';
    var kinds = groups.map(function (g) { return COUNT_NAME[g.type] + ' ' + g.items.length; }).join(', ');
    var status = lots ? 'в расчёте партии из СП: ' + lots : state === 'picked' ? 'выбрано вами: ' + inCalc.label + ', ' + inCalc.priceText
      : state === 'auto' ? 'в расчёте: ' + inCalc.label + ', ' + inCalc.priceText : 'в расчёте ничего — выберите предложение';
    // Две части: что найдено и что в расчёте — страница красит их по-разному; вместе — summaryText
    var lead = total ? 'Предложения по данной позиции: ' + total + ' (' + kinds + ')' : '';
    var tail = total ? status : '';
    return { total: total, groups: groups, state: state, summaryLead: lead, summaryStatus: tail, summaryText: total ? lead + ' · ' + tail : '' };
  }

  /** Цена НТПЗ над списком предложений: «НТПЗ: 48 000 ₽/т, дешевле МС на 4 %» и подробности; нет цены — null */
  function ntpzLine(row) {
    var n = row && row.ntpz;
    if (!n) return null;
    var p = n.pct === null ? null : Math.abs(n.pct) < 0.05 ? 'как у МС' : (n.pct > 0 ? 'дешевле' : 'дороже') + ' МС на ' + num(Math.abs(n.pct)) + NBSP + '%';
    var more = ['«' + n.text + '»', 'от ' + n.dateText, n.weightNote,
      n.count > 1 ? 'ещё строк: ' + (n.count - 1) + ', до ' + num(n.to) + NBSP + '₽/т — в списке ниже' : null, n.terms].filter(Boolean);
    return { id: n.id, lead: 'НТПЗ: ' + num(n.price) + NBSP + '₽/т' + (p ? ', ' + p : ''), more: more.join(' · '), stale: n.stale, inCalc: n.inCalc };
  }

  var api = { view: view, ntpzLine: ntpzLine, GROUPS: GROUPS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.VariantsCore = api;
})(this);
