// Номера версий своих файлов: `node tools/stamp-versions.mjs` перед выкладкой (сторож — tests/file-versions.test.mjs).
// У каждого <script src="x.js"> в helper.html и calc.html — «?v=» и хеш содержимого файла: новая страница всегда берёт
// новые файлы, а не те, что браузер держит в кеше (GitHub Pages разрешает кеш на 10 минут). Версия страницы — хеш helper.html
// (в нём уже все номера файлов) — в <meta name="app-version"> и в version.json: страница сверяет их и обновляется сама.
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const ROOT = new URL('../', import.meta.url);
const hash = (s) => createHash('sha1').update(s).digest('hex').slice(0, 10);
const META = /<meta name="app-version" content="[0-9a-f]*">/;

export function stampScripts(html) {
  return html.replace(/(<script[^>]*src=")([^"?]+)(?:\?v=[0-9a-f]*)?(")/g, (m, a, file, b) =>
    /^(https?:)?\/\//.test(file) ? m : a + file + '?v=' + hash(readFileSync(new URL(file, ROOT))) + b);
}

export function stampPage(html) {
  let out = stampScripts(html);
  if (!META.test(out)) out = out.replace(/(<meta name="robots"[^>]*>)/, '$1\n<meta name="app-version" content="">');
  const version = hash(out.replace(META, '<meta name="app-version" content="">'));
  return { html: out.replace(META, '<meta name="app-version" content="' + version + '">'), version };
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const calc = new URL('calc.html', ROOT), helper = new URL('helper.html', ROOT);
  writeFileSync(calc, stampScripts(readFileSync(calc, 'utf8')));
  for (const page of ['dynamics.html', 'suppliers.html', 'exchange.html', 'control.html', 'index.html', 'guide.html']) {
    const url = new URL(page, ROOT);
    writeFileSync(url, stampScripts(readFileSync(url, 'utf8')));
  }
  const { html, version } = stampPage(readFileSync(helper, 'utf8'));
  writeFileSync(helper, html);
  writeFileSync(new URL('version.json', ROOT), JSON.stringify({ version }) + '\n');
  console.log('версия помощника', version, '·', fileURLToPath(helper));
}
