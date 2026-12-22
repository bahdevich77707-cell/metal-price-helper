import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

// Инструкция менеджера (Андрей, 2026-12-22): отдельная страница guide.html, ссылки на неё — из помощника и лендинга.
// Сторож: ссылки на разделы не ведут в пустоту, числа в тексте — те же, что в настройках помощника, а блоки карты экрана
// и тренажёр не рассыпаются при правке.
const require = createRequire(import.meta.url);
const S = require('../helper-settings.js');
const read = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const guide = read('guide.html');
const ids = new Set([...guide.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
const fmt = (x) => x.toLocaleString('ru-RU', { minimumFractionDigits: 0, maximumFractionDigits: 2 });

describe('инструкция менеджера', () => {
  test('id на странице не повторяются: иначе оглавление и ссылки находят не тот элемент', () => {
    const all = [...guide.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(all.filter((x, i) => all.indexOf(x) !== i), []);
  });

  test('оглавление и внутренние ссылки ведут на существующие разделы', () => {
    const hrefs = [...guide.matchAll(/href="#([^"]+)"/g)].map((m) => m[1]);
    assert.ok(hrefs.length > 20);
    for (const h of hrefs) assert.ok(ids.has(h), 'нет раздела #' + h);
  });

  test('у каждого пункта оглавления есть раздел, а у раздела — пункт оглавления', () => {
    const toc = [...guide.match(/<ol id="toc">([\s\S]*?)<\/ol>/)[1].matchAll(/href="#([^"]+)"/g)].map((m) => m[1]);
    const secs = [...guide.matchAll(/<section class="sec" id="([^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(toc, secs);
  });

  test('ссылки на инструкцию из помощника и лендинга ведут на существующие разделы', () => {
    for (const page of ['helper.html', 'index.html']) {
      const html = read(page);
      const links = [...html.matchAll(/href="guide\.html(?:#([^"]*))?"/g)];
      assert.ok(links.length > 0, page + ': нет ссылки на инструкцию');
      for (const m of links) if (m[1]) assert.ok(ids.has(m[1]), page + ': guide.html#' + m[1] + ' — нет такого раздела');
    }
    assert.match(read('helper.html'), /<nav class="nav"><a class="guide-link" href="guide\.html">Инструкция<\/a>/, 'ссылка в шапке помощника');
    assert.ok((read('helper.html').match(/href="guide\.html#/g) || []).length >= 4, 'подсказки у блоков помощника');
  });

  test('числа в тексте берутся из настроек: запасной текст совпадает с настройками', () => {
    const spans = [...guide.matchAll(/<(?:span|b) data-cfg="(\w+)">([^<]*)</g)];
    assert.ok(spans.length >= 10);
    for (const [, key, text] of spans) {
      assert.equal(typeof S[key], 'number', key + ' — нет числа в helper-settings.js');
      assert.equal(text, fmt(S[key]), key + ': в инструкции «' + text + '», в настройках ' + fmt(S[key]));
    }
  });

  test('подключены настройки помощника и общая тема', () => {
    assert.match(guide, /<script src="helper-settings\.js(\?v=[0-9a-f]+)?"><\/script>/);
    assert.match(guide, /<script src="theme\.js(\?v=[0-9a-f]+)?"><\/script>/);
  });

  test('карта экрана: у каждого блока схемы есть пояснение, а у пояснения — блок', () => {
    const wire = [...guide.matchAll(/class="wb[^"]*" type="button" data-n="(\d+)"/g)].map((m) => m[1]);
    const legend = [...guide.matchAll(/<li data-n="(\d+)">/g)].map((m) => m[1]);
    assert.ok(wire.length >= 8);
    assert.deepEqual(wire, legend);
  });

  test('проверка себя: правильный ответ есть среди вариантов', () => {
    const qs = [...guide.matchAll(/<div class="quiz-q" data-right="(\d+)">([\s\S]*?)<\/div><\/div>|<div class="quiz-q" data-right="(\d+)">([\s\S]*?)<div class="why">/g)];
    assert.ok(qs.length >= 5);
    for (const m of qs) {
      const right = Number(m[1] ?? m[3]);
      const opts = (m[2] ?? m[4]).match(/class="opt"/g) || [];
      assert.ok(right < opts.length, 'правильный ответ вне списка вариантов');
    }
  });

  test('тестовая заявка из тренировки — одно письмо, строки через табуляцию', () => {
    const sample = guide.match(/<div class="example" id="sample">([\s\S]*?)<\/div>/)[1];
    assert.match(sample, /Двутавр 30Б2\t/);
    assert.match(sample, /Бетон/);
  });
});
