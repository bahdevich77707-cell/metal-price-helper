import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

// Андрей, 2026-12-20: переключатель темы на всех страницах — светлая / тёмная / как в системе (по умолчанию).
// Выбор помнит браузер (localStorage), он общий для всех страниц; печать (КП) всегда светлая.
const require = createRequire(import.meta.url);
const Theme = require('../theme.js');
const read = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const PAGES = ['index.html', 'helper.html', 'calc.html', 'dynamics.html', 'suppliers.html', 'exchange.html', 'control.html', 'guide.html'];

describe('выбор темы', () => {
  test('три варианта, по умолчанию — как в системе', () => {
    assert.deepEqual(Theme.CHOICES, ['light', 'dark', 'auto']);
    assert.equal(Theme.normalize(null), 'auto');
    assert.equal(Theme.normalize('мусор'), 'auto');
    assert.equal(Theme.normalize('dark'), 'dark');
  });

  test('«как в системе» берёт тему Windows/телефона, явный выбор главнее системы', () => {
    assert.equal(Theme.resolve('auto', true), 'dark');
    assert.equal(Theme.resolve('auto', false), 'light');
    assert.equal(Theme.resolve(null, true), 'dark');
    assert.equal(Theme.resolve('light', true), 'light');
    assert.equal(Theme.resolve('dark', false), 'dark');
  });

  test('ключ хранения — общий для всех страниц, со своим префиксом проекта', () => {
    assert.equal(Theme.KEY, 'metal-price-helper.theme.v1');
  });
});

describe('страницы', () => {
  for (const page of PAGES) {
    describe(page, () => {
      const html = read(page);
      const head = html.slice(0, html.indexOf('</head>'));

      test('theme.js подключён в <head> — тема ставится до показа страницы, без белой вспышки', () => {
        assert.match(head, /<script src="theme\.js(\?v=[0-9a-f]+)?"><\/script>/);
      });

      test('в шапке — список «Тема» с тремя вариантами', () => {
        const header = html.match(/<header[\s\S]*?<\/header>/)[0];
        const sel = header.match(/<select[^>]*id="theme-select"[\s\S]*?<\/select>/);
        assert.ok(sel, 'нет #theme-select в шапке');
        assert.match(sel[0], /aria-label="Тема оформления"/);
        assert.match(sel[0], /\bhidden\b/, 'без скрипта список не нужен — скрыт, пока theme.js его не покажет');
        assert.deepEqual([...sel[0].matchAll(/value="(\w+)"/g)].map((m) => m[1]), ['light', 'dark', 'auto']);
      });

      test('тёмные цвета — только на экране: печать (КП) остаётся светлой', () => {
        assert.match(html, /@media screen \{\s*:root\[data-theme="dark"\] \{/);
        const dark = html.match(/:root\[data-theme="dark"\] \{([^}]*)\}/)[1];
        assert.match(dark, /color-scheme: dark/);
        for (const v of ['--ink', '--brand', '--bg', '--band', '--muted']) assert.match(dark, new RegExp(v + ':'), v);
      });

      test('у каждой переменной тёмной темы есть светлая пара — ничего не остаётся без цвета в светлой', () => {
        const names = (block) => [...block.matchAll(/(--[\w-]+):/g)].map((m) => m[1]);
        const light = html.match(/:root \{([^}]*)\}/)[1];
        const dark = html.match(/:root\[data-theme="dark"\] \{([^}]*)\}/)[1];
        for (const v of names(dark)) assert.ok(names(light).includes(v), page + ': ' + v + ' нет в светлой теме');
      });

      test('цвета в стилях экрана — через переменные: без них в тёмной теме остаются белые пятна', () => {
        const css = html.match(/<style>([\s\S]*?)<\/style>/)[1]
          .replace(/:root[^{]*\{[^}]*\}/g, '')              // сами палитры
          .replace(/@media print \{[\s\S]*?\n\}/, '');       // печать всегда светлая
        const left = css.match(/#[0-9a-fA-F]{3,6}\b/g) || [];
        assert.deepEqual(left, [], page + ': цвет без переменной');
      });
    });
  }
});
