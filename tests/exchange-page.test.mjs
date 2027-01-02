import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Страница «Биржевая аналитика БУТБ» (Андрей 2026-12-24): четыре раздела, данные — из общей папки через ButbCore
const html = readFileSync(new URL('../exchange.html', import.meta.url), 'utf8');

describe('страница «Биржевая аналитика»', () => {
  test('свои скрипты по порядку зависимостей', () => {
    const srcs = [...html.matchAll(/<script[^>]*src="([^"?]*)/g)].map((m) => m[1]);
    assert.deepEqual(srcs, ['theme.js', 'helper-settings.js', 'xls-core.js', 'zip-core.js', 'butb-export.js', 'butb-core.js', 'sources-core.js', 'sources-store.js', 'drive.js']);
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

describe('загрузка в папку с сайта (Андрей 2026-12-24)', () => {
  test('кнопка «Загрузить в папку» — только у проверенного нового или исправленного отчёта; копию загрузить нельзя', () => {
    assert.match(html, />Загрузить в папку</);
    assert.match(html, /var btn = \(v === 'new' \|\| v === 'fixed'\)/);
  });

  test('вход для загрузки просит право класть файлы из настроек, файл уходит в папку «БИРЖЕВЫЕ ТОРГИ», после — аналитика обновляется', () => {
    assert.match(html, /Drive\.signIn\(S\.googleClientId, \{ scope: window\.Drive\.scopeFor\('upload', S\.driveUploadScope\) \}\)/);
    assert.match(html, /Drive\.upload\(S\.exchangeFolderId, \{ name: x\.file\.name, bytes: x\.bytes \}, upToken\.token\)/);
    assert.match(html, /x\.uploaded = true;[\s\S]*return refresh\(\);/);
    // перед загрузкой — свежий список папки: такой же отчёт уже там — не грузим
    assert.match(html, /return refresh\(\);\s*\}\)\.then\(function \(\) \{\s*if \(verdictOf\(x\.r\) === 'same'\)/);
  });

  test('настройка driveUploadScope есть; по умолчанию — узкое право (null = drive.file)', async () => {
    const { createRequire } = await import('node:module');
    const S = createRequire(import.meta.url)('../helper-settings.js');
    assert.ok('driveUploadScope' in S);
    assert.equal(S.driveUploadScope, null);
  });
});

test('«Динамика цен МС» — в шапке помощника рядом с биржей (Андрей 2026-12-24)', () => {
  const helper = readFileSync(new URL('../helper.html', import.meta.url), 'utf8');
  assert.match(helper, /<nav class="nav">.*href="exchange\.html">Биржа БУТБ<\/a><a href="dynamics\.html">Динамика цен МС<\/a>/);
});
