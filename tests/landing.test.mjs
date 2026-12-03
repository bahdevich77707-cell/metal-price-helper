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

describe('первый экран', () => {
  test('ровно один h1 с обещанием', () => {
    const s = section('hero');
    assert.equal((s.match(/<h1[\s>]/g) || []).length, 1);
    const h1 = s.match(/<h1[^>]*>([\s\S]*?)<\/h1>/)[1];
    assert.ok(h1.includes('Цена входа'));
    assert.ok(h1.includes('снабжени'));
  });

  test('есть подзаголовок <p>', () => {
    assert.match(section('hero'), /<p[\s>]/);
  });

  test('кнопка Telegram с заглушкой и пометкой ЗАМЕНИТЬ', () => {
    const s = section('hero');
    const a = s.match(/<a\s[^>]*class="[^"]*\bbtn\b[^"]*\bcontact-tg\b[^"]*"[^>]*>/);
    assert.ok(a, 'нет a.btn.contact-tg');
    assert.ok(a[0].includes('href="https://t.me/USERNAME"'));
    assert.ok(s.includes('ЗАМЕНИТЬ'));
  });

  test('тон на «вы»', () => {
    const text = section('hero').replace(/<[^>]*>/g, ' ');
    for (const w of [' ты ', 'тебе', 'твою']) assert.ok(!text.includes(w), `найдено «${w}»`);
  });
});
