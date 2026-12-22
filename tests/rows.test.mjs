import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const H = createRequire(import.meta.url)('../helper-core.js');

// Одна строка заявки → что видит менеджер
const one = (text, extra = {}) => H.evaluate({ text, ...extra }).rows[0];

describe('статусы строк', () => {
  test('не металл: бетон, кирпич — «не металл», в расчёт не идёт, тоннаж неполным не делает', () => {
    const r = H.evaluate({ text: 'Бетон М300 — 5 м3\nКирпич керамический М150 — 2000 шт\nДвутавр 20 — 714,286 м' });
    assert.deepEqual(r.rows.map((x) => [x.status, x.statusText]),
      [['nonMetal', 'не металл'], ['nonMetal', 'не металл'], ['ok', null]]);
    assert.equal(r.rows[0].source, 'Бетон М300 — 5 м3');
    assert.equal(r.rows[0].tons, null);
    assert.equal(r.rows[0].name, null);
    assert.equal(r.totals.tons, 15);
    assert.ok(!r.warnings.some((w) => w.startsWith('Тоннаж неполный')));
  });

  test('металл, которого нет в калькуляторе (сетка кладочная), — «вне расчёта»; вернули в расчёт — «вес не определён», название как в письме', () => {
    const off = H.evaluate({ text: '3. Сетка кладочная 50х50х4 ГОСТ 23279-2012 — 20 шт' }).rows[0];
    assert.equal(off.status, 'extra'); // Андрей, 2026-12-22: список «вне расчёта», в тоннаж и КП не идёт
    assert.equal(off.statusText, 'вне расчёта');
    assert.equal(off.metal, false);
    const r = H.evaluate({ text: '3. Сетка кладочная 50х50х4 ГОСТ 23279-2012 — 20 шт', edits: { 0: { keep: '1' } } });
    const row = r.rows[0];
    assert.equal(row.status, 'noWeight');
    assert.equal(row.statusText, 'вес не определён');
    assert.equal(row.name, 'Сетка кладочная 50х50х4 ГОСТ 23279-2012'); // размер не переписан на свой лад
    assert.equal(row.note, 'позиции нет в калькуляторе веса');
    assert.equal(row.qty, 20);
    assert.equal(row.unit, 'шт');
    assert.equal(row.gost, 'ГОСТ 23279-2012');
    assert.equal(row.tons, null);
    assert.equal(row.mcLink.copy, 'Сетка кладочная 50х50х4 ГОСТ 23279-2012');
    assert.ok(r.warnings.includes('Тоннаж неполный (нет веса у 1 поз.), ставка доставки может измениться'));
  });

  test('штуки без длины хлыста — «уточните длину», веса нет, тоннаж неполный', () => {
    const r = H.evaluate({ text: 'Арматура ф16 А500С — 10 шт' });
    const row = r.rows[0];
    assert.equal(row.status, 'needLength');
    assert.equal(row.statusText, 'уточните длину');
    assert.equal(row.tons, null);
    assert.equal(r.totals.noWeight, 1);
    assert.ok(r.warnings.includes('Тоннаж неполный (нет веса у 1 поз.), ставка доставки может измениться'));
  });

  test('неуверенное сопоставление: тонны из письма есть, а размер не узнан точно — в расчёте, но помечено', () => {
    const r = H.evaluate({ text: 'Уголок 25*80*10 — 0,091 т' });
    assert.deepEqual(r.rows.map((x) => [x.status, x.statusText, x.tons, x.note]), [
      ['unsure', 'неуверенное сопоставление', 0.091, 'размера нет в калькуляторе веса'],
    ]);
    assert.equal(r.totals.tons, 0.091);
  });

  test('ничего не угадывается: нераспознанная строка не становится позицией с выдуманным размером', () => {
    const row = one('Изделие по чертежу КМ-12 лист 3 — 4 шт');
    assert.equal(row.status, 'unrecognized');
    assert.equal(row.statusText, 'не распознано');
    assert.equal(row.name, null);
    assert.equal(row.tons, null);
  });

  test('такой металл в тоннах — тонны клиента как есть', () => {
    const row = one('Проволока вязальная 1,2 мм — 0,5 т');
    assert.equal(row.status, 'ok');
    assert.equal(row.name, 'Проволока вязальная 1,2 мм');
    assert.equal(row.tons, 0.5);
  });
});

// Двутавр 20 по ГОСТ 8239-89 — 21,0 кг/м: 714,286 м — 15 т
const BEAM = 'Двутавр 20 — 714,286 м';
const MESH = 'Сетка кладочная 50х50х4 — 20 шт';
const key = (text, i = 0) => H.evaluate({ text }).rows[i].key;

describe('ручной вес', () => {
  test('у позиции «вес не определён» ручной вес входит в тоннаж и сумму', () => {
    const text = `${BEAM}\n${MESH}`;
    const prices = { [key(text)]: '80 000', [key(text, 1)]: '61 000' };
    const r = H.evaluate({ text, rate: '3,65', prices, edits: { 1: { tons: '0,6' } } });
    const mesh = r.rows[1];
    assert.equal(mesh.status, 'noWeight'); // статус — почему вес не посчитан; вес вписал менеджер
    assert.equal(mesh.tons, 0.6);
    assert.equal(mesh.weightSource, 'manual');
    assert.equal(mesh.entryPerTon, 1905); // 61 000 / 1,22 × 0,0365 + 80 = 1 905
    assert.equal(mesh.sum, 1143);         // 1 905 × 0,6
    assert.equal(r.totals.tons, 15.6);
    assert.equal(r.totals.sum, 38245);    // 2 473,44 × 15 + 1 905 × 0,6 = 38 244,60
    assert.equal(r.totals.noWeight, 0);
    assert.ok(!r.warnings.some((w) => w.startsWith('Тоннаж неполный')));
  });

  test('ручной вес меняет и ставку доставки: 4,5 т + 0,5 т вручную = 5 т → 160', () => {
    const r = H.evaluate({ text: `Двутавр 20 — 214,286 м\n${MESH}`, edits: { 1: { tons: '0,5' } } });
    assert.equal(r.delivery.tons, 5);
    assert.equal(r.delivery.rate, 160);
  });

  test('ручной вес заменяет и посчитанный; стёртый или мусор — снова расчёт', () => {
    assert.equal(H.evaluate({ text: BEAM, edits: { 0: { tons: '14' } } }).totals.tons, 14);
    for (const tons of ['', 'абв']) {
      const row = H.evaluate({ text: BEAM, edits: { 0: { tons } } }).rows[0];
      assert.equal(row.tons, 15);
      assert.equal(row.weightSource, 'calc');
    }
  });
});

describe('правка строки', () => {
  const LINE = 'Двутавр 30Б2 (12м) С245 — 24 м'; // 36,7 кг/м × 24 м = 0,881 т

  test('правка количества пересчитывает строку и итог', () => {
    const k = key(LINE);
    const r = H.evaluate({ text: LINE, rate: '3,65', prices: { [k]: '80 000' }, edits: { 0: { qty: '48' } } });
    const row = r.rows[0];
    assert.equal(row.qty, 48);
    assert.equal(row.tons, 1.762); // 36,7 × 48
    assert.equal(row.sum, 4217);   // 2 393,44 × 1,762 = 4 217,24
    assert.equal(r.totals.tons, 1.762);
    assert.equal(r.totals.sum, 4217);
    assert.equal(row.source, LINE); // исходная строка письма видна по-прежнему
  });

  test('правка размера: 30Б2 → 35Б2 — другой вес, другая позиция; длина хлыста и марка остаются', () => {
    const row = H.evaluate({ text: LINE, edits: { 0: { name: 'Двутавр 35Б2' } } }).rows[0];
    assert.equal(row.name, 'Двутавр 35Б2');
    assert.equal(row.tons, 1.19); // 49,6 × 24
    assert.equal(row.lengthText, '12 м');
    assert.equal(row.grade, 'С245');
    assert.notEqual(row.key, key(LINE)); // цена 30Б2 к 35Б2 не прилипает
  });

  test('ГОСТ балки из письма остаётся после правки: 30Б2 по ГОСТ 26020-83 — 36,6 кг/м', () => {
    const row = H.evaluate({ text: 'Двутавр 30Б2 ГОСТ 26020-83 — 24 м', edits: { 0: { qty: '100' } } }).rows[0];
    assert.equal(row.tons, 3.66);
    assert.equal(row.gost, 'ГОСТ 26020-83');
  });

  test('вписанная длина хлыста снимает «уточните длину»: Ø16 — 1,58 кг/м × 11,7 м × 10 шт = 0,185 т', () => {
    const row = H.evaluate({ text: 'Арматура ф16 А500С — 10 шт', edits: { 0: { length: '11,7' } } }).rows[0];
    assert.equal(row.status, 'ok');
    assert.equal(row.lengthText, '11,7 м');
    assert.equal(row.tons, 0.185);
  });

  test('правка единицы: те же 2 — уже тонны', () => {
    const row = H.evaluate({ text: 'Двутавр 30Б2 — 2 шт', edits: { 0: { unit: 'т' } } }).rows[0];
    assert.equal(row.status, 'ok');
    assert.deepEqual([row.qty, row.unit, row.tons], [2, 'т', 2]);
  });

  test('количество-мусор — не число: веса нет, «не указано количество»', () => {
    const row = H.evaluate({ text: LINE, edits: { 0: { qty: 'много' } } }).rows[0];
    assert.equal(row.status, 'noWeight');
    assert.equal(row.note, 'не указано количество');
    assert.equal(row.tons, null);
  });

  test('нераспознанную строку менеджер может назвать сам — дальше она считается как позиция', () => {
    const text = 'Изделие по чертежу КМ-12 — 4 шт';
    assert.equal(one(text).status, 'unrecognized');
    const row = H.evaluate({ text, edits: { 0: { name: 'Двутавр 30Б2', qty: '24', unit: 'м' } } }).rows[0];
    assert.equal(row.status, 'ok');
    assert.equal(row.tons, 0.881);
    assert.equal(row.source, text);
  });
});

describe('удаление строки', () => {
  test('удалённая строка видна как удалённая и не участвует в расчёте: ни тонн, ни суммы, ни счётчиков', () => {
    const text = `${BEAM}\nДвутавр 30Б2 — 24 м\n${MESH}`;
    const k = key(text, 1);
    const r = H.evaluate({ text, rate: '3,65', prices: { [k]: '80 000' }, edits: { 1: { deleted: true }, 2: { deleted: true } } });
    assert.equal(r.rows.length, 3);
    assert.deepEqual(r.rows.map((x) => x.deleted), [false, true, true]);
    assert.equal(r.rows[1].sum, null);
    assert.equal(r.totals.tons, 15);
    assert.equal(r.totals.sum, 0);
    assert.equal(r.totals.recognized, 1);
    assert.equal(r.totals.noWeight, 0);        // удалённая сетка тоннаж неполным не делает
    assert.equal(r.totals.sumNote, 'без 1 позиции, цену уточнить у снабжения'); // двутавр 20 — без цены
  });

  test('удалённая позиция с ценой выводит заявку из ставки доставки: 15 т − удалено = 4,999 т', () => {
    const r = H.evaluate({ text: `Двутавр 20 — 238,048 м\n${BEAM}`, edits: { 1: { deleted: true } } });
    assert.equal(r.delivery.tons, 4.999);
    assert.equal(r.delivery.rate, null);
  });
});

describe('цена у позиции без веса', () => {
  const TODAY = '2026-12-05';

  test('цену можно вписать до веса: она видна и запоминается, но без веса в сумму не идёт', () => {
    const k = key(MESH);
    const r = H.evaluate({ text: MESH, rate: '3,65', today: TODAY, prices: { [k]: '61 000' } });
    assert.equal(r.rows[0].price, 61000);
    assert.equal(r.rows[0].priceInfo.sourceLabel, 'mc.ru вручную');
    assert.equal(r.rows[0].sum, null);
    assert.equal(r.totals.sum, 0);
    assert.deepEqual(r.memory, { [k]: { value: 61000, date: TODAY, source: 'mc-manual' } });
  });

  test('подсказка из памяти есть и у позиции без веса', () => {
    const k = key(MESH);
    const r = H.evaluate({ text: MESH, today: TODAY, edits: { 0: { keep: '1' } }, memory: { [k]: { value: 61000, date: TODAY, source: 'mc-manual' } } });
    assert.equal(r.rows[0].hint.text, '61 000, вписана 05.12');
  });

  test('у не металла, нераспознанной и удалённой строки цены нет', () => {
    const r = H.evaluate({ text: `Бетон М300 — 5 м3\nПрошу счёт\n${MESH}`, edits: { 2: { deleted: true } } });
    assert.deepEqual(r.rows.map((x) => x.priceNote), [null, null, null]);
  });
});

describe('правка строки: что переносится из письма', () => {
  test('сменили сортамент — марка и ГОСТ из письма к новой позиции не приклеиваются', () => {
    const rebar = H.evaluate({ text: 'Арматура 12 А500С — 100 м', edits: { 0: { name: 'Двутавр 30Б2' } } }).rows[0];
    assert.equal(rebar.status, 'ok');
    assert.equal(rebar.tons, 3.67); // 36,7 кг/м × 100 м
    assert.equal(rebar.grade, null);
    const angle = H.evaluate({ text: 'Уголок 50х5 ГОСТ 8509-93 — 100 м', edits: { 0: { name: 'Двутавр 20' } } }).rows[0];
    assert.equal(angle.gost, null);
  });

  test('ГОСТ в новой позиции заменяет ГОСТ из письма: 30Б2 по ГОСТ Р 57837-2017 вместо 26020-83', () => {
    const row = H.evaluate({ text: 'Двутавр 30Б2 ГОСТ 26020-83 — 100 м',
      edits: { 0: { name: 'Двутавр 30Б2 ГОСТ Р 57837-2017' } } }).rows[0];
    assert.equal(row.gost, 'ГОСТ Р 57837-2017');
    assert.equal(row.tons, 3.67);
  });

  test('количество вписано, а единицы нет — количество видно, просим единицу, вес не выдумываем', () => {
    const row = H.evaluate({ text: 'Арматура ф16 А500С', edits: { 0: { qty: '10' } } }).rows[0];
    assert.equal(row.qty, 10);
    assert.equal(row.unit, null);
    assert.equal(row.status, 'noWeight');
    assert.equal(row.note, 'выберите единицу количества');
    assert.equal(row.tons, null);
  });
});

describe('ручной вес и расчёт рядом', () => {
  test('вес вписан вручную — рядом виден расчётный, и он меняется с количеством', () => {
    const LINE = 'Двутавр 30Б2 — 24 м';
    const row = H.evaluate({ text: LINE, edits: { 0: { tons: '5', qty: '48' } } }).rows[0];
    assert.equal(row.tons, 5);
    assert.equal(row.weightSource, 'manual');
    assert.equal(row.calcTons, 1.762);
  });

  test('откуда вес: расчёт, письмо, вручную или веса нет', () => {
    const r = H.evaluate({ text: 'Двутавр 30Б2 — 24 м\nДвутавр 30Б2 — 2 т\nСетка кладочная 50х50х4 — 20 шт\nБетон М300 — 5 м3' });
    assert.deepEqual(r.rows.map((x) => x.weightSource), ['calc', 'letter', null, null]);
  });
});

describe('что можно править у строки', () => {
  test('металл или нет, есть ли у позиции длина хлыста и что показать в поле длины', () => {
    const r = H.evaluate({ text: 'Труба профильная 120*80*5 (6-12м) — 18 м\nЛист 16 мм 1,5×3 — 4 шт\nСетка кладочная 50х50х4 — 20 шт\nБетон М300 — 5 м3', edits: { 2: { keep: '1' } } });
    assert.deepEqual(r.rows.map((x) => [x.metal, x.lengthEditable, x.lengthInput]),
      [[true, true, '6–12'], [true, false, ''], [true, false, ''], [false, false, '']]);
    assert.deepEqual(r.units, ['м', 'шт', 'лист', 'т']);
  });
});

describe('не металл: трубы из пластика, сталь со словом из списка', () => {
  test('ПЭ, ПНД, ПВХ, полипропилен — не металл, веса стали у них нет', () => {
    for (const text of ['Труба ПЭ 110х6,6 — 100 м', 'Труба ПНД 32х2 — 50 м', 'Труба ПВХ 110 — 10 шт', 'Труба полипропиленовая 20 — 100 м']) {
      assert.equal(one(text).status, 'nonMetal', text);
    }
  });

  test('«Брус стальной» — не «не металл»', () => {
    assert.notEqual(one('Брус стальной 50х50 — 10 м').status, 'nonMetal');
  });
});
