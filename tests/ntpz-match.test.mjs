import { test, describe, before } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { ntpzItems, COLUMNS } from './helpers/ntpz-items.mjs';
const require = createRequire(import.meta.url);
const H = require('../helper-core.js');
const S = require('../sources-core.js');
const V = require('../variants-core.js');

const readPdf = (items) => ({ readPdf: () => Promise.resolve(items) });
const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46]);
const entry = async (name, items, modifiedTime = '2026-12-21T08:00:00Z') =>
  ({ name, modifiedTime, parser: S.PARSER_VERSION, result: await S.parseFile(name, PDF, readPdf(items)) });

describe('источники: прайс НТПЗ', () => {
  test('узнаётся по содержимому, имя любое', async () => {
    const r = await S.parseFile('Прайс-лист (заводской).pdf', PDF, readPdf(ntpzItems()));
    assert.equal(r.kind, 'ntpz');
    assert.equal(r.error, null);
  });

  test('чужой PDF — как раньше; НТПЗ с другой вёрсткой — «не разобран» с причиной', async () => {
    const other = await S.parseFile('скан.pdf', PDF, readPdf([]));
    assert.deepEqual(other, { kind: 'skip', result: null, error: S.NOT_PARSED });
    const c = { a: await entry('НТПЗ 2026-12-21.pdf', ntpzItems().filter((i) => i.str !== 'Цена')) };
    const out = S.summary(c, '2026-12-21', {});
    assert.deepEqual(out.ntpz, []);
    assert.equal(out.list[0].label, 'Прайс НТПЗ');
    assert.match(out.list[0].error, /раскладка прайса НТПЗ изменилась/);
  });

  test('в подбор — только новый прайс; ни в СП, ни в МС не попадает; старый помечен', async () => {
    const c = { a: await entry('НТПЗ 2026-12-18.pdf', ntpzItems(COLUMNS, '18.12.2026')), b: await entry('НТПЗ 2026-12-21.pdf', ntpzItems()) };
    const out = S.summary(c, '2026-12-21', {});
    assert.equal(out.ntpz.length, 18);
    assert.equal(out.ntpz[0].source.fileId, 'b');
    assert.deepEqual([out.offers.length, out.mc.length, out.market.length], [0, 0, 0]);
    assert.match(out.list.find((r) => r.id === 'a').note, /есть прайс новее/);
    assert.match(S.summary({ b: c.b }, '2026-12-25', {}).list[0].note, /устарел/);
  });

  test('plan: качается только новый «НТПЗ…», чужие PDF не трогаются', () => {
    const f = (id, name, d) => ({ id, name, modifiedTime: d });
    const files = [f('1', 'НТПЗ 2026-12-18.pdf', '2026-12-18'), f('2', 'НТПЗ 2026-12-21.pdf', '2026-12-21'), f('3', 'скан.pdf', '2026-12-01')];
    assert.deepEqual(S.plan(files, {}, { mcLatestOnly: true }).download, ['2', '3']);
  });
});

describe('НТПЗ у строки заявки', () => {
  let ntpz;
  before(async () => { ntpz = S.summary({ n: await entry('НТПЗ 2026-12-21.pdf', ntpzItems()) }, '2026-12-21', {}).ntpz; });
  const mc = (key, kind, price, extra) => ({ key, kind, name: key, grade: null, variant: null, metal: 'steel', cut: null, special: null, price, text: key,
    source: { type: 'mc', label: 'Прайс МС', date: '2026-12-21', fileId: 'm' }, fileIdx: 0, ...extra });
  const PIPE = [mc('pipe-prof:40×40×3', 'pipe-prof', 54000, { variant: 'profile' })];
  const run = (text, o = {}) => H.evaluate({ text, rate: '4', today: '2026-12-21', edits: o.edits,
    sources: { offers: [], mc: o.mc || [], list: [], market: [], ntpz: o.noNtpz ? [] : o.ntpz || ntpz } });

  test('расчёт по МС не меняется, цена НТПЗ рядом с процентом', () => {
    const a = run('Труба профильная 40х40х3 - 3 т', { mc: PIPE }), b = run('Труба профильная 40х40х3 - 3 т', { mc: PIPE, noNtpz: true });
    assert.deepEqual(a.totals, b.totals);
    assert.equal(a.rows[0].priceFrom, 'mc-price');
    const n = a.rows[0].ntpz;
    assert.equal(n.price, 51000);
    assert.equal(n.pct, 5.6);
    assert.equal(n.count, 2);
    assert.equal(V.ntpzLine(a.rows[0]).lead.replace(/ /g, ' '), 'НТПЗ: 51 000 ₽/т, дешевле МС на 5,6 %');
    assert.equal(b.rows[0].ntpz, null);
    assert.equal(V.ntpzLine(b.rows[0]), null);
  });

  test('цены МС нет — НТПЗ виден, но в расчёт сам не идёт', () => {
    const r = run('Труба профильная 40х40х3 - 3 т');
    assert.equal(r.rows[0].price, null);
    assert.equal(r.totals.priced, 0);
    assert.equal(r.rows[0].ntpz.pct, null);
    assert.equal(V.view(r.rows[0]).state, 'none');
  });

  test('взяли в расчёт: формула та же, что у МС; источник и условия видны', () => {
    const first = run('Труба профильная 40х40х3 - 10 т', { mc: PIPE });
    const r = run('Труба профильная 40х40х3 - 10 т', { mc: PIPE, edits: { 0: { pick: first.rows[0].ntpz.id } } });
    const row = r.rows[0];
    assert.equal(row.price, 51000);
    assert.equal(row.priceFrom, 'ntpz');
    assert.equal(row.priceInfo.sourceLabel, 'НТПЗ');
    // 51000 / 1,22 = 41803,28 → × 4 / 100 = 1672,13 + доставка 80
    assert.equal(row.entryPerTon, 1752);
    assert.equal(row.ntpz.inCalc, true);
    assert.equal(row.pickNote, null);
    assert.ok(r.steps.rows[0].lines.some((l) => /100% предоплат/.test(l)));
    assert.ok(r.warnings.some((w) => /НТПЗ у 1 поз/.test(w)));
    assert.ok(!r.warnings.some((w) => /отличающиеся/.test(w)));
    assert.match(r.copy, /НТПЗ, 21\.12/);
    assert.equal(V.view(row).state, 'picked');
  });

  test('выбранный прайс заменили новым файлом — расчёт автоматический и сказано об этом', () => {
    const r = run('Труба профильная 40х40х3 - 3 т', { mc: PIPE, edits: { 0: { pick: 'старый:2' } } });
    assert.equal(r.rows[0].pickMissing, true);
    assert.equal(r.rows[0].priceFrom, 'mc-price');
  });

  test('длина хлыста из заявки: цена той же длины, хотя другая дешевле', () => {
    const row = run('Труба профильная 40х40х3 (6 м) - 3 т').rows[0];
    assert.equal(row.length, 6);
    assert.equal(row.ntpz.price, 52000);
  });

  test('«по ТУ» — только похожее, и у круглой трубы; ТУ в заявке — точное', () => {
    const row = run('Труба электросварная 76х3,5 - 3 т').rows[0];
    assert.equal(row.ntpz.price, 50000);
    const tu = row.variants.find((v) => v.price === 47000);
    assert.equal(tu.type, 'other');
    assert.match(tu.warnings.join(), /по ТУ/);
    assert.equal(run('Труба электросварная 76х3,5 ТУ - 3 т').rows[0].ntpz.price, 47000);
  });

  test('лист: теоретический и физический вес — обе цены с подписью; без длины и другой раскрой точными не бывают', () => {
    const row = run('Лист 5 мм 1500х6000 Ст3 - 5 т').rows[0];
    const exact = row.variants.filter((v) => v.type === 'ntpz');
    assert.deepEqual(exact.map((v) => v.price), [55500, 57000]);
    assert.match(exact[0].warnings.join(), /теоретического веса/);
    assert.match(exact[1].warnings.join(), /физического веса/);
    assert.equal(row.variants.find((v) => v.price === 45000).type, 'other');
    assert.equal(row.variants.find((v) => v.price === 56000).type, 'alt-cut');
  });

  test('мебельная труба и другая марка точными не бывают; оцинковка чёрному листу не показывается', () => {
    assert.equal(run('Труба профильная 40х40х1,5 - 1 т').rows[0].ntpz.price, 60000);
    assert.equal(run('Труба профильная 80х80х4 Ст3 - 1 т').rows[0].ntpz, null);
    assert.equal(run('Труба профильная 80х80х4 09Г2С - 1 т').rows[0].ntpz.price, 60500);
    assert.ok(!run('Лист х/к 0,8 мм 1250х2500 - 1 т').rows[0].variants.some((v) => v.price === 79000));
    assert.equal(run('Арматура 20 А500С - 1 т').rows[0].ntpz, null);
  });

  test('цена вписана руками — главнее', () => {
    const r = H.evaluate({ text: 'Труба профильная 40х40х3 - 3 т', rate: '4', today: '2026-12-21', prices: { 'pipe-prof:40×40×3': '70000' },
      edits: { 0: { pick: 'n:2' } }, sources: { offers: [], mc: PIPE, ntpz } });
    assert.equal(r.rows[0].price, 70000);
    assert.equal(r.rows[0].supplierNote, null);
    assert.equal(r.rows[0].ntpz.inCalc, false);
  });
});
