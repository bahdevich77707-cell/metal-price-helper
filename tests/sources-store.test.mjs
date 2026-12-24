import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
const St = createRequire(import.meta.url)('../sources-store.js');
const html = readFileSync(new URL('../helper.html', import.meta.url), 'utf8');

describe('хранилище источников (IndexedDB) — общее у помощника и динамики', () => {
  test('ключи кеша помощника и архива динамики — свои у каждой папки', () => {
    assert.equal(St.cacheKey('A'), 'cache.v2.A');
    assert.equal(St.archiveKey('A'), 'archive.v1.A');
  });

  // Раньше запись кеша помощника делала st.clear() — стёрла бы архив динамики (страница открыта весь день)
  test('при записи убираются чужие папки и старый вид, но не кеш и архив своей папки', () => {
    assert.deepEqual(St.staleKeys(['cache.v1', 'cache.v2.A', 'archive.v1.A', 'cache.v2.B', 'archive.v1.B'], 'A'),
      ['cache.v1', 'cache.v2.B', 'archive.v1.B']);
  });

  test('помощник пишет через хранилище, без clear(), и качает только свежий прайс МС', () => {
    assert.ok(!/st\.clear\(\)/.test(html), 'clear() убран');
    assert.match(html, /<script src="sources-store\.js(\?v=[0-9a-f]+)?"><\/script>/);
    assert.match(html, /SC\.plan\(files, sourceCache, \{ mcLatestOnly: true \}\)/);
    assert.match(html, /Store\.save\(S\.driveFolderId, CACHE_KEY/);
    assert.match(html, /Store\.load\(CACHE_KEY\)/);
  });
});

test('архив биржевой аналитики своей папки при записи не стирается (Андрей 2026-12-24)', async () => {
  const { createRequire } = await import('node:module');
  const St = createRequire(import.meta.url)('../sources-store.js');
  const assert = (await import('node:assert/strict')).default;
  assert.equal(St.exchangeKey('A'), 'exchange.v1.A');
  assert.deepEqual(St.staleKeys(['cache.v2.A', 'archive.v1.A', 'exchange.v1.A', 'exchange.v1.B'], 'A'), ['exchange.v1.B']);
});
