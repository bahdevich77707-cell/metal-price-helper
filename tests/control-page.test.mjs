import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Страница «Контроль системы» (Андрей 2026-12-24): название, ссылки во всех шапках, ядро ControlCore
const read = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const html = read('control.html');

test('название — «Контроль системы», свои скрипты по порядку', () => {
  assert.match(html, /<h1>Контроль системы<\/h1>/);
  const srcs = [...html.matchAll(/<script[^>]*src="([^"?]*)/g)].map((m) => m[1]);
  assert.deepEqual(srcs, ['theme.js', 'helper-settings.js', 'sources-core.js', 'sources-store.js', 'drive.js', 'control-core.js']);
});

test('ссылка «Контроль системы» — в шапке помощника, биржи, динамики и сравнения поставщиков', () => {
  for (const page of ['helper.html', 'exchange.html', 'dynamics.html', 'suppliers.html']) {
    assert.match(read(page), /<nav class="nav">.*href="control\.html">Контроль системы</, page);
  }
});

test('без входа — по кешу помощника; со входом — список папки и архива, разбор того же PARSER_VERSION', () => {
  assert.match(html, /Store\.load\(Store\.cacheKey\(S\.driveFolderId\)\)/);
  assert.match(html, /window\.Drive\.listFolders\(S\.driveFolderId, S\.extraFolders, token\)/);
  assert.match(html, /window\.Drive\.list\(S\.mcArchiveFolderId, token\)/);
  assert.match(html, /parserVersion: SC\.PARSER_VERSION/);
});

test('id не повторяются', () => {
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(ids.filter((x, i) => ids.indexOf(x) !== i), []);
});
