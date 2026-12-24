import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

// Андрей, 2026-12-18: после выкладки браузер держал старые файлы (GitHub разрешает кеш на 10 минут) — «Профиль арматурный»
// не распознавался, пока не нажать Ctrl+F5. Теперь у каждого своего скрипта номер версии (хеш содержимого), а страница сама
// сверяет свою версию с version.json и обновляется. Сторож: забыли проставить номера — тест подскажет команду.
const ROOT = new URL('../', import.meta.url);
const read = (f) => readFileSync(new URL(f, ROOT), 'utf8');
const hash = (s) => createHash('sha1').update(s).digest('hex').slice(0, 10);
const HINT = 'запустите node tools/stamp-versions.mjs';

describe('номер версии у файлов', () => {
  for (const page of ['helper.html', 'calc.html', 'dynamics.html', 'suppliers.html', 'exchange.html', 'control.html', 'index.html', 'guide.html']) {
    test(page + ': у каждого своего скрипта ?v= — хеш его нынешнего содержимого', () => {
      const srcs = [...read(page).matchAll(/<script[^>]*src="([^"]+)"/g)].map((m) => m[1]);
      assert.ok(srcs.length > 0);
      for (const src of srcs) {
        const [file, v] = src.split('?v=');
        assert.equal(v, hash(readFileSync(new URL(file, ROOT))), file + ': номер версии устарел — ' + HINT);
      }
    });
  }

  test('версия страницы — в helper.html и в version.json, одна и та же и по нынешнему содержимому', () => {
    const html = read('helper.html');
    const m = /<meta name="app-version" content="([0-9a-f]{10})">/.exec(html);
    assert.ok(m, 'нет <meta name="app-version"> — ' + HINT);
    assert.equal(m[1], hash(html.replace(m[0], '<meta name="app-version" content="">')), 'версия страницы устарела — ' + HINT);
    assert.equal(JSON.parse(read('version.json')).version, m[1], 'version.json не совпадает со страницей — ' + HINT);
  });
});

describe('страница сама берёт новую версию', () => {
  const html = read('helper.html');
  test('спрашивает version.json в обход кеша: при открытии — перезагрузка один раз, во время работы — полоска с кнопкой', () => {
    assert.match(html, /fetch\('version\.json\?t=' \+ Date\.now\(\), \{ cache: 'no-store' \}\)/);
    assert.match(html, /sessionStorage/, 'защита от бесконечной перезагрузки');
    assert.match(html, /Помощник обновился/);
    assert.match(html, /id="app-update"/);
  });
});

describe('страницы без маркеров конфликта слияния', () => {
  for (const page of ['helper.html', 'calc.html', 'index.html', 'dynamics.html', 'suppliers.html', 'exchange.html', 'control.html', 'guide.html']) {
    test(page, () => assert.doesNotMatch(read(page), /^(?:<<<<<<<|=======|>>>>>>>)(?: |$)/m, 'в ' + page + ' остались маркеры конфликта'));
  }
});
