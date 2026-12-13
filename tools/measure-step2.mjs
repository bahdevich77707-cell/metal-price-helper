// Замер шага 2 на настоящих образцах: сколько позиций разобрано в каждом СП и прайсе МС, какие строки заявок
// получили цену из СП / прайса МС / только «похожее» / ничего. Список совпадений печатается целиком —
// для ручной сверки: ложных совпадений быть не должно.
//
//   node tools/measure-step2.mjs <папка с образцами> [--letters <папка с заявками .txt>]
//
// В папке образцов: 1-спецпредложения (.xls/.xlsx), 2-прайс-mc (metserv.zip). Файлы и цены в репозиторий
// не попадают: скрипт только читает их с диска и печатает в консоль.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, extname } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Zip = require('../zip-core.js');
const Offer = require('../offer-core.js');
const Sources = require('../sources-core.js');
const H = require('../helper-core.js');

const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1] : null; };
const lettersDir = flag('--letters') || new URL('../tests/letters/', import.meta.url).pathname.replace(/^\/(\w:)/, '$1');
const root = args[0];
if (!root || !existsSync(root)) {
  console.error('Укажите папку с образцами: node tools/measure-step2.mjs C:\\Users\\boss\\WORK\\samples');
  process.exit(1);
}

const filesIn = (dir, exts) => (existsSync(dir) ? readdirSync(dir) : [])
  .filter((f) => !f.startsWith('~') && exts.includes(extname(f).toLowerCase())).map((f) => join(dir, f));
const bytes = (path) => new Uint8Array(readFileSync(path));
const baseName = (p) => p.split(/[\\/]/).pop();

// --- СП: разобрано / пропущено по каждому файлу
const offers = [];
console.log('== Спецпредложения');
for (const path of filesIn(join(root, '1-спецпредложения'), ['.xls', '.xlsx'])) {
  const name = baseName(path);
  try {
    const r = Offer.parseOffer(await Zip.readWorkbook(bytes(path), name), name);
    console.log(`${name}\n  поставщик: ${r.supplier} · период: ${r.period ? r.period.from + '…' + r.period.to : '—'} · дата: ${r.date || '—'}` +
      `\n  ${r.parsed ? `разобрано позиций: ${r.items.length}, с ценой: ${r.items.filter((i) => i.price !== null).length}, пропущено строк: ${r.skipped}`
        : 'НЕ РАЗОБРАН: ' + r.reason}`);
    // Замер — про совпадения, а не про свежесть: даты и устаревание не учитываем
    r.items.forEach((it) => offers.push({ ...it, source: { type: 'offer', label: 'СП ' + r.supplier, date: null, stale: false } }));
  } catch (e) { console.log(`${name}\n  ошибка: ${e.message}`); }
}

// --- прайс МС
const mc = [];
console.log('\n== Прайс МС');
for (const path of filesIn(join(root, '2-прайс-mc'), ['.zip', '.xls', '.xlsx'])) {
  const name = baseName(path);
  const r = await Sources.parseFile(name, bytes(path));
  if (r.error || !r.result) { console.log(`${name}: ${r.error}`); continue; }
  console.log(`${name}: дата ${r.result.date}, позиций ${r.result.items.length}, пропущено ${r.result.skipped}`);
  r.result.items.forEach((it) => mc.push({ ...it, source: { type: 'mc', label: 'Прайс МС', date: r.result.date, stale: false } }));
}

// --- строки заявок
console.log('\n== Заявки (' + lettersDir + ')');
const tally = { offer: 0, mc: 0, similar: 0, none: 0 };
const listing = [];
for (const file of filesIn(lettersDir, ['.txt'])) {
  const text = readFileSync(file, 'utf8');
  const r = H.evaluate({ text, rate: '3,65', today: '2026-12-13', sources: { offers, mc, list: [] } });
  r.rows.filter((row) => row.metal).forEach((row) => {
    const kind = row.priceFrom === 'offer' ? 'offer' : row.priceFrom === 'mc-price' ? 'mc' : row.similar.length ? 'similar' : 'none';
    tally[kind]++;
    const hit = kind === 'offer' ? row.offer : kind === 'mc' ? row.mcPrice : row.similar[0];
    listing.push(`[${{ offer: 'СП', mc: 'МС', similar: 'похожее', none: '—' }[kind]}] ${baseName(file)} · «${row.source}»` +
      (hit ? `\n      ⇒ ${hit.label}: «${hit.text}» ${hit.price} ₽/т${hit.diffs ? ' · ' + hit.diffs.join('; ') : ''}` : '') +
      (row.matchHint ? `\n      подсказка: ${row.matchHint}` : '') + (row.stockNote ? `\n      ${row.stockNote}` : ''));
  });
}
const total = Object.values(tally).reduce((a, b) => a + b, 0);
console.log(`строк металла: ${total} · цена из СП: ${tally.offer} · из прайса МС: ${tally.mc} · только похожее: ${tally.similar} · ничего: ${tally.none}`);
console.log('\n== Все строки (для ручной сверки совпадений)');
console.log(listing.join('\n'));
