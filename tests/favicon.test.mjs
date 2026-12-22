import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

// Андрей, 2026-12-22: у сайта была 404 на favicon.ico и пустая вкладка. Иконка — logo.png на каждой странице.
const ROOT = new URL('../', import.meta.url);
const pages = readdirSync(ROOT).filter((f) => f.endsWith('.html'));

describe('иконка сайта', () => {
  test('страницы найдены', () => assert.ok(pages.length >= 6, pages.join(', ')));
  for (const page of pages) {
    test(page + ': в <head> подключён logo.png', () => {
      const html = readFileSync(new URL(page, ROOT), 'utf8');
      const head = html.slice(0, html.indexOf('</head>'));
      assert.match(head, /<link rel="icon" type="image\/png" href="logo\.png">/);
    });
  }
  test('logo.png — настоящий PNG', () => {
    const b = readFileSync(new URL('logo.png', ROOT));
    assert.equal(b.subarray(1, 4).toString(), 'PNG');
  });
});
