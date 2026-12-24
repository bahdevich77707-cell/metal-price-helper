import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Страница «Биржевая аналитика БУТБ» (Андрей 2026-12-24): четыре раздела, данные — из общей папки через ButbCore
const html = readFileSync(new URL('../exchange.html', import.meta.url), 'utf8');

describe('страница «Биржевая аналитика»', () => {
  test('свои скрипты по порядку зависимостей', () => {
    const srcs = [...html.matchAll(/<script[^>]*src="([^"?]*)/g)].map((m) => m[1]);
    assert.deepEqual(srcs, ['theme.js', 'helper-settings.js', 'xls-core.js', 'zip-core.js', 'butb-core.js', 'sources-core.js', 'sources-store.js', 'drive.js']);
  });

  test('четыре раздела: последние торги, динамика, история, загрузка и журнал', () => {
    for (const [tab, title] of [['latest', 'Последние торги'], ['chart', 'Динамика цен'], ['history', 'История торгов'], ['upload', 'Загрузка и журнал']]) {
      assert.match(html, new RegExp('id="tab-' + tab + '"[^>]*>' + title + '<'));
      assert.match(html, new RegExp('id="p-' + tab + '"'));
    }
  });

  test('фильтры: дата торгов, категория, марка, типоразмер, поиск; периоды графика 7/30/90/365', () => {
    ['f-date', 'f-cat', 'f-grade', 'f-size', 'f-q'].forEach((id) => assert.match(html, new RegExp('id="' + id + '"')));
    [7, 30, 90, 365].forEach((d) => assert.match(html, new RegExp('data-days="' + d + '"')));
  });

  test('id на странице не повторяются', () => {
    const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(ids.filter((x, i) => ids.indexOf(x) !== i), []);
  });

  test('архив — под своим ключом хранилища, его не стирают помощник и динамика', () => {
    assert.match(html, /Store\.exchangeKey\(S\.driveFolderId\)/);
  });

  test('ссылка на страницу — в шапке помощника, динамики и сравнения поставщиков', () => {
    for (const page of ['helper.html', 'dynamics.html', 'suppliers.html']) {
      assert.match(readFileSync(new URL('../' + page, import.meta.url), 'utf8'), /<nav class="nav">.*href="exchange\.html">Биржа БУТБ</);
    }
  });
});
