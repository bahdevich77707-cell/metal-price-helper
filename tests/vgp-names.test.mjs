import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const P = require('../parse-core.js');
const M = require('../match-core.js');

// Андрей, 2026-12-20: «трубы сварные вод/газ 32х3.2 черн ДУ дл.6000 ГОСТ 3262-75» помощник взял электросварной.
// «Вод/газ», «водогаз…», «ГОСТ 3262», «ДУ» — ВГП без вариантов. Вид не указан — ВГП по справочнику ГОСТ 3262: первое число — Ду
// до 50, стенка — одной из серий (20×2,8, 32×3,2, 50×3); иначе — как раньше, электросварная («Труба 25х2» — ГОСТ 10704)
const EXTRA = /лишние числа/;
function check(line, want) {
  const x = P.parseLine(line);
  assert.ok(x, 'не распознано: ' + line);
  for (const k of Object.keys(want)) assert.equal(x[k], want[k], line + ' → ' + k);
  assert.doesNotMatch(String(x.note || ''), EXTRA, line + ' → ' + x.note);
  return x;
}

describe('заявка Андрея 2026-12-20', () => {
  test('электросварные остаются электросварными', () => {
    check('1 трубы электросварные 89х3 дл.12000 ТУ24.20.1-001-04775382-2025 т 0.153', { kind: 'pipe', key: 'pipe:89×3', tons: 0.153 });
    check('2 трубы электросварные 108х3 дл.12000 ГОСТ10705-80 т 0.280', { kind: 'pipe', key: 'pipe:108×3', tons: 0.28 });
  });
  for (const [line, key, tons] of [
    ['3 трубы сварные вод/газ 32х3.2 черн ДУ дл.6000 ГОСТ 3262-75 т 0.093', 'vgp:32×3,2', 0.093],
    ['4 трубы сварные вод/газ 50х3 черн ДУ дл.6000 ГОСТ 3262-75 т 0.152', 'vgp:50×3', 0.152],
    ['5 трубы сварные вод/газ 25х2.8 черн ДУ дл.6000 ГОСТ 3262-75 т 0.064', 'vgp:25×2,8', 0.064],
    ['6 трубы сварные вод/газ 20х2.8 черн ДУ дл.6000 ГОСТ 3262-75 т 0.050', 'vgp:20×2,8', 0.05],
  ]) test(line, () => {
    const x = check(line, { kind: 'vgp', key, tons, length: 6, note: null });
    assert.ok(!x.vgpBySize, 'вид назван в строке — подсказка «по размеру» не нужна');
  });
});

describe('явные признаки ВГП', () => {
  for (const line of ['Труба вод/газ 20х2.8 1 т', 'Труба вод.газ 20х2,8 1 т', 'Труба водогазопроводная 20х2.8 1 т',
    'Труба 20х2.8 ГОСТ 3262-75 1 т', 'Труба стальная 20х2,8 Ду 1 т', 'трубы сварные водогаз. 20х2.8 1 т'])
    test(line, () => { const x = check(line, { kind: 'vgp', key: 'vgp:20×2,8' }); assert.ok(!x.vgpBySize); });
  test('оцинкованная вод/газ — своя позиция', () => check('Труба оцинкованная вод/газ 20х2.8 1 т', { kind: 'vgp', key: 'vgp-zinc:20×2,8' }));
});

describe('вид не указан — ВГП по справочнику ГОСТ 3262', () => {
  for (const [line, key] of [['Труба 20х2.8 1 т', 'vgp:20×2,8'], ['трубы сварные 32х3.2 1 т', 'vgp:32×3,2'],
    ['Труба 50х3 1 т', 'vgp:50×3'], ['Труба 15х2,8 1 т', 'vgp:15×2,8'], ['Труба 40х3,5 1 т', 'vgp:40×3,5']])
    test(line, () => { const x = check(line, { kind: 'vgp', key }); assert.equal(x.vgpBySize, true); });
  test('у строки подсказка: вид не указан, по размеру — ВГП', () => {
    const line = 'Труба 20х2.8 1 т';
    const r = M.findFor(Object.assign(P.parseLine(line), { text: line }), [], []);
    assert.match(r.hint || '', /Вид трубы в заявке не указан — по размеру это ВГП/);
    assert.doesNotMatch(r.hint || '', /взята электросварная/);
  });
  test('вид назван — подсказки «по размеру» нет', () => {
    const line = 'Труба вод/газ 20х2.8 1 т';
    const r = M.findFor(Object.assign(P.parseLine(line), { text: line }), [], []);
    assert.doesNotMatch(r.hint || '', /по размеру это ВГП/);
  });
});

describe('прайс МС и СП — без догадки по размеру', () => {
  // Прайс МС передаёт в разбор «Труба 40 3» из разделов «ТРУБЫ Х/Д», «НЕРЖАВ. БЕСШОВНЫЕ», «АЛЮМИНИЕВАЯ ТРУБА»: вид там — раздел, не размер
  test('parseLine(строка, { vgpBySize: false }) — электросварная, как раньше', () =>
    assert.equal(P.parseLine('Труба 40х3,5', { vgpBySize: false }).key, 'pipe:40×3,5'));
  test('явный признак действует и в источниках', () =>
    assert.equal(P.parseLine('Труба вод/газ 40х3,5', { vgpBySize: false }).key, 'vgp:40×3,5'));
  test('прайс МС: х/д бесшовная 25×4 и электросварная 32×3,2 — не ВГП', () => {
    const Mc = require('../mc-price-core.js');
    // Раскладка как в tests/mc-price.test.mjs: шапка прайса, раздел, строка «Размер | стенка | Ед.изм | Цена»
    const rows = [[null, null, null, null, null, 'Прайс-лист   от   10.12.2026   11:04'],
      ['ТРУБЫ Х/Д (тянутые,бесшовные) ГОСТ8734-75', null, null, null], ['Размер', 'стенка', 'Ед.изм', 'Цена'], ['25', '4  ', 'т', 150000],
      ['ТРУБЫ ЭЛЕКТРОСВАРНЫЕ', null, null, null], ['Размер', 'стенка', 'Ед.изм', 'Цена'], ['32', '3,2  ', 'теор.т', 59590]];
    const r = Mc.parseMcPrice({ sheets: [{ name: 'Лист1', rows }] }, 'truby.xls');
    assert.deepEqual(r.items.map((i) => i.key).sort(), ['pipe:25×4', 'pipe:32×3,2']);
  });
});

describe('не ВГП — как раньше', () => {
  for (const line of ['Труба 25х2 1 т', 'Труба 40х2 1 т', 'Труба 57х3.5 1 т', 'Труба 42х3 1 т', 'Труба 48х3 1 т',
    'Труба 65х4 1 т', 'Труба э/с 20х2.8 1 т', 'Труба электросварная 32х3.2 1 т', 'Труба 20х2.8 ГОСТ 10704 1 т',
    'Труба бесшовная 25х3.2 1 т', 'Труба г/д 25х3.2 1 т'])
    test(line, () => check(line, { kind: 'pipe' }));
  test('«дл» и «дюйм» — не «Ду»', () => check('Труба 57х3.5 дл 6 1 т', { kind: 'pipe' }));
});

describe('прайс Промстроя — тоже без догадки по размеру', () => {
  test('эл/св 32×3,2 и б/ш 25×4 — не ВГП, раздел ВГП — ВГП', async () => {
    const { psmetSheets } = await import('./helpers/psmet-book.mjs');
    const { makeXlsx } = await import('./helpers/make-xlsx.mjs');
    const Zip = require('../zip-core.js');
    const Market = require('../market-core.js');
    const sheets = psmetSheets();
    const sec = (name) => [null, name, null, null, null, null, null, null, null, 'Цена без НДС', null, null, 'Цена с НДС'];
    const row = (size, price) => [null, size, null, null, 'ст3', null, null, null, null, price, null, null, Math.round(price * 120) / 100];
    sheets['Стальная труба'].push(sec('Труба эл/св'), row('32x3,2', 1800), sec('Труба б/ш г/д'), row('25x4', 4000));
    const r = Market.parsePsmet(await Zip.readWorkbook(makeXlsx(sheets), 'pricelist.xlsx'));
    const keys = r.items.map((x) => x.key);
    assert.ok(keys.includes('pipe:32×3,2'), keys.join(' '));
    assert.ok(keys.includes('pipe:25×4'), keys.join(' '));
    assert.ok(keys.includes('vgp:20×2,8'), keys.join(' '));
  });
});
