import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const P = createRequire(import.meta.url)('../parse-core.js');

// Андрей, 2026-12-20: «угл р/пол А ГОСТ 8509 С255 50х5 дл 12м т 0.136» не распознано — «это уголок 50*5 сталь 255».
// Уголок пишут сокращённо: угол, угл, уг; «р/пол», «р/п» — равнополочный, «н/п» — неравнополочный;
// «А» после вида — класс точности прокатки по ГОСТ 8509, не размер и не марка
const EXTRA = /лишние числа/;
function check(line, want) {
  const x = P.parseLine(line);
  assert.ok(x, 'не распознано: ' + line);
  for (const k of Object.keys(want)) assert.equal(x[k], want[k], line + ' → ' + k);
  assert.doesNotMatch(String(x.note || ''), EXTRA, line + ' → ' + x.note);
}

describe('уголок — сокращения названия', () => {
  test('строка из заявки Андрея', () => check('2 угл р/пол А ГОСТ 8509 С255 50х5 дл 12м т 0.136',
    { kind: 'angle', key: 'angle:50×5', grade: 'С255', length: 12, tons: 0.136 }));
  for (const line of ['угол 50х5', 'угл 50х5', 'угл. 50х5', 'уг 50х5', 'уг. 50х5', 'угл р/п 50х5',
    'угол равнополочный 50х5', 'угл.р/п 50х5', 'уголок р/пол 50х5'])
    test(line, () => check(line, { kind: 'angle', key: 'angle:50×5' }));
  test('неравнополочный н/п', () => check('угл н/п 63х40х5', { kind: 'angle' }));
  test('«р/п» у неравнополочного размера — противоречие', () =>
    check('угл р/п 63х40х5 1 т', { note: 'размер не сходится с видом уголка' }));
  test('«н/п» у равнополочного размера — противоречие', () =>
    check('угл н/п 50х5 1 т', { note: 'размер не сходится с видом уголка' }));
});

describe('слова на «уг…» — не уголок', () => {
  for (const line of ['угловой элемент 50х5', 'угли 50х5', 'уголь 50 кг'])
    test(line, () => { const x = P.parseLine(line); assert.ok(!x || x.kind !== 'angle', line + ' → ' + (x && x.kind)); });
});
