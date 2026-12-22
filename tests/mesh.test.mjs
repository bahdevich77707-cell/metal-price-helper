import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const P = require('../parse-core.js');
const M = require('../mc-price-core.js');
const H = require('../helper-core.js');
const Q = require('../quote-core.js');

// Андрей, 2026-12-22: сварная сетка (кладочная, арматурная) — считать, в том числе по заявке в м². Другие сетки (рабица, плетёная, тканая,
// для птиц) — не те: вне расчёта.
const p = (line) => P.parseLine(line);

describe('сварная сетка в заявке', () => {
  test('«Сетка кладочная 50х50х3 — 100 м2»: масса 1 м² по формуле (2,22 кг), 0,222 т, ключ по ячейке и проволоке', () => {
    const x = p('Сетка кладочная 50х50х3 — 100 м2');
    assert.equal(x.kind, 'mesh'); assert.equal(x.key, 'mesh:50×50×3');
    assert.equal(x.name, 'Сетка сварная кладочная 50×50×3');
    assert.equal(x.qty, 100); assert.equal(x.unit, 'м²');
    assert.ok(Math.abs(x.mesh.kgM2 - 2.2195) < 0.001);
    assert.ok(Math.abs(x.tons - 0.22195) < 0.0005);
    assert.equal(x.note, null);
  });
  test('размер записан по-разному: «50*50*3», «50х3» (ячейка квадратная), «100×100×6 В500С»; м2, м², кв.м', () => {
    assert.equal(p('Сетка сварная 50*50*3 — 10 м²').key, 'mesh:50×50×3');
    assert.equal(p('Сетка кладочная 50х3 — 10 кв.м').key, 'mesh:50×50×3');
    const a = p('Сетка арматурная 100×100×6 В500С — 20 м2');
    assert.equal(a.key, 'mesh:100×100×6'); assert.equal(a.grade, 'В500С'); assert.equal(a.mesh.reinforcing, true);
    assert.equal(a.name, 'Сетка сварная арматурная 100×100×6');
    assert.equal(a.note, null);
  });
  test('в тоннах — как в письме; в штуках — только с размером карты; метры — не её единица', () => {
    assert.equal(p('Сетка кладочная 50х50х3 — 2 т').tons, 2);
    const withCard = p('Сетка кладочная 50х3 0,5х2 — 200 шт');
    assert.ok(Math.abs(withCard.tons - 2.2195 * 0.5 * 2 * 200 / 1000) < 0.001);
    assert.deepEqual(withCard.mesh.card, { w: 0.5, l: 2 });
    const mm = p('Сетка кладочная 50х3 2000х380 — 10 шт');
    assert.deepEqual(mm.mesh.card, { w: 0.38, l: 2 });
    assert.equal(p('Сетка кладочная 50х50х3 — 20 шт').tons, null);
    assert.match(p('Сетка кладочная 50х50х3 — 20 шт').note, /размер карты/);
    assert.equal(p('Сетка кладочная 50х50х3 — 20 м').tons, null);
  });
  test('нет размера — вес не считаем, сказано почему', () => {
    const x = p('Сетка кладочная — 20 м2');
    assert.equal(x.kind, 'mesh'); assert.equal(x.tons, null); assert.match(x.note, /ячейка и диаметр/);
  });
  test('рабица, плетёная, тканая, для птиц, пластиковая — не сварная кладочная: «металл не из калькулятора»', () => {
    for (const l of ['Сетка рабица 50х50х2 — 100 м2', 'Сетка плетёная 50х50 — 10 м2', 'Сетка тканая 2х0,4 — 5 м2', 'Сетка для птиц сварная 20х20х1 — 5 м2',
      'Сетка сварная пластиковая 50х50 — 10 м2', 'Сетка 50х50х3 — 10 м2']) {
      assert.equal(p(l).kind, 'other', l);
    }
  });
  test('«м²» понимается и у листа (масса 1 м² = толщина × 7,85), а у остального проката — не считается молча как метры', () => {
    const sheet = p('Лист 10 мм 1,5х6 — 100 м2');
    assert.ok(Math.abs(sheet.tons - 7.85) < 1e-6);
    const pipe = p('Труба 40*40*2 — 24 м2');
    assert.equal(pipe.tons, null); assert.match(pipe.note, /в м² считается/);
  });
});

// Прайс МС: «Метизы» — две половины листа (колонки 0–3 и 5–8), цена за м²
const row = (a, b) => { const r = Array(9).fill(null); (a || []).forEach((c, i) => { r[i] = c; }); (b || []).forEach((c, i) => { r[5 + i] = c; }); return r; };
const HEAD = ['Наименование', 'ширина', 'Ед.изм', 'Цена'];
const META = { sheets: [{ name: 'Лист1', rows: [
  [null, 'https://mc.ru'], ['Прайс-лист   от   18.12.2026   10:51'],
  row(['СТАЛЬ СОРТ Х/Т КАЛИБРОВКА КРУГ'], ['СЕТКА СТАЛЬНАЯ СВАРНАЯ']),
  row(['Марка', 'диаметр', 'Ед.изм', 'Цена'], HEAD),
  row(['40Х', '6', 'т', '120490'], ['50.00x3.00', '380 ', 'м2', '79']),
  row(null, ['50.00x3.00', '2000', 'м2', '119']),
  row(['СЕТКА ПЛЕТЕНАЯ'], ['50.00x3.00 оцинк', '500 ; 2000', 'м2', '199']),
  row(HEAD, ['100.00x6.00 В500С', '2000', 'м2', '201']),
  row(['10.00x1.00', '1000', 'м2', '260'], ['1.2', '20', 'т', '26590']),
  row(['СЕТКА СТАЛЬНАЯ ТКАНАЯ'], null),
  row(['2.00x0.40', '1000', 'м2', '233']),
  row(['СЕТКА СТАЛЬНАЯ СВАРНАЯ (продолжение)'], null),
  row(['100.00x2.50', '1000', 'м2', '57']),
] }] };

describe('прайс МС: сварная сетка из «Метизов»', () => {
  const r = M.parseMcPrice(META, 'metizy.xls');
  test('берутся только строки раздела «СЕТКА СТАЛЬНАЯ СВАРНАЯ» в любой половине листа; плетёная, тканая, лента, круг — нет', () => {
    assert.equal(r.date, '2026-12-18');
    assert.deepEqual(r.items.map((i) => i.key + ' ' + i.priceM2 + ' ' + i.width), [
      'mesh:50×50×3 79 380', 'mesh:50×50×3 119 2000', 'mesh-zinc:50×50×3 199 500; 2000', 'mesh:100×100×6 201 2000', 'mesh:100×100×2,5 57 1000']);
  });
  test('цена за м² пересчитана в ₽/т по массе 1 м²; класс В500С виден', () => {
    const a = r.items[0];
    assert.equal(a.unit, 'т'); assert.equal(a.price, Math.round(79 * 1000 / a.kgM2));
    assert.ok(Math.abs(a.kgM2 - 2.2195) < 0.001);
    assert.equal(r.items[3].meshClass, 'В500С'); assert.equal(r.items[0].meshClass, null);
  });
  test('остальные файлы архива не затронуты: «метизы» в FILES, кроме сетки ничего не берётся', () => {
    assert.ok(M.FILES.includes('metizy'));
    assert.equal(M.parseMcPrice({ sheets: [{ name: 'Лист1', rows: [['ничего']] }] }, 'metizy.xls').items.length, 0);
  });
});

describe('подбор и расчёт сетки в м²', () => {
  const SRC = { type: 'mc', label: 'Прайс МС', date: '2026-12-18', stale: false, fileId: 'f1', fileName: 'metserv.zip', fileUrl: 'https://drive.google.com/open?id=f1' };
  const mc = M.parseMcPrice(META, 'metizy.xls').items.map((i, n) => Object.assign({}, i, { fileIdx: n, source: SRC }));
  const ev = (text, extra) => H.evaluate(Object.assign({ text, rate: '3,65', today: '2026-12-22', sources: { offers: [], mc, list: [] } }, extra));

  test('без ширины карты: цена из прайса, вилка по ширинам в подсказке, «уточните»; без «Ст3»', () => {
    const x = ev('Сетка кладочная 50х50х3 — 100 м2').rows[0];
    assert.equal(x.status, 'ok'); assert.equal(x.priceFrom, 'mc-price');
    assert.match(x.matchHint, /Ширина карты в заявке не указана/); assert.match(x.matchHint, /380, 2000 мм/);
    assert.ok(!/Ст3/.test(x.matchHint));
    assert.equal(x.areaM2, 100);
  });
  test('ширина карты названа — берутся строки с этой шириной и подсказки про ширину нет', () => {
    const x = ev('Сетка кладочная 50х3 0,38х2 — 100 шт').rows[0];
    assert.equal(x.priceM2, 79); assert.equal(x.matchHint, null);
    assert.ok(Math.abs(x.areaM2 - 76) < 0.001); // 100 карт × 0,38 × 2
  });
  test('цена и вход — за м²: ₽/м² как в прайсе, вход BYN/м² = вход BYN/т × масса / 1000', () => {
    const x = ev('Сетка кладочная 50х3 0,38х2 — 100 шт').rows[0];
    assert.equal(x.priceM2, 79);
    assert.ok(Math.abs(x.entryPerM2 - 79 / 1.22 * 0.0365) < 0.01, 'вход за м²: ' + x.entryPerM2); // 79 / 1,22 × курс (без доставки)
    assert.ok(Math.abs(x.sum - x.entryPerM2 * x.areaM2) < 1);
  });
  test('кладочная и арматурная — разные товары: арматурная не берёт цену обычной сетки и наоборот; оцинкованная — своя', () => {
    assert.equal(ev('Сетка арматурная 100х100х6 В500С — 50 м2').rows[0].priceM2, 201);
    assert.equal(ev('Сетка кладочная 100х100х6 — 50 м2').rows[0].priceM2, null);
    assert.equal(ev('Сетка кладочная оцинкованная 50х50х3 — 20 м2').rows[0].priceM2, 199);
  });
  test('рабица в расчёт не идёт: вне расчёта', () => {
    const r = ev('Сетка рабица 50х50х2 — 100 м2\nСетка кладочная 50х50х3 — 10 м2');
    assert.deepEqual(r.rows.map((x) => x.status), ['extra', 'ok']);
  });

  test('КП: количество в м², цена клиенту за м² вверх до копейки, сумма = цена × площадь', () => {
    const r = ev('Сетка кладочная 50х3 0,38х2 — 100 шт');
    const q = Q.build(r, {}, { client: 'Тест', today: '2026-12-22' });
    const x = q.items[0];
    assert.equal(x.perM2, true); assert.ok(Math.abs(x.area - 76) < 0.001);
    const raw = r.rows[0].entryPerM2 * 1.1; // наценка 10 % по умолчанию
    assert.equal(x.price, Math.ceil(Math.round(raw * 100 * 1e6) / 1e6) / 100);
    assert.equal(x.sum, Math.round(x.price * x.area * 100) / 100);
    assert.match(x.why, /BYN\/м²/);
    assert.equal(x.printName, 'Сетка сварная кладочная 50×50×3');
  });
  test('две строки той же сетки в КП не объединяются (площади и цены за м² не складываем)', () => {
    const r = ev('Сетка кладочная 50х50х3 — 10 м2\nСетка кладочная 50х50х3 — 20 м2');
    const q = Q.build(r, {}, { client: 'Тест', today: '2026-12-22' });
    assert.ok(q.rows.every((x) => x.mergeCandidate === null));
  });
});

describe('«Скопировать» и расчёт по шагам: сетка в м²', () => {
  const SRC = { type: 'mc', label: 'Прайс МС', date: '2026-12-18', stale: false, fileId: 'f1', fileName: 'metserv.zip', fileUrl: 'https://drive.google.com/open?id=f1' };
  const mc = M.parseMcPrice(META, 'metizy.xls').items.map((i, n) => Object.assign({}, i, { fileIdx: n, source: SRC }));
  const ev = (text) => H.evaluate({ text, rate: '3,65', today: '2026-12-22', sources: { offers: [], mc, list: [] } });

  test('в таблице для Excel у сетки цена и вход за м², заголовок это говорит; без сетки заголовок прежний', () => {
    const r = ev('Сетка кладочная 50х3 0,38х2 — 100 шт\nТруба профильная 80х80х4 — 10 м');
    const lines = r.copy.split('\n');
    assert.equal(lines[0], 'Позиция\tКоличество\tТонны\tЦена, ₽/т с НДС (сетка — ₽/м²)\tИсточник цены\tВход, BYN/т (сетка — BYN/м²)\tСумма, BYN');
    const cols = lines[1].split('\t');
    assert.equal(cols[0], 'Сетка сварная кладочная 50×50×3');
    assert.equal(cols[1], '100 шт');
    assert.equal(cols[3], '79,00', 'цена за м² как в прайсе, с запятой');
    assert.equal(cols[5], String(r.rows[0].entryPerM2.toFixed(2)).replace('.', ','));
    assert.equal(cols[6], String(r.rows[0].sum));
    const plain = H.evaluate({ text: 'Двутавр 30Б2 — 24 м', rate: '3,65' });
    assert.ok(plain.copy.split('\n')[0].includes('Цена, ₽/т с НДС\t'));
  });

  test('расчёт по шагам: у сетки есть строка про м² — цена за м², масса, вход за м², площадь', () => {
    const r = ev('Сетка кладочная 50х3 0,38х2 — 100 шт');
    const text = r.steps.rows[0].lines.join('\n');
    assert.match(text, /Сетка — цена и вход за м²: 79,00 ₽\/м² с НДС \(масса 1 м² 2,22 кг → \d[\d\s]* ₽\/т\); вход \d+,\d\d BYN\/м², площадь 76,00 м²/);
    assert.match(text, /Вес: 100 шт × 0,38 × 2 м × 2,22 кг\/м² = 0,169 т/);
    assert.ok(!/NaN/.test(text), text);
  });

  test('вес в шагах у сетки и листа в м² — масса 1 м², без «NaN м»', () => {
    const mesh = ev('Сетка кладочная 50х50х3 — 100 м2').steps.rows[0].lines.join('\n');
    assert.match(mesh, /Вес: 100 м² × 2,22 кг\/м² = 0,222 т — по формуле массы сетки/);
    const sheet = H.evaluate({ text: 'Лист 10 мм 1,5х6 — 100 м2', rate: '3,65' }).steps.rows[0].lines.join('\n');
    assert.match(sheet, /Вес: 100 м² × 78,5 кг\/м² = 7,850 т — по толщине листа/);
  });
});
