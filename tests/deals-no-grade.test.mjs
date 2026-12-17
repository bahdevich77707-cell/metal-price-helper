import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const M = require('../match-core.js');
const D = require('../deals-core.js');
const P = require('../parse-core.js');
const S = require('../helper-settings.js');

// Андрей, 2026-12-17: у СП Металлоторга почти нет марок (трубы ВГП и ЭС, швеллеры, уголки) — 17 позиций из 35 «не с чем сравнить».
// Решение: в «Выгодных СП» позиция без марки сравнивается как рядовая сталь (Ст3; арматура — А500, х/к лист — 08пс,
// бесшовная труба — Ст20) с красной пометкой «марка не указана — сравнено со Ст3, уточните у поставщика».

const OFFER_SRC = { type: 'offer', label: 'СП Металлоторг', date: '2026-12-17', stale: false };
const MC_SRC = { type: 'mc', label: 'Прайс МС', date: '2026-12-10', stale: false };
const item = (text, price, source, extra = {}) => {
  const p = P.parseLine(text + ' — 1 т');
  return { key: p.key, kind: p.kind, name: p.name, grade: p.grade, variant: null, metal: 'steel', special: null,
    cut: null, price, priceNote: null, tons: null, text, source, ...extra };
};
const offer = (text, price, extra) => item(text, price, OFFER_SRC, extra);
const mc = (text, price, extra) => item(text, price, MC_SRC, extra);
const build = (offers, mcs, opts = { minTons: 0 }) => D.build({ offers, mc: mcs }, 3.65, S, opts);
const NOTE = 'марка в СП не указана — сравнено со Ст3, уточните у поставщика';

describe('MatchCore.mcFor: без указания — как раньше, с assumeOrdinary — рядовая марка', () => {
  test('без параметра: «марка в СП не указана», аналога нет', () => {
    const r = M.mcFor(offer('Уголок 63х63х5', 40000), [mc('Уголок 63х63х5 Ст3', 60000)]);
    assert.equal(r.mc, null);
    assert.equal(r.reason, 'марка в СП не указана');
  });

  test('assumeOrdinary: уголок без марки сравнивается со Ст3, в ответе — какая марка взята', () => {
    const r = M.mcFor(offer('Уголок 63х63х5', 40000), [mc('Уголок 63х63х5 Ст3', 60000), mc('Уголок 63х63х5 09Г2С', 55000)], { assumeOrdinary: true });
    assert.equal(r.mc.price, 60000, 'вариант 09Г2С — другая сталь, не рядовая');
    assert.equal(r.assumed, 'Ст3');
  });

  test('арматура без марки — А500, х/к лист — 08пс, бесшовная труба — Ст20', () => {
    const o = (text, extra) => offer(text, 40000, extra);
    assert.equal(M.mcFor(o('Арматура 12'), [mc('Арматура 12 А500', 50000)], { assumeOrdinary: true }).assumed, 'А500С');
    assert.equal(M.mcFor(o('Труба 57х3,5', { variant: 'seamless' }), [mc('Труба 57х3,5 Ст20', 50000, { variant: 'seamless' })], { assumeOrdinary: true }).assumed, 'Ст20');
  });

  test('марка есть — ничего не подставляется', () => {
    const r = M.mcFor(offer('Уголок 63х63х5 Ст3', 40000), [mc('Уголок 63х63х5 Ст3', 60000)], { assumeOrdinary: true });
    assert.equal(r.assumed || null, null);
    assert.equal(r.mc.price, 60000);
  });

  test('не сталь (нержавейка, алюминий) без марки — по-прежнему «не с чем сравнить»', () => {
    const r = M.mcFor(offer('Лист нержавеющий 2 мм', 200000, { metal: 'stainless' }), [mc('Лист 2 мм AISI 304', 300000, { metal: 'stainless' })], { assumeOrdinary: true });
    assert.equal(r.mc, null);
    assert.equal(r.reason, 'марка в СП не указана');
  });

  test('другие условия не снимаются: труба без вида по-прежнему «вид трубы в СП не указан»', () => {
    const r = M.mcFor(offer('Труба 57х3,5', 40000), [mc('Труба 57х3,5 Ст3', 60000, { variant: 'es' })], { assumeOrdinary: true });
    assert.equal(r.reason, 'вид трубы в СП не указан');
  });
});

describe('«Выгодные СП»: позиции без марки сравниваются как Ст3 с пометкой', () => {
  const OFFERS = () => [offer('Уголок 63х63х5', 40000, { tons: 2 })];
  const MCS = () => [mc('Уголок 63х63х5 Ст3', 60000)];

  test('аналог найден, выгода посчитана, строка показана', () => {
    const r = build(OFFERS(), MCS()).rows[0];
    assert.equal(r.mcPrice, 60000);
    assert.equal(r.pct, 33.3);
    assert.equal(r.shown, true);
    assert.equal(r.hidden.length, 0);
  });

  test('у строки поле gradeAssumed и пометка из решения Андрея', () => {
    const r = build(OFFERS(), MCS()).rows[0];
    assert.equal(r.gradeAssumed, 'Ст3');
    assert.ok(r.notes.includes(NOTE), r.notes.join(' | '));
  });

  test('у арматуры без марки пометка называет А500С, а не Ст3', () => {
    const r = build([offer('Арматура 12', 40000, { tons: 2 })], [mc('Арматура 12 А500', 60000)]).rows[0];
    assert.equal(r.gradeAssumed, 'А500С');
    assert.ok(r.notes.includes('марка в СП не указана — сравнено с А500С, уточните у поставщика'));
  });

  test('марка в СП указана — пометки нет', () => {
    const r = build([offer('Уголок 63х63х5 Ст3', 40000, { tons: 2 })], MCS()).rows[0];
    assert.equal(r.gradeAssumed, null);
    assert.ok(!r.notes.some((n) => /марка в СП не указана/.test(n)));
  });

  test('аналога нет — причина как была, пометки о марке нет (сравнивать не с чем)', () => {
    const r = build(OFFERS(), [mc('Уголок 50х5 Ст3', 60000)]).rows[0];
    assert.equal(r.mcPrice, null);
    assert.ok(r.hidden.some((h) => /в прайсе МС нет такой позиции/.test(h)));
    assert.equal(r.gradeAssumed, null);
  });

  test('счётчик «с аналогом в МС» растёт', () => {
    assert.equal(build(OFFERS(), MCS()).counts.compared, 1);
  });
});
