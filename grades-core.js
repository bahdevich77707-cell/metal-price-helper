/* Иностранные марки стали и их аналоги (задача Андрея, 2026-12-18; спека docs/superpowers/specs/2026-12-18-foreign-steel-grades-design.md).
   Справочник — проверенная людьми таблица: марка, стандарт, страна, предел текучести (прокат до 16 мм), ударная вязкость, и пары аналогов
   со степенью соответствия — прямое (та же сталь в другом обозначении), близкий аналог, условный аналог — и причиной.
   Правила: исходную марку не подменять; данных мало — аналога нет; цена по аналогу — только по выбору менеджера (MatchCore).
   Без сети. Браузер: window.GradesCore, Node: module.exports. */
(function (root) {
  'use strict';

  var isNode = typeof module !== 'undefined' && module.exports;

  var EN = 'EN 10025-2', GB1591 = 'GB/T 1591-2018', GB700 = 'GB/T 700';
  // grade — как пишем; standard; country; yieldMin — Н/мм², прокат до 16 мм; impact — температура испытания на удар
  var GRADES = [
    // Без класса качества (ревью 2026-12-19: «S355» — самая частая короткая запись): марка известна, ударная вязкость — нет
    { grade: 'Q235', standard: GB700, country: 'Китай', yieldMin: 235, impact: null, incomplete: true },
    { grade: 'Q355', standard: GB1591, country: 'Китай', yieldMin: 355, impact: null, incomplete: true },
    { grade: 'S235', standard: EN, country: 'Европа', yieldMin: 235, impact: null, incomplete: true },
    { grade: 'S275', standard: EN, country: 'Европа', yieldMin: 275, impact: null, incomplete: true },
    { grade: 'S355', standard: EN, country: 'Европа', yieldMin: 355, impact: null, incomplete: true },
    { grade: 'Q235B', standard: GB700, country: 'Китай', yieldMin: 235, impact: '+20 °C' },
    { grade: 'Q235C', standard: GB700, country: 'Китай', yieldMin: 235, impact: '0 °C' },
    { grade: 'Q235D', standard: GB700, country: 'Китай', yieldMin: 235, impact: '−20 °C' },
    { grade: 'Q275', standard: GB700, country: 'Китай', yieldMin: 275, impact: null },
    { grade: 'Q355B', standard: GB1591, country: 'Китай', yieldMin: 355, impact: '+20 °C' },
    { grade: 'Q355C', standard: GB1591, country: 'Китай', yieldMin: 355, impact: '0 °C' },
    { grade: 'Q355D', standard: GB1591, country: 'Китай', yieldMin: 355, impact: '−20 °C' },
    { grade: 'Q390', standard: GB1591, country: 'Китай', yieldMin: 390, impact: null },
    { grade: 'Q420', standard: GB1591, country: 'Китай', yieldMin: 420, impact: null },
    { grade: 'S235JR', standard: EN, country: 'Европа', yieldMin: 235, impact: '+20 °C' },
    { grade: 'S235J0', standard: EN, country: 'Европа', yieldMin: 235, impact: '0 °C' },
    { grade: 'S235J2', standard: EN, country: 'Европа', yieldMin: 235, impact: '−20 °C' },
    { grade: 'S275JR', standard: EN, country: 'Европа', yieldMin: 275, impact: '+20 °C' },
    { grade: 'S355JR', standard: EN, country: 'Европа', yieldMin: 355, impact: '+20 °C' },
    { grade: 'S355J0', standard: EN, country: 'Европа', yieldMin: 355, impact: '0 °C' },
    { grade: 'S355J2', standard: EN, country: 'Европа', yieldMin: 355, impact: '−20 °C' },
    { grade: 'S355J2H', standard: 'EN 10210 / EN 10219', country: 'Европа', yieldMin: 355, impact: '−20 °C' },
    { grade: '1.0038', standard: EN, country: 'Европа', yieldMin: 235, impact: '+20 °C', alias: 'S235JR' },
    { grade: '1.0044', standard: EN, country: 'Европа', yieldMin: 275, impact: '+20 °C', alias: 'S275JR' },
    { grade: '1.0045', standard: EN, country: 'Европа', yieldMin: 355, impact: '+20 °C', alias: 'S355JR' },
    { grade: '1.0553', standard: EN, country: 'Европа', yieldMin: 355, impact: '0 °C', alias: 'S355J0' },
    { grade: '1.0577', standard: EN, country: 'Европа', yieldMin: 355, impact: '−20 °C', alias: 'S355J2' },
    { grade: '1.0576', standard: 'EN 10210 / EN 10219', country: 'Европа', yieldMin: 355, impact: '−20 °C', alias: 'S355J2H' },
    // Старые обозначения EN 10025:1993 (Андрей, 2026-12-19): G3 — поставка нормализованной (+N), G4 — на выбор изготовителя
    { grade: 'S235JRG2', standard: 'EN 10025:1993 (устарел)', country: 'Европа', yieldMin: 235, impact: '+20 °C', now: 'S235JR' },
    { grade: 'S235J2G3', standard: 'EN 10025:1993 (устарел)', country: 'Европа', yieldMin: 235, impact: '−20 °C', now: 'S235J2' },
    { grade: 'S355J2G3', standard: 'EN 10025:1993 (устарел)', country: 'Европа', yieldMin: 355, impact: '−20 °C', now: 'S355J2' },
    { grade: 'S355J2G4', standard: 'EN 10025:1993 (устарел)', country: 'Европа', yieldMin: 355, impact: '−20 °C', now: 'S355J2' },
    { grade: 'St37-2', standard: 'DIN 17100 (устарел)', country: 'Германия', yieldMin: 235, impact: null },
    { grade: 'St52-3', standard: 'DIN 17100 (устарел)', country: 'Германия', yieldMin: 355, impact: '−20 °C' },
    { grade: 'SS400', standard: 'JIS G3101', country: 'Япония', yieldMin: 245, impact: null },
    { grade: 'SM490A', standard: 'JIS G3106', country: 'Япония', yieldMin: 325, impact: null },
    { grade: 'SM490B', standard: 'JIS G3106', country: 'Япония', yieldMin: 325, impact: '0 °C' },
    { grade: 'SM490C', standard: 'JIS G3106', country: 'Япония', yieldMin: 325, impact: '0 °C' },
    { grade: 'A36', standard: 'ASTM A36', country: 'США', yieldMin: 250, impact: null },
    { grade: 'A572 Gr.50', standard: 'ASTM A572', country: 'США', yieldMin: 345, impact: null }
  ];

  // Пары аналогов: [марка, аналог, степень, почему]; обратное направление строится само (та же степень).
  // Русские марки — как их понимает MatchCore: «09Г2С», «С345», «Ст3сп», «Ст5сп», «С245», «С390»
  var THICK = 'для проката толще 16 мм текучесть ниже по обоим стандартам — уточните толщину';
  var G09 = 'текучесть 09Г2С 345 против 355, другое легирование (Mn–Si), ударная вязкость задаётся категорией 09Г2С (-12…-15), а не буквой — уточните категорию и толщину';
  var NOCLASS = 'класс качества не указан — ударная вязкость неизвестна, уточните у клиента';
  var PAIRS = [
    ['Q235', 'Q235B', 'conditional', NOCLASS], ['Q235', 'Q235C', 'conditional', NOCLASS], ['Q235', 'Q235D', 'conditional', NOCLASS],
    ['Q235', 'Ст3сп', 'conditional', NOCLASS + '; уровень прочности как у Ст3сп'],
    ['Q355', 'Q355B', 'conditional', NOCLASS], ['Q355', 'Q355C', 'conditional', NOCLASS], ['Q355', 'Q355D', 'conditional', NOCLASS],
    ['Q355', '09Г2С', 'conditional', NOCLASS + '; ' + 'текучесть 09Г2С 345 против 355, другое легирование'],
    ['S235', 'S235JR', 'conditional', NOCLASS], ['S235', 'S235J0', 'conditional', NOCLASS], ['S235', 'S235J2', 'conditional', NOCLASS],
    ['S235', 'Ст3сп', 'conditional', NOCLASS + '; уровень прочности как у Ст3сп'],
    ['S275', 'S275JR', 'conditional', NOCLASS], ['S275', 'Ст5сп', 'conditional', NOCLASS + '; Ст5сп близка по прочности'],
    ['S355', 'S355JR', 'conditional', NOCLASS], ['S355', 'S355J0', 'conditional', NOCLASS], ['S355', 'S355J2', 'conditional', NOCLASS],
    ['S355', '09Г2С', 'conditional', NOCLASS + '; текучесть 09Г2С 345 против 355, другое легирование'],
    ['S355', 'С345', 'conditional', NOCLASS + '; С345: текучесть 345 против 355'],
    ['Q235B', 'S235JR', 'close', 'одинаковая текучесть 235 и удар при +20 °C; химсостав по разным стандартам, ' + THICK],
    ['Q235B', 'Ст3сп', 'close', 'текучесть Ст3сп 245 (до 20 мм) против 235, обе — углеродистая сталь обыкновенного качества; удар у Ст3сп — по категории'],
    ['Q235B', 'С245', 'conditional', 'С245 (ГОСТ 27772) — сталь для строительных конструкций с другой системой требований; совпадает уровень прочности'],
    ['Q235C', 'S235J0', 'close', 'одинаковая текучесть 235 и удар при 0 °C; ' + THICK],
    ['Q235C', 'Ст3сп', 'conditional', 'уровень прочности тот же, но удар при 0 °C у Ст3сп задаётся категорией — уточните категорию'],
    ['Q235D', 'S235J2', 'close', 'одинаковая текучесть 235 и удар при −20 °C; ' + THICK],
    ['Q235D', 'Ст3сп', 'conditional', 'уровень прочности тот же, но удар при −20 °C у Ст3сп задаётся категорией — уточните категорию'],
    ['Q275', 'S275JR', 'close', 'одинаковая текучесть 275; ' + THICK],
    ['Q275', 'Ст5сп', 'conditional', 'Ст5сп близка по прочности, но требования к ударной вязкости и химсоставу другие'],
    ['Q355B', 'S355JR', 'close', 'одинаковая текучесть 355 и удар при +20 °C; ' + THICK],
    ['Q355B', '09Г2С', 'conditional', G09],
    ['Q355B', 'С345', 'conditional', 'С345 (ГОСТ 27772): текучесть 345 против 355, другая система требований'],
    ['Q355C', 'S355J0', 'close', 'одинаковая текучесть 355 и удар при 0 °C; ' + THICK],
    ['Q355C', '09Г2С', 'conditional', G09],
    ['Q355C', 'С345', 'conditional', 'С345 (ГОСТ 27772): текучесть 345 против 355, другая система требований'],
    ['Q355D', 'S355J2', 'close', 'одинаковая текучесть 355 и удар при −20 °C; ' + THICK],
    ['Q355D', '09Г2С', 'close', G09],
    ['Q355D', 'С345', 'conditional', 'С345 (ГОСТ 27772): текучесть 345 против 355, удар при −20 °C — по категории'],
    ['Q390', 'С390', 'conditional', 'одинаковый уровень текучести 390, требования к химсоставу и удару по разным стандартам — уточните'],
    ['S235JR', '1.0038', 'direct', 'номер материала той же стали S235JR'],
    ['S235JR', 'St37-2', 'direct', 'старое обозначение той же стали по DIN 17100'],
    ['S235JR', 'Ст3сп', 'close', 'текучесть Ст3сп 245 (до 20 мм) против 235; удар при +20 °C у Ст3сп — по категории'],
    ['S235JR', 'С245', 'conditional', 'С245 (ГОСТ 27772) — другая система требований, тот же уровень прочности'],
    ['S275JR', '1.0044', 'direct', 'номер материала той же стали S275JR'],
    ['S275JR', 'Ст5сп', 'conditional', 'Ст5сп близка по прочности, но требования к ударной вязкости и химсоставу другие'],
    ['S355JR', '1.0045', 'direct', 'номер материала той же стали S355JR'],
    ['S355JR', '09Г2С', 'conditional', G09],
    ['S355JR', 'С345', 'conditional', 'С345 (ГОСТ 27772): текучесть 345 против 355, другая система требований'],
    ['S355J0', '1.0553', 'direct', 'номер материала той же стали S355J0'],
    ['S355J0', '09Г2С', 'conditional', G09],
    ['S355J0', 'С345', 'conditional', 'С345 (ГОСТ 27772): текучесть 345 против 355, другая система требований'],
    ['S355J2', '1.0577', 'direct', 'номер материала той же стали S355J2'],
    ['S355J2', 'St52-3', 'direct', 'старое обозначение той же стали по DIN 17100'],
    ['S355J2', '09Г2С', 'close', G09],
    ['S355J2', 'С345', 'conditional', 'С345 (ГОСТ 27772): текучесть 345 против 355, удар при −20 °C — по категории'],
    ['S355J2H', '1.0576', 'direct', 'номер материала той же стали S355J2H'],
    ['S355J2H', 'S355J2', 'close', 'тот же уровень прочности и удар при −20 °C; S355J2H — по стандарту замкнутых профилей, S355J2 — горячекатаного проката'],
    ['S355J2H', '09Г2С', 'conditional', G09],
    ['SS400', 'S235JR', 'conditional', 'SS400: текучесть 245, химсостав почти не нормирован, удар не нормирован — только уровень прочности'],
    ['SS400', 'S275JR', 'conditional', 'SS400: текучесть 245 против 275, химсостав и удар не нормированы — только уровень прочности'],
    ['SS400', 'Ст3сп', 'conditional', 'SS400: текучесть 245, химсостав и удар почти не нормированы — только уровень прочности'],
    ['SM490A', 'S355JR', 'close', 'SM490: текучесть 325 против 355 (до 16 мм), сварочная сталь; у SM490A удар не нормирован'],
    ['SM490B', 'S355J0', 'close', 'SM490: текучесть 325 против 355 (до 16 мм), удар при 0 °C'],
    ['SM490C', 'S355J0', 'close', 'SM490: текучесть 325 против 355 (до 16 мм), удар при 0 °C с повышенной энергией'],
    ['SM490A', '09Г2С', 'conditional', 'текучесть SM490 325 против 345 у 09Г2С, другое легирование'],
    ['SM490B', '09Г2С', 'conditional', 'текучесть SM490 325 против 345 у 09Г2С, другое легирование'],
    ['SM490C', '09Г2С', 'conditional', 'текучесть SM490 325 против 345 у 09Г2С, другое легирование'],
    ['A36', 'S235JR', 'conditional', 'A36: текучесть 250, удар не нормирован, химсостав по ASTM — только уровень прочности'],
    ['A36', 'S275JR', 'conditional', 'A36: текучесть 250 против 275, удар не нормирован — только уровень прочности'],
    ['A36', 'Ст3сп', 'conditional', 'A36: текучесть 250, удар не нормирован — только уровень прочности'],
    ['A572 Gr.50', 'S355JR', 'close', 'A572 Gr.50: текучесть 345 против 355, низколегированная; удар не нормирован'],
    ['A572 Gr.50', '09Г2С', 'conditional', 'текучесть 345 у обеих, но разные легирование и требования к удару'],
    ['A572 Gr.50', 'С345', 'conditional', 'текучесть 345 у обеих, разные системы требований']
  ];

  /** Написание → ключ сравнения: заглавные, без пробелов, «GR50» = «GR.50» */
  function norm(g) { return String(g || '').toUpperCase().replace(/\s+/g, '').replace(/GR\.?/, 'GR.'); }

  var BY = {};
  GRADES.forEach(function (x) { BY[norm(x.grade)] = x; });
  var ANALOGS = {};
  function link(a, b, degree, why) {
    var k = norm(a);
    (ANALOGS[k] = ANALOGS[k] || []).push({ grade: b, standard: (BY[norm(b)] || {}).standard || null, degree: degree, why: why });
  }
  // Обратная связь — та же степень; кроме марки без класса качества: «S355» → S355J2 условно, но S355J2 не предлагает «S355»
  PAIRS.forEach(function (p) {
    link(p[0], p[1], p[2], p[3]);
    if (!(BY[norm(p[0])] || {}).incomplete) link(p[1], p[0], p[2], p[3]);
  });

  // Марка — отдельным словом латиницей. Известные — по таблице, похожие на иностранные — шаблоном. Классы арматуры S240/S400/S500/S540/S800
  // (СТБ 1704) и русские марки (кириллицей) сюда не попадают
  // Класс качества бывает через пробел: «S355 J2», «Q355 D». Без класса — «S355», «Q235» (знаем марку, класс уточнить)
  var KNOWN = /(?:^|[^A-Za-z0-9.А-Яа-яЁё])(Q(?:235\s?[BCD]|275|355\s?[BCD]|390|420)|S235(?:JRG2|J2G3)|S355J2G[34]|S235\s?(?:JR|J0|J2)|S275\s?JR|S355\s?(?:JR|J0|J2H|J2)|(?:Q235|Q355|S235|S275|S355)(?!\s?[A-Za-z]{1,3}\d?(?![A-Za-zА-Яа-яЁё]))|1\.0(?:038|044|045|553|577|576)|St\s?(?:37-2|52-3)|SS400|SM490[ABC]|A36|A572\s?Gr\.?\s?50)(?![A-Za-z0-9А-Яа-яЁё]|[.,]\d)/i;
  var FOREIGN = /(?:^|[^A-Za-z0-9.А-Яа-яЁё])(Q\d{3}[A-Z]{0,3}|S(?!(?:240|400|500|540|800)[CС]?(?![A-Z]))\d{3}[A-Z][A-Z0-9]{0,3}|SM\d{3}[A-Z]{0,2}|SS(?![34]\d\d)\d{3}|A\d{3}\s?Gr\.?\s?\d{2}|St\s?\d{2}-\d)(?![A-Za-z0-9А-Яа-яЁё]|[.,]\d)/i;

  /** Первая иностранная марка в строке → { grade, standard, country, known, at, length } или null (at, length — где она в строке) */
  function find(text) {
    var s = String(text || ''), m = KNOWN.exec(s);
    if (m) {
      var x = BY[norm(m[1])];
      return { grade: x.grade, standard: x.standard, country: x.country, known: true, at: m.index + m[0].length - m[1].length, length: m[1].length };
    }
    m = FOREIGN.exec(s);
    return m ? { grade: m[1].replace(/\s+/g, ' '), standard: null, country: null, known: false, at: m.index + m[0].length - m[1].length, length: m[1].length } : null;
  }

  function info(grade) { return BY[norm(grade)] || null; }

  /** Аналоги марки: [{ grade, standard, degree: 'direct'|'close'|'conditional', why }] — пусто, если данных мало */
  function analogs(grade) { return (ANALOGS[norm(grade)] || []).slice(); }

  /** Иностранная ли марка (известная или похожая по виду) */
  function isForeign(grade) { return !!(grade && find(' ' + grade + ' ')); }

  // Старое имя — та же сталь: прямое соответствие новому имени в обе стороны и все его аналоги с теми же степенями
  var OLD = GRADES.filter(function (x) { return x.now; });
  OLD.forEach(function (x) {
    var why = 'старое обозначение по EN 10025:1993, сейчас ' + x.now + ' (EN 10025-2)' + (/G3$/.test(x.grade) ? ', поставка в нормализованном состоянии (+N)' : '');
    link(x.grade, x.now, 'direct', why);
    link(x.now, x.grade, 'direct', why);
  });
  // Второй проход — когда все старые имена уже связаны с новым: у старого — все аналоги нового (и другие старые имена той же стали).
  // Обратно от этих аналогов к старому имени не ведём: подсказка у Q355D не должна перечислять старые имена S355J2
  OLD.forEach(function (x) {
    analogs(x.now).forEach(function (a) { if (norm(a.grade) !== norm(x.grade)) link(x.grade, a.grade, a.degree, a.why); });
  });

  var DEGREE_TEXT = { direct: 'прямое соответствие', close: 'близкий аналог', conditional: 'условный аналог' };

  var api = { GRADES: GRADES, find: find, info: info, analogs: analogs, isForeign: isForeign, DEGREE_TEXT: DEGREE_TEXT };
  if (isNode) module.exports = api;
  else root.GradesCore = api;
})(this);
