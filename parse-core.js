/* Ядро разбора заявки: строка письма → позиция (сортамент, размер, длина хлыста, количество,
   единица, марка и ГОСТ как текст) и её вес в тоннах по калькулятору веса. По правилам, без
   языковой модели: что не узнано точно, не угадывается, а помечается. Работает в браузере
   (window.ParseCore) и в Node (module.exports) для тестов. */
(function (root) {
  'use strict';

  var isNode = typeof module !== 'undefined' && module.exports;
  var Calc = isNode ? require('./calc-core.js') : root.CalcCore;
  var Grades = isNode ? require('./grades-core.js') : root.GradesCore;

  // Число из письма: «12», «1,5», «0.5»
  var NUM = '\\d+(?:[.,]\\d+)?';
  // Число с пробелами между разрядами: «1 200», «12 500,5»
  var GROUPED = '\\d{1,3}(?:[ \u00a0]\\d{3})+(?:[.,]\\d+)?';
  // Знак размера между числами: «×», «*», «х» и «x» — русская и латинская
  var BY = '\\s*[×*xхXХ]\\s*';
  // Буква кириллицы: \b в JS кириллицу не понимает, границы слов — через неё
  var CYR = 'А-ЯЁа-яё';
  // Метры, в том числе погонные: «м», «м.п.», «п.м.», «мп»
  // Квадратные метры («100 м2», «100 м²», «100 кв.м») — раньше не читались вовсе; нужны сетке (Андрей, 2026-12-22). Длинные формы раньше коротких
  var SQUARE = 'м[2²]|кв\\.?\\s?м\\.?';
  var METERS = SQUARE + '|м\\.?\\s?п\\.?|п\\.?\\s?м\\.?|мп|пм|метр(?:а|ов)?|м';
  // Единицы количества, длинные формы раньше коротких. Килограммы сразу переводятся в тонны
  var UNIT = 'кг|килограмм(?:а|ов)?|тонн[аы]?|тн|т|' + METERS + '|штук[аи]?|шт|pcs|pc|лист(?:ов|а)?'; // pcs — «x 20 pcs.» в заявках на английском

  function num(s) { return parseFloat(s.replace(/\s/g, '').replace(',', '.')); }
  /** Число так, как его пишет менеджер: 1.5 → «1,5». */
  function commaText(x) { return String(x).replace('.', ','); }
  function spaces(n) { return new Array(n + 1).join(' '); }

  function unitOf(s) {
    var u = s.toLowerCase().replace(/[\s.]/g, '');
    if (/^к/.test(u)) return 'кг';
    if (/^т/.test(u)) return 'т';
    if (/^шт|^pc/.test(u)) return 'шт';
    if (/^лист/.test(u)) return 'лист';
    if (/^(?:м[2²]|квм)/.test(u)) return 'м²';
    return 'м';
  }

  // Сортамент — по первому слову строки (после номера строки таблицы). id — как в калькуляторе веса.
  // zinc — как назвать оцинкованную: у неё своя цена, поэтому и своя позиция
  var MESH_WORD = new RegExp('^сетк[аиеу](?=[^\\n]*(?:сварн|кладочн|арматурн|дорожн))(?![^\\n]*(?:рабиц|плетен|плетён|ткан|птиц|полимер|москит|фасад|штукатур|вольер|пвх|пластик))' +
    '(?:\\s+(?:стальн[а-яё]*|сварн[а-яё]*|кладочн[а-яё]*|арматурн[а-яё]*|дорожн[а-яё]*|из\\s+проволоки))*(?![а-яё])', 'i');
  var KINDS = [
    // Арматура называется по-разному, смысл один (Андрей, 2026-12-18): арматура, арм., арматурный прокат, прокат/сталь арматурная,
    // профиль арматурный, сталь углеродистая периодического профиля (для армирования ЖБК). Первой — «Профиль арматурный» не профильная труба
    { id: 'rebar', name: 'Арматура',
      re: /^(?:арматур[а-яё]*(?:\s+прокат)?|арм\.(?:\s*пруток)?|(?:сталь|прокат|профил[ьи])\s+арматурн[а-яё]*|сталь\s+углер[а-яё]*\.?\s+(?:для\s+армир[а-яё]*\.?\s+(?:жбк\s+)?)?период[а-яё]*\.?\s+проф[а-яё]*\.?)/i },
    // «Труба Ду20х2.8» — по условному проходу Ду бывает только ВГП
    { id: 'vgp', name: 'Труба ВГП', zinc: 'оцинкованная',
      re: /^(?:труб[аы]?\s+(?:[а-яё]+\s+)?(?:вгп|водогазопроводн[а-яё]*)|вгп|труб[аы]?(?:\s+стальн[а-яё]*)?\s+(?=ду\.?\s*\d))/i },
    // «Труба Пр Уг», «Тр. пр.» — сокращения профильной
    { id: 'pipe-prof', name: 'Труба профильная',
      re: /^(?:труб[аы]?\s+(?:профильн|квадратн|прямоугольн)[а-яё]*|(?:профильн|квадратн|прямоугольн)[а-яё]*\s+труб[а-яё]*|профил[ьи](?![а-яё])|профтруб[а-яё]*|тр(?:уб[аы]?|\.)?\s*пр(?:оф)?\.?(?:\s*(?:уг|кв)\.?)?(?![а-яё]))/i },
    { id: 'pipe', name: 'Труба', re: /^труб[аы]?(?:\s+(?:электросварн|бесшовн|стальн|кругл)[а-яё]*)*(?![а-яё])/i },
    { id: 'beam', name: 'Двутавр', re: /^(?:двутавр[а-яё]*|балк[аи](?:\s+двутавров[а-яё]*)?)/i },
    { id: 'channel', name: 'Швеллер', re: /^швеллер[а-яё]*/i },
    // Сокращения (Андрей, 2026-12-20: «угл р/пол А ГОСТ 8509 С255 50х5»): угол, угл., уг.; «р/п», «р/пол» — равнополочный, «н/п» — неравнополочный
    { id: 'angle', name: 'Уголок',
      re: /^(?:угол(?:ок|ки)?|угл|уг)(?![а-яё])\.?(?:\s*(?:(равнополочн|неравнополочн)[а-яё]*|([рн])\/п(?:ол)?(?![а-яё])\.?))?/i },
    // «сталь сорт констр круг г/к о/т 09Г2С 24» — круг (номенклатура Металлоторга, 2026-12-18)
    { id: 'round', name: 'Круг', re: /^(?:сталь\s+(?:сорт[а-яё]*\.?\s+)?(?:констр[а-яё]*\.?\s+)?)?круг(?![а-яё])/i },
    { id: 'square', name: 'Квадрат', re: /^квадрат(?![а-яё])/i },
    { id: 'hex', name: 'Шестигранник', re: /^шестигранник[а-яё]*/i },
    { id: 'strip', name: 'Полоса', re: /^полос[аы](?![а-яё])/i },
    // лист, сталь листовая, листовой прокат, прокат листовой (Андрей, 2026-12-18)
    // Сетка сварная кладочная / арматурная / дорожная (Андрей, 2026-12-22): только с этими словами; рабица, плетёная, тканая, для птиц — не она
    { id: 'mesh', name: 'Сетка сварная', zinc: 'оцинкованная', re: MESH_WORD },
    { id: 'sheet', name: 'Лист', zinc: 'оцинкованный', re: /^(?:лист(?:ы|ов)?(?![а-яё])|сталь\s+листов[а-яё]*|листов[а-яё]*\s+прокат|прокат\s+листов[а-яё]*)/i }
  ];
  function kindById(id) { return KINDS.filter(function (k) { return k.id === id; })[0]; }

  // Не металл — по первому слову строки: стройматериалы, которые приходят в одной заявке с прокатом.
  // Арматура и сетка из стеклопластика или композита — тоже не металл, где бы это ни было сказано
  var NON_METAL = new RegExp('^(?:бетон|раствор|цемент|песок|песка|щеб[её]н|щебня|гравий|кирпич|газоблок|газосиликат|пеноблок|' +
    'блок(?:и|ов)?|плитк|утеплител|минват|пенопласт|пеноплэкс|пиломатериал|доск[аи]|брус(?![' + CYR + '])|брусок|фанер|' +
    'гипсокартон|гкл|рубероид|гидроизол|краск|эмал[ьи]|грунтовк|герметик|пена(?![' + CYR + ']))', 'i');
  // Из пластика — тоже не металл: «Труба ПЭ», «ПНД», «ПВХ», «полипропиленовая»
  var NOT_STEEL = new RegExp('стеклопласт|композит|полиэтилен|полипропилен|(?:^|[^' + CYR + '])(?:ПЭ|ПНД|ПВД|ПВХ|ППР?)(?![' + CYR + '])', 'i');
  // Слово из списка не металла, а рядом сказано, что это сталь, — не металлом не считаем
  var STEEL_WORD = /стал[ьи]|стальн|металл|оцинк/i;
  // Металл, которого нет в калькуляторе веса: позиция есть, а вес — только из тонн в письме или
  // вписанный менеджером. Размер не разбираем, название — как в письме
  var OFF_CALC = new RegExp('^(?:сетк[аи]|проволок|катанк|профнастил|профлист|металлочерепиц|закладн|электрод|' +
    'болт|гайк|шайб|анкер|шпильк|саморез|отвод|фланц|фланец|тройник|заглушк|рельс|шпунт|штрипс|канат|' +
    'трос(?![' + CYR + '])|тросы|реш[её]тк)[' + CYR + ']*', 'i');
  var OFF_CALC_NOTE = 'позиции нет в калькуляторе веса';

  // ГОСТы двутавров в калькуляторе — так, как их пишет разбор: «ГОСТ Р 57837-2017»
  var BEAM_GOSTS = kindTable('beam').series
    .map(function (s) { return s.gost; }).filter(function (g, i, a) { return a.indexOf(g) === i; });
  var VGP = kindTable('vgp');
  // Серия ВГП словом в строке — индекс в VGP.series
  var VGP_SERIES_WORDS = [/л[её]гк/i, /об(?:ыкн|ычн)/i, /усил/i];
  // Андрей, 2026-12-20 («трубы сварные вод/газ 32х3.2 черн ДУ дл.6000 ГОСТ 3262-75» шли электросварными): эти слова — ВГП без вариантов
  var VGP_MARK = /вод\.?\s*[\/.]?\s*газ|водогаз|вгп|ГОСТ\s*3262|(?:^|[^а-яё])ду(?![а-яё])/i;
  // Названный другой вид круглой трубы: тогда ни признак, ни размер не делают её ВГП
  var NOT_VGP = /электросвар|(?:^|[^а-яё])э\.?\s*\/\s*с(?![а-яё])|бесшов|[хг]\/д|10704|10705|8732|8734|20295/i;
  // Вид не указан, первое число — Ду до 50 и стенка одной из серий ГОСТ 3262 — ВГП по справочнику (решение Андрея 2026-12-20)
  var VGP_BY_SIZE_MAX_DU = 50;
  function kindTable(id) { return Calc.TYPES.filter(function (t) { return t.id === id; })[0]; }

  /** Строка, в которой найденный кусок заменён пробелами: места остальных кусков не сдвигаются. */
  function blank(s, start, length) { return s.slice(0, start) + spaces(length) + s.slice(start + length); }

  /** Все совпадения re (с флагом g) в work: each(m, начало) получает совпадение, кусок стирается.
      group — номер группы, которую стирать (по умолчанию всё совпадение). */
  function cut(work, re, each, group) {
    var found = [], m;
    re.lastIndex = 0;
    while ((m = re.exec(work))) {
      var part = group ? m[group] : m[0];
      found.push({ m: m, start: m.index + m[0].lastIndexOf(part), length: part.length });
      if (!m[0].length) re.lastIndex++;
    }
    found.forEach(function (f) { each(f.m, f.start); work = blank(work, f.start, f.length); });
    return work;
  }

  /** Шум распознавания скана и копирования из счёта (Андрей 2026-12-17: «Труба проф ст О9Г2С 180 *180*7,0 12м+нд А 0.883 ТН»):
      апостроф вместо «×» («20‘4»), русские «З» и «О» вместо 3 и 0 в марке («СтЗ», «Ст О9Г2С», «Ст20хнЗа»). Правила узкие: «О» — только перед цифрой
      и буквами марки типа «9Г2С», «З» и «О» после «Ст» — только если «Ст» начинает слово («Лист ОЦ» — не «Лист 0Ц») и дальше цифра, заглавная буква или конец слова. */
  function scanNoise(text) {
    return String(text)
      .replace(/(\d)\s*[‘’´`]\s*(?=\d)/g, '$1*').replace(/(\d)\s*[‘’´`]\s*(?=\d)/g, '$1*')
      .replace(/(?<![А-Яа-яЁёA-Za-z])([Сс]т)(\d{2}[а-яё]{1,4}[ЗО][а-яё]*)(?![а-яёА-ЯЁ\d])/g, function (m, st, g) { return 'Ст' + g.toUpperCase().replace(/З/g, '3').replace(/О/g, '0'); })
      .replace(/(?<![А-Яа-яЁёA-Za-z])([Сс]т\.?\s?)([ЗО])(?=[\dА-ЯЁ]|(?![А-Яа-яЁё\d]))/g, function (m, st, c) { return st + (c === 'З' ? '3' : '0'); })
      .replace(new RegExp('(^|[^' + CYR + 'A-Za-z0-9])[OО](?=\\d[ГХСНДТЮФ]\\d?[ГХСНДТЮФ])', 'g'), '$10')
      // Единица «тонны» после числа: скан даёт «TH», «Til» латиницей
      .replace(/(\d)([ \t\u00a0]*)(?:TH|TIL|Til|ТH|TН)(?![A-Za-zА-Яа-яЁё])/g, '$1$2тн')
      // «А» отдельной колонкой (после 2+ пробелов или табуляции — перед тоннами) — отметка склада в счёте, а не серия или класс: «Швеллер 24 А    0.876   тн»
      .replace(/(?<=[\s])А(?=(?:\t|[ \u00a0]{2,})\d)/g, ' ')
      // Та же отметка через один пробел — только перед дробными тоннами: «… 11.7 А 1,420 тн» (Металлоторг 17.12) читалось как класс А1 и 420 т.
      // Класс арматуры дробным не бывает, поэтому «А 1,420 тн» — отметка и 1,42 т
      .replace(/(?<=[\s])А(?=[ \u00a0]\d+[.,]\d+[ \u00a0]*(?:тн|т)(?![А-Яа-яЁё]))/g, ' ')
      // Длина прута после диаметра у арматуры: «14мм. 11.7», «12мм 11,7м» — это хлыст, а не лишнее число (→ «дл.11.7м»).
      // Только 3–12 м и только если за числом нет единицы количества: «12мм 3 т» не трогаем
      .replace(/((?:^|[^А-Яа-яЁё])[Аа]рматур[^\n]*?\d\s*мм\.?)[ \u00a0]+(\d{1,2}(?:[.,]\d{1,2})?)(?:[ \u00a0]*(м)(?![А-Яа-яЁё]))?(?=$|[\s,;])(?![ \u00a0]*(?:т|тн|шт|кг|к?г)(?![А-Яа-яЁё]))/g,
        function (m, pre, n, unit) {
          var x = parseFloat(n.replace(',', '.'));
          return x >= 3 && x <= 12 && (unit || /[.,]/.test(n)) ? pre + ' дл.' + n + 'м' : m;
        })
      // «Ø» со скана у арматуры читается как «9»: «Арматура 910 S500» = Ø10. Только трёхзначное число и только если остаток —
      // диаметр арматуры 6–40; у круга не трогаем: «Круг 96», «Круг 910» бывают настоящими
      .replace(/((?:^|[^А-Яа-яЁё])[Аа]рматур[а-яё]*\s+)9(0[6-9]|[1-3]\d|40)(?![\d])(?![.,]\d)/g, '$1$2')
      // «Ш» широкополочного двутавра со скана — «111»: «Двутавр 251111» = 25Ш1, «401112» = 40Ш2 (письмо НЗТМ, Андрей 2026-12-18).
      // Номер профиля 10–100, затем «11»/«111» и номер серии 1–5; иначе не угадываем («Двутавр 400111» остаётся как есть)
      .replace(/((?:^|[^А-Яа-яЁё])(?:[Дд]вутавр|[Бб]алк)[а-яё]*\s+)(\d{2}|100)(1{2,3})([1-5])(?![\d.,])/g, function (m, pre, n, ones, s) {
        return +n >= 10 && +n <= 100 ? pre + n + 'Ш' + s : m;
      })
      // Группа поставки сортового проката «2ГП», «_3ГП» (номенклатура круга, Андрей 2026-12-18) — не число размера
      .replace(/[_\s,]\d?ГП(?![А-Яа-яЁёA-Za-z\d])/g, ' ')
      // «S» класса арматуры со скана — «$»: «$500» → «S500», только в строке арматуры
      .replace(/^(?=[\s\S]*[Аа]рматур)[\s\S]*$/, function (line) {
        return line.replace(/\$(?=(?:240|400|500)(?!\d))/g, 'S')
          // коды исполнения в обозначении по ГОСТ 34028 «А500С-2Ф-ОВ2-2» — не числа размера (Андрей, 2026-12-18)
          .replace(/-(?:\d?Ф|ОВ\d)(?:-\d)?(?=[-\s)]|$)/g, ' ');
      });
  }

  // ГОСТ без года (2026-12-21): «ГОСТ 30245 - 3 т», «ГОСТ 8509 - 1,5 т» — после тире количество, а не год. Дробь — всегда количество; число с
  // единицей — если тире отбито пробелом или цифр не 2 и не 4 («ГОСТ 19903-74 т» — год); единица перед числом («- 93 т 0,136») — тоже год
  var QTY_UNIT = '\\s*(?:тн|тонн[а-яё]*|т|шт[а-яё]*|лист[а-яё]*|метр[а-яё]*|м[2²]|м\\.?\\s?п|п\\.?\\s?м|пог|мп|м|кг)(?![A-Za-zА-Яа-яЁё\\d])(?!\\.?\\s*\\d)';
  var NOT_QTY = '(?!\\s*[-–]\\s*(?:\\d+[.,]\\d|(?:\\d|\\d{3}|\\d{5,})' + QTY_UNIT + ')|(?:\\s+[-–]\\s*|[-–]\\s+)\\d+' + QTY_UNIT + ')';
  var GOST = new RegExp('(?:ГОСТ|GOST)\\s*([РP]\\s*)?(\\d+(?:\\.\\d+)?)(?:' +
    NOT_QTY + '\\s*[-–]\\s*(\\d{1,4})(?!\\d))?((?:\\s*\\/\\s*(?:[РP]\\s*\\d+|\\d{4,5})(?:\\.\\d+)?(?:' +
    NOT_QTY + '\\s*[-–]\\s*\\d{4})?(?![-–\\dA-Za-zА-Яа-яЁё])|\\s*,?\\s+\\d{3,5}' +
    NOT_QTY + '\\s*[-–]\\s*(?:\\d{4}|\\d{2})(?![-–\\dA-Za-zА-Яа-яЁё]|[.,]\\d))*)', 'gi');
  // «Р» в «ГОСТ Р» бывает латинской P (из Word и писем). Второй и следующие ГОСТ через «/Р»: «ГОСТ 35087/Р 57837» — иначе номер второго читался как размер. Только с «Р»: в «ГОСТ 19903-2015/345-15-09Г2С» после «/» марка ММК
  var GOST_NEXT = /([РP]\s*)?(\d{3,}(?:\.\d+)?)(?:\s*[-–]\s*(\d{1,4}))?/g;
  // Стандарты, кроме ГОСТ: «СТО ММК-7-006-2013», «ТУ 14-1-5555-2000», «ТС 13657842-414-2013»
  var STANDARD = /(?:СТО|СТБ|ТУ|ТС)\s*[А-ЯЁA-Z]{0,5}[\s-]*\d[\d.\-]*\d/g;
  // Покрытие оцинковки — класс, а не размер: «Zn120», «Zn 275», «Ц100» и «Z140» (класс по EN 10346: Z100, Z140, Z275…; три цифры,
  // чтобы «Z» с одной-двумя цифрами не стало покрытием). Раньше «Z140» оставалось в строке и читалось как толщина 140 мм
  var ZINC_COAT = new RegExp('(?:^|[^' + CYR + '\\w])((?:Zn|Ц)\\s?\\d{1,3}|Z\\s?\\d{3})(?!\\d)', 'g');
  // Класс прочности листа по ГОСТ 16523: «ОК370В» — не размер
  var STRENGTH_CLASS = new RegExp('(?:^|[^' + CYR + '\\w])(ОК\\s?\\d{3}[А-ЯЁ]?)(?!\\d)', 'g');
  // Оцинковка словами клиента: «оцинк.», «цинк.», «цинковым покрытием», «ГЦ», «ОЦ»/«оц» (отдельным словом, с точкой или без), «Zn140», «Z140».
  // То же слово узнают match-core.js (ZINC) и offer-core.js (ZINC) — править все три вместе, их сверяет tests/zinc-words.test.mjs (#27)
  var ZINC_WORD = new RegExp('оцинк|(?:^|[^' + CYR + '])цинк|(?:^|[^' + CYR + '])(?:ГЦ|оц)\\.?(?![' + CYR + '])|Zn\\s?\\d|(?:^|[^' + CYR + '\\w])Z\\s?\\d{3}(?!\\d)', 'i');
  var COLD_WORD = /х\/к|холоднокат/i;
  // Нержавейка в строке: слово, «AISI» или русская марка с «Н» (08Х18Н10). У неё своя отделка листа и свой «х/к» (см. ниже)
  var STAINLESS_WORD = /нерж|AISI|\d{1,2}[ХX]\d{1,2}[НH]\d/i;
  // Отделка нержавеющего листа: 2B (матовый), 4N (шлифованный), BA (зеркальный), No1 (горячекатаный), DECO1/8/9, с плёнкой
  // «+PE», «+LPE», «+PI». Это не размер и не количество — иначе «2B» и «4N» ломают тонны. Учитывает отделку match-core
  // по тексту строки. Кириллические «В» и «А» в «2В», «ВА» — те же буквы
  var FINISH = new RegExp('(?:^|[^A-Za-z\\d' + CYR + '])((?:2[BВ]|4N|[BВ][AА]|No\\.?\\s?1|N1|№\\s?1|DECO\\d)(?:\\+[A-Za-z]{1,5})?)(?![A-Za-z\\d])', 'gi');
  // Марка по-ММК: «345-15-09Г2С-КП-ГС» — класс прочности, категория, марка, признаки
  var MMK_GRADE = new RegExp('(?:^|[^\\d])\\d{3}-\\d{1,2}-(\\d{2}[ГХСНДТЮФ]\\d?[ГХСНДТЮФ][А-ЯЁ\\d]*)(?:-[А-ЯЁ]{1,3})*', 'g');
  // Марка стали: С245, С255-4, 09Г2С, 09Г2С-15, 10ХСНД, Ст3сп, ст3сп/пс5, «ст3 пс 5», Ст3сп-5, 08пс
  var GRADES = [
    new RegExp('(?:^|[^' + CYR + '\\w])([СC]\\s?\\d{3}(?:[А-ЯЁ]\\d?)?(?:-\\d)?)(?![\\d' + CYR + '])', 'g'),
    // «Ст» перед маркой («Ст09Г2С», «Ст40ХН2МА») — слово «сталь», а не часть размера: в марку оно не входит
    // строчными тоже («09г2с» — Андрей, 2026-12-18): «10х1500», «40х40х4» сюда не попадают — после буквы нужна ещё буква
    new RegExp('(?:^|[^' + CYR + '\\w-])(?:[Сс]т\\.?\\s?)?(\\d{2}[ГХСНДТЮФ]\\d?[ГХСНДТЮФ][А-ЯЁ\\d]*(?:-\\d{1,2})?)(?![\\d' + CYR + '])', 'gi'),
    // Цифра категории через пробел («ст3 пс 5») — только через обычный пробел и перед тире,
    // точкой с запятой или концом строки, иначе это количество: «Ст3сп 5 т», «Ст3сп ⇥ 0,056»
    new RegExp('(?:^|[^' + CYR + '])((?:сталь|ст)\\.?\\s?\\d{1,2}(?:\\s?(?:сп|пс|кп)(?:\\d|[ \\u00a0]\\d(?= *(?:[-–—;]|$)))?)?' +
      '(?:\\/(?:сп|пс|кп)\\d?)?(?:-\\d)?)(?![\\d' + CYR + '])', 'gi'),
    new RegExp('(?:^|[^' + CYR + '\\w])(0\\d(?:пс|кп|сп|Ю)\\d?)(?![\\d' + CYR + '])', 'gi'),
    // Строчная «с» с пробелом («Труба 80*80*5 с 245 120 м п») — сталь по ГОСТ 27772, только из её ряда: «с 100» — предлог и число
    new RegExp('(?:^|[^' + CYR + '\\w])(с\\s?(?:235|245|255|275|285|345|355|375|390|440)(?:-\\d)?)(?![\\d' + CYR + '])', 'g')
  ];
  // Марки нержавейки и цветных сплавов — марка, а не размер (раньше «AISI 304» читалось как лист 304 мм, «Д16Т» — 16 мм,
  // «08Х18Н10» не читалось вовсе). Нержавейка: «AISI 304», «316L», «08Х18Н10», «12Х18Н10Т», «10Х17Н13М2Т», латиницей тоже.
  // Русская марка — только с «Н»: иначе размер «20Х40» с большой «Х» стал бы маркой. Сплавы — только у листа и только из
  // списка (АМг, АМц, АД31…, Д1/Д16/Д19, В95): иначе диаметр «Д57» стал бы сплавом
  var STAINLESS_GRADES = [
    new RegExp('(?:^|[^' + CYR + '\\w])(AISI\\s?\\d{3}[A-Za-z]{0,2})(?![\\w' + CYR + '])', 'gi'),
    new RegExp('(?:^|[^' + CYR + '\\w])(\\d{1,2}[ХX]\\d{1,2}[НH]\\d{1,2}(?:[ТБМTBM]\\d?){0,2})(?![\\d' + CYR + '\\w])', 'g')
  ];
  // Конструкционная легированная сталь после «Ст»: «Ст20Х», «Ст20хн3а», «ст25ХГТ», «Ст40ХН2МА» (номенклатура круга, Андрей 2026-12-18).
  // Только после «Ст» — иначе размер «20Х40» стал бы маркой; строчные — в заглавные
  var ST_ALLOY = new RegExp('(?:^|[^' + CYR + '\\w])[Сс]т\\.?\\s?(\\d{2}[ХхГг][ХхГгНнМмТтАаФфСсДдЮюВвРр\\d]{0,6})(?![\\d' + CYR + '])', 'g');
  var ALLOY_GRADES = new RegExp('(?:^|[^' + CYR + '\\w])(АМг\\d|АМц|АД(?:0|1|31|33|35)|Д(?:1|16|19)Т?|В95)(?![\\d' + CYR + '\\w])', 'g');
  // Класс арматуры: А500С, A400, А-III, в том числе строчными («а500с»), и по СТБ — S500, S240:
  // марка, а не размер
  var REBAR_CLASS = new RegExp('(?:^|[^' + CYR + '\\w])([АA]\\s?-?\\s?(?:(?:I{1,3}|[123])[\\s-]+(?:240|400|500)[СC]?|\\d{3}[СC]?|[123]|I{1,3}V?|IV)|[SsСс]\\s?-?\\s?(?:240|400|500|540|800))(?![\\d' + CYR + '\\w])', 'gi');
  // Знак диаметра перед числом: Ø12, ф12, d12, д76
  var DIAMETER = new RegExp('(^|[^' + CYR + '\\w])(?:[фФdDдД]\\.?|[Øø⌀])\\s*(?=\\d)', 'g');
  // Маркер списка в начале строки: «*Лист», «- труба», «• уголок»
  var LEAD_MARK = /^\s*[-–—*•·]+\s*(?=[А-ЯЁа-яёA-Za-z\d])/;
  // Приписка завода после количества: «0,536 т -ВМЗ», «0,36 тВМЗ», «20,02 м -(ВМЗ)»
  var MAKER_TAIL = new RegExp('(' + NUM + '\\s*(?:' + UNIT + '))\\.?\\s*[-–—]?\\s*\\(?([А-ЯЁA-Z]{2,6})\\)?[\\s.,;]*$');
  // Толщина листа в скобках у ММК: «Лист ГЦ … (0,65)», «Лист г/к … (12-09Г2С)»
  var PAREN_THICK = /\((\d{1,3}(?:[.,]\d+)?)(?:-[А-ЯЁ\d]+)?\)/;
  // Ширина и длина листа через дефис: «1400-2500»
  var DASH_WL = /(?:^|[^\d-])(\d{3,4})\s?-\s?(\d{3,5})(?![\d-])/;
  var DATE = /\d{1,2}\.\d{1,2}\.\d{2,4}/g;
  // Количество через запятую без пробела сразу после размера: «10*1500*6000,2т», «30б2,2т».
  // Только после размера из трёх чисел или с буквой двутавра/швеллера (30Б2, 20ДБ1, 16П),
  // иначе это десятичная запятая («57х3,5»)
  var GLUED_QTY = new RegExp('(\\d[×*xхXХ]\\d+[×*xхXХ]\\d+|\\d(?:ДБ|[БШК])\\d+|\\d[ПУ]),(?=' + NUM + '\\s*(?:' + UNIT + ')(?![' + CYR + '])\\.?[\\s.,;]*$)', 'i');
  var ROW_NUMBER = /^\s*(?:№\s*)?\d{1,3}\s*[.)]?\s+(?=[А-ЯЁа-яёA-Za-z])/;
  var PARENS = /\([^()]*\)/g;

  // Длина хлыста: «по 12 м», «(12м)», «(6-12м)», «длиной 6000 мм», «L=6000», «12000 мм», «6 м.п.», «6–12 м»
  var BY_PIECE = new RegExp('по\\s*(' + NUM + ')\\s*м(?![' + CYR + '])\\.?', 'gi');
  var PURE_LENGTH = new RegExp('^\\(\\s*(' + NUM + ')(?:\\s*[-–—]\\s*(' + NUM + '))?\\s*(?:' + METERS + ')\\.?\\s*\\)$', 'i');
  // «12м+нд» — мерная длина 12 м плюс немерная (счета металлобаз); в скобках «(6+нд)» — то же
  var LENGTH_ND = new RegExp('(^|[\\s(])((' + NUM + ')\\s*(?:м|метр[а-я]*)?\\s*\\+\\s*нд)(?![' + CYR + '])', 'gi');
  var PURE_LENGTH_ND = new RegExp('^\\(\\s*(' + NUM + ')\\s*(?:м|метр[а-я]*)?\\s*\\+\\s*нд\\s*\\)$', 'i');
  var LENGTH_WORD = new RegExp('(?:длин(?:ой|а)|(?<![' + CYR + 'A-Za-z])дл\\.?\\s*[=:]?|L\\s*[=:]?)\\s*(' + NUM + ')\\s*(мм|м)?(?![' + CYR + '])\\.?', 'gi');
  var LENGTH_MM = new RegExp('(^|\\s)(\\d{4,5})\\s*мм(?![' + CYR + '])\\.?', 'g');
  var BARE_LENGTH = new RegExp('(^|\\s)(' + NUM + ')(?:\\s*[-–—]\\s*(' + NUM + '))?\\s*(' + METERS + ')(?![' + CYR + '])\\.?', 'gi');

  // Количество в конце строки: «— 24 м», «2,253 т.» или колонками таблицы «м ⇥ 12»
  var QTY_AFTER = new RegExp('(' + NUM + ')\\s*(' + UNIT + ')(?![' + CYR + '])\\.?[\\s.,;]*$', 'i');
  // «о/т», «г/т» — часть сокращения («круг г/к о/т Ст35 95»), а не единица: перед единицей не «/» (Андрей, 2026-12-18)
  var QTY_BEFORE = new RegExp('(?:^|[^' + CYR + '\\/])(' + UNIT + ')(?![' + CYR + '])\\.?\\s+(' + GROUPED + '|' + NUM + ')[\\s.,;]*$', 'i');
  // Перед количеством разряды через пробел: «— 1 200 м» (после тире, двоеточия или колонки)
  var THOUSANDS_BEFORE = /([-–—:\t])\s*(\d{1,3}(?:[ \u00a0]\d{3})*)[ \u00a0]$/;
  var DIMS = new RegExp(NUM + '(?:' + BY + NUM + ')*', 'g');

  var NO_SIZE = 'размера нет в калькуляторе веса';
  var EXTRA_NUMBERS = 'в строке лишние числа — проверьте размер и количество';
  var NEED_LENGTH = 'уточните длину хлыста';
  var NO_QTY = 'не указано количество';
  var WIRE_CLASS = /(?:^|(?<=[\s(,;]))(?:[BВ]\s?500\s?[CС]?|[BВ]р\s?-?\s?(?:I|1|II|2))(?![\dA-Za-zА-Яа-яЁё])/gi;
  var MESH_NO_SIZE = 'не указан размер сетки: ячейка и диаметр проволоки (например 50×50×3)';
  var MESH_NO_CARD = 'в штуках сетка считается, если указан размер карты (ширина × длина, например 0,5×2 м); иначе — в м² или тоннах';
  var SQ_ONLY = 'в м² считается сетка и лист: укажите метры, штуки или тонны';
  /** Масса 1 м² сварной сетки, кг: две системы проволоки (шаг a и b мм) диаметром d мм, 7850 кг/м³. 50×50×3 → 2,22 кг/м² (ГОСТ 23279 — 2,2). */
  function meshKgPerM2(a, b, d) { return (1000 / a + 1000 / b) * Math.PI * d * d / 4 * 7.85 / 1000; }

  /** Количество в конце строки и где оно стоит. unsure — неясно, где кончается размер и
      начинается количество: «Арматура 12 100 м» — 100 м Ø12 или 12 100 м? */
  function findQty(work) {
    var q = findQtyAsWritten(work);
    // Килограммы — сразу в тонны: дальше всё считается в тоннах
    if (q && q.unit === 'кг') { q.qty = parseFloat((q.qty / 1000).toPrecision(12)); q.unit = 'т'; }
    return q;
  }

  function findQtyAsWritten(work) {
    var m = QTY_AFTER.exec(work);
    // «кассеты по 5 кг», «упаковка по 250 кг» — фасовка, а не сколько заказано
    if (m && /(?:^|[^А-ЯЁа-яё])по\s*$/i.test(work.slice(0, m.index))) m = null;
    if (m) {
      var q = { qty: num(m[1]), unit: unitOf(m[2]), start: m.index, length: m[0].length, unsure: false };
      if (/^\d{3}(?:[.,]\d+)?$/.test(m[1])) {
        var before = work.slice(0, m.index), t = THOUSANDS_BEFORE.exec(before);
        if (t) {
          var at = t.index + t[0].lastIndexOf(t[2]);
          q.qty = num(t[2] + m[1]);
          q.length += q.start - at;
          q.start = at;
        // Последнее число размера через «*»/«х» («80*80*5 120 м», «108*4 100 м», «40*20*1,5 215 м») — не разряд тысяч: размер из
        // нескольких чисел законченный, и 120 — количество (Андрей, 2026-12-22). Одно число размера («Арматура 12 100 м») по-прежнему неясно.
        } else if (/\d[ \u00a0]$/.test(before) && !/\d\s*[*×xхXХ]\s*\d{1,2}(?:[.,]\d+)?[ \u00a0]$/.test(before)) q.unsure = true;
      }
      return q;
    }
    m = QTY_BEFORE.exec(work);
    if (m) {
      var start = m.index + m[0].indexOf(m[1]);
      return { qty: num(m[2]), unit: unitOf(m[1]), start: start, length: m[0].length - (start - m.index), unsure: false };
    }
    return null;
  }

  /** Группы чисел размера: «16 1,5*3» → [{ text: '16', nums: [16] }, { text: '1,5*3', nums: [1.5, 3] }]. */
  function dimGroups(area) {
    return (area.match(DIMS) || []).map(function (text) {
      return { text: text, nums: text.split(new RegExp(BY)).map(num) };
    });
  }

  /** Размер из первой группы чисел, если в ней от min до max чисел; parse(nums) → размер. */
  function fromDims(area, min, max, parse) {
    var g = dimGroups(area)[0];
    if (!g || g.nums.length < min || g.nums.length > max) return null;
    var s = parse(g.nums);
    if (s) s.used = [g.text];
    return s;
  }

  // Размер по сортаменту: { size — как в названии, key или params — для калькулятора веса,
  // used — куски строки, из которых он взят, note — почему размер не узнан точно } или null
  var SIZES = {
    // Номер и серия: «30Б2», «40Ш1», «35К1,5», «30 Б 2», «20» (с уклоном полок). ГОСТ балки
    // в строке — масса по нему, а не по ГОСТу по умолчанию (у 30Б2 по ГОСТ 26020-83 она другая)
    beam: function (area, ctx) {
      // Номер — первое число после слова «двутавр». С незнакомой буквой («18У») размер не
      // выдумываем по другим числам строки: показываем как написано, веса нет
      var at = area.search(/\d/);
      if (at < 0) return null;
      var m = /^(\d{1,3})(?:\s?([ДдБбШшКкСсМмBbKkCcMm]{1,2})\s?(\d{1,2}(?:,5)?)?)?(?![\d\wА-ЯЁа-яё])/.exec(area.slice(at));
      if (!m) {
        var raw = /^\d{1,3}[А-ЯЁа-яёA-Za-z]{0,3}\d{0,2}/.exec(area.slice(at))[0];
        return { size: raw.toUpperCase(), used: [raw], note: NO_SIZE };
      }
      var letters = (m[2] || '').toUpperCase().replace(/B/g, 'Б').replace(/K/g, 'К').replace(/C/g, 'С').replace(/M/g, 'М');
      var size = m[1] + letters + (m[3] || '');
      var gost = BEAM_GOSTS.filter(function (g) { return ctx.gosts.indexOf(g) >= 0; })[0];
      return { size: size, params: { size: size, gost: gost }, used: [m[0]] };
    },
    channel: function (area) {
      var m = /(\d{1,2}(?:[.,]5)?)\s?([аА])?\s?([УуПп])?(?![А-ЯЁа-яё\d])/.exec(area);
      if (!m) return null;
      // «Швеллер 16» без серии — П (решение Андрея 2026-12-15): так и в заявке, и в прайсе МС, где серию
      // не пишут вовсе; подсказку «взят П» даёт MatchCore.findFor по seriesAssumed.
      // Швеллер бывает только П или У: «16а», «16аУ», «18аП» нет — не угадываем, помечаем
      if (m[2]) {
        var odd = m[1].replace(',', '.') + 'а' + (m[3] ? m[3].toUpperCase() : '');
        return { size: commaText(odd), key: odd, used: [m[0]], note: 'такого швеллера нет (бывает только П или У) — уточните у клиента' };
      }
      var size = m[1].replace(',', '.') + (m[3] ? m[3].toUpperCase() : 'П');
      return { size: commaText(size), key: size, used: [m[0]], seriesAssumed: !m[3] };
    },
    // Три размера — это профильная труба, у круглой их два: размер меняет и сортамент
    pipe: function (area, ctx) {
      var g = dimGroups(area)[0];
      if (g && g.nums.length === 3) { var prof = SIZES['pipe-prof'](area); prof.kind = 'pipe-prof'; return prof; }
      var otherKind = NOT_VGP.test(ctx.line);
      var asVgp = function (extra) {
        var v = SIZES.vgp(area, Object.assign({}, ctx, { zinc: ZINC_WORD.test(ctx.line) }));
        v.kind = 'vgp';
        return Object.assign(v, extra);
      };
      if (!otherKind && VGP_MARK.test(ctx.line)) return asVgp({});
      var du = !otherKind && g && g.nums.length === 2 && VGP.sizes.filter(function (x) {
        return x.du === String(g.nums[0]) && +x.du <= VGP_BY_SIZE_MAX_DU && x.walls.indexOf(g.nums[1]) >= 0;
      })[0];
      if (du && ctx.vgpBySize) return asVgp({ vgpBySize: true });
      // Только диаметр («Э/С д76»): труба понятна, стенку уточнит менеджер
      if (g && g.nums.length === 1) return { size: commaText(g.nums[0]), used: [g.text], note: 'не указана стенка трубы' };
      return fromDims(area, 2, 2, function (d) { return { size: d.map(commaText).join('×'), params: { d: d[0], s: d[1] } }; });
    },
    // По Ду («Ду 20», «20») или наружному Ø («26,8»), серия — по стенке или словом
    vgp: function (area, ctx) {
      return fromDims(area.replace(/Ду\.?\s*/gi, ' '), 1, 2, function (d) {
        var row = VGP.sizes.filter(function (x) { return x.du === String(d[0]); })[0] ||
          VGP.sizes.filter(function (x) { return x.d === d[0]; })[0];
        var written = { size: d.map(commaText).join('×') };
        if (!row) { written.note = NO_SIZE; return written; }
        var series = -1;
        VGP_SERIES_WORDS.forEach(function (re, i) { if (series < 0 && re.test(ctx.line)) series = i; });
        if (d.length === 2) series = row.walls.indexOf(d[1]);
        if (series < 0) {
          written.note = d.length === 2 ? NO_SIZE : 'не указана стенка или серия трубы ВГП';
          return written;
        }
        return { size: row.du + '×' + commaText(row.walls[series]),
          params: { du: row.du, series: VGP.series[series][0], zinc: ctx.zinc } };
      });
    },
    angle: function (area, ctx) {
      return fromDims(area, 2, 3, function (d) {
        if (d.length === 2) d = [d[0], d[0], d[1]];
        var equal = d[0] === d[1];
        var key = equal ? d[0] + '×' + d[2] : d.join('×');
        var said = ctx.match[1] ? ctx.match[1].toLowerCase() : ctx.match[2] ? (/р/i.test(ctx.match[2]) ? 'равнополочн' : 'неравнополочн') : null;
        // «равнополочный 100×63» или «неравнополочный 50×50» — противоречие: не угадываем, какой
        var conflict = said && (said === 'равнополочн') !== equal;
        return { size: key.replace(/\./g, ','), key: key, type: equal ? 'angle' : 'angle-uneq',
          note: conflict ? 'размер не сходится с видом уголка' : null };
      });
    },
    'pipe-prof': function (area) {
      return fromDims(area, 2, 3, function (d) {
        if (d.length === 2) d = [d[0], d[0], d[1]]; // «120*4» — квадратная 120×120×4
        return { size: d.map(commaText).join('×'), params: { a: d[0], b: d[1], s: d[2] } };
      });
    },
    rebar: function (area) {
      return fromDims(area, 1, 1, function (d) { return { size: commaText(d[0]), key: String(d[0]) }; });
    },
    round: function (area) {
      return fromDims(area, 1, 1, function (d) { return { size: commaText(d[0]), params: { d: d[0] } }; });
    },
    square: function (area) { // «20» или «20х20»
      return fromDims(area, 1, 2, function (d) {
        return d.length === 1 || d[0] === d[1] ? { size: commaText(d[0]), params: { a: d[0] } } : null;
      });
    },
    hex: function (area) { // размер под ключ
      return fromDims(area, 1, 1, function (d) { return { size: commaText(d[0]), params: { s: d[0] } }; });
    },
    strip: function (area) { // ширина × толщина в любом порядке
      return fromDims(area, 2, 2, function (d) {
        var b = Math.max(d[0], d[1]), t = Math.min(d[0], d[1]);
        return { size: commaText(b) + '×' + commaText(t), params: { b: b, t: t } };
      });
    },
    // Сетка сварная: «50х50х3» — ячейка 50×50, проволока Ø3; «50х3» — ячейка квадратная; «100*100*6 В500С». Карта (ширина × длина) отдельной
    // группой — «0,5х2», «1000х2000», «380х2000» — нужна, только если сетку считают штуками. Размера нет — вес не считаем
    mesh: function (area) {
      var g = dimGroups(area), size = null, card = null;
      g.forEach(function (x) {
        var n = x.nums, ok2 = n.length === 2 || n.length === 3;
        if (!size && ok2 && n[0] >= 10 && n[0] <= 300 && n.every(function (v) { return v <= 300; }) && n[n.length - 1] >= 1 && n[n.length - 1] <= 14 &&
            (n.length === 2 || n[0] <= 300) && n[n.length - 1] < n[0]) { size = x; return; }
        if (size && !card && n.length === 2 &&
            (n.every(function (v) { return v >= 200; }) || n.every(function (v) { return v >= 0.2 && v <= 20; }))) card = x;
      });
      if (!size) return { size: '', params: null, note: MESH_NO_SIZE, used: [] };
      var n = size.nums, a = n[0], b = n.length === 3 ? n[1] : n[0], d = n[n.length - 1];
      var cm = card ? card.nums.map(function (v) { return v >= 200 ? v / 1000 : v; }) : null;
      if (cm && cm[0] > cm[1]) cm = [cm[1], cm[0]];
      return { size: commaText(a) + '×' + commaText(b) + '×' + commaText(d), params: { a: a, b: b, d: d },
        card: cm ? { w: cm[0], l: cm[1] } : null, used: card ? [size.text, card.text] : [size.text] };
    },
    // «16 мм 1,5×3», «0,5х1250х2500», «1250х2500х2» (толщина в конце), «10 мм» (без размера листа)
    sheet: function (area, ctx) {
      var g = dimGroups(area), d, used;
      var dash = DASH_WL.exec(area), metres = false;
      if (g[0] && g[0].nums.length === 3) { d = g[0].nums; used = [g[0].text]; }
      else if (ctx.parenThick !== null) {
        // ММК: толщина в скобках, ширина-длина — «1400-2500» или «1500*6000»
        var pair = g.filter(function (x) { return x.nums.length === 2 && Math.min(x.nums[0], x.nums[1]) >= 500; })[0];
        d = [ctx.parenThick];
        used = [];
        if (dash) { d.push(num(dash[1]), num(dash[2])); used.push(dash[0].replace(/^[^\d]/, '')); }
        else if (pair) { d = d.concat(pair.nums); used.push(pair.text); }
      }
      else if (g[0] && g[0].nums.length === 1) {
        var wl = g[1] && g[1].nums.length === 2;
        d = wl ? [g[0].nums[0]].concat(g[1].nums) : g[0].nums;
        used = wl ? [g[0].text, g[1].text] : [g[0].text];
        // «100 мм 2,45×4,05»: раскрой в метрах отдельно — толщина первая, какой бы большой ни была (так пишет название сам помощник)
        metres = !!wl && Math.max.apply(null, g[1].nums) <= 20;
      }
      if (!d) return null;
      // Размер листа в миллиметрах (есть число больше 20): толщина — самое малое из трёх, где бы ни стояла
      if (!metres && d.length === 3 && Math.max.apply(null, d) > 20) {
        var t = Math.min.apply(null, d), rest = d.slice();
        rest.splice(rest.indexOf(t), 1);
        d = [t].concat(rest);
      }
      // Ширина и длина листа — в метрах; больше 20 — значит, написаны в миллиметрах
      var w = d.slice(1).map(function (x) { return x > 20 ? x / 1000 : x; });
      // Ширина — меньшая сторона: «6000х1500х4» и «4х1500х6000» — один и тот же лист
      if (w.length === 2 && w[0] > w[1]) w = [w[1], w[0]];
      return { size: commaText(d[0]) + ' мм' + (w.length ? ' ' + w.map(commaText).join('×') : ''),
        params: { t: d[0], w: w[0], l: w[1] }, used: used };
    }
  };

  /** Масса 1 м, кг, или одного листа — по калькулятору веса; размера в нём нет → null. */
  function weightOf(kind, s) {
    try {
      if (kind.id === 'mesh') return s.params ? meshKgPerM2(s.params.a, s.params.b, s.params.d) : null;
      if (kind.id === 'sheet') return Calc.sheetKg(s.params.t, s.params.w, s.params.l);
      if (kind.id === 'angle') return Calc.kgPerMeter(s.type, { size: s.key });
      if (s.params) return Calc.kgPerMeter(kind.id, s.params);
      return Calc.kgPerMeter(kind.id, { size: s.key });
    } catch (e) { return null; }
  }

  /** Тонны позиции и пометка, почему вес не определён или в чём сомнение. Размер не узнан
      точно — вес не угадываем; но тонны из письма — как есть, вес известен и так.
      kg — масса 1 м или листа, по которой посчитаны тонны (тонны из письма — без неё). */
  function weigh(kind, s, q, length) {
    if (!q) return { tons: null, note: NO_QTY };
    if (q.unsure) return { tons: null, note: EXTRA_NUMBERS };
    // Сетка: м² — на вес по формуле; штуки — только с размером карты; метры и листы — не её единицы (Андрей, 2026-12-22)
    if (kind.id === 'mesh') {
      var mkg = s.params ? meshKgPerM2(s.params.a, s.params.b, s.params.d) : null;
      if (q.unit === 'т') return { tons: q.qty, note: s.note || null, kg: mkg };
      if (mkg === null) return { tons: null, note: s.note || MESH_NO_SIZE };
      if (q.unit === 'м²') return { tons: mkg * q.qty / 1000, note: null, kg: mkg };
      if ((q.unit === 'шт' || q.unit === 'лист') && s.card) return { tons: mkg * s.card.w * s.card.l * q.qty / 1000, note: null, kg: mkg };
      return { tons: null, note: MESH_NO_CARD };
    }
    // Лист в м²: масса 1 м² — толщина × 7,85 кг; остальной прокат в м² не считается
    if (q.unit === 'м²') {
      if (kind.id === 'sheet' && s.params && s.params.t) return { tons: s.params.t * 7.85 * q.qty / 1000, note: null, kg: s.params.t * 7.85 };
      return { tons: null, note: SQ_ONLY };
    }
    var noSheetSize = kind.id === 'sheet' && !s.params.w;
    var kg = s.note || noSheetSize ? null : weightOf(kind, s);
    if (q.unit === 'т') return { tons: q.qty, note: s.note || (kg === null && !noSheetSize ? NO_SIZE : null) };
    if (noSheetSize) return { tons: null, note: 'не указаны ширина и длина листа' };
    if (s.note || kg === null) return { tons: null, note: s.note || NO_SIZE };
    if (kind.id === 'sheet') {
      return q.unit === 'м' ? { tons: null, note: 'лист считается в штуках или тоннах' } : { tons: kg * q.qty / 1000, note: null, kg: kg };
    }
    if (q.unit === 'м') return { tons: kg * q.qty / 1000, note: null, kg: kg };
    if (q.unit === 'лист') return { tons: null, note: 'в листах считается только лист' };
    if (length === null) return { tons: null, note: NEED_LENGTH };
    return { tons: kg * length * q.qty / 1000, note: null, kg: kg };
  }

  /** По какому ГОСТу масса двутавра и взят ли он по умолчанию (ADR 0001). */
  function beamGostText(s) {
    try {
      var found = Calc.beamSize(s.params.size, s.params.gost);
      return 'масса по ' + found.gost + (s.params.gost ? '' : ' — ГОСТ балки в заявке не указан');
    } catch (e) { return null; }
  }

  /** Длина хлыста из строки и строка без неё. Порядок — от самых надёжных записей:
      «по 12 м», «длиной 6000 мм» / «L=6000», «(12м)», «12000 мм», «6 м.п.» / «6–12 м» / «6 м». */
  function findLength(work, ctx) {
    var length = ctx.byPiece;
    work = cut(work, LENGTH_WORD, function (m) {
      var x = num(m[1]), unit = (m[2] || '').toLowerCase();
      // Без единицы: «L=6000» — миллиметры, «L=12» — метры
      if (!length) length = { from: unit === 'мм' || !unit && x >= 100 ? x / 1000 : x };
    });
    // «(6 м)» после количества — длина хлыста только у штук: после тонн это метры всего (письмо 2)
    if (!length) length = ctx.pure.filter(function (p) { return p.at < ctx.end || ctx.unit === 'шт'; })[0] || null;
    if (ctx.kind === 'sheet') return { length: length, work: work }; // у листа «1,5×3 м» — размер, а не хлыст
    work = cut(work, LENGTH_ND, function (m) { if (!length) length = { from: num(m[3]) }; }, 2);
    if (!length) {
      work = cut(work, LENGTH_MM, function (m) { if (!length) length = { from: num(m[2]) / 1000 }; }, 2);
    }
    BARE_LENGTH.lastIndex = 0;
    var bare = BARE_LENGTH.exec(work);
    // «30 м» без «м.п.» и без диапазона — хлыст только у штук: «30 м + 12 м» — это метры
    var plain = bare && !bare[3] && /^метр|^м$/i.test(bare[4]);
    if (!length && bare && bare.index < ctx.end && (!plain || ctx.unit === 'шт')) {
      length = { from: num(bare[2]), to: bare[3] ? num(bare[3]) : null };
      work = blank(work, bare.index + bare[1].length, bare[0].length - bare[1].length);
    }
    return { length: length, work: work };
  }

  /** Металл не из калькулятора: название — строка письма от сортамента до количества (из таблицы —
      первая колонка), количество как в письме. Вес — только тонны из письма. */
  function offCalcPosition(line, start, work, gosts, grades) {
    var q = findQty(work);
    var name = line.slice(start, q ? q.start : line.length).split('\t')
      .map(function (c) { return c.trim(); }).filter(Boolean)[0] || '';
    name = name.replace(/\s+/g, ' ').replace(/[\s—–\-:,;]+$/, '');
    name = name.charAt(0).toUpperCase() + name.slice(1);
    var tons = q && q.unit === 'т' ? q.qty : null;
    return { kind: 'other', key: 'other:' + name.toLowerCase(), name: name,
      qty: q ? q.qty : null, unit: q ? q.unit : null, length: null, lengthText: null,
      grade: grades.length ? grades.join(', ') : null, gost: gosts.length ? gosts.join(', ') : null,
      beamGost: null, kg: null, tons: tons, note: tons !== null ? null : q ? OFF_CALC_NOTE : NO_QTY };
  }

  /** Строка письма → позиция, { nonMetal: true } для не металла или null, если сортамент
      не узнан. tons — точные тонны или null. */
  function parseLine(line, opts) {
    line = scanNoise(line);
    var work = line.replace(DATE, function (d) { return spaces(d.length); }).replace(GLUED_QTY, '$1, ');
    var mark = LEAD_MARK.exec(work);
    if (mark) work = blank(work, 0, mark[0].length);
    var lead = ROW_NUMBER.exec(work);
    if (lead) work = blank(work, 0, lead[0].length);
    var maker = MAKER_TAIL.exec(work);
    if (maker) work = blank(work, maker.index + maker[1].length, maker[0].length - maker[1].length);
    var start = work.search(/\S/), kind = null;
    var notMetalWord = start >= 0 && NON_METAL.test(work.slice(start)) && !STEEL_WORD.test(line);
    if (notMetalWord || NOT_STEEL.test(line)) return { nonMetal: true };
    for (var i = 0; i < KINDS.length && !kind && start >= 0; i++) {
      var km = KINDS[i].re.exec(work.slice(start));
      if (km) kind = { id: KINDS[i].id, name: KINDS[i].name, zinc: KINDS[i].zinc, match: km, end: start + km[0].length };
    }
    var offCalc = !kind && start >= 0 && OFF_CALC.exec(work.slice(start));
    if (offCalc) kind = { id: 'other', offCalc: true, end: start + offCalc[0].length };
    if (!kind) return null;
    work = blank(work, 0, kind.end);

    var gosts = [], grades = [];
    function addGost(g) { if (gosts.indexOf(g) < 0) gosts.push(g); }
    function addGrade(g) { if (grades.indexOf(g) < 0) grades.push(g); }
    work = cut(work, GOST, function (m) {
      addGost('ГОСТ ' + (m[1] ? 'Р ' : '') + m[2] + (m[3] ? '-' + m[3] : ''));
      (m[4] || '').replace(GOST_NEXT, function (x, r, n, y) { addGost('ГОСТ ' + (r ? 'Р ' : '') + n + (y ? '-' + y : '')); return x; });
    });
    work = cut(work, STANDARD, function (m) { addGost(m[0].replace(/\s+/g, ' ').trim()); });
    work = cut(work, ZINC_COAT, function () {}, 1);
    work = cut(work, STRENGTH_CLASS, function () {}, 1);
    if (STAINLESS_WORD.test(line)) work = cut(work, FINISH, function () {}, 1);
    // Толщина листа в скобках (ММК) — до того, как скобки сотрутся
    var pt = kind.id === 'sheet' && PAREN_THICK.exec(work.slice(kind.end));
    work = cut(work, MMK_GRADE, function (m) { addGrade(m[1]); });
    // Иностранная марка (Q355D, S355J2, 1.0577 …) — как в заявке; по справочнику GradesCore. Её цифры — не размер и не количество
    var foreign = Grades.find(work);
    if (foreign) { addGrade(foreign.grade); work = blank(work, foreign.at, foreign.length); }
    (kind.id === 'rebar' ? [REBAR_CLASS] : []).concat([ST_ALLOY], GRADES, STAINLESS_GRADES, kind.id === 'sheet' ? [ALLOY_GRADES] : []).forEach(function (re) {
      work = cut(work, re, function (m) {
        // «С 245» и латинские A, C — к одному написанию, остальное — как в письме
        var g = (re === REBAR_CLASS ? m[1].toUpperCase() : m[1]).replace(/^[СCс]\s*(?=\d)/, 'С').replace(/^A/, 'А').replace(/^C/, 'С').replace(/(\d)C$/, '$1С');
        // Марки нержавейки и сплавов — как в письме: «AISI 304» не превращаем в «АISI» (так делается с арматурой A500)
        if (STAINLESS_GRADES.indexOf(re) >= 0 || re === ALLOY_GRADES) g = m[1].replace(/\s+/g, ' ');
        if (re === ST_ALLOY || re === GRADES[1]) g = m[1].toUpperCase();
        // Класс арматуры по СТБ — латиницей, как бы его ни написали: «s500», «С500» → «S500»
        if (re === REBAR_CLASS && /^[SС]\s?-?\s?\d{3}$/.test(g)) g = 'S' + g.replace(/\D/g, '');
        addGrade(g);
      }, 1);
    });

    if (kind.offCalc) return offCalcPosition(line, start, work, gosts, grades);

    var byPiece = null, pure = [];
    // Размер в скобках сразу после названия — сам размер, а не примечание: «Профиль арматурный (10*11700-МД-А500С …)» (Андрей, 2026-12-18)
    var wrapped = /^(\s*)\((\d[^()]*)\)/.exec(work.slice(kind.end));
    if (wrapped) {
      var at = kind.end + wrapped[1].length;
      work = work.slice(0, at) + ' ' + wrapped[2] + ' ' + work.slice(at + wrapped[0].length - wrapped[1].length);
    }
    work = cut(work, BY_PIECE, function (m) { if (byPiece === null) byPiece = { from: num(m[1]) }; });
    work = cut(work, PARENS, function (m, at) {
      var p = PURE_LENGTH.exec(m[0]) || PURE_LENGTH_ND.exec(m[0]);
      if (p) pure.push({ at: at, from: num(p[1]), to: p[2] ? num(p[2]) : null });
    });
    // Длина словами («дл.11.7м», «длиной 6000 мм», «L=12») — до количества: иначе «дл.11.7м» читалось как 11,7 м заказа (Андрей, 2026-12-18)
    if (kind.id !== 'sheet') work = cut(work, LENGTH_WORD, function (m) {
      var x = num(m[1]), unit = (m[2] || '').toLowerCase();
      if (byPiece === null) byPiece = { from: unit === 'мм' || !unit && x >= 100 ? x / 1000 : x };
    });
    var q = findQty(work);
    if (q) work = blank(work, q.start, q.length);
    var end = q ? q.start : work.length;
    var found = findLength(work, { byPiece: byPiece, pure: pure, end: end, unit: q && q.unit, kind: kind.id });
    var length = found.length;
    work = found.work;

    var area = work.slice(kind.end, end).replace(/(\d)\s*мм\.?/g, '$1 ').replace(DIAMETER, '$1 ');
    // Длина хлыста в мм последним числом размера: «40х3,5х12000», «15*15*1.5*6000», «5*40*6000».
    // У листа три числа — это толщина, ширина и длина, их не трогаем
    var g0 = kind.id !== 'sheet' && dimGroups(area)[0];
    if (g0 && g0.nums.length >= 2 && g0.nums[g0.nums.length - 1] >= 1000) {
      var mm = g0.nums[g0.nums.length - 1];
      area = area.replace(g0.text, g0.text.replace(new RegExp(BY + NUM + '$'), ''));
      if (!length) length = { from: mm / 1000, to: null };
    }
    // Класс проволоки сетки («В500С», «Вр-1») — не размер: запоминаем и вырезаем
    var wireClass = null;
    if (kind.id === 'mesh') area = area.replace(WIRE_CLASS, function (m) { wireClass = m.replace(/\s/g, '').replace(/^B/, 'В').replace(/^Вр/i, 'Вр').replace(/C$/, 'С'); return ' '; });
    var zinc = !!kind.zinc && ZINC_WORD.test(line);
    // У чёрного листа х/к — отдельная позиция (своя цена), у нержавеющего — нет: в прайсе МС он тот же «лист», а прокат
    // (х/к, г/к) match-core сверяет отдельно по тексту строки
    var cold = kind.id === 'sheet' && !zinc && COLD_WORD.test(line) && !STAINLESS_WORD.test(line);
    var s = SIZES[kind.id](area, { match: kind.match, line: line, zinc: zinc, gosts: gosts, parenThick: pt ? num(pt[1]) : null,
      vgpBySize: !(opts && opts.vgpBySize === false) });
    if (!s) return null;
    if (s.kind) { kind = kindById(s.kind); zinc = !!kind.zinc && ZINC_WORD.test(line); }
    // Число, которое не ушло ни в размер, ни в количество, ни в длину, — строку поняли не до конца
    var rest = area;
    (s.used || []).forEach(function (u) { rest = rest.replace(u, ' '); });

    var pos = { kind: kind.id, key: kind.id + (zinc ? '-zinc' : '') + (cold ? '-cold' : '') + ':' + s.size,
      name: (kind.name + (zinc ? ' ' + kind.zinc : '') + (cold ? ' х/к' : '') + ' ' + s.size).trim(),
      qty: q ? q.qty : null, unit: q ? q.unit : null,
      length: length && !length.to ? length.from : null,
      lengthText: length ? commaText(length.from) + (length.to ? '–' + commaText(length.to) : '') + ' м' : null,
      grade: grades.length ? grades.join(', ') : null, gost: gosts.length ? gosts.join(', ') : null,
      beamGost: kind.id === 'beam' ? beamGostText(s) : null, tons: null, note: null, kg: null };
    // Лишнее число: вес по размеру не считаем, но тонны, которые клиент написал сам, от размера не зависят — они остаются (с пометкой «проверьте»).
    // Исключение — неясное количество (q.unsure): «Арматура 12 100 т» — это 100 т или 12 100 т, тонны не берём
    var w = /\d/.test(rest) ? { tons: q && !q.unsure && q.unit === 'т' ? q.qty : null, note: EXTRA_NUMBERS } : weigh(kind, s, q, pos.length);
    pos.tons = w.tons;
    pos.note = w.note;
    pos.kg = w.kg || null;
    if (s.seriesAssumed) pos.seriesAssumed = true;
    // Сетка: ячейки, проволока, масса 1 м², карта и класс проволоки — для подбора и расчёта в м² (Андрей, 2026-12-22)
    // Название для менеджера и КП: «Сетка сварная кладочная 50×50×3», «Сетка сварная арматурная 100×100×8 В500С»; ключ подбора — без этих слов
    if (kind.id === 'mesh') {
      var type = /арматурн/i.test(line) || /В500/i.test(wireClass || '') ? 'арматурная' : /кладочн/i.test(line) ? 'кладочная' : /дорожн/i.test(line) ? 'дорожная' : '';
      pos.name = ('Сетка сварная' + (type ? ' ' + type : '') + (zinc ? ' оцинкованная' : '') + ' ' + s.size).trim();
      if (wireClass) pos.grade = wireClass;
    }
    if (kind.id === 'mesh') pos.mesh = s.params ? { a: s.params.a, b: s.params.b, d: s.params.d, kgM2: meshKgPerM2(s.params.a, s.params.b, s.params.d),
      card: s.card || null, wireClass: wireClass, reinforcing: /арматурн/i.test(line) || /В500/i.test(wireClass || '') } :
      { a: null, b: null, d: null, kgM2: null, card: null, wireClass: wireClass, reinforcing: false };
    if (s.vgpBySize) pos.vgpBySize = true;
    return pos;
  }

  // Заголовок таблицы, у которой последняя колонка — тонны: «Всего, тн.», «вес, тн», «Количество, т»
  var TONS_HEADER = new RegExp('(?:вес|всего|масса|кол-?во|количество)\\s*[,.(]?\\s*(?:в\\s+)?(?:тн|тонн[аы]?|т)\\.?\\)?(?![' + CYR + '])', 'i');
  var BARE_NUMBER = /^\d+(?:[.,]\d+)?$/;

  // Колонка «Кол-во» без единицы в заголовке: единица («Ед. изм.») и марка — отдельными колонками, а правее бывают
  // цена, сумма, сроки по неделям (1, 2, 3, 4), раздел проекта, примечания. Правее количества остаются только
  // колонки, которые нужны строке: единица, марка, сталь, ГОСТ, характеристики, класс (KEEP_HEADER), — остальные
  // отбрасываются: лишнее число рядом с количеством обнуляет вес, а потерянная марка даёт ложную цену Ст3
  var QTY_HEADER = /^(?:кол-?во|количество)\.?$/i;
  var KEEP_HEADER = /(?:^|[^А-Яа-яЁё])ед(?:\.|иниц|\s?изм)|марк|сталь|гост|характеристик|класс/i;

  /** Заголовок таблицы с колонкой «Кол-во»: { qtyCol, keep } — номер колонки количества и номера колонок правее
      неё, которые остаются в строке. Остальное правее количества в строках таблицы отбрасывается */
  function qtyHint(line) {
    var cells = line.split('\t').map(function (c) { return c.trim(); });
    if (cells.length < 3) return null;
    for (var i = 1; i < cells.length; i++) {
      if (!QTY_HEADER.test(cells[i])) continue;
      var keep = [];
      for (var j = i + 1; j < cells.length; j++) {
        if (KEEP_HEADER.test(cells[j])) keep.push(j);
      }
      return { qtyCol: i, keep: keep };
    }
    return null;
  }

  /** Подсказка из строки-заголовка таблицы для следующих строк: { tonsCol } — номер колонки
      с тоннами; заголовок в две строки («вес, тн» отдельной строкой) — -1, последняя колонка.
      Строка с позицией — не заголовок: null. */
  function tableHint(line) {
    if (!TONS_HEADER.test(line)) return qtyHint(line);
    var pos = parseLine(line);
    if (pos && !pos.nonMetal) return null;
    var cells = line.split('\t');
    if (cells.length < 2) return { tonsCol: -1 };
    for (var i = 0; i < cells.length; i++) if (TONS_HEADER.test(cells[i])) return { tonsCol: i };
    return null;
  }

  /** Строка таблицы (колонки через табуляцию) → строка, как в письме, по подсказке заголовка:
      число в колонке тонн — тонны; другие числа без единицы (номер строки, метры, габарит)
      отбрасываются, номер ГОСТа без слова «ГОСТ» — со словом. Не таблица или в колонке тонн
      не число — строка как есть. */
  function tableRow(line, hint) {
    if (!hint || line.indexOf('\t') < 0) return line;
    var cells = line.split('\t').map(function (c) { return c.trim(); });
    if (hint.qtyCol !== undefined) {
      cells = cells.filter(function (c, i) { return i <= hint.qtyCol || hint.keep.indexOf(i) >= 0; });
      while (cells.length && !cells[cells.length - 1]) cells.pop();
      return cells.join('\t');
    }
    var at = hint.tonsCol;
    if (at < 0) { at = cells.length - 1; while (at >= 0 && !cells[at]) at--; }
    if (at < 1 || !BARE_NUMBER.test(cells[at] || '')) return line;
    var kept = cells.filter(function (c, i) {
      return i !== at && c && !/^[\d\s.,]+$/.test(c) && !/м²|м2|\(\s*\d+\s*лист/i.test(c);
    }).map(function (c) { return /^\d{3,5}-\d{2,4}$/.test(c) ? 'ГОСТ ' + c : c; });
    // Колонки остаются колонками: название позиции — первая из них
    return kept.length ? kept.join('\t') + '\t' + cells[at] + ' т' : line;
  }

  /** Строка начинается со слова сортамента (лист, труба, швеллер, сетка…) — так узнаётся начало позиции, у которой размер
      и количество стоят на следующих строках письма (JoinCore). Номер строки и маркер списка не в счёт. */
  function startsWithKind(line) {
    var work = String(line || '');
    var mark = LEAD_MARK.exec(work);
    if (mark) work = blank(work, 0, mark[0].length);
    var lead = ROW_NUMBER.exec(work);
    if (lead) work = blank(work, 0, lead[0].length);
    var start = work.search(/\S/);
    if (start < 0) return false;
    var rest = work.slice(start);
    return KINDS.some(function (k) { return k.re.test(rest); }) || OFF_CALC.test(rest);
  }

  // NEED_LENGTH — пометка штук без длины хлыста: у такой строки свой статус
  var api = { scanNoise: scanNoise, parseLine: parseLine, tableHint: tableHint, tableRow: tableRow, startsWithKind: startsWithKind, NEED_LENGTH: NEED_LENGTH };
  if (isNode) module.exports = api;
  else root.ParseCore = api;
})(this);
