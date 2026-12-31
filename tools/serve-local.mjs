// Локальный запуск проекта в браузере — посмотреть ветку вживую, не выкладывая её на сайт.
//
//   node tools/serve-local.mjs                         — обычный запуск: цены читаются из общей папки Google Диска
//                                                       (нужен вход Google; адрес http://localhost:8080 должен быть
//                                                       в «Authorized JavaScript origins» клиента, см. docs/google-drive-setup.md)
//   node tools/serve-local.mjs --samples <папка>       — без Google: цены берутся из файлов папки с образцами
//                                                       (СП и прайс МС, подпапки «заявки» пропускаются)
//   --port 8081                                        — другой порт (адрес в Google тогда тоже другой)
//
// Сервер слушает только 127.0.0.1: в папке с образцами — цены поставщиков, наружу они не уходят. Отдаёт только файлы
// проекта верхнего уровня (страницы, скрипты, логотип) и не даёт браузеру кешировать: после правки — обновить страницу.
// История и память цен локальной копии лежат в браузере под адресом localhost и с рабочим сайтом не смешиваются.
import http from 'node:http';
import { readFile, readdir, stat } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join, extname, relative, resolve } from 'node:path';

const require = createRequire(import.meta.url);
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const HOST = '127.0.0.1';

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.png': 'image/png',
  '.css': 'text/css; charset=utf-8', '.ico': 'image/x-icon', '.svg': 'image/svg+xml', '.gz': 'application/octet-stream',
  '.mjs': 'text/javascript; charset=utf-8', '.wasm': 'application/wasm',
  '.json': 'application/json; charset=utf-8' };
// Только файл верхнего уровня с простым именем (и файлы распознавания из vendor/tesseract, vendor/pdfjs, vendor/pdfjs/wasm):
// .git, tests, tools, docs, .md и выход из папки не пройдут
const SAFE_PATH = /^\/(?:vendor\/(?:tesseract|pdfjs|pdfjs\/wasm)\/)?[A-Za-z0-9_-][A-Za-z0-9._-]*$/;

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** Текст первой страницы PDF (прайс НТПЗ) — тем же pdf.js, что в браузере; рисование в Node не нужно, поэтому заглушки */
async function readPdf(u8, all) {
  for (const name of ['DOMMatrix', 'Path2D', 'ImageData']) globalThis[name] ??= class {};
  const pdfjs = await import(pathToFileURL(join(ROOT, 'vendor/pdfjs/pdf.min.mjs')).href);
  pdfjs.GlobalWorkerOptions.workerSrc = pathToFileURL(join(ROOT, 'vendor/pdfjs/pdf.worker.min.mjs')).href;
  const doc = await pdfjs.getDocument({ data: u8.slice(), isEvalSupported: false }).promise;
  const pages = [];
  for (let i = 1; i <= (all ? doc.numPages : 1); i++) pages.push((await (await doc.getPage(i)).getTextContent()).items);
  await doc.destroy();
  return all ? pages : pages[0];
}

/** Все Excel, zip и прайс НТПЗ (PDF) из папки образцов (рекурсивно), кроме папок «заявки» — заявки менеджеров источником цен не бывают */
async function sampleFiles(dir) {
  const out = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, e.name);
    if (e.isDirectory()) { if (!/заявк/i.test(e.name)) out.push(...await sampleFiles(path)); }
    else if (/\.(xls|xlsx|zip)$|(?:нтпз|ntpz|сарыарка|saryarka)[^\\/]*\.pdf$/i.test(e.name)) out.push(path);
  }
  return out;
}

/** Образцы → { summary: то, что отдаёт SourcesCore.summary, archive: архив прайсов МС для страницы динамики } —
    разобрано тем же кодом, что и в страницах. Ссылок на Диск у образцов нет */
async function samplesData(dir) {
  const Sources = require(join(ROOT, 'sources-core.js'));
  const Dynamics = require(join(ROOT, 'dynamics-core.js'));
  const cache = {};
  let n = 0;
  for (const path of await sampleFiles(dir)) {
    const name = path.split(/[\\/]/).pop();
    const result = await Sources.parseFile(name, new Uint8Array(await readFile(path)), { readPdf });
    cache['sample' + n++] = { name, modifiedTime: (await stat(path)).mtime.toISOString(), result };
  }
  const now = new Date(), two = (x) => String(x).padStart(2, '0');
  const summary = Sources.summary(cache, `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`, {}, now.toISOString());
  const noLink = new Map();
  for (const key of ['offers', 'mc', 'ntpz', 'market']) {
    summary[key] = summary[key].map((it) => {
      if (!noLink.has(it.source)) noLink.set(it.source, { ...it.source, fileUrl: null });
      return { ...it, source: noLink.get(it.source) };
    });
  }
  const archive = {};
  for (const [id, c] of Object.entries(cache)) {
    if (c.result.kind !== 'mc' || !/\.zip$/i.test(c.name)) continue;
    const r = c.result.result;
    archive[id] = { name: c.name, modifiedTime: c.modifiedTime, parser: Sources.PARSER_VERSION, date: r ? r.date : null,
      items: r ? Dynamics.compact(r.items) : [], error: c.result.error };
  }
  // Биржевые отчёты БУТБ из образцов — для exchange.html (в том же виде, что архив страницы в IndexedDB)
  const exchange = {};
  for (const [id, c] of Object.entries(cache)) {
    if (c.result.kind !== 'exchange') continue;
    exchange[id] = { name: c.name, modifiedTime: c.modifiedTime, createdTime: c.modifiedTime, user: null, report: c.result.result };
  }
  // Кеш помощника из образцов — для control.html (тот же вид, что запись cache.v2 в IndexedDB)
  const control = { files: {}, syncedAt: new Date().toISOString() };
  for (const [id, c] of Object.entries(cache)) control.files[id] = { exchange: c.result.kind === 'exchange', name: c.name, modifiedTime: c.modifiedTime, createdTime: c.modifiedTime, parser: Sources.PARSER_VERSION, result: c.result };
  return { summary, archive, exchange, control };
}

function banner(dir) {
  return '<div style="position:fixed;left:0;right:0;bottom:0;z-index:99999;padding:6px 12px;background:#FFF4D6;color:#5C4300;' +
    'border-top:2px solid #B42318;font:600 13px system-ui,sans-serif">ЛОКАЛЬНЫЙ ЗАПУСК · цены из образцов «' + esc(dir) +
    '», а не из общей папки Диска · это не рабочая версия</div>';
}

/** Запуск сервера. port: 0 — любой свободный. samples — папка с образцами (режим без Google). → { port, host, close } */
export async function start({ port = 8080, samples = null } = {}) {
  const data = samples ? await samplesData(samples) : null;
  const server = http.createServer(async (req, res) => {
    const send = (code, body, headers = {}) => {
      res.writeHead(code, { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers });
      res.end(body);
    };
    try {
      let path;
      try { path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname); } catch { return send(400, 'Bad request'); }
      if (path === '/') return send(302, '', { Location: '/helper.html' });
      if (data && path === '/__samples.js') {
        return send(200, 'window.__SRC=' + JSON.stringify(data.summary) + ';', { 'Content-Type': TYPES['.js'] });
      }
      if (data && path === '/__dynamics.js') {
        return send(200, 'window.__ARCHIVE=' + JSON.stringify(data.archive) + ';', { 'Content-Type': TYPES['.js'] });
      }
      if (data && path === '/__control.js') {
        return send(200, 'window.__CONTROL_CACHE=' + JSON.stringify(data.control) + ';', { 'Content-Type': TYPES['.js'] });
      }
      if (data && path === '/__exchange.js') {
        return send(200, 'window.__EXCHANGE=' + JSON.stringify(data.exchange) + ';', { 'Content-Type': TYPES['.js'] });
      }
      if (!SAFE_PATH.test(path) || !TYPES[extname(path)]) return send(404, 'Not found');
      let body = await readFile(join(ROOT, path));
      if (data && path === '/helper.html') {
        // Образцы вместо Диска: данные подключаются до ядра помощника, SourcesCore.summary отдаёт их, плашка не даёт спутать с рабочей
        body = body.toString('utf8')
          .replace(/<script src="helper-core\.js(?:\?v=[0-9a-f]+)?"><\/script>/, (tag) => '<script src="/__samples.js"></script>' +
            '<script>SourcesCore.summary=function(){return window.__SRC;};</script>\n' + tag)
          .replace(/<body[^>]*>/, (m) => m + banner(samples));
      }
      if (data && path === '/suppliers.html') {
        body = body.toString('utf8')
          .replace(/<script src="compare-core\.js[^"]*"><\/script>/, (m) => '<script src="/__samples.js"></script><script>SourcesCore.summary=function(){return window.__SRC;};</script>\n' + m)
          .replace(/<body[^>]*>/, (m) => m + banner(samples));
      }
      if (data && path === '/dynamics.html') {
        // Архив прайсов МС из образцов — до ядра динамики; страница берёт его вместо IndexedDB
        body = body.toString('utf8')
          .replace(/<script src="dynamics-core\.js[^"]*"><\/script>/, (m) => '<script src="/__dynamics.js"></script>\n' + m)
          .replace(/<body[^>]*>/, (m) => m + banner(samples));
      }
      if (data && path === '/control.html') {
        body = body.toString('utf8')
          .replace(/<script src="control-core\.js[^"]*"><\/script>/, (m) => '<script src="/__control.js"></script>\n' + m)
          .replace(/<body[^>]*>/, (m) => m + banner(samples));
      }
      if (data && path === '/exchange.html') {
        // Биржевые отчёты из образцов — до кода страницы; страница берёт их вместо IndexedDB
        body = body.toString('utf8')
          .replace(/<script src="drive\.js[^"]*"><\/script>/, (m) => m + '\n<script src="/__exchange.js"></script>')
          .replace(/<body[^>]*>/, (m) => m + banner(samples));
      }
      return send(200, body, { 'Content-Type': TYPES[extname(path)] });
    } catch (e) {
      return send(e.code === 'ENOENT' ? 404 : 500, e.code === 'ENOENT' ? 'Not found' : 'Server error');
    }
  });
  await new Promise((ok, fail) => { server.once('error', fail); server.listen(port, HOST, ok); });
  return { port: server.address().port, host: HOST, close: () => server.close() };
}

// Запуск из командной строки
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const arg = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : null; };
  const port = Number(arg('--port') || 8080), samples = arg('--samples');
  let branch = '?';
  try { branch = execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: ROOT }).toString().trim(); } catch { /* без git */ }
  try {
    const srv = await start({ port, samples: samples ? resolve(samples) : null });
    console.log(`\nПомощник запущен: http://localhost:${srv.port}/helper.html`);
    console.log(`Ветка: ${branch}${branch === 'main' ? ' (это рабочая ветка)' : ''}`);
    console.log(samples ? `Режим: образцы из ${resolve(samples)} (без входа в Google)`
      : `Режим: общая папка Google Диска — нажмите «Войти через Google и обновить». Адрес http://localhost:${srv.port} должен быть в Google Cloud (docs/google-drive-setup.md)`);
    console.log('Слушает только этот компьютер. Остановить: Ctrl+C\n');
  } catch (e) {
    console.error(e.code === 'EADDRINUSE' ? `Порт ${port} занят — запустите с другим: --port ${port + 1}` : 'Не запустилось: ' + e.message);
    process.exit(1);
  }
}
