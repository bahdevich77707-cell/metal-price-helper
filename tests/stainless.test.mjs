import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const M = require('../match-core.js');
const P = require('../parse-core.js');
const H = require('../helper-core.js');

// Нержавеющий лист (решение Андрея 2026-12-16, вариант 1). В прайсе МС марка — длинная строка:
// «х/к н/с AISI 304 (08Х18Н10) 2B (матовый)» = прокат + тип + сталь + синоним + отделка + плёнка. Сопоставляем по СТАЛИ;
// отделку, если клиент её назвал, учитываем; не назвал — все отделки точные, а менеджеру подсказка с вилкой цен («уточните
// у клиента»); в расчёт — средняя по всем (разброс по отделке законный, это не «другой товар»).
const want = (line) => Object.assign(P.parseLine(line), { text: line });
const ss = (grade, price, extra = {}) => Object.assign({ key: 'sheet:2 мм', kind: 'sheet', name: 'Лист 2 мм', grade, variant: null, metal: 'stainless',
  cut: null, special: null, price, priceNote: null, text: 'НЕРЖАВ: ' + grade + ' 2', unit: 'т',
  source: { type: 'mc', label: 'Прайс МС', date: '2026-12-10', stale: false } }, extra);
const REQ = 'Лист нержавеющий AISI 304 2 мм — 1 т';
const levelOf = (line, grade) => M.compare(want(line), ss(grade, 300000)).level;

describe('марка нержавейки из строки прайса — это сталь, а не вся строка', () => {
  test('AISI 304 = «х/к н/с AISI 304 (08Х18Н10) 2B (матовый)» и в других написаниях', () => {
    const g = M.gradeGroup('AISI 304');
    for (const s of ['х/к н/с AISI 304 (08Х18Н10) 2B (матовый)', 'х/к н/с AISI 304 (08Х18Н10) 4N+PE (шлиф.)', 'г/к н/с AISI 304 (08Х18Н10) No1',
      'х/к н/с AISI 304 (08Х18Н10) BA(зеркальный)', 'г/к н/с 08Х18Н10', 'х/к б/н 08X18H10']) assert.equal(M.gradeGroup(s), g, s);
  });
  test('AISI 321 = 12Х18Н10Т (в том числе «(ACRONI)»), AISI 316 = 10Х17Н13М2Т', () => {
    assert.equal(M.gradeGroup('г/к н/с 12Х18Н10Т (ACRONI)'), M.gradeGroup('AISI 321'));
    assert.equal(M.gradeGroup('г/к н/с AISI 321 (12Х18Н10Т) No1'), M.gradeGroup('AISI 321'));
    assert.equal(M.gradeGroup('х/к н/с 10Х17Н13М2Т'), M.gradeGroup('AISI 316'));
  });
  test('L, Ti, S — другие стали: 304L ≠ 304, 316L ≠ 316, 316Ti ≠ 316, а 304L = 304L (в том числе с кириллической «В» в «2В»)', () => {
    assert.notEqual(M.gradeGroup('х/к н/с AISI 304L (03Х18Н11) 2В'), M.gradeGroup('AISI 304'));
    assert.equal(M.gradeGroup('х/к н/с AISI 304L (03Х18Н11) 2В'), M.gradeGroup('AISI 304L'));
    assert.notEqual(M.gradeGroup('г/к н/с AISI 316L No1'), M.gradeGroup('AISI 316'));
    assert.notEqual(M.gradeGroup('х/к н/с AISI 316Ti 2B (матовый)'), M.gradeGroup('AISI 316'));
  });
  test('другая сталь и не нержавейка не задеты', () => {
    assert.equal(M.gradeGroup('х/к б/н AISI 430 (08Х17) 2B (матовый)'), M.gradeGroup('AISI 430'));
    assert.notEqual(M.gradeGroup('х/к б/н AISI 430 (08Х17) 2B (матовый)'), M.gradeGroup('AISI 304'));
    assert.equal(M.gradeGroup('Ст3'), 'st3');
    assert.equal(M.gradeGroup('09Г2С'), '09g2s');
    assert.equal(M.gradeGroup('Ст3сп5 полимер') === 'st3', false, 'по префиксу по-прежнему не равняем');
  });
});

describe('запрос без отделки: все отделки той же стали — точные', () => {
  test('2B, 4N, BA, No1 — совпадение; другая сталь (430, 304L, 316) — другое предложение или нет', () => {
    for (const g of ['х/к н/с AISI 304 (08Х18Н10) 2B (матовый)', 'х/к н/с AISI 304 (08Х18Н10) 4N+PE (шлиф.)',
      'х/к н/с AISI 304 (08Х18Н10) BA+PE (зеркальный)', 'г/к н/с AISI 304 (08Х18Н10) No1'])
      assert.equal(levelOf(REQ, g), 'match', g);
    assert.equal(levelOf(REQ, 'х/к б/н AISI 430 (08Х17) 2B (матовый)'), 'similar');
    assert.equal(levelOf(REQ, 'х/к н/с AISI 304L (03Х18Н11) 2В'), 'similar');
  });

  test('рифлёный лист (TEAR PLATE) — не обычный: другое предложение', () => {
    assert.equal(levelOf(REQ, 'х/к н/с AISI 304 (08Х18Н10) TEAR PLATE (рифлен.)'), 'similar');
    const tear = ss('х/к н/с AISI 304 (08Х18Н10) TEAR PLATE (рифлен.)', 310000, { key: 'sheet:3 мм' });
    assert.equal(M.compare(want('Лист нерж AISI 304 3 мм рифлёный — 1 т'), tear).level, 'match', 'рифлёный запрос — рифлёный лист');
    assert.equal(M.compare(want('Лист нерж AISI 304 3 мм — 1 т'), tear).level, 'similar', 'обычный запрос — рифлёный не подходит');
  });

  test('подсказка с вилкой цен и перечнем отделок; в расчёт — средняя по всем, а не самая дешёвая «кучка»', () => {
    const prices = [228000, 283000, 285000, 291000, 295000, 303000, 305000, 309000, 310000, 325000, 330000];
    const grades = ['4N+PE (шлиф.)', '2B (матовый)', '2B (матовый)', '2B (матовый)', '2B (матовый)', '2B (матовый)', '4N+PE (шлиф.)',
      '4N+PE (шлиф.)', '4N+PE (шлиф.)', 'BA+PE (зеркальный)', 'BA+PE (зеркальный)'];
    const items = prices.map((p, i) => ss('х/к н/с AISI 304 (08Х18Н10) ' + grades[i], p));
    const r = M.findFor(want(REQ), [], items);
    assert.equal(r.mc.price, 303000, 'средняя (шестая из 11) по всем, а не кластер самых дешёвых 228 000');
    assert.deepEqual([r.mcRange.min, r.mcRange.max, r.mcRange.count, r.mcRange.dropped], [228000, 330000, 11, 0]);
    assert.match(r.hint, /Отделка листа в заявке не указана — уточните у клиента; в прайсе МС цены от 228 000 до 330 000 ₽\/т/);
    assert.match(r.hint, /2B матовый/);
    assert.match(r.hint, /4N шлифованный/);
    assert.match(r.hint, /BA зеркальный/);
  });

  test('одна отделка в прайсе — подсказка про отделку без вилки', () => {
    const r = M.findFor(want(REQ), [], [ss('х/к н/с AISI 304 (08Х18Н10) 2B (матовый)', 290000)]);
    assert.equal(r.mc.price, 290000);
    assert.match(r.hint, /Отделка листа в заявке не указана — уточните у клиента/);
    assert.ok(!/цены от/.test(r.hint));
  });
});

describe('запрос с названной отделкой или прокатом — учитываем', () => {
  const g2B = 'х/к н/с AISI 304 (08Х18Н10) 2B (матовый)', g4N = 'х/к н/с AISI 304 (08Х18Н10) 4N+PE (шлиф.)',
    gBA = 'х/к н/с AISI 304 (08Х18Н10) BA+PE (зеркальный)', gNo1 = 'г/к н/с AISI 304 (08Х18Н10) No1';

  test('«2B» или «матовый» — только 2B (и 2B с плёнкой); 4N и BA — другие предложения с названием отделки', () => {
    for (const line of ['Лист нерж AISI 304 2 мм 2B — 1 т', 'Лист нерж AISI 304 2 мм матовый — 1 т']) {
      assert.equal(levelOf(line, g2B), 'match', line);
      assert.equal(levelOf(line, 'х/к н/с AISI 304 (08Х18Н10) 2B+PE (матовый)'), 'match', line);
      assert.equal(levelOf(line, g4N), 'similar', line);
    }
    const r = M.compare(want('Лист нерж AISI 304 2 мм 2B — 1 т'), ss(g4N, 1));
    assert.ok(r.diffs.some((d) => /отделка 4N шлифованный вместо 2B матовый/.test(d)), r.diffs.join('; '));
  });

  test('«BA» / «зеркальный» — только зеркальные; «шлифованный» / «4N» — только шлифованные; «No1» — горячекатаные', () => {
    assert.equal(levelOf('Лист нерж AISI 304 2 мм зеркальный — 1 т', gBA), 'match');
    assert.equal(levelOf('Лист нерж AISI 304 2 мм BA — 1 т', g2B), 'similar');
    assert.equal(levelOf('Лист нерж AISI 304 2 мм шлифованный — 1 т', g4N), 'match');
    assert.equal(levelOf('Лист нерж AISI 304 2 мм 4N — 1 т', gBA), 'similar');
    assert.equal(levelOf('Лист нерж AISI 304 2 мм No1 — 1 т', gNo1), 'match');
  });

  test('отделка названа — подсказки «уточните у клиента про отделку» нет', () => {
    const r = M.findFor(want('Лист нерж AISI 304 2 мм 2B — 1 т'), [], [ss(g2B, 290000), ss(g4N, 310000)]);
    assert.equal(r.mc.price, 290000);
    assert.ok(!r.hint || !/Отделка листа в заявке не указана/.test(r.hint), r.hint);
  });

  test('«х/к» в запросе: горячекатаный лист — другое предложение, холоднокатаный — совпадение; «г/к» — наоборот', () => {
    assert.equal(levelOf('Лист нерж. х/к AISI 304 2 мм — 1 т', g2B), 'match');
    assert.equal(levelOf('Лист нерж. х/к AISI 304 2 мм — 1 т', gNo1), 'similar');
    assert.equal(levelOf('Лист нерж г/к AISI 304 2 мм — 1 т', gNo1), 'match');
    assert.equal(levelOf('Лист нерж г/к AISI 304 2 мм — 1 т', g2B), 'similar');
  });

  // Регресс с настоящего прайса: текст позиции МС начинается с названия раздела заглавными («СТАЛЬ ЛИСТОВАЯ НЕРЖАВ…»), и
  // «ВАЯ» из «ЛИСТОВАЯ» при замене кириллических В и А на латинские давало ложную отделку «BA зеркальный»
  test('название раздела прайса («ЛИСТОВАЯ») не даёт ложной отделки BA: No1 остаётся No1', () => {
    const it = ss('г/к н/с AISI 304 (08Х18Н10) No1', 300000, { key: 'sheet:4 мм', text: 'СТАЛЬ ЛИСТОВАЯ НЕРЖАВ НИКЕЛЕСОД: г/к н/с AISI 304 (08Х18Н10) No1 4' });
    assert.equal(M.compare(want('Лист нерж AISI 304 4 мм No1 — 1 т'), it).level, 'match');
    assert.equal(M.compare(want('Лист нерж AISI 304 4 мм BA — 1 т'), it).level, 'similar');
    const r = M.findFor(want('Лист нерж AISI 304 4 мм — 1 т'), [], [it]);
    assert.match(r.hint, /No1/);
    assert.ok(!/BA зеркальный/.test(r.hint), r.hint);
  });

  test('прокат не назван — не разбираем: подходят и х/к, и г/к', () => {
    assert.equal(levelOf(REQ, gNo1), 'match');
  });
});

describe('разбор запроса: отделка и «х/к» не ломают позицию', () => {
  test('«2B», «4N», «No1» не превращаются в количество и размер: тонны и ключ верные', () => {
    for (const [line, key] of [['Лист нержавеющий AISI 304 2 мм 2B — 1 т', 'sheet:2 мм'], ['Лист нерж AISI 304 1,5 мм 4N — 1 т', 'sheet:1,5 мм'],
      ['Лист нерж AISI 304 2х1250х2500 2B — 1 т', 'sheet:2 мм 1,25×2,5'], ['Лист нерж г/к AISI 304 4 мм No1 — 1 т', 'sheet:4 мм'],
      ['Лист нерж AISI 430 2 мм 4N+PE — 1 т', 'sheet:2 мм'], ['Лист нерж AISI 304 2 мм BA+PE — 1 т', 'sheet:2 мм']]) {
      const p = P.parseLine(line);
      assert.equal(p.key, key, line);
      assert.equal(p.tons, 1, line);
    }
  });
  test('«х/к» у нержавейки — тот же лист, а не отдельный «холоднокатаный» ключ (в прайсе МС его нет)', () => {
    assert.equal(P.parseLine('Лист нерж. х/к AISI 304 2 мм — 1 т').key, 'sheet:2 мм');
  });
  test('чёрный х/к лист по-прежнему отдельный ключ', () => {
    assert.equal(P.parseLine('Лист х/к 2 мм — 1 т').key, 'sheet-cold:2 мм');
  });
});

describe('в строке заявки', () => {
  const SRC = { type: 'mc', label: 'Прайс МС', date: '2026-12-10', stale: false, fileId: 'fm', fileName: 'metserv.zip', fileUrl: 'https://drive.google.com/open?id=fm' };
  let i = 0;
  const it = (grade, price) => ss(grade, price, { source: SRC, fileIdx: i++ });

  test('все отделки — в «Точных совпадениях», подсказка в строке, цена — средняя; черная сталь и алюминий не показываются', () => {
    const mc = [it('х/к н/с AISI 304 (08Х18Н10) 2B (матовый)', 290000), it('х/к н/с AISI 304 (08Х18Н10) 4N+PE (шлиф.)', 305000),
      it('х/к н/с AISI 304 (08Х18Н10) BA+PE (зеркальный)', 325000), ss('Ст3', 60000, { metal: 'steel', source: SRC, fileIdx: i++ }),
      ss(null, 400000, { metal: 'aluminium', source: SRC, fileIdx: i++ })];
    const row = H.evaluate({ text: REQ, rate: '3,65', today: '2026-12-16', sources: { offers: [], mc, list: [] } }).rows[0];
    assert.equal(row.variants.filter((v) => v.type === 'exact').length, 3);
    assert.equal(row.variants.length, 3, 'чужие категории не показаны');
    assert.equal(row.price, 305000);
    assert.match(row.matchHint, /Отделка листа в заявке не указана/);
  });
});
