// Блок «Источники цен» по группам (Андрей 2027-01-02): сводка в строку, файлы по клику, красным — только проблемы
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const S = createRequire(import.meta.url)('../sources-core.js');
const TODAY = '2027-01-02';
const file = (name, kind, result, extra) => ({ name, modifiedTime: '2026-12-01T08:00:00', result: { kind, result }, ...extra });
const mc = (date) => file('metserv ' + date + '.zip', 'mc', { date, items: [] });
const offer = (name, supplier, to) => file(name, 'offer', { parsed: true, supplier, date: '2026-12-28', items: [], period: to ? { to } : null });
const market = (name, supplier, date, isOffer) => file(name, 'market', { supplier, date, items: [], offer: isOffer });
const exchange = (name, date, extra) => file(name, 'exchange', { ok: true, date, type: 'bm', typeLabel: 'Сводка', segment: 'от 20 т', items: [] }, extra);

const groups = (cache, cfg) => S.groups(S.summary(cache, TODAY, cfg || {}).list);
const byKey = (g) => Object.fromEntries(g.map((x) => [x.key, x]));

describe('источники цен по группам', () => {
  test('порядок групп и что в них: МС, поставщики, СП (вместе с Мечелом), биржа, не разобрано; пустых нет', () => {
    const g = groups({
      a: mc('2026-12-29'), b: market('Промстрой.xlsx', 'Промстрой', '2027-01-01'), c: offer('a.xlsx', 'Альфа'),
      d: market('мечел.xlsx', 'Мечел Сервис Бел', '2026-12-25', true), e: exchange('bm.xls', '2026-12-30'),
      f: file('фото.jpg', 'none', null),
    });
    assert.deepEqual(g.map((x) => x.key), ['mc', 'suppliers', 'sp', 'exchange', 'other']);
    assert.equal(byKey(g).sp.rows.length, 2);
    assert.deepEqual(groups({ a: mc('2026-12-29') }).map((x) => x.key), ['mc']);
  });

  test('старые прайсы: в сводке только действующий, старый — не проблема, даже если устарел', () => {
    const g = byKey(groups({ a: mc('2026-12-29'), b: mc('2026-12-15') })).mc;
    assert.equal(g.rows.length, 2);
    assert.deepEqual(g.used.map((r) => r.date), ['2026-12-29']);
    assert.equal(g.problems.length, 0);
    assert.equal(g.rows[1].unused, true, 'неиспользуемые — в конце');
  });

  test('проблемы: устаревший действующий прайс, истёкший СП, два файла поставщика, не разобранный файл', () => {
    assert.equal(byKey(groups({ a: mc('2026-12-01') })).mc.problems.length, 1);
    assert.equal(byKey(groups({ a: offer('a.xlsx', 'Альфа', '2026-12-31') })).sp.problems.length, 1);
    assert.equal(byKey(groups({ a: offer('a.xlsx', 'Альфа'), b: offer('b.xlsx', 'Альфа') })).sp.problems.length, 2);
    assert.equal(byKey(groups({ a: file('фото.jpg', 'none', null) })).other.problems.length, 1);
  });

  test('биржа: пояснение не проблема; отчёт не из той папки — проблема и в сводку не идёт', () => {
    const cfg = { exchangeFolderId: 'X' };
    const g = byKey(groups({ a: exchange('1.xls', '2026-12-30', { exchange: true }), b: exchange('2.xls', '2026-12-31') }, cfg)).exchange;
    assert.deepEqual(g.problems.map((r) => r.id), ['b']);
    assert.deepEqual(g.used.map((r) => r.id), ['a']);
    assert.equal(g.latest, '2026-12-30');
  });
});
