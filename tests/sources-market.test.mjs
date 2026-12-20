import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { psmetXlsx } from './helpers/psmet-book.mjs';
const require = createRequire(import.meta.url);
const S = require('../sources-core.js');

// Прайс Промстроя кладёт в общую папку скрипт Google (Андрей 2026-12-20). Это ориентир рынка: в подбор цены и в
// «Выгодные СП» не идёт — отдельный список summary().market
describe('источники: прайс Промстроя в общей папке', () => {
  test('узнаётся по содержимому под любым именем', async () => {
    const a = await S.parseFile('Промстрой 2026-12-20.xlsx', psmetXlsx());
    const b = await S.parseFile('pricelist.xlsx', psmetXlsx());
    assert.equal(a.kind, 'market');
    assert.equal(b.kind, 'market');
    assert.equal(a.error, null);
    assert.ok(a.result.items.length > 10);
  });

  const cacheWith = async (date) => {
    const r = await S.parseFile('Промстрой.xlsx', psmetXlsx());
    if (date) r.result.date = date;
    return { p1: { name: 'Промстрой 2026-12-19.xlsx', modifiedTime: '2026-12-19T05:00:00Z', parser: S.PARSER_VERSION, result: r } };
  };

  test('summary: позиции — в market, ни одна не в offers и mc; источник type market', async () => {
    const out = S.summary(await cacheWith(), '2026-12-20', {});
    assert.ok(out.market.length > 10);
    assert.equal(out.offers.length, 0);
    assert.equal(out.mc.length, 0);
    assert.equal(out.market[0].source.type, 'market');
    assert.equal(out.market[0].source.label, 'Промстрой');
    assert.equal(out.market[0].source.date, '2026-12-19');
    const row = out.list.find((r) => r.id === 'p1');
    assert.equal(row.label, 'Прайс Промстрой');
    assert.equal(row.stale, false);
    assert.equal(row.error, null);
  });

  test('прайс старше 3 дней — устарел, пометка про скрипт Google', async () => {
    const out = S.summary(await cacheWith('2026-12-16'), '2026-12-20', { marketStaleDays: 3 });
    const row = out.list.find((r) => r.id === 'p1');
    assert.equal(row.stale, true);
    assert.match(row.note, /устарел — проверьте скрипт Google/);
    assert.equal(out.market[0].source.stale, true);
  });

  test('два разобранных прайса — в подборе только новый', async () => {
    const c = await cacheWith('2026-12-19');
    const old = await cacheWith('2026-12-18');
    c.p0 = Object.assign({}, old.p1, { name: 'Промстрой 2026-12-18.xlsx' });
    const out = S.summary(c, '2026-12-20', {});
    assert.ok(out.market.every((x) => x.source.fileId === 'p1'));
    assert.match(out.list.find((r) => r.id === 'p0').note, /есть прайс новее/);
  });

  test('plan: из файлов «Промстрой …» помощник качает только самый новый, старый убирает из кеша', () => {
    const files = [
      { id: 'old', name: 'Промстрой 2026-12-18.xlsx', modifiedTime: '2026-12-18T05:00:00Z' },
      { id: 'new', name: 'Промстрой 2026-12-19.xlsx', modifiedTime: '2026-12-19T05:00:00Z' },
      { id: 'sp', name: 'СП Металлоторг.xlsx', modifiedTime: '2026-12-17T05:00:00Z' }
    ];
    const cache = { old: { name: 'Промстрой 2026-12-18.xlsx', modifiedTime: '2026-12-18T05:00:00Z', parser: S.PARSER_VERSION, result: {} } };
    const p = S.plan(files, cache, { mcLatestOnly: true });
    assert.deepEqual(p.download.sort(), ['new', 'sp']);
    assert.deepEqual(p.drop, ['old']);
  });
});
