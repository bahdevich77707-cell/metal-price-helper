import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
const html = readFileSync(new URL('../dynamics.html', import.meta.url), 'utf8');
const helper = readFileSync(new URL('../helper.html', import.meta.url), 'utf8');

describe('страница «Динамика цен МС»', () => {
  test('doctype, lang, viewport, noindex', () => {
    assert.ok(html.startsWith('<!DOCTYPE html>'));
    assert.ok(html.includes('<html lang="ru">'));
    assert.ok(html.includes('<meta name="viewport" content="width=device-width, initial-scale=1">'));
    assert.ok(html.includes('<meta name="robots" content="noindex, nofollow">'));
  });

  test('свои скрипты по порядку зависимостей', () => {
    const srcs = [...html.matchAll(/<script[^>]*src="([^"?]*)/g)].map((m) => m[1]);
    assert.deepEqual(srcs, ['theme.js', 'calc-core.js', 'helper-settings.js', 'grades-core.js', 'parse-core.js', 'xls-core.js', 'zip-core.js', 'mc-price-core.js', 'offer-core.js', 'market-core.js', 'ntpz-core.js', 'saryarka-core.js', 'mechel-core.js',
      'butb-core.js', 'sources-core.js', 'sources-store.js', 'drive.js', 'dynamics-core.js']);
  });

  // 2026-12-24: без grades-core.js разбор прайса падал на Grades.find — «metserv.zip не разобран (reading 'find')»
  test('каждая страница с parse-core.js подключает grades-core.js раньше него', () => {
    for (const f of readdirSync(new URL('..', import.meta.url)).filter((n) => n.endsWith('.html'))) {
      const srcs = [...readFileSync(new URL('../' + f, import.meta.url), 'utf8').matchAll(/<script[^>]*src="([^"?]*)/g)].map((m) => m[1]);
      const p = srcs.indexOf('parse-core.js');
      if (p < 0) continue;
      const g = srcs.indexOf('grades-core.js');
      assert.ok(g >= 0 && g < p, f + ': grades-core.js до parse-core.js');
    }
  });

  test('выбор двух прайсов, общий индекс, группы, тренд', () => {
    assert.match(html, /<h1>Динамика цен Металл Сервиса<\/h1>/);
    assert.match(html, /<select[^>]*id="dyn-new"/);
    assert.match(html, /<select[^>]*id="dyn-old"/);
    assert.match(html, /id="dyn-total"/);
    assert.match(html, /id="dyn-groups"/);
    assert.match(html, /id="dyn-trend"/);
    assert.match(html, /<input[^>]*type="checkbox"[^>]*id="dyn-changed"[^>]*checked/);
    assert.match(html, /D = window\.DynamicsCore/);
    assert.match(html, /D\.compare\(/);
    assert.match(html, /D\.settleTrend\(archive\)/);
  });

  // Ревью 2026-12-18: тренд (compare по всем парам) пересчитывался на каждый клик — на 60 прайсах ~0,7 с в Node
  test('тренд считается при смене архива, а не в render; пропущенные файлы — в статусе', () => {
    const render = html.slice(html.indexOf('function render()'), html.indexOf('function refresh()'));
    assert.ok(!render.includes('D.settleTrend('), 'в render тренд не пересчитывается');
    assert.match(html, /D\.skipped\(archive\)/);
  });

  // Вся история архива (Андрей 2026-12-24): качается всё, позиции целиком — только за dynamicsDays, старые — по выбору
  test('вся история: planArchive без срока, пары тренда и облегчение по ходу, старый прайс — из архива по выбору', () => {
    const refresh = html.slice(html.indexOf('function refresh()'), html.indexOf("$('drive-sign')"));
    assert.match(refresh, /SC\.planArchive\(files, archive, null\)/);
    assert.match(refresh, /D\.trim\(archive, keep\)/);
    assert.match(refresh, /guessDate/);
    assert.match(html, /function loadOld\(p\)/);
    assert.match(html, /хранится в архиве на Диске: нажмите «Войти через Google и обновить»/);
    assert.match(html, /Раньше \(/);
  });

  test('пустые состояния — понятным текстом', () => {
    assert.ok(html.includes('Прайсов МС пока нет — нажмите «Войти через Google и обновить»'));
    assert.ok(html.includes('Для сравнения нужен второй прайс — он появится после следующей загрузки. Старые прайсы не удаляйте из папки.'));
  });

  test('обновление: архив за dynamicsDays, свой ключ хранилища, повторно не качает то, что есть у помощника', () => {
    assert.match(html, /<button[^>]*id="drive-sign"[^>]*>Войти через Google и обновить<\/button>/);
    assert.match(html, /SC\.planArchive\(/);
    assert.match(html, /S\.dynamicsDays/);
    assert.match(html, /Store\.archiveKey\(S\.driveFolderId\)/);
    assert.match(html, /Store\.cacheKey\(S\.driveFolderId\)/);
    assert.match(html, /D\.compact\(/);
  });

  test('помощник ведёт на динамику в новой вкладке', () => {
    assert.match(helper, /<a[^>]*href="dynamics\.html"[^>]*target="_blank"[^>]*rel="noopener"[^>]*>Динамика цен МС<\/a>/);
  });
});

// Андрей, 2026-12-18: рост — зелёным, падение — красным
test('цвета: рост зелёный, падение красный', () => {
  assert.match(html, /--up: #067647; --down: #B42318;/);
});
