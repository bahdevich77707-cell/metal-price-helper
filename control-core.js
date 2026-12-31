/* «Контроль системы» (Андрей 2026-12-24): одна страница, где видно, что не загрузилось, где ошибки и кто не загружает —
   снабжение не положило прайс МС, сотрудник не загрузил биржу, скрипт Google перестал скачивать ПСМ или НТПЗ.
   Решения без сети и DOM: build(вход) → { rows, problems, summary, note }. Строка — источник: кто загружает (who), статус
   (ok / info / warn / error), факты (последний файл, кто и когда положил, дата данных), что не так (text) и что делать (todo).
   Сроки — из настроек: прайс МС и биржа — не старше controlMcWorkdays / controlExchangeWorkdays рабочих дней; ПСМ, НТПЗ, Сарыарка —
   marketStaleDays / ntpzStaleDays / saryarkaStaleDays календарных (скрипт не кладёт файл, если прайс у поставщика не менялся, поэтому
   «нет файла за сегодня» — не поломка). Дни и время — по Минску (UTC+3, без перехода). Браузер: window.ControlCore; Node: module.exports. */
(function (root) {
  'use strict';

  var MINSK_MS = 3 * 3600 * 1000, DAY = 86400000;

  function minskDay(iso) { var t = Date.parse(iso || ''); return isNaN(t) ? null : new Date(t + MINSK_MS).toISOString().slice(0, 10); }
  function minskTime(iso) { var t = Date.parse(iso || ''); if (isNaN(t)) return ''; var s = new Date(t + MINSK_MS).toISOString(); return s.slice(8, 10) + '.' + s.slice(5, 7) + ' ' + s.slice(11, 16); }
  function ru(iso) { return iso ? iso.slice(8, 10) + '.' + iso.slice(5, 7) : '—'; }
  function dayNo(iso) { return Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / DAY; }
  function daysBetween(a, b) { return dayNo(b) - dayNo(a); }
  function isWorkday(iso) { var w = new Date(dayNo(iso) * DAY).getUTCDay(); return w !== 0 && w !== 6; }
  /** n рабочих дней назад от дня (сам день не считается) */
  function workdaysBack(iso, n) {
    var d = iso;
    for (var k = 0; k < n;) { d = new Date((dayNo(d) - 1) * DAY).toISOString().slice(0, 10); if (isWorkday(d)) k++; }
    return d;
  }

  function ext(name) { var m = /\.([a-z0-9]+)$/i.exec(String(name || '')); return m ? m[1].toLowerCase() : ''; }
  var IS = {
    mc: function (n) { return ext(n) === 'zip' && /metserv|металл\s*сервис/i.test(n); },
    psm: function (n) { return /промстрой|psmet/i.test(n) && /^xlsx?$/.test(ext(n)); },
    ntpz: function (n) { return ext(n) === 'pdf' && /нтпз|ntpz/i.test(n); },
    saryarka: function (n) { return ext(n) === 'pdf' && /сары-?\s?арка|saryarka/i.test(n); },
    source: function (n) { return /^(xlsx?|zip|pdf)$/.test(ext(n)); }
  };

  var WHO = {
    mc: 'снабжение, вручную', archive: 'скрипт Google, каждые 10 минут', psm: 'скрипт Google, раз в час по рабочим дням',
    ntpz: 'скрипт Google, раз в час по рабочим дням', saryarka: 'скрипт Google', exchange: 'сотрудник, вручную (страница «Биржа БУТБ»)',
    offers: 'снабжение, вручную', errors: 'помощник при обновлении'
  };

  function row(id, title, who) { return { id: id, title: title, who: who, status: 'ok', facts: [], text: '', todo: '' }; }
  function set(r, status, text, todo) { r.status = status; r.text = text; r.todo = todo || ''; return r; }

  /** Вход: { files: список папки (Drive.list) или null — не читали, archive: список архива МС или null, archiveError, cache: кеш помощника
      { id: { name, modifiedTime, createdTime, parser, result: { kind, result, error } } }, parserVersion, today, now, cfg, syncedAt } */
  function build(input) {
    var cfg = input.cfg || {}, today = input.today, now = input.now;
    var cache = input.cache || {}, files = input.files, pv = input.parserVersion;
    var byId = {};
    (files || []).forEach(function (f) { byId[f.id] = f; });
    // Записи: файл папки (если читали) + его разбор помощником. Папку не читали — что знает кеш помощника
    var entries = files ? files.filter(function (f) { return !f.archive; }).map(function (f) {
      var c = cache[f.id];
      var fresh = c && c.parser === pv && c.modifiedTime === f.modifiedTime ? c.result : null;
      return { id: f.id, name: f.name, created: f.createdTime || f.modifiedTime, user: f.user || null, md5: f.md5 || null, parsed: fresh, inCache: !!c, folder: f.folder || null, exchange: !!f.exchange };
    }) : Object.keys(cache).map(function (id) {
      var c = cache[id];
      return { id: id, name: c.name, created: c.createdTime || c.modifiedTime, user: null, md5: null, parsed: c.result || null, inCache: true, exchange: !!c.exchange };
    });
    var newest = function (list) { return list.reduce(function (b, e) { return !b || String(e.created) > String(b.created) ? e : b; }, null); };
    var fileFact = function (r, e) {
      if (!e) return;
      r.facts.push('последний файл: ' + e.name + ', ' + minskTime(e.created) + (e.user ? ' · положил: ' + (e.user.name || e.user.email) : '') + (e.folder ? ' · папка: ' + e.folder : ''));
    };
    var dataOf = function (e) { return e && e.parsed && e.parsed.result && e.parsed.result.date || null; };
    var dateInName = function (e) { var m = e && /(\d{4})-(\d{2})-(\d{2})/.exec(e.name); return m ? m[0] : null; };
    var rows = [];

    // Архивация: прежние прайсы поставщика не должны оставаться в рабочих папках. Без списка папки (по кешу) не судим
    var lingering = function (r, is, last) {
      if (!files || !last) return;
      var old = entries.filter(function (e) { return is(e.name) && e.id !== last.id; });
      r.facts.push(old.length ? 'архивация: в рабочих папках остались прежние — ' + old.map(function (e) { return e.name; }).join(', ') : 'архивация: прежних прайсов в рабочих папках нет');
      if (old.length && r.status === 'ok') set(r, 'info', r.text + '; прежние прайсы не убраны в архив (' + old.length + ')', 'проверить «Выполнения» скрипта Google или перенести в «АРХИВ ПРАЙСОВ» вручную');
    };

    // Прайс МС: снабжение кладёт metserv.zip каждый рабочий день
    var mcRow = row('mc', 'Прайс Металл Сервиса', WHO.mc);
    var mcList = entries.filter(function (e) { return IS.mc(e.name); }), mcLast = newest(mcList);
    var mcNeed = workdaysBack(today, cfg.controlMcWorkdays == null ? 1 : cfg.controlMcWorkdays);
    fileFact(mcRow, mcLast);
    if (!mcLast) set(mcRow, 'error', 'в общей папке нет прайса МС (metserv.zip)', 'снабжению — скачать прайс на mc.ru и положить в общую папку');
    else if (!mcLast.parsed) set(mcRow, 'warn', 'последний прайс ещё не разобран помощником', 'открыть помощник и нажать «Войти через Google и обновить»');
    else if (mcLast.parsed.error) set(mcRow, 'error', 'прайс не разобран: ' + mcLast.parsed.error, 'снабжению — скачать прайс заново; не поможет — написать Андрею');
    else {
      var mcDate = dataOf(mcLast);
      mcRow.facts.push('прайс от ' + ru(mcDate));
      if (mcDate && mcDate < mcNeed) {
        if (minskDay(mcLast.created) >= mcNeed) set(mcRow, 'info', 'файл скачан ' + ru(minskDay(mcLast.created)) + ', а внутри прайс от ' + ru(mcDate) + ' — Металл Сервис новее не выложил', 'ничего: снабжение файл обновляет');
        else set(mcRow, 'warn', 'прайс от ' + ru(mcDate) + ' — новее в папке нет, а ждём не старше ' + ru(mcNeed), 'снабжению — положить свежий прайс МС в общую папку');
      } else set(mcRow, 'ok', 'прайс от ' + ru(mcDate));
    }
    if (files && mcList.length > 1) mcRow.facts.push('прайсов МС в рабочих папках: ' + mcList.length + ' — старые убирает скрипт архива');
    rows.push(mcRow);

    // Архив прайсов МС: скрипт копирует каждый новый metserv.zip — проверка по MD5 последнего прайса папки
    var arRow = row('mc-archive', 'Архив прайсов МС', WHO.archive);
    if (!cfg.mcArchiveFolderId) set(arRow, 'info', 'архив не настроен (mcArchiveFolderId в настройках)', 'настроить по docs/mc-archive-setup.md — иначе старые прайсы МС теряются');
    else if (input.archiveError) set(arRow, 'error', 'архив не прочитался: ' + input.archiveError, 'попросить владельца архива дать вам просмотр');
    else if (!files || !input.archive) set(arRow, 'info', 'папка не проверялась — войдите, чтобы сверить архив', '');
    else if (!mcLast) set(arRow, 'info', 'в папке нет прайса МС — копировать нечего', '');
    else {
      arRow.facts.push('файлов в архиве: ' + input.archive.length);
      var copied = input.archive.some(function (a) { return a.md5 && a.md5 === mcLast.md5; });
      var minutes = (Date.parse(now) - Date.parse(mcLast.created)) / 60000;
      if (copied) set(arRow, 'ok', 'копия последнего прайса в архиве есть');
      else if (minutes < 30) set(arRow, 'info', 'прайс положен ' + Math.round(minutes) + ' мин назад — скрипт скопирует в ближайшие минуты', '');
      else set(arRow, 'warn', 'копии последнего прайса (' + mcLast.name + ') в архиве нет', 'проверить скрипт Google архива: «Триггеры» и «Выполнения» (docs/mc-archive-setup.md)');
    }
    rows.push(arRow);

    // Поставщики РБ и НТПЗ — скрипты Google; старше срока — скрипт не приносит или поставщик не обновлял
    [['psm', 'Прайс Промстроя (ПСМ)', cfg.marketStaleDays == null ? 3 : cfg.marketStaleDays, 'psmet.by', 'psmet-setup'],
      ['ntpz', 'Прайс НТПЗ', cfg.ntpzStaleDays == null ? 3 : cfg.ntpzStaleDays, 'ntpz.ru', 'ntpz-setup'],
      ['saryarka', 'Прайс Сарыарки', cfg.saryarkaStaleDays == null ? 60 : cfg.saryarkaStaleDays, 'saryarka.by', 'saryarka-setup']].forEach(function (s) {
      var r = row(s[0], s[1], WHO[s[0]]), last = newest(entries.filter(function (e) { return IS[s[0]](e.name); }));
      fileFact(r, last);
      if (!last) { rows.push(set(r, 'error', 'файлов в папке нет', 'проверить скрипт Google: «Триггеры» и «Выполнения» (docs/' + s[4] + '.md)')); return; }
      if (last.parsed && last.parsed.error) { rows.push(set(r, 'error', 'файл не разобран: ' + last.parsed.error, 'открыть файл; поставщик мог поменять вид прайса — написать Андрею')); return; }
      var d = dataOf(last) || dateInName(last) || minskDay(last.created), age = daysBetween(d, today);
      r.facts.push('прайс от ' + ru(d));
      if (age > s[2]) set(r, 'warn', 'прайс от ' + ru(d) + ' — старше ' + s[2] + ' дн.', 'проверить на ' + s[3] + ', обновлял ли поставщик прайс; если да — скрипт Google: «Триггеры» и «Выполнения» (docs/' + s[4] + '.md)');
      else set(r, 'ok', 'прайс от ' + ru(d));
      lingering(r, IS[s[0]], last);
      rows.push(r);
    });

    // Биржа БУТБ: сотрудник загружает два отчёта за каждый торговый день
    var exRow = row('exchange', 'Биржа БУТБ', WHO.exchange);
    var exAll = entries.filter(function (e) { return e.parsed && e.parsed.kind === 'exchange'; });
    var exList = exAll.filter(function (e) { return !cfg.exchangeFolderId || e.exchange; });
    var stray = exAll.filter(function (e) { return exList.indexOf(e) < 0; });
    var exBad = exList.filter(function (e) { return !(e.parsed.result && e.parsed.result.ok); });
    var exNeed = workdaysBack(today, cfg.controlExchangeWorkdays == null ? 1 : cfg.controlExchangeWorkdays);
    var lastOf = function (type) { return exList.filter(function (e) { return e.parsed.result && e.parsed.result.ok && e.parsed.result.type === type; })
      .reduce(function (b, e) { return !b || e.parsed.result.date > b ? e.parsed.result.date : b; }, null); };
    var bm = lastOf('bm'), res = lastOf('results');
    fileFact(exRow, newest(exList));
    exRow.facts.push('сводка BM: ' + ru(bm) + ' · итоги: ' + ru(res));
    var lack = [];
    if (!bm || bm < exNeed) lack.push('нет сводки BM (от 20 т) за ' + ru(exNeed));
    if (!res || res < exNeed) lack.push('нет итогов (до 20 т) за ' + ru(exNeed));
    if (exBad.length) set(exRow, 'error', 'не приняты: ' + exBad.map(function (e) { return e.name + ' — ' + e.parsed.error; }).join('; ') + (lack.length ? '; ' + lack.join(', ') : ''), 'открыть «Биржа БУТБ» → «Загрузка и журнал», проверить файл и загрузить верный');
    else if (lack.length) set(exRow, 'warn', lack.join(', '), 'сотруднику — скачать отчёты с сайта БУТБ и загрузить на странице «Биржа БУТБ»; если ' + ru(exNeed) + ' был праздник — всё в порядке');
    else set(exRow, 'ok', 'отчёты за ' + ru(bm) + ' загружены');
    if (stray.length) {
      var where = 'не в папке «БИРЖЕВЫЕ ТОРГИ», не учитываются: ' + stray.map(function (e) { return e.name; }).join(', ');
      if (exRow.status === 'ok') set(exRow, 'warn', where, 'перенести эти файлы в папку «БИРЖЕВЫЕ ТОРГИ»');
      else { exRow.text += '; ' + where; exRow.todo += '; файлы мимо папки — перенести в «БИРЖЕВЫЕ ТОРГИ»'; }
    }
    rows.push(exRow);

    // Спецпредложения: срок истёк, два файла одного поставщика
    var spRow = row('offers', 'Спецпредложения (СП)', WHO.offers);
    var offers = entries.filter(function (e) { var p = e.parsed, r = p && p.result; return !!r && !p.error && (p.kind === 'offer' && r.parsed || p.kind === 'market' && r.offer); });
    spRow.facts.push('файлов СП: ' + offers.length);
    offers.forEach(function (e) {
      var res = e.parsed.result, to = res.period && res.period.to;
      spRow.facts.push((res.supplier || 'поставщик не указан') + ': ' + e.name + (res.date ? ', от ' + ru(res.date) : '') +
        (to ? (to < today ? ', срок истёк ' : ', действует до ') + ru(to) : '') + ', положен ' + minskTime(e.created) + (e.folder ? ' · папка: ' + e.folder : ''));
    });
    var expired = offers.filter(function (e) { var p = e.parsed.result.period; return p && p.to && p.to < today; });
    var bySup = {};
    offers.forEach(function (e) { var s = e.parsed.result.supplier || e.name; bySup[s] = (bySup[s] || 0) + 1; });
    var dups = Object.keys(bySup).filter(function (s) { return bySup[s] > 1; });
    var spWarn = [];
    if (expired.length) spWarn.push('срок истёк: ' + expired.map(function (e) { return e.name; }).join(', '));
    if (dups.length) spWarn.push(dups.map(function (s) { return s + ' — ' + bySup[s] + ' файла'; }).join(', '));
    if (spWarn.length) set(spRow, 'warn', spWarn.join('; '), 'снабжению — подтвердить цены у поставщика или убрать старое СП из папки; из двух файлов одного поставщика оставить один');
    else set(spRow, offers.length ? 'ok' : 'info', offers.length ? 'все СП действуют' : 'СП в папке нет');
    rows.push(spRow);

    // Ошибки разбора и файлы, которые помощник ещё не разбирал
    var errRow = row('errors', 'Ошибки разбора файлов', WHO.errors);
    var broken = entries.filter(function (e) { return e.parsed && e.parsed.error && e.parsed.kind !== 'exchange' && !IS.mc(e.name) && !IS.psm(e.name) && !IS.ntpz(e.name) && !IS.saryarka(e.name); });
    // Старые прайсы МС, ПСМ, НТПЗ, Сарыарки помощник не разбирает намеренно (нужен только последний) — их свежесть проверяют свои строки
    var ownRow = function (n) { return IS.mc(n) || IS.psm(n) || IS.ntpz(n) || IS.saryarka(n); };
    var pending = files ? entries.filter(function (e) { return !e.parsed && IS.source(e.name) && !ownRow(e.name); }) : [];
    var errText = [];
    if (broken.length) errText.push(broken.map(function (e) { return e.name + ' — ' + e.parsed.error; }).join('; '));
    if (pending.length) errText.push('не разобраны помощником: ' + pending.map(function (e) { return e.name; }).join(', '));
    if (broken.length) set(errRow, 'error', errText.join('; '), 'файл «не разобран» — прислать Андрею как образец или убрать из папки; новые файлы — открыть помощник и нажать «Войти через Google и обновить»');
    else if (pending.length) set(errRow, 'warn', errText.join('; '), 'открыть помощник и нажать «Войти через Google и обновить»');
    else set(errRow, 'ok', 'все файлы разобраны');
    rows.push(errRow);

    var rank = { error: 0, warn: 1, info: 2, ok: 3 };
    rows = rows.map(function (r, i) { r.order = i; return r; }).sort(function (a, b) { return rank[a.status] - rank[b.status] || a.order - b.order; });
    rows.forEach(function (r) { delete r.order; });
    var bad = rows.filter(function (r) { return r.status === 'error' || r.status === 'warn'; });
    var n = bad.length, word = n % 10 === 1 && n % 100 !== 11 ? 'проблема' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? 'проблемы' : 'проблем';
    var notes = [];
    if (!files) notes.push('папка не проверялась — показан последний разбор помощника на этом устройстве; войдите, чтобы увидеть новые и пропавшие файлы');
    var hours = cfg.sourcesStaleHours == null ? 12 : cfg.sourcesStaleHours;
    if (input.syncedAt && Date.parse(now) - Date.parse(input.syncedAt) > hours * 3600000) notes.push('помощник на этом устройстве обновлялся ' + minskTime(input.syncedAt) + ' — разбор файлов может быть старым');
    return { rows: rows, problems: n,
      summary: n ? n + ' ' + word + ': ' + bad.map(function (r) { return r.title; }).join(', ') : 'Всё загружено вовремя',
      note: notes.join('; ') || null };
  }

  var api = { build: build, workdaysBack: workdaysBack, minskDay: minskDay };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ControlCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
