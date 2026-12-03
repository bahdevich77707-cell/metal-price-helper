// Встраивает logo.png в index.html как data:-URI. Идемпотентен.
import { readFileSync, writeFileSync } from 'node:fs';

const htmlUrl = new URL('../index.html', import.meta.url);
const logoUrl = new URL('../logo.png', import.meta.url);
const marker = 'src="logo.png"';

const html = readFileSync(htmlUrl, 'utf8');
if (!html.includes(marker)) {
  console.log('уже встроен');
  process.exit(0);
}

const b64 = readFileSync(logoUrl).toString('base64');
writeFileSync(htmlUrl, html.split(marker).join(`src="data:image/png;base64,${b64}"`));
console.log(`логотип встроен (${b64.length} символов base64)`);
