import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const B = require('../butb-core.js');
const E = require('../butb-export.js');

const it = (name, size, payment, avg, volume, extra = {}) => Object.assign({ name, size, grade: 'Ст3', delivery: 'Франко-склад покупателя', payment,
  currency: 'BYN', unit: 'т', avg, volume, deals: 1, min: avg, max: avg }, extra);
const rep = (date, items) => ({ ok: true, type: 'results', date, items: items.map((x) => Object.assign(x, {
  category: B.categoryOf(x.name).category, ferrous: B.categoryOf(x.name).ferrous, perTon: x.unit === 'т', key: B.keyOf(Object.assign({ type: 'results' }, x)) })) });
const list = [
  rep('2026-12-23', [it('Арматура', '12', 'Отсрочка', 1500.5, 10), it('Лист', '8', 'Отсрочка', 2000, 5)]),
  rep('2026-12-24', [it('Арматура', '12', 'Отсрочка', 1600, 30), it('Арматура', '12', 'Предоплата', 1400, 2)]),
];
const v = () => B.volumes(list, { type: 'results' });
const lines = (csv) => csv.replace(/^\uFEFF/, '').split('\r\n');

describe('выгрузка биржи в Excel', () => {
  test('сводка за период: BOM, «;», числа с запятой, колонки по каждой оплате', () => {
    const csv = E.summaryCsv(v());
    assert.equal(csv.charCodeAt(0), 0xFEFF);
    const [head, first] = lines(csv);
    assert.match(head, /^Позиция;Марка;Поставка;Категория;Ед\.;Валюта;Продано;Сделок;Дней с торгами;Средняя, отсрочка;/);
    assert.match(head, /Средняя, предоплата/);
    assert.match(first, /^Арматура 12;Ст3;Франко-склад покупателя;Арматура;т;BYN;42;3;2;1575,13;99,5;6,63;23\.12\.2026;24\.12\.2026;1400;/);
    assert.equal(lines(csv).length, 3);
  });

  test('сделки по датам: строка на каждую сделку', () => {
    const l = lines(E.dealsCsv(v()));
    assert.equal(l.length, 5);
    assert.equal(l[1], '23.12.2026;Арматура 12;Ст3;Франко-склад покупателя;Арматура;Отсрочка;т;10;1;1500,5;1500,5;1500,5;;;BYN');
  });

  test('отмеченные позиции: только они, колонки оплат — только их; без отметок — всё', () => {
    const id = E.id(v().rows.find((r) => r.name === 'Лист'));
    const one = E.pick(v(), { [id]: true });
    assert.deepEqual([one.rows.length, one.payments], [1, ['Отсрочка']]);
    assert.equal(E.pick(v(), {}).rows.length, 2);
  });

  test('последние торги: цена, изменение и объём', () => {
    const l = lines(E.latestCsv(B.table(list, { type: 'results' })));
    assert.match(l[0], /^Дата торгов;Позиция;.*Цена, отсрочка;/);
    assert.match(l[1], /^24\.12\.2026;Арматура 12;.*;1600;99,5;6,63;23\.12\.2026;1400;;;;32;2$/);
  });

  test('текст из файла не станет формулой Excel', () => {
    const t = { dates: [], payments: [], rows: [{ name: '=1+1', size: '', grade: 'a;b', delivery: '', currency: 'BYN', unit: 'т', history: [], pay: {} }] };
    assert.match(lines(E.summaryCsv(t))[1], /^'=1\+1;"a;b";/);
  });

  test('поиск: «;» или запятая с пробелом — несколько позиций сразу', () => {
    const names = (query) => B.volumes(list, { type: 'results', query }).rows.map((r) => r.name).sort();
    assert.deepEqual(names('арматура 12, лист 8'), ['Арматура', 'Лист']);
    assert.deepEqual(names('лист; труба'), ['Лист']);
    assert.deepEqual(names('арматура 12,'), ['Арматура']);
    assert.equal(B.table(list, { type: 'results', date: '2026-12-23', query: 'арматура, лист' }).rows.length, 2);
  });
});
