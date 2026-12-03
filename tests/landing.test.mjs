import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const section = (id) => {
  const m = html.match(new RegExp(`<section[^>]*id="${id}"[\\s\\S]*?</section>`));
  assert.ok(m, `нет секции #${id}`);
  return m[0];
};

describe('каркас', () => {
  test('doctype, lang, viewport, charset', () => {
    assert.ok(html.startsWith('<!DOCTYPE html>'));
    assert.ok(html.includes('<html lang="ru">'));
    assert.ok(html.includes('<meta name="viewport" content="width=device-width, initial-scale=1">'));
    assert.ok(html.includes('<meta charset="utf-8">'));
  });

  test('один <style>, ноль <script', () => {
    assert.equal((html.match(/<style[\s>]/g) || []).length, 1);
    assert.equal((html.match(/<script/g) || []).length, 0);
  });

  test('нет внешних ресурсов', () => {
    assert.ok(!html.includes('http://'));
    const urls = html.match(/https:\/\/\S*/g) || [];
    for (const u of urls) assert.ok(u.startsWith('https://t.me/'), `лишний URL: ${u}`);
  });

  test('переменные :root и color-scheme', () => {
    const root = html.match(/:root\s*\{[^}]*\}/);
    assert.ok(root, 'нет :root');
    const r = root[0];
    for (const v of [
      '--ink: #172F47',
      '--brand: #0271A1',
      '--accent: #0BA7BF',
      '--bg: #FFFFFF',
      '--band: #F2F5F8',
      'color-scheme: light',
    ]) assert.ok(r.includes(v), `нет ${v}`);
  });

  test('секции идут в порядке hero, problem, how, cta', () => {
    const ids = ['hero', 'problem', 'how', 'cta'];
    for (const id of ids) section(id);
    const pos = ids.map((id) => html.indexOf(`id="${id}"`));
    assert.deepEqual([...pos].sort((a, b) => a - b), pos);
  });

  test('логотип с alt, width и height', () => {
    const img = html.match(/<img[^>]*class="logo"[^>]*>/);
    assert.ok(img, 'нет логотипа');
    assert.ok(img[0].includes('alt="БелСтальИмпорт"'));
    assert.match(img[0], /width=/);
    assert.match(img[0], /height=/);
  });

  test('есть медиазапрос на 720px', () => {
    assert.match(html, /@media[^{]*(max-width:\s*719px|min-width:\s*720px)/);
  });
});
