import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Список предложений под позицией (Андрей 2026-12-24: «чтобы блоки лучше выделялись и зрительно смотрелось удобнее»):
// у группы — цвет, значок и число кружком; у предложения — откуда оно (СП, Прайс МС, НТПЗ, Беларусь)
const html = readFileSync(new URL('../helper.html', import.meta.url), 'utf8');

test('группа: заголовок со значком и числом кружком', () => {
  assert.match(html, /<div class="vg-head">' \+ \(GROUP_ICON\[g\.type\]/);
  assert.match(html, /<span class="v-count" aria-label="предложений: ' \+ g\.items\.length/);
});

test('свой цвет у точных, Беларуси, НТПЗ и просроченных СП', () => {
  for (const t of ['exact', 'local', 'ntpz', 'expired']) assert.match(html, new RegExp('\\.vg-' + t + '[ ,][^{]*\\{ border-left-color: var\\(--'), t);
});

test('откуда предложение — плашкой; СП выделено своим цветом', () => {
  assert.match(html, /var SRC_LABEL = \{ offer: 'СП', mc: 'Прайс МС', ntpz: 'НТПЗ', market: 'Беларусь' \}/);
  assert.match(html, /\.v-src\.src-offer \{ color: var\(--sp\); background: var\(--sp-bg\)/);
});
