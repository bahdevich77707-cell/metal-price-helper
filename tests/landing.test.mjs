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

  test('в шапке ссылка на калькулятор', () => {
    const header = html.match(/<header[\s\S]*?<\/header>/)[0];
    assert.match(header, /<a[^>]*href="calc\.html"[^>]*>Калькулятор веса/);
  });

  test('главная кнопка первого экрана «Попробовать помощника» ведёт на помощника', () => {
    const s = section('hero');
    const first = s.match(/<a\s[^>]*class="([^"]*\bbtn\b[^"]*)"[^>]*>([\s\S]*?)<\/a>/);
    assert.ok(first, 'нет кнопки в hero');
    assert.ok(!/\bbtn-secondary\b/.test(first[1]), 'первая кнопка hero должна быть главной, не btn-secondary');
    assert.match(first[0], /href="helper\.html"/);
    assert.equal(first[2].trim(), 'Попробовать помощника');
  });

  test('Telegram в первом экране остаётся второстепенной кнопкой', () => {
    const a = section('hero').match(/<a\s[^>]*class="[^"]*\bcontact-tg\b[^"]*"[^>]*>/);
    assert.ok(a, 'нет contact-tg в hero');
    assert.match(a[0], /\bbtn-secondary\b/);
  });

  test('поисковикам запрещено индексировать', () => {
    assert.ok(html.includes('<meta name="robots" content="noindex, nofollow">'));
  });

  // единственный скрипт — переключатель темы (Андрей, 2026-12-20); остальное — без JavaScript, кнопки — обычные ссылки
  test('один <style>, из скриптов — только theme.js', () => {
    assert.equal((html.match(/<style[\s>]/g) || []).length, 1);
    assert.deepEqual([...html.matchAll(/<script[^>]*>/g)].map((m) => m[0].replace(/\?v=[0-9a-f]+/, '')), ['<script src="theme.js">']);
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

  test('кнопка Telegram ведёт на @andbogde', () => {
    const s = section('hero');
    const a = s.match(/<a\s[^>]*class="[^"]*\bbtn\b[^"]*\bcontact-tg\b[^"]*"[^>]*>/);
    assert.ok(a, 'нет a.btn.contact-tg');
    assert.ok(a[0].includes('href="https://t.me/andbogde"'));
  });

  test('ручная проверка в hero относится к Telegram, а не к помощнику', () => {
    const muted = section('hero').match(/<p class="muted">([\s\S]*?)<\/p>/);
    assert.ok(muted, 'нет p.muted в hero');
    assert.match(muted[1], /Telegram[^.]*вручную|вручную[^.]*Telegram/);
  });

  test('срок ответа в hero: рабочий день, без «сразу»', () => {
    const s = section('hero');
    assert.ok(s.includes('рабочий день'));
    assert.ok(!s.includes('сразу'));
  });

  test('тон на «вы»', () => {
    const text = section('hero').replace(/<[^>]*>/g, ' ');
    for (const w of [' ты ', 'тебе', 'твою']) assert.ok(!text.includes(w), `найдено «${w}»`);
  });
});

describe('проблема и решение', () => {
  const columns = (s) => {
    const grid = s.match(/<div class="grid-2">([\s\S]*)<\/div>\s*<\/div>\s*<\/section>/);
    assert.ok(grid, 'нет .grid-2');
    const parts = grid[1].split(/<div class="col[\s"]/).slice(1);
    assert.equal(parts.length, 2, 'в .grid-2 должно быть две колонки-div');
    return parts;
  };

  test('problem: h2 и две колонки в .grid-2', () => {
    const s = section('problem');
    assert.match(s, /<h2[\s>]/);
    columns(s);
  });

  test('problem: диапазоны «сейчас» и «несколько минут»', () => {
    // &nbsp; держит «1 час» на одной строке на телефоне; для проверки текста это обычный пробел
    const s = section('problem').replace(/&nbsp;/g, ' ');
    assert.ok(s.includes('27 мин – 1 час'));
    assert.ok(s.includes('3 часа – 2 дня'));
    assert.ok(s.includes('несколько минут'));
    assert.ok(!s.includes('40 мин'));
  });

  test('problem: снабжение упомянуто в обеих колонках', () => {
    for (const col of columns(section('problem'))) assert.ok(col.includes('снабжени'));
  });

  test('how: h2 и ol.steps ровно с тремя li', () => {
    const s = section('how');
    assert.match(s, /<h2[\s>]/);
    const ol = s.match(/<ol class="steps">([\s\S]*?)<\/ol>/);
    assert.ok(ol, 'нет ol.steps');
    const items = ol[1].match(/<li[\s>][\s\S]*?<\/li>/g) || [];
    assert.equal(items.length, 3);
    ['металл', 'поставщик', 'НДС'].forEach((w, i) => assert.ok(items[i].includes(w), `шаг ${i + 1}: нет «${w}»`));
  });

  test('how: бетон отсеивается', () => {
    assert.match(section('how'), /бетон/i);
  });

  test('тон на «вы» во всех секциях', () => {
    const re = /(?<![а-яё])(ты|тебя|тебе|твой|твою|твоя)(?![а-яё])/iu;
    const sections = html.match(/<section[\s\S]*?<\/section>/g) || [];
    assert.ok(sections.length >= 4, 'секции не найдены');
    for (const s of sections) {
      const text = s.replace(/<[^>]*>/g, ' ');
      const m = text.match(re);
      assert.ok(!m, `найдено «${m && m[0]}»`);
    }
  });

  test('--accent-text определён и используется для .step-num', () => {
    assert.match(html, /:root\s*\{[^}]*--accent-text:\s*#[0-9A-Fa-f]{6}/);
    const rule = html.match(/\.step-num\s*\{[^}]*\}/);
    assert.ok(rule, 'нет .step-num');
    assert.ok(rule[0].includes('var(--accent-text)'));
  });

  test('.step-num скрыт от скринридеров', () => {
    const spans = html.match(/<span class="step-num"[^>]*>/g) || [];
    assert.equal(spans.length, 3);
    for (const s of spans) assert.ok(s.includes('aria-hidden="true"'), s);
  });

  test('стрелки цепочек: запасной content и пустой alt', () => {
    assert.match(html, /content:\s*"→";\s*content:\s*"→"\s*\/\s*"";/);
    assert.match(html, /content:\s*"↓";\s*content:\s*"↓"\s*\/\s*"";/);
  });

  test('правило .steps одно', () => {
    assert.equal((html.match(/^\.steps\s*\{/gm) || []).length, 1);
  });
});

describe('призыв', () => {
  const cta = () => section('cta');
  const tgHref = 'https://t.me/andbogde';

  test('h2 со словом «заявк», форматы и срок ответа', () => {
    const s = cta();
    const h2 = s.match(/<h2[^>]*>([\s\S]*?)<\/h2>/);
    assert.ok(h2, 'нет h2');
    assert.ok(h2[1].includes('заявк'));
    for (const w of ['Excel', 'PDF', 'фото', 'текст']) assert.ok(s.includes(w), `нет «${w}»`);
    assert.ok(s.includes('в тот же рабочий день'));
    assert.ok(!s.includes('сразу'));
    assert.ok(!s.includes('мгновенно'));
  });

  test('кнопка Telegram с тем же href, что в hero', () => {
    const a = cta().match(/<a[^>]*class="[^"]*\bbtn\b[^"]*\bcontact-tg\b[^"]*"[^>]*>/);
    assert.ok(a, 'нет a.btn.contact-tg');
    assert.ok(a[0].includes(`href="${tgHref}"`));
    const hero = section('hero').match(/<a[^>]*\bcontact-tg\b[^>]*href="([^"]*)"/);
    assert.ok(hero, 'нет contact-tg в hero');
    assert.equal(a[0].match(/href="([^"]*)"/)[1], hero[1]);
  });

  test('ссылка на почту с темой письма', () => {
    const a = cta().match(/<a[^>]*class="[^"]*\bcontact-mail\b[^"]*"[^>]*>/);
    assert.ok(a, 'нет a.contact-mail');
    const href = a[0].match(/href="([^"]*)"/)[1];
    const prefix = 'mailto:Boss@mirstali.by?subject=';
    assert.ok(href.startsWith(prefix), href);
    assert.equal(decodeURIComponent(href.slice(prefix.length)), 'Хочу проверить помощника на заявке');
  });

  test('заглушек контактов не осталось', () => {
    for (const stub of ['USERNAME', 'example.com', 'ЗАМЕНИТЬ']) {
      assert.ok(!html.includes(stub), `осталась заглушка «${stub}»`);
    }
  });

  test('оговорка про цену в .muted', () => {
    const m = cta().match(/<p class="muted">([\s\S]*?)<\/p>/);
    assert.ok(m, 'нет p.muted');
    assert.ok(m[1].includes('ориентировочн'));
    assert.ok(m[1].includes('снабжени'));
    assert.ok(m[1].includes('Цена ориентировочная — окончательную подтверждает снабжение.'));
    assert.ok(section('hero').includes('Цена ориентировочная — окончательную подтверждает снабжение.'));
  });

  test('footer после main, одной строкой .muted', () => {
    const f = html.match(/<\/main>\s*<footer[^>]*>([\s\S]*?)<\/footer>/);
    assert.ok(f, 'нет footer после main');
    assert.ok(f[1].includes('БелСтальИмпорт · внутренний пилот'));
    assert.match(f[1], /class="muted"/);
  });
});

describe('финал', () => {
  test('логотип встроен как data:image/png;base64, а не файлом', () => {
    const img = html.match(/<img[^>]*class="logo"[^>]*>/);
    assert.ok(img, 'нет img.logo');
    assert.ok(img[0].includes('src="data:image/png;base64,'), 'логотип не встроен');
    assert.ok(!html.includes('src="logo.png"'), 'остался src="logo.png"');
  });
});
