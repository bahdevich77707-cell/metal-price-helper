import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const H = require('../helper-core.js');
const Q = require('../quote-core.js');

// Андрей 2026-12-20: «переноси» — правило «Выгодных СП» (СП без марки = рядовая сталь с пометкой) и в подбор заявки.
// У Металлоторга почти нет марок: ВГП, э/с трубы, швеллеры раньше были только «похожими» и брались кнопкой
const TODAY = '2026-12-20';
const MT = { type: 'offer', label: 'СП Металлоторг', date: '2026-12-17', stale: false, expired: false, validTo: null, fileId: 'mt', fileName: 'mt.xlsx', fileUrl: null };
let i = 0;
const sp = (key, kind, name, price, extra = {}) => ({ key, kind, name, grade: null, variant: null, metal: 'steel', special: null, cut: null, price,
  priceNote: null, tons: 5, text: name + ' А', source: MT, fileIdx: i++, ...extra });
const run = (text, offers) => H.evaluate({ text, rate: '3,65', today: TODAY, sources: { offers, mc: [], list: [] } });

describe('СП без марки в подборе заявки', () => {
  const vgp = () => [sp('vgp:50×3', 'vgp', 'Труба ВГП 50×3', 45000, { variant: 'vgp' })];

  test('заявка без марки — цена из СП сама, с пометкой «марка в СП не указана»', () => {
    const row = run('Труба ВГП 50х3 — 2 т', vgp()).rows[0];
    assert.equal(row.priceFrom, 'offer');
    assert.equal(row.price, 45000);
    assert.match(row.gradeNote, /^Марка в СП не указана — взята как Ст3, уточните у поставщика/);
  });

  test('пометка — в предупреждениях расчёта и в КП', () => {
    const r = run('Труба ВГП 50х3 — 2 т', vgp());
    assert.ok(r.warnings.some((w) => /Марка в СП не указана/.test(w)));
    const q = Q.build(r, {}, { client: 'Тест', today: TODAY });
    assert.ok(q.warnings.some((w) => /Марка в СП не указана/.test(w)));
  });

  test('заявка с маркой не рядовой (09Г2С) — СП без марки не подставляется', () => {
    const row = run('Труба ВГП 50х3 09Г2С — 2 т', vgp()).rows[0];
    assert.notEqual(row.priceFrom, 'offer');
    assert.equal(row.gradeNote, null);
  });

  test('СП с маркой — без пометки', () => {
    const row = run('Труба ВГП 50х3 — 2 т', [sp('vgp:50×3', 'vgp', 'Труба ВГП 50×3', 45000, { variant: 'vgp', grade: 'Ст3сп' })]).rows[0];
    assert.equal(row.priceFrom, 'offer');
    assert.equal(row.gradeNote, null);
  });
});
