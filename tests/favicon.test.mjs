import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

// Андрей, 2026-12-22: у сайта была 404 на favicon.ico и пустая вкладка. Потом — упрощённый значок: логотип в 16 пикселях
// нечитаем (надпись сливается), поэтому для вкладки — круг с дугами «С» без надписи (favicon.svg и его PNG/ICO).
// logo.png остаётся логотипом в шапках страниц.
const ROOT = new URL('../', import.meta.url);
const read = (f) => readFileSync(new URL(f, ROOT));
const pages = readdirSync(ROOT).filter((f) => f.endsWith('.html'));

describe('иконка сайта', () => {
  test('страницы найдены', () => assert.ok(pages.length >= 6, pages.join(', ')));
  for (const page of pages) {
    test(page + ': в <head> подключены значок вкладки (SVG и PNG) и значок для iPhone', () => {
      const html = read(page).toString('utf8');
      const head = html.slice(0, html.indexOf('</head>'));
      assert.match(head, /<link rel="icon" type="image\/png" sizes="32x32" href="favicon-32\.png">/);
      assert.match(head, /<link rel="icon" type="image\/svg\+xml" href="favicon\.svg">/);
      assert.match(head, /<link rel="apple-touch-icon" href="apple-touch-icon\.png">/);
    });
  }

  test('favicon.svg — круг с градиентом и дугами, без текста и внешних ссылок', () => {
    const svg = read('favicon.svg').toString('utf8');
    assert.match(svg, /^<svg [^>]*viewBox="0 0 64 64"/);
    assert.doesNotMatch(svg, /<text|href=|<image|<script/);
  });

  test('PNG-значки — настоящие PNG нужного размера', () => {
    const size = (b) => b.readUInt32BE(16) + 'x' + b.readUInt32BE(20);
    for (const [file, want] of [['favicon-32.png', '32x32'], ['apple-touch-icon.png', '180x180']]) {
      const b = read(file);
      assert.equal(b.subarray(1, 4).toString(), 'PNG', file);
      assert.equal(size(b), want, file);
    }
  });

  test('favicon.ico — контейнер ICO с тремя PNG (16, 32, 48): запасной адрес для всего, что просит /favicon.ico', () => {
    const b = read('favicon.ico');
    assert.equal(b.readUInt16LE(0), 0);
    assert.equal(b.readUInt16LE(2), 1);
    const n = b.readUInt16LE(4);
    assert.equal(n, 3);
    const sizes = [];
    for (let i = 0; i < n; i++) {
      const e = 6 + 16 * i, len = b.readUInt32LE(e + 8), off = b.readUInt32LE(e + 12);
      assert.equal(b.subarray(off + 1, off + 4).toString(), 'PNG');
      assert.ok(off + len <= b.length);
      sizes.push(b[e]);
    }
    assert.deepEqual(sizes, [16, 32, 48]);
  });

  test('logo.png на месте — это логотип в шапках страниц', () => {
    assert.equal(read('logo.png').subarray(1, 4).toString(), 'PNG');
  });
});
