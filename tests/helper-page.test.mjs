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

  test('только свои скрипты: калькулятор, настройки, ядро разбора, ядро помощника — по порядку и существуют', () => {
    const srcs = [...html.matchAll(/<script[^>]*src="([^"]*)"/g)].map((m) => m[1]);
    assert.deepEqual(srcs, ['calc-core.js', 'helper-settings.js', 'parse-core.js', 'helper-core.js']);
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

  test('у цены напоминание «берите цену Москвы» и кнопка «Найти на mc.ru»', () => {
    assert.ok(html.includes('берите цену Москвы'));
    assert.ok(html.includes('Найти на mc.ru'));
  });

  test('кнопка «Показать расчёт по шагам» раскрывает блок шагов', () => {
    assert.match(html, /<button[^>]*id="steps-toggle"[^>]*aria-expanded="false"[^>]*aria-controls="steps"[^>]*>Показать расчёт по шагам<\/button>/);
    assert.match(html, /<div[^>]*id="steps"[^>]*hidden/);
  });

  test('кнопки «Скопировать» у итога и «Новая заявка» у заявки', () => {
    assert.match(html, /<button[^>]*id="copy"[^>]*>Скопировать<\/button>/);
    assert.match(html, /<button[^>]*id="new-order"[^>]*>Новая заявка<\/button>/);
  });

  test('переключатель «Откуда везём: Москва и МО / другой регион», по умолчанию Москва', () => {
    assert.ok(html.includes('Откуда везём'));
    assert.match(html, /<input type="radio" name="region" value="moscow" checked>\s*Москва и МО/);
    assert.match(html, /<input type="radio" name="region" value="other">\s*другой регион/);
  });
});
