/* Источники цен из общей папки Google Диска — решения без сети: какие файлы качать заново,
   как разобрать файл (прайс МС, спецпредложение или «не разобран») и что из разобранного идёт
   в подбор. Сеть — в drive.js, хранение кеша — на странице. Позиции получают поле
   source: { type: 'offer'|'mc'|'market'|'ntpz', label, date, stale } — его ждёт MatchCore.findFor; у СП ещё expired и validTo (срок из шапки).
   Работает в браузере (window.SourcesCore, рядом xls-core.js, zip-core.js, parse-core.js,
   mc-price-core.js, offer-core.js) и в Node. */
(function (root) {
  'use strict';

  var isNode = typeof module !== 'undefined' && module.exports;
  var Zip = isNode ? require('./zip-core.js') : root.ZipCore;
  var Mc = isNode ? require('./mc-price-core.js') : root.McPriceCore;
  var Offer = isNode ? require('./offer-core.js') : root.OfferCore;
  var Market = isNode ? require('./market-core.js') : root.MarketCore;

  var Ntpz = isNode ? require('./ntpz-core.js') : root.NtpzCore;
  var Saryarka = isNode ? require('./saryarka-core.js') : root.SaryarkaCore;
  var Mechel = isNode ? require('./mechel-core.js') : root.MechelCore;
  var Butb = isNode ? require('./butb-core.js') : root.ButbCore;
  var Parse = isNode ? require('./parse-core.js') : root.ParseCore;

  var NOT_PARSED = 'не разобран, пришлите образец';
  // Распознавание скана подключается на странице позже ядра (pdf-core.js, offer-scan.js идут после sources-core.js) — ищем в момент разбора
  function pdfCore() { return isNode ? require('./pdf-core.js') : root.PdfCore; }
  var DAY = 24 * 3600 * 1000;

  /** Список файлов папки и кеш { id: { name, modifiedTime, result } } → { download, keep, drop }:
      новый или изменённый файл качается заново, неизменный берётся из кеша, исчезнувший удаляется */
  // Версия разбора файлов: в кеше браузера лежит РАЗОБРАННЫЙ результат, и пока файл на Диске не менялся, он не перечитывался —
  // улучшенный разбор до менеджера не доходил (Металлоторг, 2026-12-17). Поменяли parse-core / offer-core / mc-price-core / xls-core / zip-core —
  // поднимите версию (сторож в tests/sources-parser-version.test.mjs подскажет): файлы будут перечитаны при следующем обновлении
  var PARSER_VERSION = 25; // 25: торги «поставка против платежа» — отдельный тип биржевого отчёта; 24: СП Мечел Сервис Бел (mechel-core.js) — строка «название; размер; … - остаток - цена», BYN без НДС, «по запросу»; 23: butb-core — функции экрана биржевой аналитики (разбор тот же); 22: биржевые отчёты БУТБ (сводка BM, итоги по чёрным металлам) — узнаются и не идут в СП (butb-core.js); 21: СП-скан PDF (счёт Металлоторга картинкой), сверка «цена × количество = сумма» у счёта, «НЛС» в шапке; 20: сварная сетка (кладочная, арматурная) — вид mesh, единица м², раздел «СЕТКА СТАЛЬНАЯ СВАРНАЯ» из metizy.xls; 19: количество после размера из нескольких чисел («80*80*5 120 м п», «40*20*1,5 215 м»), сталь «с 245» строчной с пробелом; 18: «НН» в прайсе МС — некондиция; 17: прайс Сарыарки из PDF (saryarka-core.js); 16: ГОСТ без года — «ГОСТ 30245 - 3 т»: после тире количество, а не год; 15: прайс НТПЗ из PDF (ntpz-core.js); 14: лист толще 20 мм с раскроем в метрах («100 мм 2,45×4,05») — толщина первая; 13: ВГП — «вод/газ», «ГОСТ 3262», «ДУ»; без вида в заявке — по справочнику (Ду до 50 и стенка ГОСТ 3262); 12: прайс Промстроя металл (market-core.js) — ориентир рынка РБ; 11: сокращения уголка («угл р/пол», «уг.», «угол»); 10: арматура — длина прута после «мм.» («14мм. 11.7»), отметка склада «А» перед дробными тоннами («А 1,420 тн»); 9: старые обозначения EN 10025:1993 (S355J2G3, S235JRG2 …); 8: марки без класса качества (S355, Q235), «S355 J2» через пробел; SS304 и S500C — не иностранные; 7: иностранные марки стали (Q355D, S355J2 …, grades-core.js), «pcs» — штуки; 6: названия листа, арматуры и круга («сталь листовая», «прокат арматурный», «сталь сорт констр круг»), «дл.11.7м» — длина, ГОСТ «5781/34028», СТБ, «2ГП»; 5: «Ш» двутавра со скана («251111» = 25Ш1); 4: «Ø» и «$» со скана у арматуры («910 S500», «$240»); 3: шум скана («О9Г2С», «СтЗ», «‘»), длина «12м+нд»; 2: остаток счёта из «Кол-во»

  // opts.mcLatestOnly (помощник, 2026-12-18): старые прайсы МС остаются в папке как история для страницы динамики;
  // помощнику нужен только самый новый — остальные .zip он не качает и убирает из своего кеша, иначе первый вход
  // и каждая новая версия разбора тянули бы весь архив (через год ~150 файлов). Новый — по modifiedTime: дата прайса
  // видна только после скачивания
  // Прайс МС в архиве — только metserv*.zip: чужой zip (фото, СП в архиве) иначе стал бы «самым новым прайсом» (ревью 2026-12-18)
  // «metserv (6).zip» в общей папке и «Металл Сервис 2026-12-22.zip» в архиве МС (tools/mc-archive-apps-script.gs)
  function isMcZip(f) { var n = String(f && f.name || ''); return extOf(n) === 'zip' && /metserv|металл\s*сервис/i.test(n); }

  /** Общая папка + архив прайсов МС (Андрей 2026-12-24: старые zip из папки убирали руками — история пропадала) → один список.
      Из архива — только прайсы МС; копия файла, который ещё лежит в папке (тот же MD5), не добавляется: иначе тот же прайс
      качался бы дважды. Файл архива получает archive: true */
  function withMcArchive(mainFiles, archiveFiles) {
    var main = mainFiles || [], seen = {};
    main.forEach(function (f) { if (f.md5) seen[f.md5] = true; });
    var extra = (archiveFiles || []).filter(function (f) { return isMcZip(f) && !(f.md5 && seen[f.md5]); });
    return main.concat(extra.map(function (f) {
      var c = {};
      for (var k in f) c[k] = f[k];
      c.archive = true;
      return c;
    }));
  }
  /** Общая папка + папки по поставщикам (Андрей 2026-12-30) → один список. Тот же файл (MD5) в новой папке и где-то ещё — берётся
      один раз, из новой: иначе копия СП удваивала бы позиции. Копии внутри самой общей папки — как раньше (их видит журнал биржи) */
  function mergeFolders(rootFiles, extraFiles) {
    var ids = {}, sums = {};
    var extra = (extraFiles || []).filter(function (f) {
      if (ids[f.id] || (f.md5 && sums[f.md5])) return false;
      ids[f.id] = true;
      if (f.md5) sums[f.md5] = true;
      return true;
    });
    return (rootFiles || []).filter(function (f) { return !ids[f.id] && !(f.md5 && sums[f.md5]); }).concat(extra);
  }
  /** Пометка «лежит в папке биржевых торгов» из списка папки → кеш: файл переносят, не меняя, и заново он не разбирается */
  function markExchange(cache, files) {
    (files || []).forEach(function (f) { if (cache[f.id]) cache[f.id].exchange = !!f.exchange; });
  }
  // Прайс Промстроя (скрипт Google кладёт по файлу в рабочий день, «Промстрой ГГГГ-ММ-ДД.xlsx»): помощнику нужен только новый,
  // старые — история в папке, их не удаляем
  function isMarketFile(f) { var n = String(f && f.name || ''); return isExcel(n) && /промстрой|psmet/i.test(n); }
  function latestMarketId(driveFiles) {
    var best = null;
    (driveFiles || []).forEach(function (f) { if (isMarketFile(f) && (!best || String(f.modifiedTime) > String(best.modifiedTime))) best = f; });
    return best ? best.id : null;
  }
  // Прайс НТПЗ (скрипт Google, «НТПЗ ГГГГ-ММ-ДД.pdf») — так же: нужен только новый
  function isNtpzFile(f) { var n = String(f && f.name || ''); return extOf(n) === 'pdf' && /нтпз|ntpz/i.test(n); }
  // Прайс Сарыарки — «Сарыарка ГГГГ-ММ-ДД.pdf» от скрипта Google, тоже нужен только самый новый
  function isSaryarkaFile(f) { var n = String(f && f.name || ''); return extOf(n) === 'pdf' && /сары-?\s?арка|saryarka/i.test(n); }
  function latestOf(driveFiles, is) {
    return (driveFiles || []).filter(is).reduce(function (b, f) { return !b || String(f.modifiedTime) > String(b.modifiedTime) ? f : b; }, null);
  }
  function latestNtpzId(driveFiles) {
    var best = null;
    (driveFiles || []).forEach(function (f) { if (isNtpzFile(f) && (!best || String(f.modifiedTime) > String(best.modifiedTime))) best = f; });
    return best ? best.id : null;
  }
  // Какие zip прайса МС нужны помощнику (Андрей, 2026-12-23): «самый новый» по дате загрузки не значит «самый новый по дате прайса».
  // Металл Сервис иногда отдаёт вчерашний прайс (metserv (8) и (9) — один и тот же файл от 21.12), а перезалитый файл получает свежую
  // дату изменения (metserv (5): прайс от 22.12, изменён 23.12 в 06:30). Выбор по одной дате загрузки откатил цены с 22.12 на 21.12.
  // Поэтому: MC_RECENT последних по дате загрузки (дата прайса видна только после скачивания) и уже разобранный файл с самой свежей
  // датой прайса внутри — он остаётся, пока лежит в папке. Какой из них идёт в подбор, решает summary: по дате прайса
  var MC_RECENT = 3;
  function mcNeeded(driveFiles, cache) {
    var zips = (driveFiles || []).filter(isMcZip).sort(function (a, b) { return String(b.modifiedTime) < String(a.modifiedTime) ? -1 : 1; });
    var ids = {}, best = null;
    zips.forEach(function (f, i) {
      if (i < MC_RECENT) ids[f.id] = true;
      var c = cache && cache[f.id], d = c && c.result && c.result.result && c.result.result.date;
      if (d && (!best || d > best.date)) best = { id: f.id, date: d };
    });
    if (best) ids[best.id] = true;
    return ids;
  }

  // Версия чтения прайса МС для архива динамики (2026-12-20): позиция в динамике узнаётся по разделу и тексту строки прайса,
  // они зависят только от mc-price-core / xls-core / zip-core. Общая PARSER_VERSION растёт с каждой правкой разбора заявок и СП —
  // по ней архив за 90 дней перекачивался целиком. Поменяли чтение прайса МС — поднимите (сторож в tests/sources-parser-version.test.mjs)
  var MC_VERSION = 2; // 2: «НН» — некондиция (2026-12-21)

  function plan(driveFiles, cache, opts) {
    cache = cache || {};
    var out = { download: [], keep: [], drop: [] }, seen = {};
    var mcIds = opts && opts.mcLatestOnly ? mcNeeded(driveFiles, cache) : null;
    var latestMarket = opts && opts.mcLatestOnly ? latestMarketId(driveFiles) : null;
    var latestNtpz = opts && opts.mcLatestOnly ? latestNtpzId(driveFiles) : null;
    var latestSaryarka = opts && opts.mcLatestOnly ? latestOf(driveFiles, isSaryarkaFile) : null;
    (driveFiles || []).forEach(function (f) {
      if (mcIds && isMcZip(f) && !mcIds[f.id]) return;
      if (latestMarket && isMarketFile(f) && f.id !== latestMarket) return;
      if (latestNtpz && isNtpzFile(f) && f.id !== latestNtpz) return;
      if (latestSaryarka && isSaryarkaFile(f) && f.id !== latestSaryarka.id) return;
      seen[f.id] = true;
      var c = cache[f.id];
      (c && c.modifiedTime === f.modifiedTime && c.parser === PARSER_VERSION ? out.keep : out.download).push(f.id);
    });
    Object.keys(cache).forEach(function (id) { if (!seen[id]) out.drop.push(id); });
    return out;
  }

  /** Страница динамики: папка, архив { id: { modifiedTime, parser } } и since ('ГГГГ-ММ-ДД') → { download, keep, drop }.
      Только metserv*.zip, изменённые не раньше since; в архиве с тем же modifiedTime и версией разбора — оттуда */
  function planArchive(driveFiles, archive, since) {
    archive = archive || {};
    var out = { download: [], keep: [], drop: [] }, seen = {};
    (driveFiles || []).forEach(function (f) {
      if (!isMcZip(f) || (since && String(f.modifiedTime).slice(0, 10) < since)) return; // since пусто — вся история (страница динамики с 2026-12-24)
      seen[f.id] = true;
      var a = archive[f.id];
      // Записи до 2026-12-20 без mcParser — версия 1. Запись с ошибкой — заново (2026-12-24: ошибка страницы, а не файла, иначе
      // оставалась бы в архиве навсегда)
      (a && a.modifiedTime === f.modifiedTime && (a.mcParser || 1) === MC_VERSION && !a.error ? out.keep : out.download).push(f.id);
    });
    Object.keys(archive).forEach(function (id) { if (!seen[id]) out.drop.push(id); });
    return out;
  }

  function baseName(path) { return String(path).split('/').pop(); }
  function extOf(name) { var m = /\.([^.]+)$/.exec(name); return m ? m[1].toLowerCase() : ''; }
  // «listovojprokat.xls», «listovojprokat (1).xlsx» → 'listovojprokat'; не часть прайса МС → null
  function mcPart(name) {
    var stem = baseName(name).replace(/\.[^.]+$/, '').replace(/\s*\(\d+\)$/, '').trim().toLowerCase();
    return Mc.FILES.indexOf(stem) >= 0 ? stem : null;
  }
  function isExcel(name) { var e = extOf(name); return e === 'xls' || e === 'xlsx'; }

  function errorText(e) {
    return NOT_PARSED + (e && e.message ? ' (' + e.message + ')' : '');
  }

  function mergeMc(parts) {
    var out = { date: null, items: [], skipped: 0 };
    parts.forEach(function (p) {
      if (p.date && (!out.date || p.date > out.date)) out.date = p.date;
      out.items = out.items.concat(p.items);
      out.skipped += p.skipped;
    });
    return out;
  }

  // Текст первой страницы PDF → items; all — всех страниц, массив items по страницам. В браузере — pdf.js через PdfReader; в Node читателя передаёт вызывающий (opts.readPdf)
  function readPdfPage(u8, all) {
    if (!root.PdfReader) return Promise.reject(new Error('PDF не открылся в этом браузере'));
    return root.PdfReader.open(u8).then(function (doc) {
      var one = function (i) { return doc.page(i).then(function (p) { return p.items; }); }, nums = [];
      for (var i = 0; i < doc.count; i++) nums.push(i);
      return (all ? Promise.all(nums.map(one)) : one(0)).then(function (r) { doc.close(); return r; }, function (e) { doc.close(); throw e; });
    });
  }

  /** PDF-скан → СП: opts.scanPdf(байты) (или OfferScan.read страницы) отдаёт текст таблицы — строки и ячейки через табуляцию.
      Нет распознавания на странице или таблицы в рамке нет — «не разобран», как у любого файла, который не поняли */
  function scanOffer(name, u8, opts) {
    var scan = opts && opts.scanPdf || root.OfferScan && root.OfferScan.read;
    if (!scan) return { kind: 'skip', result: null, error: NOT_PARSED };
    return Promise.resolve().then(function () { return scan(u8); }).then(function (text) {
      var r = Offer.parseOffer(Offer.bookFromScanText(text), name);
      return { kind: 'offer', result: r, error: r.parsed ? null : r.reason };
    }).catch(function (e) { return { kind: 'offer', result: null, error: errorText(e) }; });
  }

  // Биржа БУТБ → позиции для подбора у строки заявки (Андрей 2026-12-24, ориентир рынка РБ рядом с ПСМ). Наименование биржи → слово
  // для parseLine и вид, как у прайса Промстроя (market-core SECTIONS). Не берём то, чему у заявки нет надёжной пары: лом, проволоку,
  // катанку, сетку, оцинковку, нержавейку, трубы в изоляции и прочее — ложный ориентир хуже, чем никакого
  var EXCHANGE_WORDS = [
    [/^арматур/, 'Арматура'], [/^лист г\/к$/, 'Лист'], [/^лист х\/к$/, 'Лист х/к'], [/^уголок$/, 'Уголок'], [/^швеллер$/, 'Швеллер'],
    [/^балка$/, 'Балка'], [/^круг$/, 'Круг'], [/^квадрат$/, 'Квадрат'], [/^шестигранник$/, 'Шестигранник'], [/^полоса$/, 'Полоса'],
    [/^труба профильная эл\/св$/, 'Труба профильная', 'profile'], [/^профиль гнутый сварной$/, 'Труба профильная', 'profile'],
    [/^труба эл\/св$/, 'Труба', 'es'], [/^труба вгп$/, 'Труба ВГП', 'vgp', true], [/^труба бесшовная [гх]\/д$/, 'Труба', 'seamless']
  ];
  /** Отчёты БУТБ из кеша → позиции для MatchCore.compare. На тип отчёта — последние торги и позиции без сделок в них
      (последняя сделка за 30 дней, со своей датой). Цена — BYN/т без НДС; поле exchange — тип, оплата, поставка, дата, изменение */
  function exchangeItems(entries, today, cfg) {
    if (!Butb || !Parse || !entries.length) return [];
    var reports = Butb.pick(entries).used.map(function (f) { return f.report; });
    var staleDays = cfg.exchangeStaleDays == null ? 4 : cfg.exchangeStaleDays, out = [];
    ['bm', 'results'].forEach(function (type) {
      var l = Butb.latest(reports, type, { missingDays: 30 });
      if (!l.date) return;
      var stale = daysBetween(l.date, today) > staleDays;
      var add = function (x, date, price, change, changePct, prevDate) {
        if (!x.ferrous || !x.perTon || x.currency !== 'BYN') return;
        var n = x.name.toLowerCase().replace(/\s+в бухтах$/, ''), rule = null;
        EXCHANGE_WORDS.forEach(function (w) { if (!rule && w[0].test(n)) rule = w; });
        if (!rule) return;
        var grade = /^\d{2}$/.test(x.grade) ? 'Ст' + x.grade : x.grade || null;
        var pos = Parse.parseLine(rule[1] + ' ' + (rule[3] ? 'Ду' : '') + x.size.replace(/×/g, 'х') + (grade ? ' ' + grade : ''), { vgpBySize: false });
        if (!pos || !pos.key || pos.nonMetal) return;
        out.push({ supplier: 'БУТБ', text: x.name + ' ' + x.size + (x.grade ? ' ' + x.grade : ''), key: pos.key, kind: pos.kind, name: pos.name, grade: grade,
          variant: rule[2] || null, metal: 'steel', special: /бухт/i.test(x.name) ? 'в бухтах' : null, cut: pos.cut || null, price: price, currency: 'BYN/т',
          exchange: { type: type, segment: Butb.TYPES[type].segment, payment: x.payment, delivery: x.delivery, date: date, latest: l.date,
            change: change, changePct: changePct, prevDate: prevDate || null, periodChangePct: date === l.date ? x.periodChangePct : null },
          source: { type: 'exchange', label: 'БУТБ', date: l.date, stale: stale } });
      };
      // Изменение — только к сделке не старше месяца: «+17 %» к сделке годичной давности читается как вчерашний рынок
      l.rows.forEach(function (x) { var near = x.prev && daysBetween(x.prev.date, x.date) <= 31; add(x, x.date, x.avg, near ? x.change : null, near ? x.changePct : null, near ? x.prev.date : null); });
      l.missing.forEach(function (x) { add(x, x.lastDate, x.lastAvg, null, null); });
    });
    return out;
  }

  /** Файл папки → Promise<{ kind: 'mc'|'offer'|'market'|'ntpz'|'exchange'|'skip', result, error }>. Никогда не отклоняется:
      битый или чужой файл — error с текстом для списка источников */
  function parseFile(name, u8, opts) {
    name = String(name || '');
    var ext = extOf(name);
    if (ext === 'zip') {
      return Zip.readZip(u8).then(function (files) {
        var paths = Object.keys(files).filter(function (p) { return isExcel(p) && mcPart(p); });
        if (!paths.length) return { kind: 'skip', result: null, error: NOT_PARSED };
        return Promise.all(paths.map(function (p) {
          return Zip.readWorkbook(files[p], baseName(p)).then(function (book) { return Mc.parseMcPrice(book, baseName(p)); });
        })).then(function (parts) { return { kind: 'mc', result: mergeMc(parts), error: null }; });
      }).catch(function (e) { return { kind: 'mc', result: null, error: errorText(e) }; });
    }
    if (ext === 'pdf') {
      var read = opts && opts.readPdf || readPdfPage;
      return Promise.resolve().then(function () { return read(u8); }).then(function (items) {
        // Скан без текста (счёт Металлоторга картинкой, 2026-12-23): таблицу читает распознавание, дальше — как таблица СП
        var pdf = pdfCore();
        if (pdf && !pdf.hasText(items)) return scanOffer(name, u8, opts);
        if (Saryarka && Saryarka.isSaryarka(items)) {
          return read(u8, true).then(function (pages) { return { kind: 'market', result: Saryarka.parseSaryarka(pages), error: null }; })
            .catch(function (e) { return { kind: 'market', result: null, error: errorText(e) }; });
        }
        if (!Ntpz.isNtpz(items)) return { kind: 'skip', result: null, error: NOT_PARSED };
        return { kind: 'ntpz', result: Ntpz.parseNtpz(items), error: null };
      }).catch(function (e) { return isNtpzFile({ name: name }) ? { kind: 'ntpz', result: null, error: errorText(e) } : { kind: 'skip', result: null, error: NOT_PARSED }; });
    }
    if (!isExcel(name)) return Promise.resolve({ kind: 'skip', result: null, error: NOT_PARSED });
    var kind = mcPart(name) ? 'mc' : 'offer';
    return Promise.resolve().then(function () { return Zip.readWorkbook(u8, name); }).then(function (book) {
      if (kind === 'mc') return { kind: kind, result: Mc.parseMcPrice(book, name), error: null };
      // Прайс Промстроя узнаётся по содержимому — раньше разбора как СП: иначе BYN приняли бы за рубли России
      if (Market && Market.isPsmet(book)) return { kind: 'market', result: Market.parsePsmet(book), error: null };
      // СП Мечел Сервис Бел (Андрей 2026-12-24): BYN без НДС, поставщик в Беларуси — как ПСМ, в расчёт только кнопкой
      if (Mechel && Mechel.isMechel(book)) {
        var mr = Mechel.parseMechel(book, name);
        return { kind: 'market', result: mr, error: mr.items.length ? null : NOT_PARSED };
      }
      // Биржевой отчёт БУТБ (Андрей 2026-12-24) — не СП: цены биржи в подбор и расчёт не идут, их показывает биржевая аналитика
      if (Butb && Butb.isReport(book)) {
        var rep = Butb.parseReport(book, name);
        return { kind: 'exchange', result: rep, error: rep.ok ? null : rep.errors[0] };
      }
      var r = Offer.parseOffer(book, name);
      return { kind: kind, result: r, error: r.parsed ? null : r.reason };
    }).catch(function (e) { return { kind: kind, result: null, error: errorText(e) }; });
  }

  function dayOf(iso) { return iso ? String(iso).slice(0, 10) : null; }
  function daysBetween(from, to) { return Math.round((Date.parse(to) - Date.parse(from)) / DAY); }

  // Ссылка на файл в Google Диске по его id: открывается у тех, у кого есть доступ к общей папке (и Таблица Google, и .xlsx)
  function fileUrlOf(id) { return 'https://drive.google.com/open?id=' + encodeURIComponent(id); }

  /** Позиции файла → копии с source и fileIdx (номер позиции в файле: вместе с source.fileId — стабильный id варианта) */
  // Опечатка в прайсе МС (Андрей 2026-12-30: в прайсе от 29.12 «ДУ 40 черн 4» стоил 518 090 вместо ~50 тыс.). Сравниваем со строками
  // того же названия и размера (раздел и строка прайса без последней колонки): на пяти настоящих прайсах честный разброс там до 2,07 раза,
  // опечатка — 10 раз. Строк меньше трёх — с разделом, порог грубее (там разные марки и стенки, честно бывает до 5 раз). Неконд и сетка не в счёт
  var TYPO_SAME = 4, TYPO_SECTION = 8;
  function median(a) {
    var s = a.slice().sort(function (x, y) { return x - y; }), n = s.length;
    return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
  }

  /** Позиции прайса МС: у похожей на опечатку цены — typoUsual (обычная цена соседних строк). Меняет и возвращает те же объекты */
  function markTypos(items) {
    var same = {}, sections = {};
    var usable = function (x) { return !x.special && x.kind !== 'mesh' && typeof x.price === 'number'; };
    var sameKey = function (x) { return [x.section, x.metal, x.unit, String(x.text).replace(/\s+\S+$/, '')].join('\u0001'); };
    var sectionKey = function (x) { return [x.section, x.metal, x.unit].join('\u0001'); };
    items.filter(usable).forEach(function (x) {
      (same[sameKey(x)] = same[sameKey(x)] || []).push(x.price);
      (sections[sectionKey(x)] = sections[sectionKey(x)] || []).push(x.price);
    });
    items.filter(usable).forEach(function (x) {
      var group = same[sameKey(x)], limit = TYPO_SAME;
      if (group.length < 3) { group = sections[sectionKey(x)]; limit = TYPO_SECTION; }
      if (group.length < 3) return;
      var usual = median(group);
      if (x.price > usual * limit || x.price * limit < usual) x.typoUsual = Math.round(usual);
    });
    return items;
  }

  function withSource(items, source) {
    return items.map(function (it, i) {
      var copy = {};
      for (var k in it) if (Object.prototype.hasOwnProperty.call(it, k)) copy[k] = it[k];
      copy.source = source;
      copy.fileIdx = i;
      return copy;
    });
  }

  /** Кеш, сегодня ('ГГГГ-ММ-ДД') и настройки { priceStaleDays } → { offers, mc, list }.
      СП: дата — из файла (шапка, начало периода), иначе дата изменения на Диске. Все СП из папки — в подборе:
      конец периода прошёл — source.expired и validTo, в списке пометка; возраст файла ничего не исключает.
      Прайс МС: в подбор — только самый новый по дате прайса (части одной даты — все); старше priceStaleDays — stale.
      now (ISO-время) — подсветка новых (Андрей 2026-12-20): файл попал в папку (createdTime) или изменён (modifiedTime)
      не раньше newFileHours (24) часов назад — у строки isNew, новые — в начале списка, подписи — в newLabels.
      Прайс Промстроя — тоже (Андрей 2026-12-21). Без now новых нет */
  function summary(cache, today, cfg, now) {
    cfg = cfg || {};
    var priceDays = cfg.priceStaleDays == null ? 7 : cfg.priceStaleDays;
    var marketDays = cfg.marketStaleDays == null ? 3 : cfg.marketStaleDays;
    var saryarkaDays = cfg.saryarkaStaleDays == null ? 60 : cfg.saryarkaStaleDays;
    var newMs = (cfg.newFileHours == null ? 24 : cfg.newFileHours) * 3600 * 1000, nowMs = now ? Date.parse(now) : NaN;
    var out = { offers: [], mc: [], market: [], ntpz: [], exchange: [], list: [], newLabels: [] };
    var ids = Object.keys(cache || {}).sort(function (a, b) {
      var x = cache[a].name || '', y = cache[b].name || '';
      return x < y ? -1 : x > y ? 1 : 0;
    });
    var mcEntries = [], offerList = [], otherList = [], marketEntries = [], ntpzEntries = [], exchangeList = [], exchangeEntries = [];
    var ntpzDays = cfg.ntpzStaleDays == null ? 3 : cfg.ntpzStaleDays;

    ids.forEach(function (id) {
      var c = cache[id], p = c.result || {}, r = p.result, name = c.name || id;
      var row = { id: id, name: name, label: name, date: dayOf(c.modifiedTime), stale: false, note: null, error: p.error || null,
        isNew: isRecent(c, nowMs, newMs) };
      if (p.kind === 'mc' && r && !p.error) {
        row.label = 'Прайс МС';
        row.date = r.date || row.date;
        row.stale = !!row.date && daysBetween(row.date, today) > priceDays;
        mcEntries.push({ row: row, items: r.items, modified: c.modifiedTime });
        return;
      }
      if (p.kind === 'market' && r && !p.error) {
        row.label = (r.offer ? 'СП ' : 'Прайс ') + (r.supplier || 'Промстрой');
        row.date = r.date || row.date;
        // СП лежит в общей папке — действует, сколько бы ни лежало (правило СП, Андрей 2026-12-16): не «устаревает»
        row.stale = !r.offer && !!row.date && daysBetween(row.date, today) > (r.supplier === 'Сарыарка' ? saryarkaDays : marketDays);
        marketEntries.push({ row: row, result: r });
        return;
      }
      if (p.kind === 'ntpz') row.label = 'Прайс НТПЗ';
      if (p.kind === 'ntpz' && r && !p.error) {
        row.date = r.date || row.date;
        row.stale = !!row.date && daysBetween(row.date, today) > ntpzDays;
        ntpzEntries.push({ row: row, items: r.items });
        return;
      }
      if (p.kind === 'offer' && r && r.parsed) {
        row.label = 'СП ' + (r.supplier || name);
        row.date = r.date || row.date;
        // Файл лежит в общей папке — СП действует, сколько бы оно там ни лежало (Андрей, 2026-12-16): возраст файла
        // его не исключает и не «старит». Срок из шапки истёк — цены остаются в подборе с пометкой expired,
        // предупреждение показывает ядро помощника; убрали из папки — файл исчезает из кеша (plan.drop)
        var validTo = r.period && r.period.to ? r.period.to : null;
        var expired = !!validTo && validTo < today;
        if (expired) row.attention = true;
        if (expired) row.note = 'срок истёк — цены в подборе, подтвердите актуальность у поставщика';
        out.offers = out.offers.concat(withSource(r.items, { type: 'offer', label: row.label, date: row.date, stale: false,
          expired: expired, validTo: validTo, fileId: id, fileName: name, fileUrl: fileUrlOf(id) }));
        offerList.push(row);
        return;
      }
      if (p.kind === 'exchange') {
        row.label = 'Биржа БУТБ' + (r && r.typeLabel ? ': ' + r.typeLabel.toLowerCase() : '');
        // Андрей 2026-12-31: биржа — только из папки «БИРЖЕВЫЕ ТОРГИ» (cfg.exchangeFolderId), остальные копии не в счёт
        if (r && r.ok && cfg.exchangeFolderId && !c.exchange) {
          row.attention = true; row.unused = true; row.date = r.date; row.note = 'биржевой отчёт не в папке «БИРЖЕВЫЕ ТОРГИ» — не учитывается';
        } else if (r && r.ok) {
          row.date = r.date; row.note = 'биржевые торги (' + r.segment + ') — ' +
            (r.type === 'dvp' ? 'только на странице «Биржа БУТБ», отдельно от итогов' : 'ориентир у позиций, в расчёт не идут');
          exchangeEntries.push({ id: id, name: name, createdTime: c.createdTime || c.modifiedTime, report: r });
        }
        exchangeList.push(row);
        return;
      }
      if (p.kind === 'mc') row.label = 'Прайс МС';
      if (p.kind === 'market' && isSaryarkaFile({ name: name })) row.label = 'Прайс Сарыарка';
      if (!row.error) row.error = NOT_PARSED;
      otherList.push(row);
    });

    // В подбор — один файл: с самой свежей датой прайса; при равных датах (МС отдал тот же прайс второй раз) — позже загруженный.
    // Раньше брались все файлы новейшей даты, и повторно скачанный прайс удваивал позиции
    var win = null;
    mcEntries.forEach(function (e) {
      var d = e.row.date || '', w = win && (win.row.date || '');
      if (!win || d > w || (d === w && String(e.modified) > String(win.modified))) win = e;
    });
    mcEntries.forEach(function (e) {
      if (e === win) {
        out.mc = out.mc.concat(markTypos(withSource(e.items, { type: 'mc', label: e.row.label, date: e.row.date, stale: e.row.stale,
          fileId: e.row.id, fileName: e.row.name, fileUrl: fileUrlOf(e.row.id) })));
        if (e.row.stale) e.row.note = 'старый прайс';
        // Файл скачан позже, чем дата прайса внутри: Металл Сервис не выложил новый — менеджер не должен принять 21.12 за ошибку
        else if (e.row.date && dayOf(e.modified) > e.row.date) e.row.note = 'прайс МС от ' + e.row.date.split('-').reverse().slice(0, 2).join('.') + ': новее на сайте МС пока нет';
      } else if ((e.row.date || '') === (win.row.date || '')) {
        e.row.unused = true;
        e.row.note = 'тот же прайс, что в файле новее — не используется';
      } else {
        e.row.unused = true;
        e.row.note = 'есть прайс новее — не используется';
      }
    });

    // Поставщики в Беларуси (Промстрой, Сарыарка) — цены BYN без НДС: свой список, в offers и mc не попадает, в расчёт — только
    // кнопкой (Андрей 2026-12-21). Из нескольких прайсов одного поставщика — самый новый
    var newestMarket = {}, marketTaken = {};
    marketEntries.forEach(function (e) { var l = e.row.label; if (!newestMarket[l] || (e.row.date || '') > newestMarket[l]) newestMarket[l] = e.row.date || ''; });
    marketEntries.forEach(function (e) {
      var notes = [];
      if ((e.row.date || '') === newestMarket[e.row.label] && !marketTaken[e.row.label]) {
        marketTaken[e.row.label] = true;
        out.market = out.market.concat(withSource(e.result.items, { type: 'market', label: e.result.supplier || 'Промстрой', date: e.row.date, stale: e.row.stale,
          terms: e.result.terms || Market && Market.TERMS || null, offer: !!e.result.offer, fileId: e.row.id, fileName: e.row.name, fileUrl: fileUrlOf(e.row.id) }));
        if (e.row.stale) notes.push('устарел — проверьте скрипт Google');
        if (e.result.surchargeNote) { notes.push(e.result.surchargeNote); e.row.attention = true; }
      } else {
        e.row.unused = true;
        notes.push('есть прайс новее — не используется');
      }
      e.row.note = notes.length ? notes.join(' · ') : null;
    });

    // Прайс НТПЗ — альтернатива прайсу МС: свой список, сам в расчёт не идёт. Из нескольких — самый новый
    ntpzEntries.sort(function (a, b) { return (b.row.date || '') < (a.row.date || '') ? -1 : (b.row.date || '') > (a.row.date || '') ? 1 : 0; });
    ntpzEntries.forEach(function (e, i) {
      if (i) { e.row.unused = true; e.row.note = 'есть прайс новее — не используется'; return; }
      out.ntpz = withSource(e.items, { type: 'ntpz', label: 'НТПЗ', date: e.row.date, stale: e.row.stale,
        fileId: e.row.id, fileName: e.row.name, fileUrl: fileUrlOf(e.row.id) });
      if (e.row.stale) e.row.note = 'устарел — проверьте скрипт Google';
    });

    out.exchange = exchangeItems(exchangeEntries, today, cfg);

    // Несколько файлов СП одного поставщика — снабжение забыло убрать старый: просим оставить один
    var bySupplier = {};
    offerList.forEach(function (row) { bySupplier[row.label] = (bySupplier[row.label] || 0) + 1; });
    offerList.forEach(function (row) {
      if (bySupplier[row.label] < 2) return;
      var dup = 'несколько файлов ' + row.label + ' — оставьте один';
      row.note = row.note ? row.note + ' · ' + dup : dup;
      row.attention = true;
    });

    // Группа блока «Источники цен» и «красное»: проблема — не разобран, либо действующий файл устарел или требует действия
    var tag = function (group) { return function (r) { r.group = group; }; };
    mcEntries.forEach(function (e) { e.row.group = 'mc'; });
    marketEntries.forEach(function (e) { e.row.group = e.result.offer ? 'sp' : 'suppliers'; });
    ntpzEntries.forEach(function (e) { e.row.group = 'suppliers'; });
    offerList.forEach(tag('sp'));
    exchangeList.forEach(tag('exchange'));
    otherList.forEach(tag('other'));

    var all = mcEntries.map(function (e) { return e.row; }).concat(marketEntries.map(function (e) { return e.row; }), ntpzEntries.map(function (e) { return e.row; }), offerList, exchangeList, otherList);
    out.list = all.filter(function (r) { return r.isNew; }).concat(all.filter(function (r) { return !r.isNew; }));
    out.list.forEach(function (r) { r.problem = !!r.error || !!r.attention || (r.stale && !r.unused); });
    out.newLabels = out.list.filter(function (r) { return r.isNew; }).map(function (r) { return r.label; });
    return out;
  }

  /** Строки summary().list → группы блока «Источники цен» (Андрей 2027-01-02: список в строку на группу, файлы по клику):
      [{ key, title, rows (неиспользуемые в конце), used (идут в дело), problems, isNew, latest (самая свежая дата used) }] */
  var GROUPS = [['mc', 'Металл Сервис'], ['suppliers', 'Поставщики'], ['sp', 'Спецпредложения'], ['exchange', 'Биржа БУТБ'], ['other', 'Не разобрано']];
  function groups(list) {
    return GROUPS.map(function (g) {
      var rows = list.filter(function (r) { return r.group === g[0]; });
      rows = rows.filter(function (r) { return !r.unused; }).concat(rows.filter(function (r) { return r.unused; }));
      var used = rows.filter(function (r) { return !r.unused && !r.error; });
      return { key: g[0], title: g[1], rows: rows, used: used,
        problems: rows.filter(function (r) { return r.problem; }),
        isNew: rows.some(function (r) { return r.isNew; }),
        latest: used.reduce(function (d, r) { return (r.date || '') > d ? r.date : d; }, '') };
    }).filter(function (g) { return g.rows.length; });
  }

  // Файл попал в папку или изменён не раньше newMs рабочего времени назад (время из будущего — часы компьютера отстают — тоже новое).
  // Суббота и воскресенье не считаются (Андрей 2026-12-20): СП, положенное в пятницу в 15:00, новое до понедельника 15:00
  function isRecent(c, nowMs, newMs) {
    if (isNaN(nowMs)) return false;
    var t = Math.max(Date.parse(c.createdTime) || 0, Date.parse(c.modifiedTime) || 0);
    return t > 0 && workingMs(t, nowMs, newMs) <= newMs;
  }

  // Сколько прошло от from до to без суббот и воскресений (по местным часам). Считает по дням и бросает,
  // как только перевалило за limit: старые файлы не гоняют цикл через месяцы
  function workingMs(from, to, limit) {
    var sum = 0, cur = from;
    while (cur < to && sum <= limit) {
      var d = new Date(cur), next = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime();
      var end = Math.min(next, to), day = d.getDay();
      if (day !== 0 && day !== 6) sum += end - cur;
      cur = end;
    }
    return sum;
  }

  function two(n) { return (n < 10 ? '0' : '') + n; }
  function localDay(d) { return d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate()); }

  /** Когда браузер последний раз сверялся с папкой: syncedAt и now — ISO-время, cfg.sourcesStaleHours,
      hasFiles — загружено ли что-нибудь → { text, stale, warning }. Кеш у каждого менеджера свой и
      обновляется по кнопке: без этой пометки двое могут считать по разным версиям прайса и не знать */
  function freshness(syncedAt, now, cfg, hasFiles) {
    var hours = (cfg && cfg.sourcesStaleHours) || 12;
    var button = ' — нажмите «Войти через Google и обновить» перед расчётом';
    if (!syncedAt) {
      if (!hasFiles) return { text: null, stale: false, warning: null };
      return { text: 'Время обновления неизвестно', stale: true, warning: 'Неизвестно, когда источники цен обновлялись' + button };
    }
    var s = new Date(syncedAt), n = new Date(now);
    var yesterday = new Date(n.getFullYear(), n.getMonth(), n.getDate() - 1);
    var day = localDay(s) === localDay(n) ? 'сегодня' : localDay(s) === localDay(yesterday) ? 'вчера'
      : two(s.getDate()) + '.' + two(s.getMonth() + 1);
    var when = day + ' в ' + two(s.getHours()) + ':' + two(s.getMinutes());
    var stale = n - s > hours * 3600 * 1000;
    return { text: 'Обновлено ' + when, stale: stale,
      warning: stale ? 'Источники цен не обновлялись больше ' + hours + ' ч (обновлено ' + when + ')' + button : null };
  }

  /** Сколько файлов кеша разобрано прежней версией разбора и что сказать менеджеру (их позиции могут не находиться). */
  function outdated(cache) {
    var n = Object.keys(cache || {}).filter(function (id) { return cache[id].parser !== PARSER_VERSION; }).length;
    var d = n % 10, h = n % 100, word = d === 1 && h !== 11 ? 'файл' : d >= 2 && d <= 4 && (h < 12 || h > 14) ? 'файла' : 'файлов';
    return { count: n, warning: n ? 'Файлы цен разобраны прежней версией помощника (' + n + ' ' + word + ') — нажмите «Войти через Google и обновить», иначе позиции из них могут не находиться или считаться неверно' : null };
  }

  var api = { markExchange: markExchange, markTypos: markTypos, MC_VERSION: MC_VERSION, withMcArchive: withMcArchive, mergeFolders: mergeFolders, plan: plan, planArchive: planArchive, parseFile: parseFile, summary: summary, groups: groups, freshness: freshness, outdated: outdated, PARSER_VERSION: PARSER_VERSION, NOT_PARSED: NOT_PARSED };
  if (isNode) module.exports = api;
  else root.SourcesCore = api;
})(this);
