import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const M = require('../match-core.js');
const D = require('../deals-core.js');
const H = require('../helper-core.js');
const P = require('../parse-core.js');
const S = require('../helper-settings.js');

const OFFER_SRC = { type: 'offer', label: 'СП ОВЧМ', date: '2026-12-10', stale: false };
const MC_SRC = { type: 'mc', label: 'Прайс МС', date: '2026-12-10', stale: false };

// Позиция, как её отдаёт SourcesCore.summary: у листа раскрой отдельно от ключа
const item = (text, price, source, extra = {}) => {
  const p = P.parseLine(text + ' — 1 т');
  let key = p.key, cut = null;
  const m = p.kind === 'sheet' && /^(\S+:\S+ мм)(?: (.+))?$/.exec(key);
  if (m) { key = m[1]; cut = m[2] || null; }
  return { key, kind: p.kind, name: p.name, grade: p.grade, variant: null, metal: 'steel', special: null,
    cut, price, priceNote: null, tons: null, text, source, ...extra };
};
const offer = (text, price, extra) => item(text, price, OFFER_SRC, extra);
const mc = (text, price, extra) => item(text, price, MC_SRC, extra);

describe('MatchCore.mcFor: позиция СП → аналог в прайсе МС', () => {
  test('то же правило совпадения: арматура А500С ↔ А500, берётся самый дешёвый аналог', () => {
    const r = M.mcFor(offer('Арматура 12 А500С', 50000, { tons: 5 }),
      [mc('Арматура 12 А500', 60000), mc('Арматура 12 А500', 58000), mc('Арматура 14 А500', 40000)]);
    assert.equal(r.mc.price, 58000);
    assert.equal(r.reason, null);
  });

  test('лист с раскроем из СП сравнивается с листом МС того же раскроя', () => {
    const r = M.mcFor(offer('Лист г/к 4 мм Ст3 1500х6000', 50000), [mc('Лист г/к 4 мм Ст3', 60000)]);
    assert.equal(r.mc.price, 60000);
  });

  test('марка в СП не указана — дельты нет, причина видна', () => {
    const r = M.mcFor(offer('Арматура 12', 50000), [mc('Арматура 12 А500', 60000)]);
    assert.equal(r.mc, null);
    assert.match(r.reason, /марка в СП не указана/);
  });

  test('чёрный лист без раскроя в СП — дельты нет', () => {
    const r = M.mcFor(offer('Лист г/к 4 мм Ст3', 50000), [mc('Лист г/к 4 мм Ст3', 60000)]);
    assert.equal(r.mc, null);
    assert.match(r.reason, /раскрой в СП не указан/);
  });

  test('вид трубы в СП не указан — дельты нет', () => {
    const r = M.mcFor(offer('Труба 57х3,5 Ст3', 50000), [mc('Труба 57х3,5 Ст3', 60000, { variant: 'es' })]);
    assert.equal(r.mc, null);
    assert.match(r.reason, /вид трубы в СП не указан/);
  });

  test('вид и металл берутся из позиции СП, а не угадываются по тексту', () => {
    const sp = offer('Труба 57х3,5 Ст20', 90000, { variant: 'seamless' });
    assert.equal(M.mcFor(sp, [mc('Труба 57х3,5 Ст20', 60000, { variant: 'es' })]).mc, null);
    assert.equal(M.mcFor(sp, [mc('Труба 57х3,5 Ст20', 120000, { variant: 'seamless' })]).mc.price, 120000);
  });

  test('в МС только похожее → без дельты, причина — чем отличается', () => {
    const r = M.mcFor(offer('Арматура 12 А500С', 50000), [mc('Арматура 12 А240', 60000)]);
    assert.equal(r.mc, null);
    assert.match(r.reason, /в МС только похожее.*марка А240/);
  });

  test('из похожих в причине — ближайшее (меньше отличий), а не первое попавшееся', () => {
    const r = M.mcFor(offer('Лист г/к 4 мм 09Г2С 1500х3000', 50000), [
      mc('Лист 4 мм АД1', 300000, { metal: 'aluminium', grade: 'АД1' }),
      mc('Лист г/к 4 мм 09Г2С', 60000)
    ]);
    assert.equal(r.reason, 'в МС только похожее: лист 1,5×6 вместо 1,5×3');
  });

  test('индекс прайса МС даёт тот же ответ, что и полный перебор (и швеллер без серии тоже)', () => {
    const list = [mc('Арматура 12 А500', 60000), mc('Швеллер 10', 70000), mc('Арматура 14 А500', 40000)];
    const idx = M.mcIndex(list);
    for (const sp of [offer('Арматура 12 А500С', 50000), offer('Швеллер 10П Ст3', 50000), offer('Арматура 16 А500', 50000)]) {
      assert.deepEqual(M.mcFor(sp, idx), M.mcFor(sp, list), sp.text);
    }
    assert.equal(M.mcFor(offer('Швеллер 10П Ст3', 50000), idx).mc.price, 70000, 'швеллер МС без серии — П');
  });

  test('в МС нет такой позиции', () => {
    const r = M.mcFor(offer('Арматура 12 А500С', 50000), [mc('Арматура 14 А500', 60000)]);
    assert.equal(r.mc, null);
    assert.match(r.reason, /в прайсе МС нет/);
  });

  test('неконд и уценка в прайсе МС аналогом не бывают', () => {
    const r = M.mcFor(offer('Арматура 12 А500С', 50000), [mc('Арматура 12 А500', 40000, { special: 'неконд' })]);
    assert.equal(r.mc, null);
  });

  test('цена СП не за тонну — дельты нет', () => {
    const r = M.mcFor(offer('Арматура 12 А500С', null, { priceNote: 'цена за шт' }), [mc('Арматура 12 А500', 60000)]);
    assert.equal(r.mc, null);
    assert.match(r.reason, /цена за шт/);
  });
});

describe('DealsCore.commonThickness: ходовая толщина листа (правило Андрея 2026-12-15)', () => {
  test('целые от 1 до 120 и 0,5; 0,8; 1,2; 1,5; 1,8 — ходовые', () => {
    for (const t of [0.5, 0.8, 1, 1.2, 1.5, 1.8, 2, 3, 7, 9, 10, 11, 12, 50, 120]) assert.equal(D.commonThickness(t), true, String(t));
  });
  test('дробные вне списка и за пределами ряда — неходовые', () => {
    for (const t of [0.7, 1.9, 2.5, 8.5, 10.5, 12.5, 130]) assert.equal(D.commonThickness(t), false, String(t));
  });
});

describe('HelperCore.entryByn: вход за тонну без доставки — как в помощнике', () => {
  test('цена / 1,22, до копейки; × курс / 100, до копейки', () => {
    // 60 000 / 1,22 = 49 180,33; × 3,65 / 100 = 1 795,08
    assert.equal(H.entryByn(60000, 3.65, S), 1795.08);
    assert.equal(H.entryByn(60000, null, S), null);
  });
});

const CFG = { ...S, dealsMinTons: 1, dealsPriorityTons: 3, dealsMinBenefitPct: 10, dealsDeliveryPct: 5 };
const withDelivery = (x) => Math.round(x * 1.05 * 100) / 100;
const build = (offers, mcItems, opts) => D.build({ offers, mc: mcItems }, 3.65, CFG, opts);
const MC_REBAR = mc('Арматура 12 А500', 60000);

describe('DealsCore.build: СП дешевле прайса МС', () => {
  test('выгода в ₽ и % от цены МС, вход в BYN с доставкой 5% у обеих цен и разница', () => {
    const r = build([offer('Арматура 12 А500С', 50000, { tons: 5 })], [MC_REBAR]);
    const row = r.rows[0];
    assert.equal(row.mcPrice, 60000);
    assert.equal(row.diffRub, 10000);
    assert.equal(row.pct, 16.7);
    // 50 000 / 1,22 = 40 983,61; × 3,65 / 100 = 1 495,90; × 1,05 = 1 570,70
    assert.equal(row.entryOffer, 1570.7);
    assert.equal(row.entryMc, withDelivery(H.entryByn(60000, 3.65, S)));
    assert.equal(row.diffByn, Math.round((row.entryMc - row.entryOffer) * 100) / 100);
    assert.equal(row.shown, true);
    assert.equal(row.priority, true);
  });

  test('выгода меньше порога — скрыта, причина видна', () => {
    const row = build([offer('Арматура 12 А500С', 56000, { tons: 5 })], [MC_REBAR]).rows[0];
    assert.equal(row.shown, false);
    assert.match(row.hidden.join(), /выгода меньше 10%/);
  });

  test('СП дороже МС — скрыта', () => {
    assert.equal(build([offer('Арматура 12 А500С', 65000, { tons: 5 })], [MC_REBAR]).rows[0].shown, false);
  });

  test('меньше 1 т — скрыта; от 1 до 3 т — видна, но не в приоритете', () => {
    const r = build([offer('Арматура 12 А500С', 50000, { tons: 0.5 }), offer('Арматура 12 А500С', 50000, { tons: 2 })], [MC_REBAR]);
    assert.equal(r.rows.find((x) => x.tons === 0.5).shown, false);
    const two = r.rows.find((x) => x.tons === 2);
    assert.equal(two.shown, true);
    assert.equal(two.priority, false);
  });

  test('остаток не указан — видна с пометкой, не в приоритете', () => {
    const row = build([offer('Арматура 12 А500С', 50000)], [MC_REBAR]).rows[0];
    assert.equal(row.shown, true);
    assert.equal(row.priority, false);
    assert.match(row.notes.join(), /остаток не указан/);
  });

  test('неходовая толщина и раскрой меньше 1,5×3 — скрыты', () => {
    const r = build([
      offer('Лист г/к 8,5 мм Ст3 1500х6000', 40000, { tons: 5 }),
      offer('Лист г/к 4 мм Ст3 1250х2500', 40000, { tons: 5 })
    ], [mc('Лист г/к 8,5 мм Ст3', 60000), mc('Лист г/к 4 мм Ст3 1250х2500', 60000)]);
    assert.match(r.rows[0].hidden.join(), /неходовая толщина 8,5/);
    assert.match(r.rows[1].hidden.join(), /раскрой 1,25×2,5 меньше 1,5×3/);
    assert.equal(r.rows.filter((x) => x.shown).length, 0);
  });

  test('раскрой от 1,5×3 и больше, но не стандарт — сравнивается со стандартным листом МС, раскрой подсвечен', () => {
    const r = build([
      offer('Лист г/к 4 мм Ст3 2000х6000', 45000, { tons: 5 }),
      offer('Лист г/к 4 мм Ст3 1500х3000', 46000, { tons: 5 })
    ], [mc('Лист г/к 4 мм Ст3', 60000)]);
    for (const row of r.rows) {
      assert.equal(row.mcPrice, 60000, row.text);
      assert.equal(row.shown, true, row.text);
      assert.equal(row.cutStd, '1,5×6');
      assert.match(row.notes.join(), /раскрой отличается от стандарта/);
    }
    assert.deepEqual(r.rows.map((x) => x.cutOffer).sort(), ['1,5×3', '2×6']);
  });

  test('есть в МС лист ровно такого раскроя — сравнивается с ним', () => {
    const row = build([offer('Лист г/к 4 мм Ст3 1500х3000', 46000, { tons: 5 })],
      [mc('Лист г/к 4 мм Ст3', 60000), mc('Лист г/к 4 мм Ст3 1500х3000', 62000)]).rows[0];
    assert.equal(row.mcPrice, 62000);
    assert.match(row.notes.join(), /раскрой отличается от стандарта/);
  });

  test('лист без раскроя в СП — считается стандартным, с пометкой «уточните у поставщика»', () => {
    const row = build([offer('Лист г/к 4 мм Ст3', 45000, { tons: 5 })], [mc('Лист г/к 4 мм Ст3', 60000)]).rows[0];
    assert.equal(row.mcPrice, 60000);
    assert.equal(row.shown, true);
    assert.equal(row.cutStd, '1,5×6');
    assert.equal(row.cutOffer, null);
    assert.match(row.notes.join(), /в СП раскрой не указан — уточните у поставщика/);
  });

  // 2026-12-17: «марка в СП не указана» больше не причина — позиция сравнивается как рядовая сталь (tests/deals-no-grade.test.mjs);
  // не с чем сравнить остаётся, когда не хватает другого: труба без вида
  test('нет аналога в МС — «не с чем сравнить», без дельты, скрыта', () => {
    const row = build([offer('Труба 57х3,5', 50000, { tons: 5 })], [MC_REBAR]).rows[0];
    assert.equal(row.mcPrice, null);
    assert.equal(row.pct, null);
    assert.match(row.hidden.join(), /не с чем сравнить: вид трубы в СП не указан/);
  });

  test('старое СП — видно с пометкой', () => {
    const row = build([offer('Арматура 12 А500С', 50000, { tons: 5, source: { ...OFFER_SRC, stale: true } })], [MC_REBAR]).rows[0];
    assert.equal(row.shown, true);
    assert.match(row.notes.join(), /СП старое/);
  });

  // Просроченное СП теперь в подборе (решение 2026-12-16) — значит и на экране снабжения; без пометки это «старое СП без предупреждения»
  test('СП с истёкшим сроком — видно с пометкой «срок СП истёк»', () => {
    const src = { ...OFFER_SRC, expired: true, validTo: '2026-11-27' };
    const row = build([offer('Арматура 12 А500С', 50000, { tons: 5, source: src })], [MC_REBAR]).rows[0];
    assert.equal(row.shown, true);
    assert.match(row.notes.join(), /срок СП истёк/);
  });

  test('уценка в СП — видна с пометкой', () => {
    const row = build([offer('Арматура 12 А500С', 50000, { tons: 5, special: 'уценка' })], [MC_REBAR]).rows[0];
    assert.equal(row.shown, true);
    assert.match(row.notes.join(), /уценка/);
  });

  test('порядок: сначала приоритетный объём, внутри — по выгоде', () => {
    const r = build([
      offer('Арматура 12 А500С', 52000, { tons: 2 }),
      offer('Арматура 12 А500С', 50000, { tons: 2 }),
      offer('Арматура 12 А500С', 53000, { tons: 10 })
    ], [MC_REBAR]);
    assert.deepEqual(r.rows.filter((x) => x.shown).map((x) => x.price), [53000, 50000, 52000]);
  });

  test('пороги и поставщик — из opts поверх настроек', () => {
    const offers = [offer('Арматура 12 А500С', 56000, { tons: 5 }),
      offer('Арматура 12 А500С', 50000, { tons: 5, source: { ...OFFER_SRC, label: 'СП Северсталь' } })];
    assert.equal(build(offers, [MC_REBAR], { minPct: 5 }).rows.filter((x) => x.shown).length, 2);
    const only = build(offers, [MC_REBAR], { minPct: 5, supplier: 'СП Северсталь' });
    assert.deepEqual(only.rows.filter((x) => x.shown).map((x) => x.price), [50000]);
    assert.deepEqual(only.suppliers, ['СП ОВЧМ', 'СП Северсталь']);
  });

  test('без курса — выгода в ₽ и %, вход не считается', () => {
    const row = D.build({ offers: [offer('Арматура 12 А500С', 50000, { tons: 5 })], mc: [MC_REBAR] }, null, CFG).rows[0];
    assert.equal(row.pct, 16.7);
    assert.equal(row.entryOffer, null);
    assert.equal(row.diffByn, null);
  });

  test('счётчики: всего, показано, с аналогом', () => {
    const r = build([offer('Арматура 12 А500С', 50000, { tons: 5 }), offer('Труба 57х3,5', 50000, { tons: 5 })], [MC_REBAR]);
    assert.deepEqual(r.counts, { total: 2, shown: 1, onRequest: 0, compared: 1 });
  });

  test('настройки по умолчанию: 1 т, приоритет от 3 т, выгода от 10%, доставка 5%', () => {
    assert.equal(S.dealsDeliveryPct, 5);
    assert.equal(S.dealsMinTons, 1);
    assert.equal(S.dealsPriorityTons, 3);
    assert.equal(S.dealsMinBenefitPct, 10);
  });
});
