import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const M = require('../match-core.js');
const P = require('../parse-core.js');

// Строка заявки: позиция parseLine + сам текст строки (по нему узнаются нержавейка, бесшовная и т. п.)
const want = (line) => Object.assign(P.parseLine(line), { text: line });
// Позиции прайса МС и СП — синтетические, в форме McItem / OfferItem
const base = (o) => Object.assign({ kind: o.key.split(/[-:]/)[0], name: o.key, grade: null, variant: null,
  metal: 'steel', cut: null, special: null, price: 50000, text: o.key }, o);
const mc = (o) => base(Object.assign({ unit: 'т', source: { type: 'mc', label: 'Металл Сервис', date: '2026-12-10', stale: false } }, o));
const offer = (o) => base(Object.assign({ tons: 5, priceNote: null, row: 7,
  source: { type: 'offer', label: o.label || 'ММК', date: '2026-12-03', stale: !!o.stale } }, o));

describe('gradeGroup — равенство марок', () => {
  test('группа Ст3: Ст3, Ст3сп5, ст3пс, Ст3сп-5, СТ3СП, «Ст 3», С245, С255', () => {
    ['Ст3', 'Ст3сп5', 'ст3пс', 'Ст3сп-5', 'СТ3СП', 'Ст 3', 'ст3сп/пс5', 'С245', 'С255', 'C255'].forEach((g) =>
      assert.equal(M.gradeGroup(g), 'st3', g));
  });
  test('С345 = 09Г2С (и с категорией), со Ст3 не совпадает', () => {
    ['09Г2С', '09г2с', '09Г2С-15', 'С345', 'C345'].forEach((g) => assert.equal(M.gradeGroup(g), '09g2s', g));
  });
  test('арматура: S500 = А500С = А400 = А-III = «кл А3 А400;500»; S240 = А240 = А1 = «кл А1 А240»', () => {
    ['S500', 'А500С', 'A500C', 'А400', 'А-III', 'кл А3 А400;500'].forEach((g) => assert.equal(M.gradeGroup(g), 'a500', g));
    ['S240', 'А240', 'А1', 'A-I', 'кл А1 А240', 'кл А1 А240С'].forEach((g) => assert.equal(M.gradeGroup(g), 'a240', g));
  });
  // Равенства нержавеющих марок подтверждены Андреем 2026-12-16: американская и российская марка одной стали — одно и то же
  test('нержавейка: AISI 304 = 08Х18Н10, AISI 321 = 12Х18Н10Т, AISI 316 = 10Х17Н13М2Т (и в другом написании)', () => {
    for (const g of ['AISI 304', 'AISI304', 'aisi 304', '08Х18Н10', '08X18H10', '08х18н10']) assert.equal(M.gradeGroup(g), M.gradeGroup('AISI 304'), g);
    for (const g of ['AISI 321', 'AISI321', '12Х18Н10Т', '12X18H10T']) assert.equal(M.gradeGroup(g), M.gradeGroup('AISI 321'), g);
    for (const g of ['AISI 316', '10Х17Н13М2Т', '10X17H13M2T']) assert.equal(M.gradeGroup(g), M.gradeGroup('AISI 316'), g);
  });
  test('нержавейка: разные стали друг другу не равны; 304L — не 304 (другая сталь, с малым углеродом)', () => {
    const groups = ['AISI 304', 'AISI 321', 'AISI 316'].map((g) => M.gradeGroup(g));
    assert.equal(new Set(groups).size, 3);
    assert.notEqual(M.gradeGroup('AISI 304L'), M.gradeGroup('AISI 304'));
    assert.notEqual(M.gradeGroup('08Х18Н10'), M.gradeGroup('12Х18Н10Т'));
    assert.notEqual(M.gradeGroup('AISI 430'), M.gradeGroup('AISI 304'));
  });
  test('нержавейка: равенство не задевает рядовые группы (Ст3, 09Г2С)', () => {
    assert.equal(M.gradeGroup('Ст3'), 'st3');
    assert.equal(M.gradeGroup('09Г2С'), '09g2s');
  });
  test('по префиксу не равняем: «Ст3сп5 полимер», «Ст3 ГОСТ 14637», «Ст3 К» — не Ст3', () => {
    ['Ст3сп5 полимер', 'Ст3 ГОСТ 14637', 'Ст3 К', 'Ст35', 'Ст20'].forEach((g) => assert.notEqual(M.gradeGroup(g), 'st3', g));
  });
  test('остальные — одинаковое написание после нормализации регистра, пробелов и латиницы', () => {
    assert.equal(M.gradeGroup('AISI 304'), M.gradeGroup('aisi304'));
    assert.equal(M.gradeGroup('10ХСНД'), M.gradeGroup('10XCHД'));
    assert.notEqual(M.gradeGroup('Ст20'), M.gradeGroup('Ст45'));
    assert.equal(M.gradeGroup(null), null);
  });
});

describe('standardCut — раскрой чёрного листа по толщине', () => {
  test('0,45–3 мм → 1,25×2,5; 4–120 мм → 1,5×6; иначе null', () => {
    assert.equal(M.standardCut(0.45), '1,25×2,5');
    assert.equal(M.standardCut(3), '1,25×2,5');
    assert.equal(M.standardCut(4), '1,5×6');
    assert.equal(M.standardCut(120), '1,5×6');
    assert.equal(M.standardCut(3.5), null);
    assert.equal(M.standardCut(0.4), null);
    assert.equal(M.standardCut(130), null);
  });
});

describe('compare — марка', () => {
  test('Ст3 в заявке ↔ Ст3сп5 и С255 → совпадение', () => {
    const w = want('Лист 10 мм Ст3 2 т');
    assert.equal(M.compare(w, mc({ key: 'sheet:10 мм', grade: 'Ст3сп5' })).level, 'match');
    assert.equal(M.compare(w, mc({ key: 'sheet:10 мм', grade: 'С255' })).level, 'match');
  });
  test('Ст3 ↔ 09Г2С → похожее «марка 09Г2С вместо Ст3»', () => {
    const r = M.compare(want('Лист 10 мм Ст3 2 т'), mc({ key: 'sheet:10 мм', grade: '09Г2С' }));
    assert.equal(r.level, 'similar');
    assert.deepEqual(r.diffs, ['марка 09Г2С вместо Ст3']);
  });
  test('С345 ↔ 09Г2С-15 → совпадение', () => {
    assert.equal(M.compare(want('Лист 10 мм С345 2 т'), mc({ key: 'sheet:10 мм', grade: '09Г2С-15' })).level, 'match');
  });
  test('арматура S500 ↔ «кл А3 А400;500» → совпадение', () => {
    assert.equal(M.compare(want('Арматура 16 S500 3 т'), mc({ key: 'rebar:16', grade: 'кл А3 А400;500' })).level, 'match');
  });
  test('марка не указана ↔ Ст3 → совпадение, assumedGrade Ст3', () => {
    const r = M.compare(want('Лист 10 мм 2 т'), mc({ key: 'sheet:10 мм', grade: 'Ст3' }));
    assert.deepEqual([r.level, r.assumedGrade], ['match', 'Ст3']);
  });
  test('арматура без марки ↔ А500 → совпадение, assumedGrade А500; ↔ А240 → похожее', () => {
    const w = want('Арматура 12 2 т');
    const r = M.compare(w, mc({ key: 'rebar:12', grade: 'кл А3 А400;500' }));
    assert.deepEqual([r.level, r.assumedGrade], ['match', 'А500']);
    assert.equal(M.compare(w, mc({ key: 'rebar:12', grade: 'кл А1 А240' })).level, 'similar');
  });
  test('х/к лист без марки — рядовая 08пс (решение Андрея 2026-12-13)', () => {
    const w = want('Лист х/к 1 мм 1 т');
    const r = M.compare(w, mc({ key: 'sheet-cold:1 мм', grade: 'Ст08пс5', cut: '1,25×2,5' }));
    assert.deepEqual([r.level, r.assumedGrade], ['match', '08пс']);
    assert.equal(M.compare(w, mc({ key: 'sheet-cold:1 мм', grade: 'Ст3', cut: '1,25×2,5' })).level, 'similar');
    const f = M.findFor(w, [], [mc({ key: 'sheet-cold:1 мм', grade: 'Ст08пс6', cut: '1,25×2,5' })]);
    assert.equal(f.hint, 'Марка в заявке не указана — уточните у клиента; взята 08пс');
  });
  test('08пс = Ст08пс = Ст08пс5', () => {
    ['08пс', 'Ст08пс', 'Ст08пс5', 'ст 08 пс'].forEach((g) => assert.equal(M.gradeGroup(g), '08ps', g));
  });
  test('бесшовная труба без марки — рядовая Ст20 (решение Андрея 2026-12-13)', () => {
    const w = want('Труба бесшовная 57х3 1 т');
    const r = M.compare(w, mc({ key: 'pipe:57×3', variant: 'seamless', grade: 'Ст20' }));
    assert.deepEqual([r.level, r.assumedGrade], ['match', 'Ст20']);
    assert.equal(M.compare(w, mc({ key: 'pipe:57×3', variant: 'seamless', grade: '09Г2С' })).level, 'similar');
    assert.equal(M.gradeGroup('сталь 20'), M.gradeGroup('Ст20'));
  });
  test('«кл А1 Ст3» = А240 (решение Андрея 2026-12-13)', () => {
    assert.equal(M.gradeGroup('кл А1 Ст3'), 'a240');
    assert.equal(M.compare(want('Арматура 8 А240 1 т'), mc({ key: 'rebar:8', grade: 'кл А1 Ст3' })).level, 'match');
  });
  test('марка указана — assumedGrade null', () => {
    assert.equal(M.compare(want('Лист 10 мм Ст3 2 т'), mc({ key: 'sheet:10 мм', grade: 'Ст3' })).assumedGrade, null);
  });
  test('марки нет у позиции МС (уголок, балка, э/с труба) — рядовая: совпадение', () => {
    assert.equal(M.compare(want('Уголок 50х5 2 т'), mc({ key: 'angle:50×5' })).level, 'match');
    assert.equal(M.compare(want('Уголок 50х5 Ст3сп 2 т'), mc({ key: 'angle:50×5' })).level, 'match');
    assert.equal(M.compare(want('Уголок 50х5 09Г2С 2 т'), mc({ key: 'angle:50×5' })).level, 'similar');
  });
  // Андрей 2026-12-20: СП стали без марки — рядовая сталь (как в «Выгодных СП»); пометку ставит строка заявки (gradeNote)
  test('марки нет у позиции СП — заявка на рядовую сталь: совпадение; на 09Г2С — похожее', () => {
    const r = M.compare(want('Уголок 50х5 2 т'), offer({ key: 'angle:50×5' }));
    assert.equal(r.level, 'match');
    const g = M.compare(want('Уголок 50х5 09Г2С 2 т'), offer({ key: 'angle:50×5' }));
    assert.equal(g.level, 'similar');
    assert.deepEqual(g.diffs, ['марка в СП не указана, в заявке 09Г2С']);
  });
});

describe('compare — раскрой листа', () => {
  test('лист 4 мм без раскроя ↔ 4 мм 1,5×6 → совпадение; ↔ 1,5×3 → похожее «нестандарт»', () => {
    const w = want('Лист 4 мм Ст3 2 т');
    assert.equal(M.compare(w, mc({ key: 'sheet:4 мм', grade: 'Ст3', cut: '1,5×6' })).level, 'match');
    const r = M.compare(w, mc({ key: 'sheet:4 мм', grade: 'Ст3', cut: '1,5×3' }));
    assert.equal(r.level, 'similar');
    assert.deepEqual(r.diffs, ['лист 1,5×3 — нестандарт']);
  });
  test('раскрой в заявке ↔ такой же → совпадение; ↔ другой → похожее', () => {
    const w = want('Лист 4х1500х3000 Ст3 2 т');
    assert.equal(w.key, 'sheet:4 мм 1,5×3');
    assert.equal(M.compare(w, mc({ key: 'sheet:4 мм', grade: 'Ст3', cut: '1,5×3' })).level, 'match');
    const r = M.compare(w, mc({ key: 'sheet:4 мм', grade: 'Ст3', cut: '1,5×6' }));
    assert.deepEqual([r.level, r.diffs], ['similar', ['лист 1,5×6 вместо 1,5×3']]);
  });
  test('стандартный раскрой в заявке ↔ лист МС без раскроя (МС — стандартный формат) → совпадение', () => {
    assert.equal(M.compare(want('Лист 2х1250х2500 Ст3 1 т'), mc({ key: 'sheet:2 мм', grade: 'Ст3' })).level, 'match');
    assert.equal(M.compare(want('Лист 2 мм Ст3 1 т'), mc({ key: 'sheet:2 мм', grade: 'Ст3' })).level, 'match');
  });
  // Решение Андрея 2026-12-16 отменяет решение 2026-12-15: СП без раскроя — не стандартный лист, а ценовой ориентир
  test('раскрой у СП не указан — похожее (ориентир), в заявке раскроя нет, стандартный или нестандартный', () => {
    for (const line of ['Лист 2 мм Ст3 1 т', 'Лист 2х1250х2500 Ст3 1 т', 'Лист 2х1500х3000 Ст3 1 т']) {
      const r = M.compare(want(line), offer({ key: 'sheet:2 мм', grade: 'Ст3' }));
      assert.deepEqual([r.level, r.diffs, r.cutUnknown, r.onlyCut], ['similar', ['раскрой в СП не указан'], true, true], line);
    }
  });
  test('findFor: СП без раскроя в расчёт не идёт — это ориентир в variants', () => {
    const o = offer({ key: 'sheet:2 мм', grade: 'Ст3', price: 50000 });
    const r = M.findFor(want('Лист 2 мм Ст3 1 т'), [o], []);
    assert.equal(r.offer, null);
    assert.deepEqual(r.variants.map((v) => [v.type, v.item]), [['reference', o]]);
  });
  test('оцинковка: раскрой только на равенство, правило чёрного листа не применяется', () => {
    const z = { key: 'sheet-zinc:0,7 мм', cut: '1,25×2,5', text: 'СТАЛЬ ЛИСТОВАЯ ОЦИНКОВАННАЯ Х/К: н/обр Zn140 М пас 0.7' };
    assert.equal(M.compare(want('Лист оцинкованный 0,7х1250х2500 Zn140 1 т'), mc(z)).level, 'match');
    assert.equal(M.compare(want('Лист оцинкованный 0,7 мм Zn140 1 т'), mc(z)).level, 'similar');
  });
});

describe('compare — вид проката и металл', () => {
  test('оцинк 0,7 ↔ г/к 0,7 → null; х/к ↔ г/к → null', () => {
    assert.equal(M.compare(want('Лист оцинкованный 0,7 мм 1 т'), mc({ key: 'sheet:0,7 мм', grade: 'Ст3' })).level, null);
    assert.equal(M.compare(want('Лист х/к 1 мм 1 т'), mc({ key: 'sheet:1 мм', grade: 'Ст3' })).level, null);
    assert.equal(M.compare(want('Лист 1 мм 1 т'), mc({ key: 'sheet-cold:1 мм', grade: 'Ст3' })).level, null);
  });
  test('другой размер → null', () => {
    assert.equal(M.compare(want('Труба 57х3 1 т'), mc({ key: 'pipe:57×3,5', variant: 'es' })).level, null);
  });
  test('бесшовная 57×3 ↔ э/с 57×3 → похожее; г/д и х/д — тоже бесшовные', () => {
    const es = mc({ key: 'pipe:57×3', variant: 'es' });
    const r = M.compare(want('Труба бесшовная 57х3 1 т'), es);
    assert.equal(r.level, 'similar');
    assert.deepEqual(r.diffs, ['электросварная вместо бесшовной']);
    assert.equal(M.compare(want('Труба г/д 57х3 1 т'), es).level, 'similar');
    assert.equal(M.compare(want('Труба х/д 57х3 1 т'), es).level, 'similar');
  });
  test('«Труба 57×3» (вид не указан) ↔ э/с → совпадение; ↔ бесшовная → похожее', () => {
    assert.equal(M.compare(want('Труба 57х3 1 т'), mc({ key: 'pipe:57×3', variant: 'es' })).level, 'match');
    assert.equal(M.compare(want('Труба 57х3 1 т'), mc({ key: 'pipe:57×3', variant: 'seamless', grade: 'Ст20' })).level, 'similar');
  });
  test('бесшовная ↔ бесшовная той же марки → совпадение', () => {
    assert.equal(M.compare(want('Труба бесшовная 57х3 Ст20 1 т'), mc({ key: 'pipe:57×3', variant: 'seamless', grade: 'Ст20' })).level, 'match');
  });
  // Решение Андрея 2026-12-16: оцинкованный — отдельная категория, подбор идёт только внутри неё (чёрный ↔ оцинкованный — нет)
  test('оцинкованный уголок (variant zinc) ↔ чёрный → не вариант в обе стороны; оцинкованный ↔ оцинкованный → совпадение', () => {
    const zinc = mc({ key: 'angle:50×5', variant: 'zinc' });
    assert.equal(M.compare(want('Уголок 50х5 2 т'), zinc).level, null);
    assert.equal(M.compare(want('Уголок 50х5 оцинк 2 т'), zinc).level, 'match');
    assert.equal(M.compare(want('Уголок 50х5 оцинк 2 т'), mc({ key: 'angle:50×5' })).level, null);
  });
  test('рифлёный лист ↔ гладкий → похожее', () => {
    assert.equal(M.compare(want('Лист 4 мм Ст3 1 т'), mc({ key: 'sheet:4 мм', grade: 'Ст3', variant: 'rifled' })).level, 'similar');
    assert.equal(M.compare(want('Лист рифленый 4 мм Ст3 1 т'), mc({ key: 'sheet:4 мм', grade: 'Ст3', variant: 'rifled' })).level, 'match');
  });
  // Решение Андрея 2026-12-16: нержавейка — своя категория; на запрос стали её не показываем и наоборот
  test('нержавейка: сталь ↔ нерж и нерж ↔ сталь → не вариант (разные категории металла)', () => {
    const st = mc({ key: 'sheet:2 мм', metal: 'stainless', grade: 'AISI 304', cut: '1,25×2,5' });
    assert.equal(M.compare(want('Лист 2 мм 1 т'), st).level, null);
    assert.equal(M.compare(want('Лист нерж 2 мм 1 т'), mc({ key: 'sheet:2 мм', grade: 'Ст3' })).level, null);
  });
  test('нержавейка: запрос AISI 304 — позиция 08Х18Н10 это совпадение, а 12Х18Н10Т — другое предложение (другая сталь)', () => {
    const w = want('Лист нерж AISI 304 2 мм 1 т');
    const it = (grade) => mc({ key: 'sheet:2 мм', metal: 'stainless', grade });
    assert.equal(M.compare(w, it('08Х18Н10')).level, 'match');
    assert.equal(M.compare(w, it('08X18H10')).level, 'match');
    assert.equal(M.compare(w, it('AISI 304')).level, 'match');
    const r = M.compare(w, it('12Х18Н10Т'));
    assert.equal(r.level, 'similar');
    assert.ok(r.diffs.some((d) => /марка 12Х18Н10Т вместо AISI 304/.test(d)), r.diffs.join('; '));
  });
  test('нержавейка: марка не указана в заявке или в прайсе → только похожее, без assumedGrade', () => {
    const st = mc({ key: 'sheet:2 мм', metal: 'stainless', grade: 'AISI 304', cut: '1,25×2,5' });
    const r = M.compare(want('Лист нерж 2х1250х2500 1 т'), st);
    assert.deepEqual([r.level, r.diffs, r.assumedGrade], ['similar', ['марка в заявке не указана'], null]);
    const w = Object.assign(want('Лист нерж 2х1250х2500 1 т'), { grade: 'AISI 304' });
    assert.equal(M.compare(w, st).level, 'match');
    assert.equal(M.compare(w, mc({ key: 'sheet:2 мм', metal: 'stainless', cut: '1,25×2,5' })).level, 'similar');
  });
  test('профильная труба: стороны в любом порядке', () => {
    const p = mc({ key: 'pipe-prof:60×40×2', variant: 'profile' });
    assert.equal(M.compare(want('Труба профильная 40х60х2 1 т'), p).level, 'match');
    assert.equal(M.compare(want('Труба профильная 60х40х2 1 т'), mc({ key: 'pipe-prof:40×60×2', variant: 'profile' })).level, 'match');
  });
  test('швеллер: без серии — П и в заявке, и в прайсе (как его разбирает parseLine); У с П не совпадает', () => {
    const mcCh = (line) => mc({ key: P.parseLine(line + ' — 1 т').key });
    assert.equal(M.compare(want('Швеллер 10П 2 т'), mcCh('ШВЕЛЛЕР: 10')).level, 'match');
    assert.equal(M.compare(want('Швеллер 10 2 т'), mcCh('ШВЕЛЛЕР: 10')).level, 'match');
    assert.equal(M.compare(want('Швеллер 10 2 т'), mc({ key: 'channel:10П' })).level, 'match');
    const r = M.compare(want('Швеллер 10У 2 т'), mcCh('ШВЕЛЛЕР: 10'));
    assert.deepEqual([r.level, r.diffs], ['similar', ['швеллер 10П вместо 10У']]);
    assert.equal(M.compare(want('Швеллер 10П 2 т'), mc({ key: 'channel:10У' })).level, 'similar');
    assert.equal(M.compare(want('Швеллер 10П 2 т'), mc({ key: 'channel:12П' })).level, null);
  });
  test('швеллер 16У и прайс МС без серии: цены нет, строки МС — похожие', () => {
    const list = [mc({ key: 'channel:16П', price: 71490 }), mc({ key: 'channel:18П', price: 90000 })];
    const r = M.findFor(want('Швеллер 16У — 2 т'), [], list);
    assert.equal(r.mc, null);
    assert.deepEqual(r.similar.map((s) => s.diffs), [['швеллер 16П вместо 16У']]);
  });
  test('швеллер без серии и марки → цена МС (Ст3, средняя), подсказки «взят П» и «взята Ст3»', () => {
    const list = [mc({ key: 'channel:16П', price: 71490 }), mc({ key: 'channel:16П', price: 72490 }),
      mc({ key: 'channel:16П', price: 74990 }), mc({ key: 'channel:16П', price: 82490, grade: '09Г2С' })];
    const r = M.findFor(want('Швеллер 16 — 3 т'), [], list);
    assert.equal(r.mc.price, 72490);
    assert.match(r.hint, /Серия швеллера в заявке не указана — взят П/);
    assert.match(r.hint, /взята Ст3/);
    assert.doesNotMatch(M.findFor(want('Швеллер 16П — 3 т'), [], list).hint || '', /Серия/);
  });
});

describe('compare — пометки позиции', () => {
  test('неконд и т. п. — похожее с пометкой', () => {
    const r = M.compare(want('Лист 2,5 мм Ст3 1 т'), mc({ key: 'sheet:2,5 мм', grade: 'Ст3', special: 'неконд', price: 9000 }));
    assert.deepEqual([r.level, r.diffs], ['similar', ['неконд']]);
  });
  test('цена СП не за тонну (price null) — похожее с пометкой из priceNote', () => {
    const r = M.compare(want('Уголок 50х5 Ст3 1 т'), offer({ key: 'angle:50×5', grade: 'Ст3', price: null, priceNote: 'цена за кг — в расчёт не берём, нужна цена за тонну' }));
    assert.deepEqual([r.level, r.diffs], ['similar', ['цена за кг — в расчёт не берём, нужна цена за тонну']]);
  });
  test('не позиция (null, не металл, other) — null', () => {
    assert.equal(M.compare(null, mc({ key: 'angle:50×5' })).level, null);
    assert.equal(M.compare({ nonMetal: true }, mc({ key: 'angle:50×5' })).level, null);
  });
});

describe('findFor — выбор цены', () => {
  test('заявка: средняя цена из прайса — настоящая строка, при нечётном числе ровно середина; разброс в mcRange', () => {
    const w = want('Труба профильная 100х100х4 1 т');
    const rows = [52090, 50090, 54090, 51590, 53590, 50590, 52590].map((price) => mc({ key: 'pipe-prof:100×100×4', grade: null, variant: 'profile', price }));
    const r = M.findFor(w, [], rows);
    assert.equal(r.mc.price, 52090);
    assert.deepEqual(r.mcRange, { min: 50090, max: 54090, count: 7, dropped: 0 });
  });
  test('заявка: скачок цены больше 10% — дороже скачка другой товар (Ст3 — самая дешёвая), средняя из нижней группы', () => {
    const w = want('Труба профильная 100х100х4 С245 1 т');
    const prices = [50090, 50590, 51590, 52090, 52590, 53590, 54090, 68590, 69590, 70090];
    const r = M.findFor(w, [], prices.map((price) => mc({ key: 'pipe-prof:100×100×4', grade: null, variant: 'profile', price })));
    assert.equal(r.mc.price, 52090);
    assert.deepEqual(r.mcRange, { min: 50090, max: 54090, count: 7, dropped: 3 });
  });
  test('заявка: разница 7% (двутавр 82 800 / 83 300 / 89 200) — не скачок, средняя из всех', () => {
    const w = want('Двутавр 30Б2 1 т');
    const r = M.findFor(w, [], [82800, 89200, 83300].map((price) => mc({ key: 'beam:30Б2', grade: null, price })));
    assert.equal(r.mc.price, 83300);
    assert.deepEqual(r.mcRange, { min: 82800, max: 89200, count: 3, dropped: 0 });
  });
  test('заявка: одна строка МС — mcRange нет', () => {
    const r = M.findFor(want('Двутавр 30Б2 1 т'), [], [mc({ key: 'beam:30Б2', grade: null, price: 82800 })]);
    assert.equal(r.mc.price, 82800);
    assert.equal(r.mcRange, null);
  });
  test('заявка: из двух строк — верхняя из средних; неконд не в счёт, он в similar', () => {
    const w = want('Лист 2,5 мм Ст3 1 т');
    const cheap = mc({ key: 'sheet:2,5 мм', grade: 'Ст3', special: 'неконд', price: 9000 });
    const a = mc({ key: 'sheet:2,5 мм', grade: 'Ст3', price: 59990 });
    const b = mc({ key: 'sheet:2,5 мм', grade: 'Ст3сп5', price: 57990 });
    const r = M.findFor(w, [], [cheap, b, a]);
    assert.equal(r.mc, a);
    assert.equal(r.offer, null);
    assert.deepEqual(r.similar.map((s) => [s.item, s.diffs]), [[cheap, ['неконд']]]);
    assert.equal(r.hint, null);
  });
  test('заявка: марка не указана или С245 — только рядовая сталь, 09Г2С не в счёт; 09Г2С — самая дорогая из 09Г2С', () => {
    const plain = mc({ key: 'angle:100×10', grade: null, price: 67490 });
    const plain2 = mc({ key: 'angle:100×10', grade: null, price: 69990 });
    const low = mc({ key: 'angle:100×10', grade: '09Г2С', price: 84990 });
    const low2 = mc({ key: 'angle:100×10', grade: '09Г2С', price: 82990 });
    const all = [plain, low, plain2, low2];
    assert.equal(M.findFor(want('Уголок 100х10 1 т'), [], all).mc, plain2);
    assert.equal(M.findFor(want('Уголок 100х10 С245 1 т'), [], all).mc, plain2);
    assert.equal(M.findFor(want('Уголок 100х10 09Г2С 1 т'), [], all).mc, low);
  });
  test('заявка: совпадение МС без цены за тонну не побеждает как «самое дорогое»', () => {
    const noPrice = mc({ key: 'sheet:2,5 мм', grade: 'Ст3', price: null });
    const a = mc({ key: 'sheet:2,5 мм', grade: 'Ст3', price: 59990 });
    assert.equal(M.findFor(want('Лист 2,5 мм Ст3 1 т'), [], [noPrice, a]).mc, a);
  });
  test('два СП — offer дешевле, второй в offerOthers', () => {
    const w = want('Лист 4 мм Ст3 2 т');
    const o1 = offer({ key: 'sheet:4 мм', grade: 'Ст3', cut: '1,5×6', price: 63000, label: 'ММК' });
    const o2 = offer({ key: 'sheet:4 мм', grade: 'Ст3сп', cut: '1,5×6', price: 61000, label: 'ОВЧМ' });
    const r = M.findFor(w, [o1, o2], [mc({ key: 'sheet:4 мм', grade: 'Ст3', price: 58490 })]);
    assert.equal(r.offer, o2);
    assert.deepEqual(r.offerOthers, [o1]);
    assert.equal(r.mc.price, 58490);
  });
  test('марка не указана — подсказка из Global Constraints', () => {
    const r = M.findFor(want('Лист 4 мм 2 т'), [], [mc({ key: 'sheet:4 мм', grade: 'Ст3' })]);
    assert.ok(r.mc);
    assert.equal(r.hint, 'Марка в заявке не указана — уточните у клиента; взята Ст3');
  });
  test('вид трубы не указан — э/с с подсказкой', () => {
    const r = M.findFor(want('Труба 57х3 Ст3 1 т'), [], [mc({ key: 'pipe:57×3', variant: 'es' }),
      mc({ key: 'pipe:57×3', variant: 'seamless', grade: 'Ст20', price: 40000 })]);
    assert.equal(r.mc.variant, 'es');
    assert.equal(r.similar.length, 1);
    assert.equal(r.hint, 'Вид трубы в заявке не указан — взята электросварная');
  });
  test('похожие — по цене, сначала СП', () => {
    const w = want('Лист 10 мм Ст3 2 т');
    const m1 = mc({ key: 'sheet:10 мм', grade: '09Г2С', price: 70000 });
    // Лист: смотрим Ст3 или 09Г2С — Ст20, 10ХСНД и т. п. на запрос Ст3 не показываются (см. categories.test.mjs)
    const m2 = mc({ key: 'sheet:10 мм', grade: '09Г2С', price: 65000 });
    const o1 = offer({ key: 'sheet:10 мм', grade: '09Г2С', cut: '1,5×6', price: 68000 });
    const r = M.findFor(w, [o1], [m1, m2]);
    assert.deepEqual(r.similar.map((s) => s.item), [o1, m2, m1]);
    assert.equal(r.mc, null);
  });
  test('не распознанная строка — пустой результат', () => {
    assert.deepEqual(M.findFor(null, [], []), { ntpz: [], offer: null, offerOthers: [], mc: null, mcRange: null, similar: [], hint: null, variants: [] });
  });
});

// Оцинкованный лист в прайсе МС: цены одного размера отличаются на десятки процентов — покрытием (Zn100, Zn140,
// Zn275), классом и ТУ, а ключ позиции этого не различает. Цена — только при совпавшем покрытии
describe('оцинкованный лист — покрытие цинка', () => {
  const zn = (text, price) => mc({ key: 'sheet-zinc:1 мм', text: 'СТАЛЬ ЛИСТОВАЯ ОЦИНКОВАННАЯ Х/К: ' + text + ' 1', price });
  const PRICE = [zn('н/обр ТУ Zn 140 М пас', 60690), zn('2 кл КР пром_пас', 78090), zn('ц100 М пром_пас', 79490),
    zn('н/обр Zn140 М пас', 86790), zn('н/обр М пас Zn275', 95790)];

  test('покрытия в заявке нет → все позиции прайса только «похожие», цены нет, подсказка с вилкой цен', () => {
    const w = want('Лист оцинкованный 1 мм 5 т');
    assert.equal(M.compare(w, PRICE[0]).level, 'similar');
    assert.ok(M.compare(w, PRICE[0]).diffs.includes('покрытие в заявке не указано'));
    const r = M.findFor(w, [], PRICE);
    assert.equal(r.mc, null);
    assert.equal(r.similar.length, 5);
    assert.match(r.hint, /Покрытие цинка в заявке не указано — уточните у клиента; в прайсе МС цены от 78 090 до 95 790 ₽\/т/);
  });

  test('покрытие в заявке есть → совпадает только такое же: Zn275 ↔ Zn275; Zn140 вместо Zn275 — похожее', () => {
    const w = want('Лист оцинкованный 1 мм Zn275 5 т');
    assert.equal(M.compare(w, PRICE[4]).level, 'match');
    assert.equal(M.compare(w, PRICE[3]).level, 'similar');
    assert.ok(M.compare(w, PRICE[3]).diffs.includes('покрытие Zn140 вместо Zn275'));
    assert.equal(M.findFor(w, [], PRICE).mc.price, 95790);
  });

  test('«ц100» в прайсе — то же, что Zn100 в заявке; позиция без покрытия в названии — только похожее', () => {
    const w = want('Лист оцинкованный 1 мм Zn100 5 т');
    assert.equal(M.compare(w, PRICE[2]).level, 'match');
    assert.equal(M.compare(w, PRICE[1]).level, 'similar');
    assert.ok(M.compare(w, PRICE[1]).diffs.includes('покрытие в прайсе не указано'));
  });

  test('покрытие в заявке в других записях: Z140, «140 г/м2», «ц140»', () => {
    ['Лист оцинкованный 1 мм Z140 5 т', 'Лист оцинкованный 1 мм 140 г/м2 5 т', 'Лист оцинкованный 1 мм ц140 5 т'].forEach((line) =>
      assert.equal(M.compare(want(line), PRICE[3]).level, 'match', line));
  });

  test('«ц» и «Z» внутри слова — не покрытие: «Пц140» не равно Zn140', () => {
    const w = want('Лист оцинкованный 1 мм Пц140 5 т');
    assert.ok(M.compare(w, PRICE[3]).diffs.includes('покрытие в заявке не указано'));
  });

  test('единственная цена в подсказке — без «от … до …»', () => {
    const r = M.findFor(want('Лист оцинкованный 1 мм 5 т'), [], [PRICE[4]]);
    assert.ok(r.hint.includes('в прайсе МС цена 95 790 ₽/т'), r.hint);
    assert.ok(!r.hint.includes(' от '), r.hint);
  });

  test('позиция «по ТУ» — только похожее, если в заявке ТУ не названо (решение Андрея 2026-12-15)', () => {
    const w = want('Лист оцинкованный 1 мм Zn140 5 т');
    assert.equal(M.compare(w, PRICE[0]).level, 'similar');
    assert.ok(M.compare(w, PRICE[0]).diffs.includes('по ТУ, а не по ГОСТ'));
    assert.equal(M.findFor(w, [], PRICE).mc.price, 86790);
    // ТУ названо в заявке — позиция по ТУ подходит
    assert.equal(M.compare(want('Лист оцинкованный 1 мм Zn140 ТУ 5 т'), PRICE[0]).level, 'match');
  });

  test('в СП «ТУ» — ссылка на норматив рядом с ГОСТ (ММК), а не признак другого товара: позиция СП не понижается', () => {
    const sp = offer({ key: 'sheet-zinc:1 мм', cut: '1,25×2,5', grade: 'Ст3', price: 70000,
      text: 'Лист оцинк. ТУ 14-11-123, ГОСТ 14918 Zn140 1х1250х2500' });
    assert.equal(M.compare(want('Лист оцинкованный 1х1250х2500 Zn140 5 т'), sp).level, 'match');
  });

  test('без покрытия в заявке вилка цен в подсказке не включает позицию «по ТУ»', () => {
    assert.match(M.findFor(want('Лист оцинкованный 1 мм 5 т'), [], PRICE).hint, /цены от 78 090 до 95 790/);
  });

  test('чёрный лист и другие позиции правило не затрагивает', () => {
    assert.equal(M.compare(want('Лист 3 мм 5 т'), mc({ key: 'sheet:3 мм', grade: 'Ст3', text: 'Ст3 н/обр 3' })).level, 'match');
    assert.equal(M.findFor(want('Лист 3 мм 5 т'), [], [mc({ key: 'sheet:3 мм', grade: 'Ст3' })]).hint, 'Марка в заявке не указана — уточните у клиента; взята Ст3');
  });
});

// Профильная труба в прайсе МС: «ТУ» в названии — отметка другого товара, как у оцинкованного листа
describe('профильная труба — позиции «по ТУ»', () => {
  const pipe = (text, price) => mc({ key: 'pipe-prof:60×30×3,5', kind: 'pipe-prof', variant: 'profile', unit: 'теор.т',
    text: 'ТРУБЫ ЭЛЕКТРОСВАРНЫЕ ПРЯМОУГ: ' + text + ' 3,5', price });
  const TU_ITEM = pipe('60x30 ТУ', 50590), GOST_ITEM = pipe('60x30', 56090);

  test('в заявке ТУ не названо → позиция по ТУ только похожая, цены нет; есть по ГОСТ — берётся она', () => {
    const w = want('Труба профильная 60*30*3,5 5 т');
    assert.equal(M.compare(w, TU_ITEM).level, 'similar');
    assert.ok(M.compare(w, TU_ITEM).diffs.includes('по ТУ, а не по ГОСТ'));
    assert.equal(M.findFor(w, [], [TU_ITEM]).mc, null);
    assert.equal(M.findFor(w, [], [TU_ITEM, GOST_ITEM]).mc.price, 56090);
  });

  test('ТУ названо в заявке → позиция по ТУ совпадает', () => {
    assert.equal(M.compare(want('Труба профильная 60*30*3,5 ТУ 5 т'), TU_ITEM).level, 'match');
  });
});
