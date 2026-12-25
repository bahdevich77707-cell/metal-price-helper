import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const M = require('../mechel-core.js');
const SC = require('../sources-core.js');
const D = require('../deals-core.js');
const C = require('../catalog-core.js');
const H = require('../helper-core.js');
const S = require('../helper-settings.js');

// Андрей 2026-12-25: СП Мечел Сервис Бел (BYN без НДС, самовывоз) должно быть в «Что есть в СП» и «Выгодных СП».
// Сравнение с МС — по входу в BYN (рубли с BYN не сравнить): у Мечела вход = цена, у МС — ÷1,22 × курс + доставка
const FILE = 'мечел сервис бел спецпредложение от 25.12.2026.xlsx';
const BOOK = { sheets: [{ rows: [
  [null, 'Мечел сервис Бел ( беларусь Минск) '],
  [null, 'Полоса СТ3СП-2; 10х50; 2ГП; без т/о; ГОСТ 103-2006; ГОСТ 535-2005  - 16,660тн - 2150'],
  [null, 'Полоса СТ3СП-2; 6х60х6000; МД; 2ГП, без т/о; ГОСТ 103-2006; ГОСТ 535-2005  - 13,340тн - 1500'],
  [null, 'Двутавр С255-12; 50Ш1х12000; МД; (теор.вес); ГОСТ 35087-2024; ГОСТ 27772-2021', null, null, null, null, null, null, null, 'по запросу ниже рынка '],
  [null, 'Швеллер С255-12; 27Ух12000; МД; ГОСТ 8240-97; ГОСТ 27772-2021 - 1 шт. - 3800']
] }] };
const RATE = 3.65;
const MC = { type: 'mc', label: 'Прайс МС', date: '2026-12-24', stale: false, fileId: 'fmc', fileName: 'metserv.zip', fileUrl: null };
const mcItem = (key, kind, name, price, fileIdx) => ({ key, kind, name, grade: 'Ст3', variant: null, metal: 'steel', special: null, cut: null, price, text: name, source: MC, fileIdx });
const MCP = [mcItem('strip:50×10', 'strip', 'Полоса 50×10', 74990, 0), mcItem('strip:60×6', 'strip', 'Полоса 60×6', 67490, 1),
  mcItem('beam:50Ш1', 'beam', 'Двутавр 50Ш1', 83600, 2)];
MCP.forEach((i) => { if (i.kind === 'beam') i.grade = 'С255'; });

const sources = () => {
  const cache = { f1: { name: FILE, modifiedTime: '2026-12-24T14:36:22Z', parser: SC.PARSER_VERSION, result: { kind: 'market', result: M.parseMechel(BOOK, FILE), error: null } } };
  const s = SC.summary(cache, '2026-12-25', {});
  s.mc = MCP;
  return s;
};
const entryMc = (price) => Math.round(H.entryByn(price, RATE, S) * (1 + S.dealsDeliveryPct / 100) * 100) / 100;

describe('Мечел в «Выгодных СП»', () => {
  const d = D.build(sources(), RATE, S, {});
  const row = (re) => d.rows.find((r) => re.test(r.text));

  test('позиции Мечела — в списке, id «L…», BYN', () => {
    const loc = d.rows.filter((r) => r.local);
    assert.equal(loc.length, 4);
    assert.ok(loc.every((r) => /^L\d+$/.test(r.id) && r.currency === 'BYN'));
    assert.equal(d.counts.total, 4);
    assert.deepEqual([d.counts.shown, d.counts.onRequest], [1, 1], 'выгодных — только с цифрой; «по запросу» — отдельно');
  });

  test('вход Мечела = цена (самовывоз, без курса и доставки); выгода — по входу в BYN, не в рублях', () => {
    const r = row(/6х60/);
    assert.equal(r.entryOffer, 1500);
    assert.equal(r.entryMc, entryMc(67490));
    assert.equal(r.diffByn, Math.round((entryMc(67490) - 1500) * 100) / 100);
    assert.equal(r.pct, Math.round(r.diffByn / r.entryMc * 1000) / 10);
    assert.equal(r.diffRub, null);
    assert.equal(r.shown, true);
    assert.ok(r.notes.some((n) => /самовывоз/.test(n)));
  });

  test('выгода меньше порога — скрыта с причиной, как у обычного СП', () => {
    const r = row(/10х50/);
    assert.equal(r.entryOffer, 2150);
    assert.ok(r.pct < S.dealsMinBenefitPct, String(r.pct));
    assert.equal(r.shown, false);
    assert.ok(r.hidden.some((h) => /выгода меньше/.test(h)));
  });

  test('«по запросу»: строка видна, цены и выгоды нет, аналог МС — для справки', () => {
    const r = row(/50Ш1/);
    assert.equal(r.onRequest, true);
    assert.equal(r.price, null);
    assert.equal(r.pct, null);
    assert.equal(r.mcPrice, 83600);
    assert.equal(r.shown, true);
    assert.ok(r.notes.some((n) => /по запросу/.test(n)));
  });

  test('швеллер 27У в штуках: остаток не тонны, аналога МС нет — скрыт с причиной', () => {
    const r = row(/27У/);
    assert.equal(r.tons, null);
    assert.equal(r.shown, false);
    assert.ok(r.hidden.some((h) => /не с чем сравнить/.test(h)));
  });

  test('сортировка: с выгодой первыми, «по запросу» после, скрытые в конце', () => {
    const order = d.rows.map((r) => (r.pct === null ? (r.onRequest ? 'req' : 'none') : 'pct') + (r.shown ? '+' : '-'));
    assert.deepEqual(order, ['pct+', 'req+', 'pct-', 'none-']);
  });

  test('российские СП не тронуты: номера строк — числа, цена в ₽, выгода в ₽', () => {
    const s = sources();
    s.offers = [{ key: 'strip:60×6', kind: 'strip', name: 'Полоса 60×6', grade: 'Ст3', variant: null, metal: 'steel', special: null, cut: null, price: 60000, tons: 5, text: 'Полоса 60х6',
      source: { type: 'offer', label: 'СП ММК', date: '2026-12-24', fileId: 'fo', fileName: 'ммк.xlsx' }, fileIdx: 0 }];
    const r = D.build(s, RATE, S, {}).rows.find((x) => !x.local);
    assert.equal(r.id, 0);
    assert.equal(r.currency, 'RUB');
    assert.equal(r.diffRub, 7490);
  });
});

describe('Мечел в «Что есть в СП»', () => {
  const src = sources(), local = D.localOffers(src);
  const c = C.build(src.offers, {}, src.mc, local);

  test('виды Мечела — кнопками с числом позиций; нет СП, кроме Мечела, — вид не «из МС»', () => {
    const by = Object.fromEntries(c.kinds.map((k) => [k.id, k.count]));
    assert.equal(by.strip, 2);
    assert.equal(by.beam, 1);
    assert.equal(by.channel, 1);
    assert.equal(c.from, 'offer');
  });

  test('строка: BYN, «L…», кнопка только у позиции с ценой', () => {
    const strip = C.build(src.offers, { kind: 'strip' }, src.mc, local);
    assert.deepEqual(strip.rows.map((r) => [r.idx, r.price, r.currency, r.local]), [['L0', 2150, 'BYN', true], ['L1', 1500, 'BYN', true]]);
    assert.ok(strip.rows.every((r) => r.variantId));
    const beam = C.build(src.offers, { kind: 'beam' }, src.mc, local).rows[0];
    assert.deepEqual([beam.price, beam.onRequest, beam.priceNote], [null, true, M.ON_REQUEST]);
  });

  test('швеллер в штуках: остаток текстом', () => {
    const r = C.build(src.offers, { kind: 'channel' }, src.mc, local).rows[0];
    assert.deepEqual([r.tons, r.stockText], [null, 'остаток 1 шт.']);
  });

  test('offerRow понимает «L…»; нет списка или номера — null', () => {
    assert.equal(C.offerRow(src.offers, 'L1', local).price, 1500);
    assert.equal(C.offerRow(src.offers, 'L1'), null);
    assert.equal(C.offerRow(src.offers, 'L9', local), null);
  });

  test('без белорусских СП ничего не меняется', () => {
    assert.deepEqual(C.build([], {}, src.mc), C.build([], {}, src.mc, []));
  });
});

describe('«В заявку» из списка Мечела', () => {
  const src = sources(), local = D.localOffers(src);
  test('позиция уходит в заявку этим предложением: в расчёте — цена Мечела BYN, вход = цена', () => {
    const x = C.offerRow(src.offers, 'L1', local);
    const r = H.evaluate({ text: x.line + ' - ' + String(x.tons).replace('.', ',') + ' т', rate: String(RATE).replace('.', ','), today: '2026-12-25', sources: src,
      edits: { 0: { pick: x.variantId } } });
    const row = r.rows[0];
    assert.equal(row.priceFrom, 'local');
    assert.equal(row.pickId, x.variantId);
    assert.equal(row.entryPerTon, 1500);
    assert.equal(row.currency, 'BYN');
    const taken = C.taken(r.rows);
    assert.equal(taken[x.variantId].length, 1);
  });
});
