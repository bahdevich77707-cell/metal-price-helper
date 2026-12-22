import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const M = createRequire(import.meta.url)('../mc-price-core.js');

// Синтетический лист прайса МС: строки перепечатаны из образца 10.12.2026, раскладка как в файле —
// страницы по 72 строки, на странице две половины (колонки 0–3 и 5–8), между страницами 5 пустых строк.
// page(left, right) — половины одной страницы; ячейки половины — [A, B, C, D].
const HEAD = [
  [null, null, null, null, null, null, '+7(495)925-11-55'],
  [null, null, null, null, null, null, 'https://mc.ru'],
  [null, null, null, null, null, 'Прайс-лист   от   10.12.2026   11:04']
];
function page(left, right) {
  const n = Math.max(left.length, right.length), rows = [];
  for (let i = 0; i < n; i++) {
    const l = left[i] || [null, null, null, null], r = right[i] || [];
    rows.push(r.length ? l.concat([null], r) : l.slice());
  }
  return rows;
}
const GAP = [[], [], [], [], []];
const book = (...rows) => ({ sheets: [{ name: 'Лист1', rows: [].concat(HEAD, ...rows) }] });
const T = (title) => [title, null, null, null];
const find = (items, key) => items.filter((i) => i.key === key);

const SHEETS = page([
  T('Листовой прокат'),
  T('СТАЛЬ ЛИСТОВАЯ Г/К ОБЫЧ КАЧЕСТВА'),
  ['Марка', 'толщина', 'Ед.изм', 'Цена'],
  ['Ст3     н/обр', '2  ', 'т', 55990],
  ['Ст3     неконд', '2.5  ', 'т', 9000],
  ['Ст3    обр', '30 ; 32', 'т', 64990],
  [null, '35 ; 40', null, null],
  ['Ст08пс    обр 1.5x3', '2  ', 'т', 61990],
  ['Ст3     н/обр', '3  ', 'шт', 4457]
], [
  ['Ст3    обр', '28  ', 'т', 66490],
  ['09Г2С-15', '6  ', 'теор.т', 72990]
]);

describe('McPriceCore: шапка и лист', () => {
  test('FILES — файлы архива для заявок (пять с прокатом и метизы — из них только сварная сетка)', () => {
    assert.deepEqual(M.FILES, ['sortovojprokat', 'listovojprokat', 'truby', 'nerzhaveika', 'cvetmet', 'metizy']);
  });

  test('дата прайса из шапки', () => {
    assert.equal(M.parseMcPrice(book(SHEETS), 'listovojprokat.xls').date, '2026-12-10');
    assert.equal(M.parseMcPrice({ sheets: [{ name: 'Лист1', rows: [['ничего']] }] }, 'x.xls').date, null);
  });

  test('«Ст3 н/обр | 2 | т | 55990» в разделе г/к листа — лист 2 мм, Ст3, 55990 ₽/т', () => {
    const { items } = M.parseMcPrice(book(SHEETS), 'listovojprokat.xls');
    const it = find(items, 'sheet:2 мм').filter((i) => i.price === 55990)[0];
    assert.ok(it, 'нет листа 2 мм');
    assert.equal(it.kind, 'sheet');
    assert.equal(it.grade, 'Ст3');
    assert.equal(it.unit, 'т');
    assert.equal(it.special, null);
    assert.equal(it.variant, null);
    assert.equal(it.metal, 'steel');
    assert.equal(it.section, 'СТАЛЬ ЛИСТОВАЯ Г/К ОБЫЧ КАЧЕСТВА');
    assert.match(it.text, /Ст3 н\/обр 2/);
  });

  test('правая половина страницы — продолжение раздела левой', () => {
    const { items } = M.parseMcPrice(book(SHEETS), 'listovojprokat.xls');
    const it = find(items, 'sheet:28 мм')[0];
    assert.ok(it, 'правая половина не прочитана');
    assert.equal(it.price, 66490);
    assert.equal(it.section, 'СТАЛЬ ЛИСТОВАЯ Г/К ОБЫЧ КАЧЕСТВА');
    const lg = find(items, 'sheet:6 мм')[0];
    assert.equal(lg.grade, '09Г2С-15');
    assert.equal(lg.unit, 'теор.т');
  });

  test('«Ст3 неконд | 2.5» — special «неконд»', () => {
    const it = find(M.parseMcPrice(book(SHEETS), 'listovojprokat.xls').items, 'sheet:2,5 мм')[0];
    assert.equal(it.special, 'неконд');
    assert.equal(it.price, 9000);
    assert.equal(it.grade, 'Ст3');
  });

  test('список толщин «30 ; 32» и строка-продолжение без цены — позиции с той же ценой', () => {
    const { items } = M.parseMcPrice(book(SHEETS), 'listovojprokat.xls');
    for (const t of ['30', '32', '35', '40']) {
      const it = find(items, 'sheet:' + t + ' мм')[0];
      assert.ok(it, 'нет листа ' + t);
      assert.equal(it.price, 64990);
      assert.equal(it.grade, 'Ст3');
    }
  });

  test('формат листа в марке («1.5x3») — в поле cut', () => {
    const it = find(M.parseMcPrice(book(SHEETS), 'listovojprokat.xls').items, 'sheet:2 мм').filter((i) => i.price === 61990)[0];
    assert.equal(it.cut, '1,5×3');
    assert.equal(it.special, null);
    assert.equal(it.grade, 'Ст08пс');
  });

  test('цена не за тонну (шт, м) — в skipped, не в позиции', () => {
    const r = M.parseMcPrice(book(SHEETS), 'listovojprokat.xls');
    assert.equal(find(r.items, 'sheet:3 мм').length, 0);
    assert.ok(r.skipped >= 1);
  });

  test('оцинкованный и х/к лист — свои ключи', () => {
    const r = M.parseMcPrice(book(page([
      T('СТАЛЬ ЛИСТОВАЯ ОЦИНКОВАННАЯ Х/К'),
      ['Наименование', 'толщина', 'Ед.изм', 'Цена'],
      ['н/обр Zn140 М пас', '0.5  ', 'т', 90690],
      T('СТАЛЬ ЛИСТОВАЯ Х/К'),
      ['Марка', 'толщина', 'Ед.изм', 'Цена'],
      ['Ст08пс5', '1  ', 'т', 70990]
    ], [])), 'listovojprokat.xls');
    assert.equal(find(r.items, 'sheet-zinc:0,5 мм')[0].price, 90690);
    assert.equal(find(r.items, 'sheet-zinc:0,5 мм')[0].grade, null);
    assert.equal(find(r.items, 'sheet-cold:1 мм')[0].grade, 'Ст08пс5');
  });
});

describe('McPriceCore: страницы', () => {
  test('страница 2: левая половина продолжает раздел, правая — свой новый раздел', () => {
    const p1 = page([
      T('СТАЛЬ ЛИСТОВАЯ Г/К ОБЫЧ КАЧЕСТВА'),
      ['Марка', 'толщина', 'Ед.изм', 'Цена'],
      ['Ст3', '4  ', 'т', 58490]
    ], [
      ['Ст3    обр', '5  ', 'т', 57490],
      T('СТАЛЬ ЛИСТОВАЯ Х/К'),
      ['Марка', 'толщина', 'Ед.изм', 'Цена'],
      ['Ст08пс5', '1  ', 'т', 70990]
    ]);
    const p2 = page([
      T('СТАЛЬ ЛИСТОВАЯ Х/К (продолжение)'),
      ['Марка', 'толщина', 'Ед.изм', 'Цена'],
      ['Ст08пс5', '1.5  ', 'т', 69990],
      [],
      ['Ст08пс5', '2  ', 'т', 68990]
    ], [
      ['Ст08пс5', '2.5  ', 'т', 67990]
    ]);
    const r = M.parseMcPrice(book(p1, GAP, p2), 'listovojprokat.xls');
    assert.equal(find(r.items, 'sheet:5 мм')[0].price, 57490);
    for (const k of ['sheet-cold:1,5 мм', 'sheet-cold:2 мм', 'sheet-cold:2,5 мм']) {
      const it = find(r.items, k)[0];
      assert.ok(it, 'нет ' + k);
      assert.equal(it.section, 'СТАЛЬ ЛИСТОВАЯ Х/К');
    }
  });
});

describe('McPriceCore: сортовой прокат', () => {
  const SORT = page([
    T('АРМАТУРА'),
    ['Марка', 'диаметр', 'Ед.изм', 'Цена'],
    ['кл А3 А400;500', '16  ', 'т', 48490],
    ['кл А1 А240', '8  ', 'т', 51990],
    ['кл А3 1000-6000 некондиция', '12  ', 'т', 30990],
    T('УГОЛОК'),
    ['Полка', 'толщина', 'Ед.изм', 'Цена'],
    ['63x40', '5  ', 'т', 94990],
    ['50', '5 ; 6', 'т', 70990],
    T('ПОЛОСА Г/К'),
    ['Марка, Ширина', 'толщина', 'Ед.изм', 'Цена'],
    ['Ст3        16', '4  ', 'т', 109990],
    ['Ст3        16 рез', '4  ', 'т', 48450]
  ], [
    T('ШВЕЛЛЕР'),
    ['Размеры', 'Хар-ка', 'Ед.изм', 'Цена'],
    ['10', 'П', 'т', 68490],
    T('БАЛКИ ДВУТАВРОВЫЕ'),
    ['Размеры', 'Хар-ка', 'Ед.изм', 'Цена'],
    ['20', 'Б1 ; Б2', 'теор.т', 94400],
    T('КРУГ Г/К'),
    ['Марка', 'диаметр', 'Ед.изм', 'Цена'],
    ['Ст3', '14 ; 16', 'т', 54990],
    T('КАТАНКА'),
    ['Марка', 'диаметр', 'Ед.изм', 'Цена'],
    ['Ст1кп', '6.5  ', 'т', 55990]
  ]);
  const r = M.parseMcPrice(book(SORT), 'sortovojprokat.xls');

  test('арматура «кл А3 А400;500 | 16» → rebar:16, марка как в прайсе', () => {
    const it = find(r.items, 'rebar:16')[0];
    assert.equal(it.price, 48490);
    assert.equal(it.grade, 'кл А3 А400;500');
    assert.equal(find(r.items, 'rebar:8')[0].grade, 'кл А1 А240');
    assert.equal(find(r.items, 'rebar:12')[0].special, 'неконд');
  });

  test('уголок, полоса, швеллер, балка, круг — размер из двух колонок', () => {
    assert.equal(find(r.items, 'angle:63×40×5')[0].price, 94990);
    assert.equal(find(r.items, 'angle:50×6')[0].price, 70990);
    const strip = find(r.items, 'strip:16×4');
    assert.equal(strip.length, 2);
    assert.equal(strip.filter((i) => !i.special)[0].grade, 'Ст3');
    assert.equal(strip.filter((i) => i.special)[0].special, 'резаная');
    assert.equal(find(r.items, 'channel:10П')[0].price, 68490);
    assert.equal(find(r.items, 'beam:20Б1')[0].price, 94400);
    assert.equal(find(r.items, 'beam:20Б2')[0].price, 94400);
    assert.equal(find(r.items, 'round:16')[0].grade, 'Ст3');
  });

  test('раздел не из таблицы (катанка) — в skipped, без исключения', () => {
    assert.equal(r.items.filter((i) => i.section === 'КАТАНКА').length, 0);
    assert.ok(r.skipped >= 1);
  });
});

describe('McPriceCore: трубы', () => {
  const PIPES = page([
    T('ТРУБЫ ВОДОГАЗОПРОВ. ЧЕРНЫЕ ГОСТ 3262-75'),
    ['Диаметр', 'стенка', 'Ед.изм', 'Цена'],
    ['ДУ    15  черн', '2,8  ', 'теор.т', 53590],
    T('ТРУБЫ ВОДОГАЗОПРОВ. ОЦИНК. ГОСТ 3262-75'),
    ['Диаметр', 'стенка', 'Ед.изм', 'Цена'],
    ['ДУ    65  оцинк', '3,5  ', 'теор.т', 98590],
    T('ТРУБЫ Г/Д (катаные, нефтепров) ГОСТ8732-78'),
    ['Размер, марка', 'стенка', 'Ед.изм', 'Цена'],
    ['159   Ст20', '5 ; 6', 'т', 114990],
    [null, '12 ; 14', null, null]
  ], [
    T('ТРУБЫ ЭЛЕКТРОСВАРНЫЕ'),
    ['Размер', 'стенка', 'Ед.изм', 'Цена'],
    ['57', '3  ', 'теор.т', 59590],
    ['28   некондиция', '2  ', 'т', 38590],
    ['159 НН Ст20', '6  ', 'т', 38090],
    ['108  оцинк', '3  ', 'теор.т', 100090],
    ['12  х/к', '1  ', 'теор.т', 71590],
    T('ТРУБЫ ЭЛЕКТРОСВАРНЫЕ КВАДРАТ'),
    ['Размер', 'стенка', 'Ед.изм', 'Цена'],
    ['25', '2  ', 'теор.т', 54590],
    T('ТРУБЫ ЭЛЕКТРОСВАРНЫЕ ПРЯМОУГ'),
    ['Размер', 'стенка', 'Ед.изм', 'Цена'],
    ['30x20   х/к', '0,7  ', 'теор.т', 68590]
  ]);
  const r = M.parseMcPrice(book(PIPES), 'truby.xls');

  test('ВГП «ДУ 15 черн | 2,8 | теор.т» → vgp:15×2,8', () => {
    const it = find(r.items, 'vgp:15×2,8')[0];
    assert.ok(it);
    assert.equal(it.unit, 'теор.т');
    assert.equal(it.price, 53590);
    assert.equal(it.variant, 'vgp');
    assert.equal(find(r.items, 'vgp-zinc:65×3,5')[0].variant, 'vgp');
  });

  test('электросварные — variant es, оцинкованные — zinc, некондиция — special', () => {
    assert.equal(find(r.items, 'pipe:57×3')[0].variant, 'es');
    assert.equal(find(r.items, 'pipe:28×2')[0].special, 'неконд');
    // «НН» — некондиция (Андрей 2026-12-21); сталь остаётся
    assert.deepEqual(find(r.items, 'pipe:159×6').filter((i) => /НН/.test(i.text)).map((i) => [i.special, i.grade]), [['неконд', 'Ст20']]);
    assert.equal(find(r.items, 'pipe:108×3')[0].variant, 'zinc');
    assert.equal(find(r.items, 'pipe:12×1')[0].variant, 'es');
  });

  test('бесшовные г/д — variant seamless, марка из первой колонки, продолжение списка стенок', () => {
    for (const k of ['pipe:159×5', 'pipe:159×6', 'pipe:159×12', 'pipe:159×14']) {
      const it = find(r.items, k)[0];
      assert.ok(it, 'нет ' + k);
      assert.equal(it.variant, 'seamless');
      assert.equal(it.grade, 'Ст20');
      assert.equal(it.price, 114990);
    }
  });

  test('профильные — квадрат и прямоугольник', () => {
    assert.equal(find(r.items, 'pipe-prof:25×25×2')[0].variant, 'profile');
    assert.equal(find(r.items, 'pipe-prof:30×20×0,7')[0].price, 68590);
  });
});

describe('McPriceCore: нержавейка и цветмет', () => {
  test('нержавеющий лист — metal stainless, марка как в прайсе', () => {
    const r = M.parseMcPrice(book(page([
      T('СТАЛЬ ЛИСТОВАЯ НЕРЖАВ НИКЕЛЕСОД'),
      ['Марка', 'толщина', 'Ед.изм', 'Цена'],
      ['г/к н/с   08Х18Н10', '8  ', 'т', 255000]
    ], [])), 'nerzhaveika.xls');
    const it = find(r.items, 'sheet:8 мм')[0];
    assert.equal(it.metal, 'stainless');
    assert.equal(it.grade, 'г/к н/с 08Х18Н10');
  });

  test('алюминиевый круг — metal aluminium', () => {
    const r = M.parseMcPrice(book(page([
      T('АЛЮМИНИЕВЫЙ КРУГ'),
      [null, 'диаметр', 'Ед.изм', 'Цена'],
      ['АД1', '10 ; 12', 'т', 559000]
    ], [])), 'cvetmet.xls');
    const it = find(r.items, 'round:12')[0];
    assert.equal(it.metal, 'aluminium');
    assert.equal(it.grade, 'АД1');
  });
});

describe('McPriceCore: находки на настоящем прайсе', () => {
  test('телефон в шапке (правая половина первой страницы) — не продолжение списка размеров', () => {
    const r = M.parseMcPrice(book(page([
      T('СТАЛЬ ЛИСТОВАЯ Г/К ОБЫЧ КАЧЕСТВА'),
      ['Марка', 'толщина', 'Ед.изм', 'Цена'],
      ['Ст3', '4  ', 'т', 58490]
    ], [])), 'listovojprokat.xls');
    assert.deepEqual(r.items.map((i) => i.key), ['sheet:4 мм']);
  });

  test('«08Х18» в марке нержавейки — не формат листа', () => {
    const r = M.parseMcPrice(book(page([
      T('СТАЛЬ ЛИСТОВАЯ НЕРЖАВ НИКЕЛЕСОД'),
      ['Марка', 'толщина', 'Ед.изм', 'Цена'],
      ['г/к н/с   08Х18Н10', '8  ', 'т', 255000],
      ['г/к б/н   AISI 430 (08Х17)   No1', '3  ', 'т', 163100],
      ['х/к   20Х13', '4  ', 'т', 200000],
      ['х/к   AISI 304   1,5х3,0', '1  ', 'т', 300000]
    ], [])), 'nerzhaveika.xls');
    assert.equal(find(r.items, 'sheet:8 мм')[0].special, null);
    assert.equal(find(r.items, 'sheet:3 мм')[0].special, null);
    assert.equal(find(r.items, 'sheet:4 мм')[0].special, null);
    assert.equal(find(r.items, 'sheet:1 мм')[0].cut, '1,5×3');
    assert.equal(find(r.items, 'sheet:1 мм')[0].grade, 'х/к AISI 304');
    assert.equal(find(r.items, 'sheet:8 мм')[0].cut, null);
  });

  test('уголок и швеллер из разделов «НИЗКОЛЕГИР» — марка 09Г2С (в файле не написана), обычные — без марки', () => {
    const r = M.parseMcPrice(book(page([
      T('УГОЛОК'),
      ['Полка', 'толщина', 'Ед.изм', 'Цена'],
      ['100x100', '10  ', 'т', 67490],
      T('УГОЛОК НИЗКОЛЕГИР'),
      ['Полка', 'толщина', 'Ед.изм', 'Цена'],
      ['100x100', '10  ', 'т', 84990]
    ], [
      T('ШВЕЛЛЕР НИЗКОЛЕГИР'),
      ['Размеры', 'Хар-ка', 'Ед.изм', 'Цена'],
      ['10', 'П', 'т', 78490]
    ])), 'sortovojprokat.xls');
    const angles = find(r.items, 'angle:100×10');
    assert.deepEqual(angles.map((i) => [i.price, i.grade]), [[67490, null], [84990, '09Г2С']]);
    assert.equal(r.items.filter((i) => i.kind === 'channel')[0].grade, '09Г2С');
  });

  test('«оцинк» у уголка, круга, профильной трубы — variant zinc (ключ оцинковку не различает)', () => {
    const r = M.parseMcPrice(book(page([
      T('УГОЛОК'),
      ['Полка', 'толщина', 'Ед.изм', 'Цена'],
      ['50x50 6м', '5  ', 'т', 61990],
      ['50x50 6м оцинк', '5  ', 'т', 129990],
      T('КРУГ Г/К'),
      ['Марка', 'диаметр', 'Ед.изм', 'Цена'],
      ['Ст3 оцинк', '10  ', 'т', 99990],
      T('ТРУБЫ ЭЛЕКТРОСВАРНЫЕ ПРЯМОУГ'),
      ['Размер', 'стенка', 'Ед.изм', 'Цена'],
      ['40x20   оцинк без оцинкован.шва', '2  ', 'теор.т', 79590]
    ], [])), 'sortovojprokat.xls');
    assert.deepEqual(find(r.items, 'angle:50×5').map((i) => i.variant), [null, 'zinc']);
    assert.equal(find(r.items, 'round:10')[0].variant, 'zinc');
    assert.equal(find(r.items, 'round:10')[0].grade, 'Ст3');
    assert.equal(find(r.items, 'pipe-prof:40×20×2')[0].variant, 'zinc');
  });

  test('труба только с диаметром (без стенки) — не позиция', () => {
    const r = M.parseMcPrice(book(page([
      T('МЕДНАЯ ТРУБКА'),
      ['Тех.хар', 'диаметр', 'Ед.изм', 'Цена'],
      ['мяг', '4  ', 'т', 1963000]
    ], [])), 'cvetmet.xls');
    assert.deepEqual(r.items, []);
    assert.equal(r.skipped, 1);
  });
});

describe('McPriceCore: по ревью', () => {
  const sheetRows = (rows, title = 'СТАЛЬ ЛИСТОВАЯ Г/К ОБЫЧ КАЧЕСТВА') => book(page([
    T(title), ['Марка', 'толщина', 'Ед.изм', 'Цена'], ...rows
  ], []));

  test('формат листа — в поле cut («1,5×6»), а не в special; метры и миллиметры', () => {
    const r = M.parseMcPrice(sheetRows([
      ['Ст3    обр 1,5х6', '4  ', 'т', 60000],
      ['Ст08пс    обр 1.5x3', '2  ', 'т', 61990],
      ['Ст3 1500х3000', '5  ', 'т', 62000],
      ['Ст3 обр 1,5х6м', '6  ', 'т', 63000],
      ['Ст3', '8  ', 'т', 64000]
    ]), 'listovojprokat.xls');
    const by = (k) => find(r.items, k)[0];
    assert.deepEqual([by('sheet:4 мм').cut, by('sheet:4 мм').special, by('sheet:4 мм').grade], ['1,5×6', null, 'Ст3']);
    assert.deepEqual([by('sheet:2 мм').cut, by('sheet:2 мм').special, by('sheet:2 мм').grade], ['1,5×3', null, 'Ст08пс']);
    assert.deepEqual([by('sheet:5 мм').cut, by('sheet:5 мм').grade], ['1,5×3', 'Ст3']);
    assert.deepEqual([by('sheet:6 мм').cut, by('sheet:6 мм').grade], ['1,5×6', 'Ст3']);
    assert.equal(by('sheet:8 мм').cut, null);
  });

  test('формат оцинкованного листа (шапка «Наименование») — тоже в cut', () => {
    const r = M.parseMcPrice(book(page([
      T('СТАЛЬ ЛИСТОВАЯ ОЦИНКОВАННАЯ Х/К'), ['Наименование', 'толщина', 'Ед.изм', 'Цена'],
      ['н/обр Zn140 М пас 1,25x2', '0.5  ', 'т', 90000],
      ['1х2  2 кл КР пром_пас', '0.7  ', 'т', 91000]
    ], [])), 'listovojprokat.xls');
    assert.equal(find(r.items, 'sheet-zinc:0,5 мм')[0].cut, '1,25×2');
    assert.equal(find(r.items, 'sheet-zinc:0,7 мм')[0].cut, '1×2');
  });

  test('марка нержавейки и цветмета в «Размер, марка» — из колонки, если parseLine её не знает', () => {
    const r = M.parseMcPrice(book(page([
      T('ТРУБЫ НЕРЖАВ. ЭЛ/СВАРНЫЕ'), ['Размер', 'стенка', 'Ед.изм', 'Цена'],
      ['57   12Х18Н10Т', '3  ', 'т', 400000],
      ['57   AISI 304', '3  ', 'т', 300000]
    ], [])), 'nerzhaveika.xls');
    assert.deepEqual(find(r.items, 'pipe:57×3').map((i) => i.grade), ['12Х18Н10Т', 'AISI 304']);
  });

  test('оцинковка в названии раздела — тоже variant zinc', () => {
    const r = M.parseMcPrice(book(page([
      T('ТРУБЫ ЭЛЕКТРОСВАРНЫЕ ОЦИНКОВАННЫЕ'), ['Размер', 'стенка', 'Ед.изм', 'Цена'],
      ['57', '3  ', 'т', 90000]
    ], [])), 'truby.xls');
    assert.equal(find(r.items, 'pipe:57×3')[0].variant, 'zinc');
  });

  test('ширина полосы — последнее отдельное число: марка с пробелом не ломает ключ', () => {
    const r = M.parseMcPrice(book(page([
      T('ПОЛОСА Г/К'), ['Марка, Ширина', 'толщина', 'Ед.изм', 'Цена'],
      ['Ст 3   40', '4  ', 'т', 70000],
      ['Ст3        16 рез', '4  ', 'т', 48450]
    ], [])), 'sortovojprokat.xls');
    assert.equal(find(r.items, 'strip:40×4')[0].grade, 'Ст 3');
    assert.equal(find(r.items, 'strip:16×4')[0].special, 'резаная');
  });

  test('строка с единицей или своей «ценой» — не продолжение; шапка сбрасывает продолжение', () => {
    const r = M.parseMcPrice(sheetRows([
      ['Ст3    обр', '9  ', 'т', 67000],
      [null, '10', 'т', ''],
      [null, '11 ; 12', 'т', 'звоните'],
      ['Марка', 'толщина', 'Ед.изм', 'Цена'],
      [null, '14', null, null]
    ]), 'listovojprokat.xls');
    assert.deepEqual(r.items.map((i) => i.key), ['sheet:9 мм']);
  });

  test('пометки не рядовой позиции — каждая', () => {
    const cases = [
      ['Ст3 уценка', 'уценка'], ['Ст08пс5 н/обр 2 сорт', '2 сорт'], ['Ст3 б/у', 'б/у'],
      ['Ст3 след от строп', 'след от строп'], ['Ст3 без сертификата', 'без сертификата'],
      ['Ст3 н/д', 'немерная длина'], ['Ст3 ППУ ПЭ', 'в изоляции'], ['Ст3 непкондиция', 'неконд'],
      ['Ст3 неклндиция', 'неконд'], ['Ст3 обр', null], ['Ст3 н/обр УЗК', null]
    ];
    const r = M.parseMcPrice(sheetRows(cases.map((c, i) => [c[0], String(i + 1), 'т', 50000 + i])), 'listovojprokat.xls');
    cases.forEach((c, i) => assert.equal(find(r.items, 'sheet:' + (i + 1) + ' мм')[0].special, c[1], c[0]));
  });
});

describe('McPriceCore: чужое', () => {
  test('пустая книга и мусор — без исключения', () => {
    assert.deepEqual(M.parseMcPrice({ sheets: [] }, 'x.xls'), { date: null, items: [], skipped: 0 });
    const r = M.parseMcPrice({ sheets: [{ name: 'a', rows: [[1, 2, 3], ['абв'], [null, 'Цена', 5]] }] }, 'x.xls');
    assert.deepEqual(r.items, []);
  });

  test('неизвестный раздел — skipped > 0', () => {
    const r = M.parseMcPrice(book(page([
      T('ШПУНТ ЛАРСЕНА'),
      ['Марка', 'размер', 'Ед.изм', 'Цена'],
      ['Л5-УМ', '12', 'т', 99990]
    ], [])), 'sortovojprokat.xls');
    assert.equal(r.items.length, 0);
    assert.ok(r.skipped > 0);
  });
});
