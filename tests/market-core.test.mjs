import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { psmetXlsx } from './helpers/psmet-book.mjs';
const require = createRequire(import.meta.url);
const Zip = require('../zip-core.js');
const M = require('../market-core.js');
const S = require('../helper-settings.js');

// Промстрой металл (psmet.by) — ориентир рынка РБ (Андрей 2026-12-20): цена BYN/т без НДС, в расчёт не идёт
const bookOf = (opts) => Zip.readWorkbook(psmetXlsx(opts), 'pricelist.xlsx');
const find = (r, section, re) => r.items.find((x) => x.section === section && re.test(x.text));

describe('прайс Промстроя: узнаём и разбираем', () => {
  test('узнаётся по содержимому: лист «Надбавки к прайсу» и psmet.by', async () => {
    assert.equal(M.isPsmet(await bookOf()), true);
    assert.equal(M.isPsmet(await bookOf({ noSurcharges: true })), false);
  });

  test('дата прайса и поставщик', async () => {
    const r = M.parsePsmet(await bookOf());
    assert.equal(r.date, '2026-12-19');
    assert.equal(r.supplier, 'Промстрой');
  });

  test('лист г/к: цена без НДС, BYN/т, группа надбавки «балка/швеллер/уголок/лист г/к»', async () => {
    const r = M.parsePsmet(await bookOf());
    const x = find(r, 'Лист г/к', /Ст3сп5/);
    assert.equal(x.key, 'sheet:10 мм');
    assert.equal(x.price, 1874.68);
    assert.equal(x.currency, 'BYN/т');
    assert.equal(x.group, 'heavy');
    assert.equal(x.metal, 'steel');
    assert.equal(x.variant, null);
    assert.equal(x.cut, null);
    assert.equal(find(r, 'Лист г/к', /09Г2С/).grade, '09Г2С-15');
  });

  test('арматура: марки через «;» — список, группа «арматура»; бухты — не рядовая позиция', async () => {
    const r = M.parsePsmet(await bookOf());
    const a = find(r, 'Арматура А240', /12/);
    assert.equal(a.key, 'rebar:12');
    assert.match(a.grade, /А240/);
    assert.match(a.grade, /,/);
    assert.equal(a.group, 'rebar');
    assert.ok(find(r, 'Арматура А500 (бухты)', /8/).special);
  });

  test('трубы: вид трубы и оцинковка', async () => {
    const r = M.parsePsmet(await bookOf());
    assert.equal(find(r, 'Труба проф. эл/св', /Ст3сп5/).variant, 'profile');
    assert.equal(find(r, 'Профиль гнутый сварной', /80/).variant, 'profile');
    assert.equal(find(r, 'Труба эл/св', /57/).variant, 'es');
    assert.equal(find(r, 'Труба б/ш г/д', /76/).variant, 'seamless');
    assert.equal(find(r, 'Труба ВГП оц.', /20/).key, 'vgp-zinc:20×2,8');
    assert.equal(find(r, 'Труба эл/св оц.', /57/).variant, 'zinc');
    assert.equal(find(r, 'Труба эл/св', /57/).group, 'pipe');
  });

  test('лист оц., лист х/к, полоса — группа «сортовой и лист»; уголок, швеллер, балка — «тяжёлая»', async () => {
    const r = M.parsePsmet(await bookOf());
    assert.equal(find(r, 'Лист оц.', /1/).key, 'sheet-zinc:1 мм');
    assert.equal(find(r, 'Лист оц.', /1/).group, 'long');
    assert.equal(find(r, 'Лист х/к', /1/).group, 'long');
    assert.equal(find(r, 'Полоса', /40/).group, 'long');
    assert.equal(find(r, 'Уголок', /50/).group, 'heavy');
    assert.equal(find(r, 'Швеллер', /10П/).group, 'heavy');
    assert.equal(find(r, 'Балка', /12Б1/).group, 'heavy');
  });

  test('арматура без марки («По запросу») — класс из названия раздела: А800 не станет рядовой А500', async () => {
    const r = M.parsePsmet(await bookOf());
    assert.equal(find(r, 'Арматура А800', /16/).grade, 'А800');
  });

  test('ревью: оцинкованный круг, гнутый швеллер, труба в изоляции — не в подбор', async () => {
    const r = M.parsePsmet(await bookOf());
    assert.ok(!r.items.some((x) => /оц\.|гнут|изоляц/i.test(x.section) && !/^(Труба (ВГП|эл\/св) оц|Лист оц|Профиль гнутый сварной)/.test(x.section)));
  });

  test('ревью: труба ВГП — вид ВГП; «По запросу» под подзаголовком — марка подзаголовка; класс арматуры латиницей', async () => {
    const r = M.parsePsmet(await bookOf());
    assert.equal(find(r, 'Труба ВГП', /20/).variant, 'vgp');
    assert.equal(find(r, 'Труба ВГП оц.', /20/).variant, 'vgp');
    assert.equal(find(r, 'Лист г/к', /^Лист г\/к: 12/).grade, '09Г2С');
    assert.equal(find(r, 'Арматура A1000', /16/).grade, 'A1000');
  });

  test('ревью: подпись надбавки с валютой', () => {
    assert.match(M.surcharge('rebar', 0.05, S.psmetSurcharges).text, /^\+200 BYN\/т за объём до 0,1 т$/);
  });

  test('круг: марка числом — сталь из подзаголовка («20» → Ст20)', async () => {
    const r = M.parsePsmet(await bookOf());
    assert.equal(find(r, 'Круг', /10/).grade, 'Ст20');
  });

  test('«По запросу», катанка, ПВЛ и не металл (краны) — не позиции', async () => {
    const r = M.parsePsmet(await bookOf());
    assert.equal(r.items.filter((x) => x.section === 'Круг').length, 1);
    assert.ok(!r.items.some((x) => /Катанка|ПВЛ|Кран/.test(x.section)));
    assert.ok(r.skipped >= 1);
  });

  test('надбавки в файле как в настройках — без пометки; изменились — пометка', async () => {
    assert.equal(M.parsePsmet(await bookOf()).surchargeNote, null);
    assert.match(M.parsePsmet(await bookOf({ rebar05: 90 })).surchargeNote, /изменил надбавки/);
  });
});

describe('надбавка Промстроя за малый объём (BYN/т, «до X т» включительно)', () => {
  const T = S.psmetSurcharges;
  const add = (g, t) => M.surcharge(g, t, T).add;
  test('арматура: до 0,1 — 200, до 0,5 — 80, до 1 — 50, больше — 0', () => {
    assert.equal(add('rebar', 0.05), 200);
    assert.equal(add('rebar', 0.1), 200);
    assert.equal(add('rebar', 0.5), 80);
    assert.equal(add('rebar', 0.7), 50);
    assert.equal(add('rebar', 1.2), 0);
  });
  test('сортовой и лист (кроме г/к): до 0,5 — 30; тяжёлая — только до 0,1; трубы — до 0,1', () => {
    assert.equal(add('long', 0.3), 30);
    assert.equal(add('heavy', 0.3), 0);
    assert.equal(add('heavy', 0.1), 200);
    assert.equal(add('pipe', 0.1), 200);
    assert.equal(add('pipe', 0.2), 0);
  });
  test('надбавка с подписью; без тонн — 0 и «надбавка зависит от объёма»', () => {
    assert.match(M.surcharge('rebar', 0.05, T).text, /\+200 BYN\/т за объём до 0,1 т/);
    assert.equal(M.surcharge('rebar', 5, T).text, null);
    assert.deepEqual(M.surcharge('heavy', null, T), { add: 0, text: 'надбавка зависит от объёма' });
  });
});
