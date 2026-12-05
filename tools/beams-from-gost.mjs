// Двутавры для калькулятора — прямо из таблиц ГОСТов, без ручного переписывания цифр.
// Скачивает тексты стандартов с meganorm.ru, достаёт номер профиля и массу 1 м,
// проверяет каждую строку и переписывает в calc-core.js блок между «<beams>» и «</beams>».
// Запуск: node tools/beams-from-gost.mjs
//
// Проверки (строка, не прошедшая проверку, останавливает скрипт):
//  - масса 1 м ≈ площадь сечения F из той же строки × 0,785 (до 0,7%: массы округлены);
//  - для параллельных граней полок — масса ≈ площадь из размеров h, b, s, t, r × 0,785 (до 1%).
// Опечатки перепечатки (в площади или размере, не в массе) перечислены в KNOWN_TYPOS:
// у такой строки пропускается только та проверка, которую ломает опечатка, другая остаётся.
import fs from 'node:fs';

const SOURCES = {
  'ГОСТ Р 57837-2017': 'https://meganorm.ru/Data2/1/4293742/4293742360.htm',
  // ↑ таблица 1 уже с поправкой (ИУС 7-2018) и Изменением № 1 (2020): 05.12.2026 сверено построчно —
  // «таблица из поправки + правки Изменения № 1» совпала с ней во всех 340 строках
  'ГОСТ 8239-89': 'https://meganorm.ru/Data2/1/4294852/4294852738.htm',
  'ГОСТ 26020-83': 'https://meganorm.ru/Data2/1/4294852/4294852643.htm',
  'ГОСТ 19425-74': 'https://meganorm.ru/Data2/1/4294852/4294852659.htm'
};
const SERIES = [ // порядок показа в калькуляторе; id — буква серии в номере (у ГОСТ 8239-89 буквы нет)
  ['ГОСТ Р 57837-2017', 'Б', 'нормальные'], ['ГОСТ Р 57837-2017', 'Ш', 'широкополочные'],
  ['ГОСТ Р 57837-2017', 'К', 'колонные'], ['ГОСТ Р 57837-2017', 'С', 'свайные'],
  ['ГОСТ Р 57837-2017', 'ДБ', 'дополнительные балочные'], ['ГОСТ Р 57837-2017', 'ДК', 'дополнительные колонные'],
  ['ГОСТ 8239-89', '', 'с уклоном полок'],
  ['ГОСТ 26020-83', 'Б', 'нормальные'], ['ГОСТ 26020-83', 'Ш', 'широкополочные'], ['ГОСТ 26020-83', 'К', 'колонные'],
  ['ГОСТ 26020-83', 'ДБ', 'дополнительные балочные'], ['ГОСТ 26020-83', 'ДШ', 'дополнительные широкополочные'],
  ['ГОСТ 19425-74', 'М', 'для подвесных путей']
];
// Перепечатка ГОСТ 26020-83: опечатки в площади или размере; масса сходится с остальными колонками
const KNOWN_TYPOS = {
  'ГОСТ 26020-83 35Ш1': 'area', // F 96,67 вместо 95,67 — масса 75,1 сходится с размерами
  'ГОСТ 26020-83 80Б2': 'dims'  // b 230 вместо 280 — масса 177,9 сходится с F 226,6
};

const num = (s) => parseFloat(String(s).replace(',', '.'));
/** Номер профиля кириллицей: в перепечатке Р 57837 встречаются латинские K и C (35K3, 35C3). */
function designation(s) {
  const n = s.replace(/K/g, 'К').replace(/C/g, 'С');
  if (/[A-Za-z]/.test(n)) throw new Error('латиница в номере профиля: ' + s);
  return n;
}
const text = (s) => s.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

/** HTML → строки всех таблиц, ячейки как текст. */
function tableRows(html) {
  return html.split(/<tr/i).slice(1).map((tr) => tr.split(/<\/table>/i)[0].split(/<t[dh][\s>]/i).slice(1).map((c) => text('<x ' + c)));
}

/** Строки одного ГОСТа: { size, series, f, kg, dims? }. */
function parse(gost, rows) {
  const out = [];
  const series = (n) => n.match(/^\d+([А-Я]+)\d/)[1];
  if (gost === 'ГОСТ 8239-89') {
    for (const c of rows) if (c.length === 16 && /^\d+$/.test(c[0])) out.push({ size: c[0], series: '', f: num(c[7]), kg: num(c[8]) });
  } else if (gost === 'ГОСТ 19425-74') {
    for (const c of rows) if (/^\d+М$/.test(c[0])) out.push({ size: c[0], series: 'М', f: num(c[7]), kg: num(c[8]) });
  } else if (gost === 'ГОСТ 26020-83') { // в ячейке несколько профилей через пробел
    for (const c of rows) {
      if (c.length < 8 || !/^\d+[А-ЯA-Z]/.test(c[0])) continue;
      const col = (j, i) => { const v = c[j].split(' '); return num(v.length === 1 ? v[0] : v[i]); };
      c[0].split(' ').map(designation).forEach((n, i) => out.push({ size: n, series: series(n), f: col(6, i), kg: col(7, i),
        dims: { h: col(1, i), b: col(2, i), s: col(3, i), t: col(4, i), r: col(5, i) } }));
    }
  } else { // ГОСТ Р 57837-2017: номер | h b s t hw bw r | F | масса | …
    for (const c of rows) if (c.length === 18 && /^\d+[А-ЯA-Z]/.test(c[0])) {
      const n = designation(c[0]);
      out.push({ size: n, series: series(n), f: num(c[8]), kg: num(c[9]),
        dims: { h: num(c[1]), b: num(c[2]), s: num(c[3]), t: num(c[4]), r: num(c[7]) } });
    }
  }
  return out;
}

function check(gost, r) {
  const typo = KNOWN_TYPOS[gost + ' ' + r.size];
  const byF = r.kg / (r.f * 0.785) - 1;
  if (typo !== 'area' && !(Math.abs(byF) <= 0.007)) throw new Error(`${gost} ${r.size}: масса ${r.kg} не сходится с F ${r.f}`);
  if (!r.dims || typo === 'dims') return;
  const { h, b, s, t, r: rr } = r.dims;
  const area = (2 * b * t + (h - 2 * t) * s + (4 - Math.PI) * rr * rr) / 100;
  if (!(Math.abs(r.kg / (area * 0.785) - 1) <= 0.01)) throw new Error(`${gost} ${r.size}: масса ${r.kg} не сходится с размерами`);
}

const all = {};
for (const [gost, url] of Object.entries(SOURCES)) {
  const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  all[gost] = parse(gost, tableRows(await res.text()));
  all[gost].forEach((r) => check(gost, r));
}

const lines = SERIES.map(([gost, id, name]) => {
  const sizes = all[gost].filter((r) => r.series === id);
  if (!sizes.length) throw new Error(`${gost}: пустая серия ${id}`);
  console.log(`${gost} ${id}: ${sizes.length}`);
  return `    { id: '${id}', name: '${name}', gost: '${gost}', sizes: [${sizes.map((r) => `['${r.size}',${r.kg}]`).join(',')}] }`;
});
for (const [gost, rows] of Object.entries(all)) for (const r of rows) {
  if (!SERIES.some(([g, id]) => g === gost && id === r.series)) throw new Error(`${gost} ${r.size}: серия ${r.series} не описана в SERIES`);
}
const total = Object.values(all).reduce((n, a) => n + a.length, 0);
const block = `// <beams> — создано tools/beams-from-gost.mjs из таблиц ГОСТов, руками не править\n  var BEAM_SERIES = [\n${lines.join(',\n')}\n  ];\n  // </beams>`;
const file = new URL('../calc-core.js', import.meta.url);
const src = fs.readFileSync(file, 'utf8');
if (!/\/\/ <beams>[\s\S]*?\/\/ <\/beams>/.test(src)) throw new Error('в calc-core.js нет блока <beams>');
const eol = src.includes('\r\n') ? '\r\n' : '\n'; // переводы строк как в самом файле
fs.writeFileSync(file, src.replace(/\/\/ <beams>[\s\S]*?\/\/ <\/beams>/, () => block.replace(/\n/g, eol)));
console.log(`всего ${total} профилей, calc-core.js обновлён`);
