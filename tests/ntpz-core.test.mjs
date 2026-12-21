import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { ntpzItems, COLUMNS } from './helpers/ntpz-items.mjs';
const require = createRequire(import.meta.url);
const N = require('../ntpz-core.js');

const parsed = N.parseNtpz(ntpzItems());
const by = (re) => parsed.items.filter((i) => re.test(i.text));

describe('прайс НТПЗ: разбор PDF', () => {
  test('узнаётся по содержимому', () => {
    assert.equal(N.isNtpz(ntpzItems()), true);
    assert.equal(N.isNtpz([{ str: 'Прайс-лист', width: 20, transform: [1, 0, 0, 1, 0, 0] }]), false);
    assert.equal(N.isNtpz([]), false);
  });

  test('дата, число позиций; плоскоовальная труба и гнутый швеллер — пропущены', () => {
    assert.equal(parsed.date, '2026-12-21');
    assert.equal(parsed.supplier, 'НТПЗ');
    assert.equal(parsed.items.length, 18);
    assert.equal(parsed.skipped, 2);
    assert.equal(by(/Швеллер|ПО/).length, 0);
  });

  test('цена — из своей колонки, раздел — свой', () => {
    const p = by(/^Труба квадратная ГОСТ 30245, 8639: 40х40x3,0 ГК 12м$/)[0];
    assert.equal(p.price, 51000);
    assert.equal(p.key, 'pipe-prof:40×40×3');
    assert.equal(p.variant, 'profile');
    assert.equal(p.length, 12);
    assert.equal(by(/^Труба квадратная ТУ: 40х40/)[0].price, 46000);
    assert.equal(by(/Ду 25/)[0].key, 'vgp:25×3,2');
  });

  test('марка — из строки или из заголовка: «ст 09Г2С» — не «Ст 09»', () => {
    assert.equal(by(/80х80/)[0].grade, '09Г2С');
    assert.equal(by(/Ст20/)[0].grade, 'Ст20');
    assert.equal(by(/0,8х1250х2500$/)[0].grade, '08пс');
    assert.equal(by(/ГОСТ 14637/)[0].grade.toLowerCase(), 'ст3');
    assert.equal(by(/Арматура/)[0].grade, 'А240С');
    assert.equal(by(/ГОСТ 10704, 8644: Дн 76x3,5 12м$/)[0].grade, null);
  });

  test('лист: раскрой, физический и теоретический вес, оцинковка, без длины', () => {
    const [plain, phys] = [by(/ст3: 5,0х1500х6000$/)[0], by(/ст3: 5,0х1500х6000 физ$/)[0]];
    assert.equal(plain.key, 'sheet:5 мм');
    assert.equal(plain.cut, '1,5×6');
    assert.match(plain.weightNote, /теоретического/);
    assert.match(phys.weightNote, /физического/);
    assert.equal(by(/ОЦ/)[0].key, 'sheet-zinc:0,8 мм');
    assert.equal(by(/: 5,0х1500$/)[0].special, 'длина листа не указана');
  });

  test('«меб» отдельным куском текста — мебельная труба', () => {
    assert.equal(by(/меб/)[0].special, 'мебельная труба');
    assert.equal(by(/меб/)[0].price, 62000);
  });

  test('другая вёрстка — ошибка, а не половина цен', () => {
    const fail = /раскладка прайса НТПЗ изменилась/;
    assert.throws(() => N.parseNtpz(ntpzItems().filter((i) => i.str !== 'Цена')), fail);
    assert.throws(() => N.parseNtpz(ntpzItems(COLUMNS, 'сегодня')), fail);
    assert.throws(() => N.parseNtpz(ntpzItems([])), fail);
    // цены съехали относительно шапки
    assert.throws(() => N.parseNtpz(ntpzItems().map((i) => (/^\d{2} \d{3}$/.test(i.str)
      ? { ...i, transform: [1, 0, 0, 1, i.transform[4] - 25, i.transform[5]] } : i))), fail);
    // незнакомые разделы — большинство
    assert.throws(() => N.parseNtpz(ntpzItems([[['Крепёж'], ['М10', '90 000'], ['М12', '91 000']], [['Труба ВГП'], ['Ду 25x3,2 6м', '53 000']]])), fail);
  });
});
