import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
const html = readFileSync(new URL('../helper.html', import.meta.url), 'utf8');

describe('страница помощника', () => {
  test('doctype, lang, viewport, noindex', () => {
    assert.ok(html.startsWith('<!DOCTYPE html>'));
    assert.ok(html.includes('<html lang="ru">'));
    assert.ok(html.includes('<meta name="viewport" content="width=device-width, initial-scale=1">'));
    assert.ok(html.includes('<meta name="robots" content="noindex, nofollow">'));
  });

  test('только свои скрипты: калькулятор, настройки, ядро помощника — по порядку и существуют', () => {
    const srcs = [...html.matchAll(/<script[^>]*src="([^"]*)"/g)].map((m) => m[1]);
    assert.deepEqual(srcs, ['calc-core.js', 'helper-settings.js', 'helper-core.js']);
    for (const s of srcs) assert.ok(existsSync(new URL('../' + s, import.meta.url)), `нет файла ${s}`);
  });

  test('нет внешних ресурсов', () => {
    assert.ok(!/(src|href)="(https?:)?\/\//.test(html), 'есть ссылка на внешний ресурс');
    assert.ok(!html.includes('@import'));
  });

  test('подписи цены и курса, оговорка про ориентировочную цену', () => {
    assert.ok(html.includes('Цена mc.ru, ₽/т с НДС'));
    assert.ok(html.includes('BYN за 100 RUB'));
    assert.ok(html.includes('Цена ориентировочная — окончательную подтверждает снабжение.'));
  });

  test('на телефоне позиции карточками: медиазапрос прячет шапку таблицы', () => {
    assert.match(html, /@media \(max-width: 719px\)\s*\{[\s\S]*thead \{ display: none; \}/);
  });
});

describe('лендинг', () => {
  test('ссылки на помощника с лендинга пока нет (появится в #13)', () => {
    const landing = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    assert.ok(!landing.includes('helper.html'));
  });
});
