/* Сопоставление строки заявки с позициями спецпредложений (СП, OfferCore) и прайса Металл Сервиса
   (McPriceCore). Два уровня: «совпадение» — цена идёт в расчёт; «похожее» — тот же сортамент
   и размер, но марка, раскрой, вид или металл другие: подсказка без цены с объяснением, чем
   отличается. Ложное совпадение хуже «не найдено»: при сомнении — «похожее».

   Строка заявки — позиция ParseCore.parseLine плюс text (сама строка: по ней узнаются нержавейка,
   бесшовная, оцинковка — ключ их не различает). У позиций СП и МС вызывающий добавляет
   source: { type: 'offer'|'mc', label, date, stale }. Работает в браузере (window.MatchCore) и в Node. */
(function (root) {
  'use strict';

  var isNode = typeof module !== 'undefined' && module.exports;
  var Grades = isNode ? require('./grades-core.js') : root.GradesCore;

  // Равенство марок (подтверждено Андреем 2026-12-13). Сравнивается марка целиком после
  // нормализации, не по началу: «Ст3сп5 полимер», «Ст3 ГОСТ 14637» — не рядовая Ст3.
  // Новые равенства — сюда.
  var GRADE_GROUPS = [
    // Категория — после сп/пс/кп или через дефис: «Ст3сп5», «Ст3-5»; «Ст35» — сталь 35, не Ст3
    ['st3', /^(?:ст|сталь)\.?3(?:(?:сп|пс|кп)(?:\/(?:сп|пс|кп))?-?\d?|-\d)?$|^с2[45]5(?:-?\d)?$/],
    ['09g2s', /^09г2с(?:-?\d{1,2})?$|^с345(?:-?\d)?$/],
    ['a500', /^(?:с-?500|а-?500с?|а-?400с?|а-?iii|а-?3|кл\.?а-?3а400;?500)$/],
    ['a240', /^(?:с-?240|а-?240с?|а-?i|а-?1|кл\.?а-?1(?:а240с?|ст3))$/],
    ['08ps', /^(?:ст)?08пс-?\d?$/],
    ['st20', /^(?:ст|сталь)\.?20$/]
  ];
  // Рядовая марка, если в заявке марки нет (решено Андреем 2026-12-13): арматура — А500,
  // лист х/к — 08пс, бесшовная труба — Ст20, остальное — Ст3. Группа и как её назвать менеджеру
  var ORDINARY = { st3: 'Ст3', a500: 'А500', '08ps': '08пс', st20: 'Ст20' };
  function ordinaryFor(want, w) {
    if (want.kind === 'rebar') return 'a500';
    if (/^sheet-cold:/.test(w.base)) return '08ps';
    if (want.kind === 'pipe' && w.variant === 'seamless') return 'st20';
    return 'st3';
  }
  var NO_GRADE_HINT = 'Марка в заявке не указана — уточните у клиента; взята ';
  var NO_PIPE_KIND_HINT = 'Вид трубы в заявке не указан — взята электросварная';
  // Андрей, 2026-12-20: Ду до 50 и стенка по ГОСТ 3262 без названного вида — ВГП (ParseCore, vgpBySize)
  var VGP_BY_SIZE_HINT = 'Вид трубы в заявке не указан — по размеру это ВГП (ГОСТ 3262), уточните у клиента';
  var NO_CHANNEL_SERIES_HINT = 'Серия швеллера в заявке не указана — взят П';

  // Латиница, похожая на кириллицу, — в кириллицу: «C255» = «С255», «10XCHД» = «10ХСНД»
  var LAT = { a: 'а', b: 'в', c: 'с', e: 'е', h: 'н', k: 'к', m: 'м', o: 'о', p: 'р', t: 'т', x: 'х', y: 'у' };

  // Как в offer-core.js: металл и вид проката, которых ключ не различает
  var METALS = [
    [/нерж|AISI|\d{2}Х1[378]Н/i, 'stainless'], [/алюмин|АМг|АД31|АД0/i, 'aluminium'], [/дюрал|Д16/i, 'duralumin'],
    [/латун/i, 'brass'], [/медн|медь/i, 'copper'], [/бронз/i, 'bronze']
  ];
  var SEAMLESS = /бесшов|г\/д|х\/д|(?<!\d)873[24](?!\d)/i;
  // То же слово узнают parse-core.js (ZINC_WORD) и offer-core.js — править все три вместе (#27)
  var ZINC = /оцинк|(?:^|[^А-ЯЁа-яё])цинк|(?:^|[^А-ЯЁа-яё])(?:ГЦ|оц)\.?(?![А-ЯЁа-яё])|Zn\d|Z\d{3}/i;
  var RIFLED = /рифл|ромб|чечевиц/i;

  var METAL_NAME = { steel: ['сталь', 'стали'], stainless: ['нержавейка', 'нержавейки'],
    aluminium: ['алюминий', 'алюминия'], duralumin: ['дюраль', 'дюраля'], brass: ['латунь', 'латуни'],
    copper: ['медь', 'меди'], bronze: ['бронза', 'бронзы'] };
  var PIPE_NAME = { es: ['электросварная', 'электросварной'], seamless: ['бесшовная', 'бесшовной'] };
  var VARIANT_NAME = { zinc: 'оцинкованный', rifled: 'рифлёный', vgp: 'ВГП', profile: 'профильная',
    es: 'электросварная', seamless: 'бесшовная' };

  var SHEET_KEY = /^(\S+:\S+ мм)(?: (.+))?$/;

  function normGrade(g) {
    return String(g).toLowerCase().replace(/\s+/g, '').replace(/[a-z]/g, function (c) {
      return c === 'i' || c === 's' ? (c === 's' ? 'с' : c) : LAT[c] || c;
    });
  }

  // Равенства нержавеющих марок (подтверждено Андреем 2026-12-16): американская и российская марка одной стали — одно и то же.
  // Совпадение — только целой маркой после нормализации (регистр, пробелы, латиница вместо кириллицы): «AISI 304L» — не 304.
  // Группы строятся здесь, после таблицы латиницы LAT: имена сравниваются в том же виде, что и марка из файла или письма
  var STAINLESS_EQUAL = [
    ['aisi304', ['AISI 304', '08Х18Н10']],
    ['aisi321', ['AISI 321', '12Х18Н10Т']],
    ['aisi316', ['AISI 316', '10Х17Н13М2Т']]
  ];
  STAINLESS_EQUAL.forEach(function (e) {
    var names = e[1].map(function (n) { return normGrade(n).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); });
    GRADE_GROUPS.push([e[0], new RegExp('^(?:' + names.join('|') + ')$')]);
  });

  // Нержавеющий лист в прайсе МС (решение Андрея 2026-12-16, вариант 1): марка — длинная строка «х/к н/с AISI 304 (08Х18Н10) 2B
  // (матовый)», то есть прокат + тип + сталь + синоним + отделка + плёнка. Сталь — это AISI-номер (с буквой: 304L, 316Ti — другие
  // стали) или русская марка с «Н» внутри строки; по ней и сравниваем, а отделку и прокат — отдельно (stainlessDiffs)
  var AISI_IN = /AISI\s?(\d{3}[A-Za-z]{0,2})/i;
  var RU_STAINLESS_IN = /(?:^|[^А-ЯЁа-яё\d])(\d{1,2}[ХX]\d{1,2}[НH]\d{1,2}(?:[ТБМTBM]\d?){0,2})(?![\dA-Za-zА-ЯЁа-яё])/;
  function stainlessSteelOf(grade) {
    var t = String(grade), a = AISI_IN.exec(t);
    if (a) return 'AISI ' + a[1];
    var r = RU_STAINLESS_IN.exec(t);
    return r ? r[1] : null;
  }

  /** Марка → группа ('st3', '09g2s', 'a500', 'a240', 'aisi304'…) или нормализованное написание; нет марки — null */
  function gradeGroup(grade) {
    if (grade === null || grade === undefined || !String(grade).trim()) return null;
    var g = normGrade(grade);
    for (var i = 0; i < GRADE_GROUPS.length; i++) if (GRADE_GROUPS[i][1].test(g)) return GRADE_GROUPS[i][0];
    var steel = stainlessSteelOf(grade);
    if (steel && normGrade(steel) !== g) return gradeGroup(steel);
    return g;
  }

  function commaNum(x) { return String(Math.round(x * 1000) / 1000).replace('.', ','); }
  function numOf(s) { return parseFloat(String(s).replace(',', '.')); }

  /** Стандартный раскрой чёрного листа по толщине (задан Андреем): '1,25×2,5' | '1,5×6' | null */
  function standardCut(t) {
    if (t >= 0.45 && t <= 3) return '1,25×2,5';
    if (t >= 4 && t <= 120) return '1,5×6';
    return null;
  }

  // Раскрой в одном виде: меньшая сторона первой, без «,0»
  function normCut(cut) {
    if (!cut) return null;
    var n = String(cut).split(/[×xх*]/).map(numOf);
    if (n.length !== 2 || isNaN(n[0]) || isNaN(n[1])) return String(cut);
    return n.sort(function (a, b) { return a - b; }).map(commaNum).join('×');
  }

  /** Ключ без раскроя листа, стороны профильной трубы — большая первой; и раскрой отдельно */
  function splitKey(key, cut) {
    var m = SHEET_KEY.exec(key);
    if (m && /^sheet/.test(key)) return { base: m[1], cut: normCut(m[2] || cut || null) };
    var p = /^(pipe-prof[^:]*):([^×]+)×([^×]+)×(.+)$/.exec(key);
    if (p && numOf(p[2]) < numOf(p[3])) key = p[1] + ':' + p[3] + '×' + p[2] + '×' + p[4];
    return { base: key, cut: normCut(cut || null) };
  }

  function firstOf(list, text) {
    var hit = list.filter(function (x) { return x[0].test(text); })[0];
    return hit ? hit[1] : null;
  }

  /** Что известно о строке заявки сверх ключа: металл, вид, раскрой, марка. given — металл и вид,
      уже узнанные разборщиком (позиция СП): тогда они не угадываются по тексту */
  function wantFacts(want, given) {
    var text = String(want.text || want.name || '');
    var k = splitKey(want.key);
    if (given) return { base: k.base, cut: k.cut, metal: given.metal || 'steel', variant: given.variant || null, assumedVariant: false };
    var variant = null, assumedVariant = false;
    if (ZINC.test(text) && want.key.indexOf('-zinc:') < 0) variant = 'zinc';
    else if (want.kind === 'pipe') {
      variant = SEAMLESS.test(text) ? 'seamless' : 'es';
      assumedVariant = variant === 'es' && !/э\/?св?(?![а-яё])|электросвар|1070[45]|20295/i.test(text);
    }
    // «Труба квадратная бесшовная» (пример Андрея, 2026-12-18) — другой товар, чем электросварная профильная МС
    else if (want.kind === 'pipe-prof') variant = SEAMLESS.test(text) ? 'profile-seamless' : 'profile';
    else if (want.kind === 'vgp') variant = 'vgp';
    else if (want.kind === 'sheet' && RIFLED.test(text)) variant = 'rifled';
    return { base: k.base, cut: k.cut, metal: firstOf(METALS, text) || 'steel', variant: variant,
      assumedVariant: assumedVariant };
  }

  // Швеллер того же номера другой серии (П/У) — похожее: «channel:16У» ↔ «channel:16П».
  // Без серии и в заявке, и в прайсе МС — уже П (ParseCore), так что пометка — только при настоящем расхождении
  function channelDiff(a, b) {
    var x = /^channel:([\d,]+)([ПУ])$/.exec(a), y = /^channel:([\d,]+)([ПУ])$/.exec(b);
    if (!x || !y || x[1] !== y[1]) return null;
    return 'швеллер ' + y[1] + y[2] + ' вместо ' + x[1] + x[2];
  }

  function isOffer(item) { return !!(item.source && item.source.type === 'offer'); }

  function variantDiff(kind, wv, iv, offer) {
    if (wv === 'profile-seamless') return 'в заявке бесшовная профильная труба, у предложения ' + (iv === 'profile' ? 'обычная (электросварная)' : 'вид не указан');
    if (kind === 'pipe' && PIPE_NAME[wv] && PIPE_NAME[iv]) return PIPE_NAME[iv][0] + ' вместо ' + PIPE_NAME[wv][1];
    if (iv === null || iv === undefined) {
      if (kind === 'pipe') return 'вид трубы ' + (offer ? 'в СП' : 'в прайсе') + ' не указан';
      return 'не ' + (VARIANT_NAME[wv] || wv);
    }
    return VARIANT_NAME[iv] || iv;
  }

  function cutDiffs(w, item, offer, out) {
    var black = w.metal === 'steel' && !/^sheet-zinc/.test(w.base);
    var t = numOf((/:(\S+) мм/.exec(w.base) || [])[1]);
    var std = black ? standardCut(t) : null;
    var want = w.cut || std;
    var have = normCut(item.cut);
    if (!have) {
      // СП без раскроя — не стандартный лист, а ценовой ориентир (решение Андрея 2026-12-16, оно отменяет
      // решение 2026-12-15): цена показывается, в расчёт сама не идёт. out.cutUnknown — для findFor
      if (offer) { out.cutUnknown = true; return ['раскрой в СП не указан']; }
      have = std; // в прайсе МС формат пишут в марке, только если он не стандартный
      if (!have) {
        if (w.cut) { out.cutUnknown = true; return ['раскрой в прайсе не указан']; }
        return [];
      }
    }
    if (want === have) return [];
    if (!w.cut) return black ? ['лист ' + have + ' — нестандарт'] : ['лист ' + have + ' — в заявке раскрой не указан'];
    return ['лист ' + have + ' вместо ' + w.cut];
  }

  // Покрытие цинка, г/м²: «Zn140», «Z140», «ц100», «140 г/м2». В прайсе МС одного размера оцинкованного листа цены
  // отличаются на десятки процентов — покрытием, классом и ТУ, а ключ позиции этого не различает
  var COATING = /(?:^|[^A-Za-zА-Яа-яЁё])(?:zn|z|ц)\s?-?(\d{2,3})(?!\d)|(\d{2,3})\s?г\/м/i;
  var COATING_UNKNOWN = 'покрытие в заявке не указано';
  var TU = /(?:^|[^А-Яа-яЁё])ТУ(?![А-Яа-яЁё])/;
  var TU_DIFF = 'по ТУ, а не по ГОСТ';
  var TU_KINDS = /^(?:sheet-zinc|pipe-prof)/;

  function coatingOf(text) {
    var m = COATING.exec(String(text || ''));
    return m ? m[1] || m[2] : null;
  }

  /** Оцинкованный лист: цена — только при совпавшем покрытии. Покрытия в заявке нет → «похожее» со всеми
      позициями прайса, менеджер уточняет у клиента. given — «заявкой» служит позиция СП (раздел «Выгодные СП») */
  function coatingDiffs(want, item, offer, given) {
    var wc = coatingOf(want.text || want.name), ic = coatingOf(item.text || item.name);
    if (!wc) return [given ? 'покрытие в СП не указано' : COATING_UNKNOWN];
    if (!ic) return [offer ? 'покрытие в СП не указано' : 'покрытие в прайсе не указано'];
    return wc === ic ? [] : ['покрытие Zn' + ic + ' вместо Zn' + wc];
  }

  /** «н/обр ТУ Zn 140» в прайсе МС на ~40% дешевле такого же листа по ГОСТ — другой товар: цена в заявку не идёт,
      пока ТУ не названо в самой заявке (решение Андрея 2026-12-15, оцинкованный лист и профильная труба). Только
      позиции прайса: в СП «ТУ 24.10.31-…» — ссылка на норматив рядом с ГОСТ, а не отметка другого товара */
  function tuDiffs(base, want, item, offer) {
    // У НТПЗ «по ТУ» дешевле ГОСТа и у круглых труб, и у чёрного листа (Андрей 2026-12-21) — правило для любого вида
    if (offer || !(TU_KINDS.test(base) || item.source && item.source.type === 'ntpz')) return [];
    return TU.test(item.text || item.name || '') && !TU.test(want.text || want.name || '') ? [TU_DIFF] : [];
  }

  // Категория металла (решение Андрея 2026-12-16): подбор идёт только внутри своей категории. Чёрный металл ищется среди
  // чёрного, оцинкованный — среди оцинкованного, нержавейка — среди нержавейки, цветные (алюминий, дюраль, латунь, медь,
  // бронза) — среди цветных: аналоги из другой категории не показываются, даже «похожими»
  var NONFERROUS = { aluminium: true, duralumin: true, brass: true, copper: true, bronze: true };
  function categoryOf(metal, variant, base) {
    if (variant === 'zinc' || /-zinc:/.test(base)) return 'zinc';
    if (metal === 'stainless') return 'stainless';
    return NONFERROUS[metal] ? 'nonferrous' : 'black';
  }
  // Лист чёрной стали: смотрим Ст3 или 09Г2С — другие стали (10ХСНД, Ст45, 65Г…) не показываются. Только когда в заявке
  // Ст3, 09Г2С или марки нет (рядовая Ст3): назвал клиент другую сталь — её запрос это правило не режет
  var BLACK_SHEET_GRADES = ['st3', '09g2s'];

  // Отделка нержавеющего листа: 2B матовый, 4N шлифованный, BA зеркальный, No1 горячекатаный, DECO рельефный; плёнка (+PE, +LPE,
  // +PI) не в счёт. Код — только отдельным словом, с обеих сторон не буква и не цифра (иначе «ВАЯ» в заглавном «ЛИСТОВАЯ» из названия
  // раздела прайса давало ложное «BA»). Кириллические «В» и «А» («2В», «ВА») — те же буквы. Слово («матовый») — то же, что код
  var NB = '(?:^|[^A-Za-zА-ЯЁа-яё\\d])', NA = '(?![A-Za-zА-ЯЁа-яё\\d])';
  var FINISHES = [
    ['2B', new RegExp(NB + '2[BВ]' + NA + '|матов', 'i')], ['4N', new RegExp(NB + '4N' + NA + '|шлиф', 'i')],
    ['BA', new RegExp(NB + '[BВ][AА]' + NA + '|зерк', 'i')], ['No1', new RegExp('(?:^|[^A-Za-zА-ЯЁа-яё])(?:No\\.?\\s?1|N1|№\\s?1)(?!\\d)', 'i')],
    ['DECO', /DECO\d/i]
  ];
  var FINISH_NAME = { '2B': '2B матовый', '4N': '4N шлифованный', BA: 'BA зеркальный', No1: 'No1 (горячекатаный)', DECO: 'DECO (рельефный)' };
  function finishOf(text) {
    var t = String(text || '');
    for (var i = 0; i < FINISHES.length; i++) if (FINISHES[i][1].test(t)) return FINISHES[i][0];
    return null;
  }
  // Прокат: «г/к» / «х/к» (у нержавейки в прайсе — первым словом марки)
  function rollingOf(text) {
    var t = String(text || '');
    if (/(?:^|[^А-ЯЁа-яё])г\/к(?![А-ЯЁа-яё])|горячекат/i.test(t)) return 'г/к';
    return /(?:^|[^А-ЯЁа-яё])х\/к(?![А-ЯЁа-яё])|холоднокат/i.test(t) ? 'х/к' : null;
  }
  var STAINLESS_RIFLED = /TEAR\s*PLATE|рифл/i;

  /** Нержавеющий лист: отделка и прокат. Названы в заявке — должны совпасть; не названа отделка — не отличие (out.finishOpen:
      отделку клиент не назвал, findFor скажет об этом менеджеру и покажет вилку цен) */
  function stainlessDiffs(want, item, out) {
    var diffs = [], wt = String(want.text || want.name || ''), it = String(item.grade || '') + ' ' + String(item.text || '');
    var wf = finishOf(wt), itf = finishOf(it);
    if (wf) {
      if (!itf) diffs.push('отделка в прайсе не указана');
      else if (itf !== wf) diffs.push('отделка ' + FINISH_NAME[itf] + ' вместо ' + FINISH_NAME[wf]);
    } else {
      out.finishOpen = true;
    }
    var wr = rollingOf(wt), ir = rollingOf(item.grade);
    if (wr && ir && wr !== ir) diffs.push(ir + ' вместо ' + wr);
    return diffs;
  }

  var DEGREE_RANK = { direct: 0, close: 1, conditional: 2 };
  /** Аналог ли марка b марке a по справочнику (в любую сторону; С345 = 09Г2С — по группе) → { degree, why } или null */
  function analogOf(a, b) {
    var best = null;
    [[a, b], [b, a]].forEach(function (p) {
      if (!Grades.isForeign(p[0])) return;
      Grades.analogs(p[0]).forEach(function (x) {
        var same = Grades.isForeign(x.grade) ? normGrade(x.grade) === normGrade(p[1]) : gradeGroup(x.grade) === gradeGroup(p[1]);
        if (same && (!best || DEGREE_RANK[x.degree] < DEGREE_RANK[best.degree])) best = { degree: x.degree, why: x.why };
      });
    });
    return best;
  }

  /** Иностранная марка в заявке или у позиции (Андрей, 2026-12-18): рядовой не бывает, то же написание — совпадение,
      аналог по справочнику — out.analog (вариант «Аналоги марки», цена только по выбору менеджера), прочее — другая марка */
  // Одна и та же марка в разных написаниях: «A572 GR50» = «A572 Gr.50», «S355 J2» = «S355J2»
  function sameGrade(a, b) {
    if (normGrade(a) === normGrade(b)) return true;
    var x = Grades.info(a), y = Grades.info(b);
    return !!(x && y && x.grade === y.grade);
  }

  function foreignGradeDiffs(want, item, offer, out, ordinaryName, wantName) {
    var wg = wantName, ig = item.grade || ordinaryName;
    if (!ig) return [(offer ? 'марка в СП не указана' : 'марка в прайсе не указана') + ', в заявке ' + wg];
    if (item.grade && sameGrade(wg, ig)) return [];
    var a = analogOf(wg, ig);
    if (!a) return ['марка ' + ig + ' вместо ' + wg];
    out.analog = a;
    return ['аналог марки: ' + ig + ' вместо ' + wg + ' — ' + Grades.DEGREE_TEXT[a.degree] + ': ' + a.why + (item.grade ? '' : ' (марка в прайсе не указана — рядовая)')];
  }

  // В строке бывает несколько марок через запятую («S235JR, Ст3сп» — «S235JR/Ст3сп» у поставщика): совпала любая — совпадение;
  // иначе лучшее из найденного — аналог, затем прочее (ревью 2026-12-19: раньше вторая марка ломала точное совпадение со Ст3сп)
  function gradeDiffs(w, want, item, offer, out) {
    var split = function (g) { return g ? String(g).split(/\s*,\s*/).filter(Boolean) : [null]; };
    var wp = split(want.grade), ip = split(item.grade);
    if (wp.length === 1 && ip.length === 1) return oneGradeDiffs(w, want, item, offer, out);
    var best = null;
    wp.forEach(function (wg) {
      ip.forEach(function (ig) {
        var o = { assumedGrade: null, cutUnknown: false, finishOpen: false };
        var d = oneGradeDiffs(w, Object.assign({}, want, { grade: wg }), Object.assign({}, item, { grade: ig }), offer, o);
        var rank = o.hidden ? 3 : !d.length ? 0 : o.analog ? 1 : 2;
        if (!best || rank < best.rank) best = { rank: rank, d: d, o: o };
      });
    });
    if (best.o.hidden) out.hidden = true;
    if (best.o.analog) out.analog = best.o.analog;
    if (best.o.assumedGrade) out.assumedGrade = best.o.assumedGrade;
    return best.d;
  }

  function oneGradeDiffs(w, want, item, offer, out) {
    var steel = w.metal === 'steel';
    var ordinary = ordinaryFor(want, w);
    var mcOrdinary = item.grade || offer ? null : ORDINARY[ordinary]; // у позиции МС без марки — рядовая (э/с трубы, балки, уголки)
    var wantForeign = Grades.isForeign(want.grade), itemForeign = Grades.isForeign(item.grade);
    if (steel && wantForeign) return foreignGradeDiffs(want, item, offer, out, mcOrdinary, want.grade);
    // Иностранная марка у предложения: только если она аналог марки заявки (или рядовой, если марки нет). Иначе — обычные правила:
    // у чёрного листа другая сталь скрыта, у заявки без марки подсказка «взята Ст3»
    if (steel && itemForeign) {
      var asked = want.grade || ORDINARY[ordinary];
      if (analogOf(asked, item.grade)) {
        if (!want.grade) out.assumedGrade = ORDINARY[ordinary];
        return foreignGradeDiffs(want, item, offer, out, null, asked);
      }
    }
    var wg = gradeGroup(want.grade), wantName = want.grade;
    if (wg === null) {
      if (!steel) return ['марка в заявке не указана'];
      wg = ordinary;
      wantName = out.assumedGrade = ORDINARY[ordinary];
    }
    var ig = gradeGroup(item.grade);
    if (ig === null && offer && steel && (item.metal || 'steel') === 'steel') {
      // СП стали без марки (Андрей 2026-12-20, как в «Выгодных СП»): считается рядовой — совпадение с заявкой на рядовую сталь,
      // у строки заявки пометка «марка в СП не указана»; заявка на другую марку (09Г2С) такое СП не берёт
      if (ordinary !== wg) return ['марка в СП не указана, в заявке ' + wantName];
      ig = ordinary;
    } else if (ig === null) {
      if (offer) return ['марка в СП не указана'];
      if (!steel || (item.metal || 'steel') !== 'steel') return ['марка в прайсе не указана'];
      ig = ordinary; // у э/с труб, балок, уголков МС марку не пишут — рядовая
    }
    if (steel && /^sheet:/.test(w.base) && BLACK_SHEET_GRADES.indexOf(wg) >= 0 && BLACK_SHEET_GRADES.indexOf(ig) < 0) {
      out.hidden = true;
      return [];
    }
    return ig === wg ? [] : ['марка ' + (item.grade || ORDINARY[ig]) + ' вместо ' + wantName];
  }

  // Сетка: арматурная (проволока В500С) и кладочная — разные товары по цене; заявка на одну не берёт цену другой
  function meshDiffs(want, item) {
    var r = !!(want.mesh && want.mesh.reinforcing), ir = !!item.meshClass;
    return r === ir ? [] : [ir ? 'арматурная сетка (проволока В500С), в заявке — кладочная' : 'сетка без класса В500С, в заявке — арматурная'];
  }

  /** Ширины карты из позиции прайса: «380; 500» → [380, 500] */
  function meshWidths(item) {
    return String(item.width || '').split(';').map(function (x) { return parseFloat(x); }).filter(function (x) { return x > 0; });
  }

  /** Строка заявки ↔ позиция СП или прайса → { level: 'match'|'similar'|null, diffs, assumedGrade, cutUnknown, onlyCut }.
      onlyCut — отличается только раскрой листа (cutUnknown — у позиции раскрой не указан): так findFor отличает
      альтернативный раскрой и ценовой ориентир от прочего «похожего» */
  function compare(want, item, given) {
    var none = { level: null, diffs: [], assumedGrade: null, cutUnknown: false, onlyCut: false, finishOpen: false };
    if (!want || want.nonMetal || !want.key || want.kind === 'other' || !item || !item.key) return none;
    var w = wantFacts(want, given), offer = isOffer(item);
    var it = splitKey(item.key, item.cut);
    var diffs = [];
    if (it.base !== w.base) {
      var ch = channelDiff(w.base, it.base);
      if (!ch) return none;
      diffs.push(ch);
    }
    var im = item.metal || 'steel';
    if (categoryOf(im, item.variant, it.base) !== categoryOf(w.metal, w.variant, w.base)) return none;
    if (im !== w.metal) diffs.push(METAL_NAME[im][0] + ' вместо ' + METAL_NAME[w.metal][1]);
    var stainlessSheet = categoryOf(w.metal, w.variant, w.base) === 'stainless' && /^sheet/.test(w.base);
    var iv = item.variant || null;
    // Рифлёный нержавеющий лист в прайсе МС отмечен в марке («TEAR PLATE (рифлен.)»), а не разделом — это другой товар
    if (!iv && stainlessSheet && STAINLESS_RIFLED.test(String(item.grade || '') + ' ' + String(item.text || ''))) iv = 'rifled';
    if (iv !== w.variant) diffs.push(variantDiff(want.kind, w.variant, iv, offer));
    var out = { assumedGrade: null, cutUnknown: false, finishOpen: false };
    // У сварной сетки нет марки стали: «Ст3» не подставляем; вместо неё — кладочная или арматурная (В500С)
    if (/^mesh/.test(w.base)) diffs = diffs.concat(meshDiffs(want, item));
    else diffs = diffs.concat(gradeDiffs(w, want, item, offer, out));
    if (out.hidden) return none;
    if (stainlessSheet) diffs = diffs.concat(stainlessDiffs(want, item, out));
    var cutList = [];
    if (/^sheet/.test(w.base)) { cutList = cutDiffs(w, item, offer, out); diffs = diffs.concat(cutList); }
    if (/^sheet-zinc/.test(w.base)) diffs = diffs.concat(coatingDiffs(want, item, offer, !!given));
    diffs = diffs.concat(tuDiffs(w.base, want, item, offer));
    if (item.special) diffs.push(item.special);
    // Цена похожа на опечатку поставщика (SourcesCore.markTypos): сама в расчёт не идёт, взять может только менеджер
    if (item.typoUsual) diffs.push('цена ' + spaced(item.price) + ' ₽/т похожа на опечатку в прайсе МС (рядом около ' + spaced(item.typoUsual) + ') — проверьте у МС');
    // «По запросу» (СП Мечела, 2026-12-24) — тот же товар, только цену назовёт поставщик: отличием не считаем, в расчёт её всё равно не взять
    if ((item.price === null || item.price === undefined) && !item.onRequest) diffs.push(item.priceNote || 'нет цены за тонну');
    return { level: diffs.length ? 'similar' : 'match', diffs: diffs, assumedGrade: out.assumedGrade, analog: out.analog || null,
      cutUnknown: out.cutUnknown, onlyCut: cutList.length > 0 && diffs.length === cutList.length, finishOpen: out.finishOpen };
  }

  // Цены МС в заявке: разрыв больше 10% между соседними по цене строками — дальше другой товар
  var MC_PRICE_JUMP = 0.10;

  function byPrice(a, b) {
    var x = a.price === null || a.price === undefined ? Infinity : a.price;
    var y = b.price === null || b.price === undefined ? Infinity : b.price;
    return x - y;
  }

  function spaced(x) { return String(Math.round(x)).replace(/\B(?=(\d{3})+$)/g, ' '); }

  /** Подсказка, когда у нержавеющего листа в заявке нет отделки (вариант 1, Андрей 2026-12-16): все отделки той же стали — точные,
      менеджеру — «уточните у клиента», вилка цен и какие отделки есть. matches — точные совпадения из СП и прайса МС */
  function finishHint(matches) {
    var text = 'Отделка листа в заявке не указана — уточните у клиента';
    var priced = matches.filter(function (x) { return x.price !== null && x.price !== undefined; });
    var names = [];
    matches.forEach(function (x) {
      var f = finishOf(String(x.grade || '') + ' ' + String(x.text || ''));
      if (f && names.indexOf(FINISH_NAME[f]) < 0) names.push(FINISH_NAME[f]);
    });
    var list = names.length ? ' (' + names.join(', ') + ')' : '';
    if (!priced.length) return text + list;
    var offers = priced.map(isOffer);
    var where = offers.every(Boolean) ? 'в СП' : offers.some(Boolean) ? 'в СП и прайсе МС' : 'в прайсе МС';
    var prices = priced.map(function (x) { return x.price; });
    var low = Math.min.apply(null, prices), high = Math.max.apply(null, prices);
    return low === high ? text + list : text + '; ' + where + ' цены от ' + spaced(low) + ' до ' + spaced(high) + ' ₽/т' + list;
  }

  /** Подсказка, когда у оцинкованного листа в заявке нет покрытия: вилка цен по позициям, у которых
      отличается только оно (неконд и т. п. в вилку не входят) */
  function coatingHint(similar) {
    var text = 'Покрытие цинка в заявке не указано — уточните у клиента';
    var only = similar.filter(function (s) { return s.diffs.length === 1 && s.item.price !== null && s.item.price !== undefined; });
    if (!only.length) return text;
    var prices = only.map(function (s) { return s.item.price; });
    var offers = only.map(function (s) { return isOffer(s.item); });
    var where = offers.every(Boolean) ? 'в СП' : offers.some(Boolean) ? 'в СП и прайсе МС' : 'в прайсе МС';
    var low = Math.min.apply(null, prices), high = Math.max.apply(null, prices);
    return text + '; ' + where + (low === high ? ' цена ' + spaced(low) : ' цены от ' + spaced(low) + ' до ' + spaced(high)) + ' ₽/т';
  }

  // Типы вариантов (решения Андрея 2026-12-16), в порядке показа: точное; точное из СП с истёкшим сроком (в расчёте тоже);
  // другой раскрой; раскрой не указан — ценовой ориентир; прочее (другая марка, вид, покрытие, неконд…).
  // В расчёт автоматически идут только exact и expired: остальное выбирает менеджер
  var TYPE_ORDER = ['exact', 'expired', 'ntpz', 'local', 'local-tu', 'analog', 'alt-cut', 'reference', 'other'];

  function typeOfSimilar(r) {
    // Аналог марки — только если, кроме марки, всё совпало: иначе это «другое предложение» (с пометкой об аналоге)
    if (r.analog && r.diffs.length === 1) return 'analog';
    return r.onlyCut ? (r.cutUnknown ? 'reference' : 'alt-cut') : 'other';
  }

  /** Одинаковые предложения одного файла (один товар, разные склады) — одним вариантом со счётчиком; порядок —
      по типу, внутри типа по цене (без цены — в конце). items — все схлопнутые позиции, item — первая */
  function collapseVariants(raw) {
    var by = {}, list = [];
    raw.forEach(function (v) {
      var src = v.item.source || {};
      var key = [v.type, src.fileId || src.label, v.item.text, v.item.price, v.diffs.join('|')].join('\u0001');
      if (by[key]) { by[key].count++; by[key].items.push(v.item); return; }
      by[key] = { type: v.type, item: v.item, items: [v.item], diffs: v.diffs, count: 1 };
      list.push(by[key]);
    });
    return list.map(function (v, i) { return { v: v, i: i }; }).sort(function (a, b) {
      var t = TYPE_ORDER.indexOf(a.v.type) - TYPE_ORDER.indexOf(b.v.type);
      return t || byPrice(a.v.item, b.v.item) || a.i - b.i;
    }).map(function (x) { return x.v; });
  }

  /** Строка заявки → { offer, offerOthers, mc, mcRange, similar: [{ item, diffs }], hint, variants }. offer — самое дешёвое
      совпадение среди СП, в том числе с истёкшим сроком (это закупка), остальные совпадения СП — в offerOthers; mc — СРЕДНЯЯ по
      цене строка из совпавших в прайсе (настоящая цена из прайса), mcRange — { min, max, count }, если их
      больше одной: менеджер продаёт и отталкивается от рынка в той же марке (Андрей, 2026-12-15).
      Неконд и т. п. совпадением не бывают; позиция без цены за тонну — тоже. Похожие — сначала СП, по цене.
      Экран снабжения (mcFor) берёт, наоборот, самый дешёвый аналог МС.
      variants — ВСЕ найденные предложения без лимита, по типам (TYPE_ORDER): [{ type, item, items, diffs, count }];
      в расчёт идут только exact и expired, то есть offer и mc выше. */
  // ntpz — прайс НТПЗ (альтернатива МС, Андрей 2026-12-21): res.ntpz — точные совпадения от дешёвой; на offer, mc и similar не влияет
  // local — поставщики в Беларуси (ПСМ, Сарыарка; BYN без НДС, Андрей 2026-12-21): точные — тип 'local', отличие только «по ТУ» — 'local-tu'.
  // Прочее похожее не показываем: в общих группах цены в рублях, вперемешку с BYN их не сравнить
  function findFor(want, offers, mc, ntpz, local) {
    var res = { ntpz: [], offer: null, offerOthers: [], mc: null, mcRange: null, similar: [], hint: null, variants: [] };
    if (!want || want.nonMetal || !want.key || want.kind === 'other') return res;
    var offerMatches = [], mcMatches = [], simOffer = [], simMc = [], assumed = null, raw = [], finishOpen = false;
    (offers || []).forEach(function (item) {
      var r = compare(want, item);
      if (r.assumedGrade) assumed = r.assumedGrade;
      if (!r.level) return;
      if (r.level === 'match') {
        if (r.finishOpen) finishOpen = true;
        offerMatches.push(item);
        raw.push({ type: item.source && item.source.expired ? 'expired' : 'exact', item: item, diffs: [] });
      } else {
        simOffer.push({ item: item, diffs: r.diffs });
        raw.push({ type: typeOfSimilar(r), item: item, diffs: r.diffs });
      }
    });
    (mc || []).forEach(function (item) {
      var r = compare(want, item);
      if (r.assumedGrade) assumed = r.assumedGrade;
      if (r.level === 'match') { mcMatches.push(item); if (r.finishOpen) finishOpen = true; }
      else if (r.level === 'similar') {
        simMc.push({ item: item, diffs: r.diffs });
        raw.push({ type: typeOfSimilar(r), item: item, diffs: r.diffs });
      }
    });
    (ntpz || []).forEach(function (item) {
      var r = compare(want, item);
      if (!r.level) return;
      if (r.assumedGrade) assumed = r.assumedGrade;
      if (r.level === 'match') res.ntpz.push(item);
      raw.push({ type: r.level === 'match' ? 'ntpz' : typeOfSimilar(r), item: item, diffs: r.diffs });
    });
    (local || []).forEach(function (item) {
      // Цены нет — позиция «по запросу» из СП белорусского поставщика (Мечел): видна без цены, в расчёт не берётся
      if (typeof item.price !== 'number' && !item.onRequest) return;
      var r = compare(want, item);
      if (r.level === 'match') raw.push({ type: 'local', item: item, diffs: [] });
      else if (r.level && r.diffs.length === 1 && r.diffs[0] === TU_DIFF) raw.push({ type: 'local-tu', item: item, diffs: r.diffs });
    });
    res.ntpz.sort(byPrice);
    offerMatches.sort(byPrice);
    mcMatches.sort(byPrice);
    // Сетка: ширина карты названа — берём строки прайса с этой шириной (если такие есть); не названа — все ширины, цена средняя, подсказка «уточните»
    var meshHint = null;
    if (want.mesh && mcMatches.length) {
      var wMm = want.mesh.card ? Math.round(want.mesh.card.w * 1000) : null;
      var byWidth = wMm ? mcMatches.filter(function (i) { return meshWidths(i).indexOf(wMm) >= 0; }) : [];
      if (wMm && byWidth.length) mcMatches = byWidth;
      var all = {}; mcMatches.forEach(function (i) { meshWidths(i).forEach(function (x) { all[x] = 1; }); });
      var ws = Object.keys(all).map(Number).sort(function (a, b) { return a - b; });
      if (wMm && !byWidth.length) meshHint = 'Ширины карты ' + wMm + ' мм в прайсе МС нет — взята цена по другим ширинам (' + ws.join(', ') + ' мм), уточните у снабжения';
      else if (!wMm && ws.length > 1) {
        var m2 = mcMatches.map(function (i) { return i.priceM2; }).filter(Boolean).sort(function (a, b) { return a - b; });
        meshHint = 'Ширина карты в заявке не указана — в прайсе МС ширины ' + ws.join(', ') + ' мм' + (m2.length ? ', цены ' + m2[0] + '–' + m2[m2.length - 1] + ' ₽/м²' : '') + '; взята средняя, уточните ширину у клиента';
      }
    }
    var bySimPrice = function (a, b) { return byPrice(a.item, b.item); };
    res.offer = offerMatches[0] || null;
    res.offerOthers = offerMatches.slice(1);
    // Средняя по цене строка прайса (настоящая цена, не расчётная), при чётном числе — верхняя из двух средних.
    // Скачок цены больше MC_PRICE_JUMP между соседними строками — выше него другой товар, который прайс не
    // подписывает (у профтрубы — блок по 68–70 тыс. рядом с 50–54 тыс.); рядовая сталь — самая дешёвая
    var priced = mcMatches.filter(function (x) { return x.price !== null && x.price !== undefined; });
    var group = priced.slice(0, 1);
    for (var i = 1; i < priced.length && priced[i].price <= priced[i - 1].price * (1 + MC_PRICE_JUMP); i++) group.push(priced[i]);
    // Нержавеющий лист без названной отделки: разброс цен по отделке законный (2B, шлифованный, зеркальный), это не «другой
    // товар» — скачок цены не отрезает строки, берётся средняя по всем; вилку цен покажет подсказка
    if (finishOpen) group = priced.slice();
    res.mc = group.length ? group[Math.floor(group.length / 2)] : null;
    res.mcRange = priced.length > 1 ? { min: group[0].price, max: group[group.length - 1].price, count: group.length,
      dropped: priced.length - group.length } : null;
    // Все строки МС того же товара — точные; те, что выше скачка цены, — «другой товар»: показаны, в расчёт не идут
    group.forEach(function (item) { raw.push({ type: 'exact', item: item, diffs: [] }); });
    priced.slice(group.length).forEach(function (item) {
      raw.push({ type: 'other', item: item, diffs: ['цена выше остальных больше чем на ' + Math.round(MC_PRICE_JUMP * 100) + '% — другой товар'] });
    });
    res.variants = collapseVariants(raw);
    res.similar = simOffer.sort(bySimPrice).concat(simMc.sort(bySimPrice));
    var hints = [];
    // Только те, где кроме опечатки отличий нет: иначе это не та позиция, которую ищут
    var typos = simMc.filter(function (s) { return s.item.typoUsual && s.diffs.length === 1; });
    if (typos.length) {
      var bad = typos[0].item;
      hints.push('Похоже на опечатку в прайсе МС: «' + bad.text + '» — ' + spaced(bad.price) + ' ₽/т (рядом около ' + spaced(bad.typoUsual) + ')' +
        (typos.length > 1 ? ', таких строк ' + typos.length : '') + '. В расчёт не взята — уточните цену у МС');
    }
    var noCoating = res.similar.filter(function (s) { return s.diffs.indexOf(COATING_UNKNOWN) >= 0; });
    if (noCoating.length) hints.push(coatingHint(noCoating));
    if (assumed) hints.push(NO_GRADE_HINT + assumed);
    var fh = foreignHint(want.grade);
    if (fh) hints.push(fh);
    if (want.kind === 'pipe' && wantFacts(want).assumedVariant) hints.push(NO_PIPE_KIND_HINT);
    if (want.seriesAssumed) hints.push(NO_CHANNEL_SERIES_HINT);
    if (want.vgpBySize) hints.push(VGP_BY_SIZE_HINT);
    if (meshHint) hints.push(meshHint);
    if (finishOpen && (offerMatches.length || mcMatches.length)) hints.push(finishHint(offerMatches.concat(mcMatches)));
    res.hint = hints.length ? hints.join('. ') : null;
    return res;
  }

  /** Подсказка у строки с иностранной маркой: стандарт, страна и аналоги по степеням; нет в справочнике или аналогов — так и сказать */
  function foreignHint(grade) {
    if (!Grades.isForeign(grade)) return null;
    var f = Grades.find(' ' + grade + ' ');
    if (!f.known) return 'Марка ' + grade + ' похожа на иностранную, в справочнике её нет — аналог не подбираем, уточните у снабжения';
    var list = Grades.analogs(grade), head = grade + ' — ' + f.standard + ' (' + f.country + ')';
    if (!list.length) return head + ': аналогов в справочнике нет — данных мало, уточните у снабжения';
    if (Grades.info(grade).incomplete) head += ': класс качества не указан — ударная вязкость неизвестна, уточните у клиента';
    var parts = ['direct', 'close', 'conditional'].map(function (d) {
      var g = list.filter(function (x) { return x.degree === d; }).map(function (x) { return x.grade + (x.standard ? ' (' + x.standard + ')' : ''); });
      return g.length ? { direct: 'прямое соответствие', close: 'близкий', conditional: 'условный' }[d] + ': ' + g.join(', ') : null;
    }).filter(Boolean);
    return head + '. Аналоги — ' + parts.join('; ') + '. Аналог в расчёт сам не идёт — выберите предложение, если клиент согласен';
  }

  // Корзина индекса: ключ без раскроя; у швеллера — без серии (П/У), её сверяет channelDiff
  function bucketOf(key, cut) {
    var base = splitKey(key, cut).base, c = /^channel:([\d,]+)(?=[ПУ]$)/.exec(base);
    return c ? 'channel:' + c[1] : base;
  }

  /** Прайс МС → индекс по ключу позиции: mcFor с ним сравнивает только позиции того же сортамента
      и размера, а не все тысячи — ответ тот же, что у перебора */
  function mcIndex(mc) {
    var by = {};
    (mc || []).forEach(function (item) {
      if (!item || !item.key) return;
      var b = bucketOf(item.key, item.cut);
      (by[b] = by[b] || []).push(item);
    });
    return { byBucket: by };
  }

  /** Позиция СП → { mc, reason }: самый дешёвый аналог в прайсе МС по тому же правилу совпадения, что
      у заявки. Чего в СП не хватает для честного сравнения (цены за тонну, марки, вида трубы, раскроя
      чёрного листа), — причина без аналога: ложная выгода хуже, чем «не с чем сравнить» */
  /** Марка рядовой стали по позиции — как ordinaryFor для заявки, но текстом: ею сравнивается позиция СП без марки. */
  function ordinaryText(sp) {
    if (sp.kind === 'rebar') return 'А500С';
    if (/^sheet-cold:/.test(sp.key)) return '08пс';
    if (sp.kind === 'pipe' && sp.variant === 'seamless') return 'Ст20';
    return 'Ст3';
  }

  /** opts.assumeOrdinary (Андрей 2026-12-17, «Выгодные СП»): позиция СП стали без марки сравнивается как рядовая сталь, res.assumed — какая взята;
      остальные условия (цена за тонну, вид трубы, раскрой) не снимаются. Без параметра — как раньше: «марка в СП не указана». */
  function mcFor(sp, mc, opts) {
    var res = { mc: null, reason: null, assumed: null };
    if (opts && opts.assumeOrdinary && sp.price !== null && sp.price !== undefined && gradeGroup(sp.grade) === null && (sp.metal || 'steel') === 'steel') {
      res.assumed = ordinaryText(sp);
      sp = Object.assign({}, sp, { grade: res.assumed });
    }
    var black = /^sheet/.test(sp.key) && !/^sheet-zinc/.test(sp.key) && (sp.metal || 'steel') === 'steel' && sp.variant !== 'zinc';
    if (sp.price === null || sp.price === undefined) res.reason = sp.priceNote || 'нет цены за тонну';
    else if (gradeGroup(sp.grade) === null) res.reason = 'марка в СП не указана';
    else if (sp.kind === 'pipe' && !sp.variant) res.reason = 'вид трубы в СП не указан';
    else if (black && !sp.cut) res.reason = 'раскрой в СП не указан';
    if (res.reason) return res;
    var want = { key: sp.cut && /^sheet/.test(sp.key) ? sp.key + ' ' + sp.cut : sp.key, kind: sp.kind, grade: sp.grade, text: sp.text, name: sp.name };
    var given = { metal: sp.metal, variant: sp.variant };
    var matches = [], similar = null;
    var pool = mc && mc.byBucket ? mc.byBucket[bucketOf(want.key)] || [] : mc || [];
    pool.forEach(function (item) {
      var r = compare(want, item, given);
      if (r.level === 'match') matches.push(item);
      else if (r.level === 'similar' && (!similar || r.diffs.length < similar.length)) similar = r.diffs;
    });
    matches.sort(byPrice);
    res.mc = matches[0] || null;
    if (!res.mc) res.reason = similar ? 'в МС только похожее: ' + similar.join(', ') : 'в прайсе МС нет такой позиции';
    return res;
  }

  /** Строка заявки и прайс рынка (Промстрой, ориентир — Андрей 2026-12-20) → { item, from, to, count } или null.
      Только точное совпадение по тем же правилам, что у прайса МС: позиция рынка — не СП, поэтому лист без раскроя
      считается стандартным (решение Андрея). «Похожее» не показываем: ложное «конкурент дешевле» хуже, чем ничего.
      Несколько строк — самая дешёвая и вилка */
  function marketFor(want, market) {
    if (!want || want.nonMetal || !want.key || want.kind === 'other' || !market || !market.length) return null;
    var pool = market.byBucket ? market.byBucket[bucketOf(want.key)] || [] : market;
    var matches = pool.filter(function (item) {
      return typeof item.price === 'number' && compare(want, item).level === 'match';
    }).sort(byPrice);
    if (!matches.length) return null;
    return { item: matches[0], from: matches[0].price, to: matches[matches.length - 1].price, count: matches.length };
  }

  /** Какая рядовая сталь подразумевается у позиции без марки (Ст3, арматура А500С, х/к лист 08пс, бесшовная труба Ст20) */
  var api = { ordinaryText: ordinaryText, gradeGroup: gradeGroup, standardCut: standardCut, compare: compare, findFor: findFor, mcFor: mcFor, mcIndex: mcIndex, bucketOf: bucketOf, marketFor: marketFor, isTu: function (text) { return TU.test(text || ''); } };
  if (isNode) module.exports = api;
  else root.MatchCore = api;
})(this);
