import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const D = createRequire(import.meta.url)('../dynamics-core.js');

// Позиция прайса МС — только поля, которые нужны динамике
const it = (section, text, price, extra = {}) => ({ section, text, price, grade: null, cut: null, special: null,
  metal: 'steel', variant: null, ...extra });
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, a + ' ≠ ' + b);

describe('compare: индекс групп и позиции', () => {
  test('позиция 50000 → 51000: разница 1000 ₽/т, +2 %', () => {
    const r = D.compare([it('АРМАТУРА', 'А500С 12', 50000)], [it('АРМАТУРА', 'А500С 12', 51000)]);
    const p = r.groups[0].items[0];
    assert.equal(p.old, 50000);
    assert.equal(p.new, 51000);
    assert.equal(p.diff, 1000);
    close(p.pct, 2);
  });

  test('индекс группы — среднее % по позициям; выросло / упало / без изменений', () => {
    const r = D.compare(
      [it('Г', 'a', 100000), it('Г', 'b', 100000), it('Г', 'c', 100000)],
      [it('Г', 'a', 102000), it('Г', 'b', 99000), it('Г', 'c', 100000)]);
    const g = r.groups[0];
    close(g.index, (2 - 1 + 0) / 3);
    assert.equal(g.count, 3);
    assert.equal(g.up, 1);
    assert.equal(g.down, 1);
    assert.equal(g.same, 1);
  });

  test('общий индекс — среднее индексов групп поровну, а не среднее по позициям', () => {
    const r = D.compare(
      [it('А', 'x', 100000), it('Б', 'p', 100000), it('Б', 'q', 100000), it('Б', 'r', 100000)],
      [it('А', 'x', 104000), it('Б', 'p', 100000), it('Б', 'q', 100000), it('Б', 'r', 100000)]);
    close(r.total, 2);
  });

  test('уценка видна в списке группы, но в индекс и счёт не идёт', () => {
    const r = D.compare(
      [it('Г', 'a', 100000), it('Г', 'b', 100000, { special: 'уценка' })],
      [it('Г', 'a', 101000), it('Г', 'b', 80000, { special: 'уценка' })]);
    const g = r.groups[0];
    close(g.index, 1);
    assert.equal(g.count, 1);
    assert.equal(g.items.length, 2);
    assert.equal(g.items.find((x) => x.special).special, 'уценка');
  });

  test('одинаковые строки сопоставляются по порядку появления', () => {
    const r = D.compare(
      [it('ШВЕЛЛЕР', '16П', 60000), it('ШВЕЛЛЕР', '16П', 62000)],
      [it('ШВЕЛЛЕР', '16П', 61000), it('ШВЕЛЛЕР', '16П', 63000)]);
    const g = r.groups[0];
    assert.deepEqual(g.items.map((x) => [x.old, x.new]).sort(), [[60000, 61000], [62000, 63000]]);
    assert.equal(g.unmatched, 0);
  });

  // Реальные прайсы 15.12 → 18.12: «Ст3 н/обр 4» — 2 строки (58490, 70000), стало 3 (58490, 58990, 70000) — партии/склады.
  // По порядку не сопоставить; сравниваем «цену от» (самую низкую строку) и помечаем — иначе ~5 % строк выпадало бы
  test('разное число одинаковых строк — сравнивается «цена от», одна позиция с пометкой', () => {
    const r = D.compare(
      [it('Л', 'Ст3 4', 58490), it('Л', 'Ст3 4', 70000), it('Л', 'Ст3 5', 60000)],
      [it('Л', 'Ст3 4', 58990), it('Л', 'Ст3 4', 59990), it('Л', 'Ст3 4', 70000), it('Л', 'Ст3 5', 66000)]);
    const g = r.groups[0];
    assert.equal(g.unmatched, 0);
    assert.equal(g.count, 2);
    const p = g.items.find((x) => x.text === 'Ст3 4');
    assert.deepEqual([p.old, p.new, p.diff], [58490, 58990, 500]);
    assert.deepEqual(p.rows, [2, 3]);
    assert.equal(g.items.find((x) => x.text === 'Ст3 5').rows, undefined);
  });

  // 2026-12-20: позиция узнаётся по разделу и исходному тексту строки прайса — он не зависит от правил разбора заявок и СП
  // (марка, раскрой, «неконд» выводятся из него). Поэтому новая версия разбора заявок не требует перекачивать архив
  test('тождество — раздел и текст строки; марка из разбора на совпадение не влияет', () => {
    const r = D.compare(
      [it('Л', 'Ст3 2', 50000, { grade: 'Ст3' }), it('Л', '09Г2С 2', 70000, { grade: '09Г2С' })],
      [it('Л', 'Ст3 2', 51000, { grade: 'Ст3сп' }), it('Л', '09Г2С 2', 70000, { grade: null })]);
    assert.equal(r.groups[0].count, 2);
    assert.equal(r.appeared.length + r.gone.length, 0);
  });

  test('появились и пропали — отдельно; группа без общих позиций — индекс null и не в общем', () => {
    const r = D.compare(
      [it('А', 'x', 100000), it('Б', 'old', 100000)],
      [it('А', 'x', 103000), it('Б', 'new', 90000)]);
    assert.deepEqual(r.appeared.map((x) => x.text), ['new']);
    assert.deepEqual(r.gone.map((x) => x.text), ['old']);
    const b = r.groups.find((g) => g.section === 'Б');
    assert.equal(b.index, null);
    close(r.total, 3);
    assert.equal(r.groups[r.groups.length - 1].section, 'Б', 'группа без индекса — в конце');
  });

  test('группы — по модулю индекса, позиции — по модулю изменения', () => {
    const r = D.compare(
      [it('А', 'a', 100), it('Б', 'b1', 100), it('Б', 'b2', 100)],
      [it('А', 'a', 101), it('Б', 'b1', 99), it('Б', 'b2', 90)]);
    assert.deepEqual(r.groups.map((g) => g.section), ['Б', 'А']);
    assert.deepEqual(r.groups[0].items.map((x) => x.text), ['b2', 'b1']);
  });

  test('пустые прайсы', () => {
    assert.deepEqual(D.compare([], []), { groups: [], total: null, appeared: [], gone: [] });
  });
});

describe('prices: список прайсов из архива', () => {
  const rec = (date, modifiedTime, extra = {}) => ({ name: 'metserv.zip', modifiedTime, parser: 6, date, items: [], error: null, ...extra });

  test('по дате; одна дата у двух файлов — остаётся новее; без даты и с ошибкой — пропущены', () => {
    const list = D.prices({
      b: rec('2026-12-17', '2026-12-17T10:00:00Z'),
      c: rec('2026-12-17', '2026-12-17T12:00:00Z'),
      a: rec('2026-12-15', '2026-12-15T08:00:00Z'),
      n: rec(null, '2026-12-16T08:00:00Z'),
      e: rec('2026-12-16', '2026-12-16T09:00:00Z', { error: 'битый' })
    });
    assert.deepEqual(list.map((p) => [p.date, p.fileId]), [['2026-12-15', 'a'], ['2026-12-17', 'c']]);
  });

  // Ревью 2026-12-18: прайс без даты в шапке или с ошибкой разбора пропускался молча — «прайсов нет», причина не видна
  test('skipped: файлы архива, не попавшие в сравнение, — с причиной', () => {
    assert.deepEqual(D.skipped({
      a: rec('2026-12-15', '2026-12-15T08:00:00Z'),
      n: { ...rec(null, '2026-12-16T08:00:00Z'), name: 'metserv (4).zip' },
      e: { ...rec('2026-12-16', '2026-12-16T09:00:00Z', { error: 'не разобран, пришлите образец' }), name: 'metserv (6).zip' }
    }), ['metserv (4).zip — нет даты прайса в шапке', 'metserv (6).zip — не разобран, пришлите образец']);
    assert.deepEqual(D.skipped(null), []);
  });

  test('пустой архив', () => {
    assert.deepEqual(D.prices({}), []);
    assert.deepEqual(D.prices(null), []);
  });
});

describe('trend, compact, label', () => {
  test('тренд: точка на каждый прайс кроме первого — общий индекс к предыдущему', () => {
    const p = (date, price) => ({ date, items: [it('А', 'x', price)] });
    const t = D.trend([p('2026-12-10', 100), p('2026-12-15', 102), p('2026-12-18', 102)]);
    assert.deepEqual(t.map((x) => x.date), ['2026-12-15', '2026-12-18']);
    close(t[0].total, 2);
    close(t[1].total, 0);
    assert.deepEqual(D.trend([]), []);
  });

  test('compact оставляет только поля динамики', () => {
    const [c] = D.compact([{ ...it('А', 'x', 1), key: 'k', kind: 'rebar', name: 'n', unit: 'т' }]);
    assert.deepEqual(Object.keys(c).sort(), ['cut', 'grade', 'metal', 'price', 'section', 'special', 'text', 'variant']);
  });

  test('подпись группы: первая буква заглавная, остальное строчными', () => {
    assert.equal(D.label('СТАЛЬ ЛИСТОВАЯ Г/К ОБЫЧ КАЧЕСТВА'), 'Сталь листовая г/к обыч качества');
  });
});
