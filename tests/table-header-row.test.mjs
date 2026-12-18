import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const H = createRequire(import.meta.url)('../helper-core.js');

// Андрей, 2026-12-18 (письмо НЗТМ): «это шапка — наименование и тоннаж; если такие надписи есть, это шапка таблицы».
// Строка шапки — не «не распознано», а «шапка таблицы»: по ней поняты колонки, в расчёт она не идёт.
const TEXT = 'Наименование\tГОСТ\tМарка стали\tДефицит вес, тн\n' +
  'Двутавр 24М\tГОСТ 19425-74\tС345-6\t0,460\n' +
  'Двутавр 25Ш1\tГОСТ Р 57837-2017\tС345-6\t8,466';

describe('строка шапки таблицы', () => {
  test('шапка помечена «шапка таблицы», не металл и не «не распознано»', () => {
    const r = H.evaluate({ text: TEXT, rate: '3,65' }).rows[0];
    assert.equal(r.status, 'header');
    assert.equal(r.statusText, 'шапка таблицы');
    assert.equal(r.metal, false);
  });

  test('позиции под шапкой читаются по её колонкам: 24М — монорельсовый, тонны из колонки «вес, тн»', () => {
    const rows = H.evaluate({ text: TEXT, rate: '3,65' }).rows;
    assert.equal(rows[1].key, 'beam:24М');
    assert.equal(rows[1].tons, 0.46);
    assert.equal(rows[2].tons, 8.466);
  });

  test('кусок двухэтажной шапки «вес, тн» — тоже шапка; мусор распознавания «== — ~~» — по-прежнему «не распознано»', () => {
    assert.equal(H.evaluate({ text: 'вес, тн', rate: '3,65' }).rows[0].status, 'header');
    assert.equal(H.evaluate({ text: '== — ~~', rate: '3,65' }).rows[0].status, 'unrecognized');
  });
});

// Андрей, 2026-12-18: «мы работаем только с конкретными позициями» — шапку в списке позиций не показываем вовсе,
// нумерация позиций — с первой настоящей позиции.
describe('шапка таблицы не входит в список позиций', () => {
  test('у шапки нет номера; позиции под ней — 1, 2', () => {
    const rows = H.evaluate({ text: TEXT, rate: '3,65' }).rows;
    assert.equal(rows[0].no, null);
    assert.deepEqual(rows.slice(1).map((r) => r.no), [1, 2]);
  });
});
