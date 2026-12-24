// Проверка разбора биржевых отчётов БУТБ на настоящих файлах (в репозиторий их не кладём):
//   node tools/butb-check.mjs C:\Users\boss\WORK\samples\butb
// По каждому файлу — тип, дата, позиции, пропуски, предупреждения, отпечаток; затем журнал pick (дубликаты, замены)
// и сверка с самой биржей: в сводке BM изменение к прошлому периоду напечатано — считаем его сами и сравниваем.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const Zip = require('../zip-core.js');
const B = require('../butb-core.js');

const dir = process.argv[2];
if (!dir) { console.error('Укажите папку с отчётами: node tools/butb-check.mjs <папка>'); process.exit(1); }

const files = [];
for (const name of readdirSync(dir).filter((n) => /\.xlsx?$/i.test(n)).sort()) {
  const path = join(dir, name);
  let report;
  try { report = B.parseReport(await Zip.readWorkbook(new Uint8Array(readFileSync(path)), name), name, { today: '2026-12-24' }); }
  catch (e) { report = { ok: false, errors: ['не прочитан: ' + e.message] }; }
  files.push({ id: name, name, createdTime: statSync(path).mtime.toISOString(), report });
  const r = report;
  console.log(`\n=== ${name}`);
  if (!r.ok) { console.log('  ОТКАЗ:', r.errors.join('; ')); continue; }
  const ferrousTons = r.items.filter((x) => x.ferrous && x.perTon).length;
  const cats = {};
  r.items.forEach((x) => { cats[x.category] = (cats[x.category] || 0) + 1; });
  console.log(`  ${r.typeLabel} · ${r.segment} · торги ${B.isoToRu(r.date)}${r.prevPeriod ? ` · прошлый период ${B.isoToRu(r.prevPeriod.from)}–${B.isoToRu(r.prevPeriod.to)}` : ''}`);
  console.log(`  позиций ${r.items.length} (чёрный прокат в тоннах ${ferrousTons}), пропущено ${r.skipped.length}, предупреждений ${r.warnings.length}, отпечаток ${r.hash}`);
  console.log('  категории:', Object.entries(cats).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', '));
  const cur = {}; const pay = {};
  r.items.forEach((x) => { cur[x.currency] = (cur[x.currency] || 0) + 1; pay[x.payment] = (pay[x.payment] || 0) + 1; });
  console.log('  валюты:', JSON.stringify(cur), ' оплата:', JSON.stringify(pay));
  r.skipped.slice(0, 10).forEach((s) => console.log('  пропуск:', s));
  r.warnings.slice(0, 10).forEach((s) => console.log('  внимание:', s));
  const keys = new Set(r.items.map((x) => x.key));
  if (keys.size !== r.items.length) console.log(`  ! одинаковых ключей: ${r.items.length - keys.size} (строки одной позиции)`);

  if (r.type === 'bm') {
    let checked = 0, bad = 0;
    r.items.forEach((x) => {
      if (x.periodAvg == null) return;
      checked++;
      const ch = Math.round((x.avg - x.periodAvg) * 100) / 100;
      const pct = Math.round(ch / x.periodAvg * 10000) / 100;
      if (Math.abs(ch - x.periodChange) > 0.011 || Math.abs(pct - x.periodChangePct) > 0.011) {
        bad++; console.log(`  ! №${x.no} ${x.name} ${x.size}: биржа ${x.periodChange} (${x.periodChangePct} %), у нас ${ch} (${pct} %)`);
      }
    });
    console.log(`  сверка с биржей: изменение к прошлому периоду — ${checked} позиций, расхождений ${bad}`);
  }
}

const p = B.pick(files);
console.log('\n=== Журнал (pick)');
p.log.forEach((x) => console.log(`  ${x.status.padEnd(9)} ${x.name}${x.date ? ' · ' + B.isoToRu(x.date) : ''}${x.of ? ' · копия ' + x.of : ''}${x.by ? ' · заменён ' + x.by : ''}${x.status === 'error' ? ' · ' + x.errors.join('; ') : ''}`));
console.log('  в аналитику:', p.used.map((f) => f.name).join(', '));
