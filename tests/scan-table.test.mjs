import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { blank, grid, word, hline, vline } from './helpers/draw-image.mjs';
const T = createRequire(import.meta.url)('../scan-table-core.js');

// Таблица заявки со скана: 4 колонки (№ · наименование · количество · единица), 3 строки и строка-заголовок раздела
const XS = [100, 200, 700, 900, 1100];
const YS = [100, 160, 220, 280, 340];
function table() {
  const img = grid(blank(1200, 800), XS, YS, [3]);
  word(img, 120, 120, 40); word(img, 220, 120, 200); word(img, 720, 120, 100); // шапка
  word(img, 120, 180, 20); word(img, 220, 180, 300); word(img, 720, 180, 60); word(img, 920, 180, 20);
  word(img, 120, 240, 20); word(img, 220, 240, 250); /* количества нет */ word(img, 920, 240, 20);
  word(img, 300, 300, 300); // заголовок раздела на всю ширину
  return img;
}
const near = (a, b, d = 4) => Math.abs(a - b) <= d;

describe('таблица в рамке: полосы и клетки', () => {
  test('сетка 4 колонки × 3 строки и строка-заголовок: клетки внутри рамки', () => {
    const bands = T.findTable(table());
    assert.equal(bands.length, 4);
    assert.deepEqual(bands.map((b) => b.cells.length), [4, 4, 4, 1]);
    const c = bands[1].cells[1];
    assert.ok(near(c.x, 206) && near(c.x + c.w, 696), JSON.stringify(c));
    assert.ok(near(c.y, 166) && near(c.y + c.h, 216), JSON.stringify(c));
  });

  test('пустая клетка — почти без чернил, клетка со словом — с чернилами', () => {
    const bands = T.findTable(table());
    assert.ok(bands[2].cells[2].ink < 30, 'пустая клетка количества');
    assert.ok(bands[1].cells[2].ink >= 30, 'количество есть');
  });

  test('наклон 1° находится, после выравнивания — та же сетка', () => {
    const tilted = T.rotate(table(), -1);
    assert.ok(Math.abs(T.skew(tilted) - 1) <= 0.15, 'наклон ' + T.skew(tilted));
    assert.ok(Math.abs(T.skew(table())) <= 0.1);
    const bands = T.findTable(T.rotate(tilted, T.skew(tilted)));
    assert.deepEqual(bands.map((b) => b.cells.length), [4, 4, 4, 1]);
  });

  test('рваная линия между строками под частью колонок (справа объединённая клетка) — всё равно граница строки', () => {
    // «Заявка (4).pdf»: линия между строками 3 и 4 идёт только под № и наименованием, куски по ~200 точек с разрывами 6
    const img = grid(blank(1200, 800), XS, [100, 160]);
    hline(img, 100, 1100, 280);
    for (const x of XS) vline(img, x, 160, 280);
    for (let x = 100; x < 700; x += 206) hline(img, x, Math.min(x + 198, 700), 220);
    word(img, 220, 180, 200); word(img, 220, 240, 200);
    assert.deepEqual(T.findTable(img).map((b) => b.cells.length), [4, 4, 4]);
  });

  // Скриншот письма НЗТМ (Андрей, 2026-12-18): таблица в письме, линии тонкие и серые, рамка слева и справа обрезана скриншотом —
  // находились только две средние колонки, «Наименование» выпадало целиком.
  test('скриншот: серые линии в 1 точку — таблица находится', () => {
    const img = grid(blank(1200, 800), XS, YS, [], { lum: 185, t: 1 });
    assert.deepEqual(T.findTable(img).map((b) => b.cells.length), [4, 4, 4, 4]);
  });

  test('скриншот обрезал рамку слева и справа — крайние колонки по краям горизонтальных линий', () => {
    const img = grid(blank(1200, 800), XS, YS, [], { outer: false });
    const bands = T.findTable(img);
    assert.deepEqual(bands.map((b) => b.cells.length), [4, 4, 4, 4]);
    assert.ok(near(bands[1].cells[0].x, 104, 6) && near(bands[1].cells[3].x + bands[1].cells[3].w, 1098, 6), JSON.stringify(bands[1].cells));
  });

  test('скриншот обрезал таблицу снизу (или сверху): строка у края без своей линии — тоже строка', () => {
    // НЗТМ, 6.png: последняя строка «Профиль 120х120х6» — линии под ней нет, вертикали доходят до края картинки
    const img = blank(1200, 400);
    for (const y of [40, 100, 160]) hline(img, 100, 1100, y);
    for (const x of XS) vline(img, x, 40, 399);
    word(img, 220, 120, 200); word(img, 220, 180, 200);
    assert.deepEqual(T.findTable(img).map((b) => b.cells.length), [4, 4, 4], 'нижняя строка у края');
    const top = blank(1200, 400);
    for (const y of [60, 120]) hline(top, 100, 1100, y);
    for (const x of XS) vline(top, x, 0, 120);
    assert.deepEqual(T.findTable(top).map((b) => b.cells.length), [4, 4], 'верхняя строка у края');
  });

  test('под таблицей текст письма без вертикальных линий — не строка таблицы', () => {
    const img = grid(blank(1200, 400), XS, [40, 100, 160]);
    word(img, 120, 200, 600); word(img, 120, 240, 600);
    assert.deepEqual(T.findTable(img).map((b) => b.cells.length), [4, 4]);
  });

  test('страница без рамки (письмо) — не таблица', () => {
    const img = blank(1200, 800);
    for (let y = 100; y < 700; y += 40) word(img, 100, y, 900);
    assert.equal(T.findTable(img), null);
  });

  test('высокая полоса между линиями (текст между таблицами) — не строка таблицы', () => {
    const img = grid(blank(1200, 1000), XS, [100, 160, 220]);
    hline(img, 100, 1100, 520); for (const x of XS) vline(img, x, 220, 520); // полоса 300 px
    assert.deepEqual(T.findTable(img).map((b) => b.cells.length), [4, 4]);
  });

  test('одна линия на странице (подчёркивание) — не таблица', () => {
    const img = blank(1200, 800); hline(img, 100, 1100, 300);
    assert.equal(T.findTable(img), null);
  });

  test('rotate не портит размер и заливает углы белым', () => {
    const r = T.rotate(blank(300, 200), 2);
    assert.equal(r.width, 300); assert.equal(r.height, 200);
    assert.equal(r.data[0], 255); assert.equal(r.data[3], 255);
  });
});

describe('шапка и строки заявки', () => {
  const bands = () => T.findTable(table());
  const TEXTS = [['№ п/п', 'Наименование', 'Кол-во', 'Ед. изм.'], ['1', 'Полоса 40х4', '0,559', 'т']];

  test('шапка до первой строки с номером; колонки по словам шапки', () => {
    const h = T.header(bands(), TEXTS);
    assert.equal(h.rows, 1);
    assert.deepEqual(h.cols.map((c) => c.kind), ['text', 'text', 'qty', 'unit']);
    assert.equal(T.headerText(h), '№ п/п\tНаименование\tКол-во\tЕд. изм.');
    assert.equal(T.kindAt(h, bands()[2].cells[2]), 'qty');
    assert.equal(T.kindAt(h, bands()[2].cells[3]), 'unit');
  });

  test('двухэтажная шапка: «Количество» над «м.п.» и «Всего, тн» — обе колонки количества', () => {
    const two =grid(blank(1200, 800), [100, 200, 700, 1100], [100, 160]);
    grid(two, XS, [160, 220, 280]);
    const b = T.findTable(two);
    assert.deepEqual(b.map((x) => x.cells.length), [3, 4, 4]);
    const h = T.header(b, [['№', 'Наименование', 'Количество'], ['', '', 'м.п.', 'Всего, тн'], ['1', 'Труба ВГП 50х3,5', '2892', '14,11']]);
    assert.equal(h.rows, 2);
    assert.deepEqual(h.cols.map((c) => c.kind), ['text', 'text', 'qty', 'qty']);
    assert.equal(h.cols[3].title, 'Количество Всего, тн');
  });

  test('строка по колонкам шапки; заголовок раздела — без табуляций; пустой хвост срезан', () => {
    const b = bands(), h = T.header(b, TEXTS);
    assert.equal(T.rowText(h, b[1], ['1', 'Полоса 40х4', '0,559', 'т']), '1\tПолоса 40х4\t0,559\tт');
    assert.equal(T.rowText(h, b[2], ['2', 'Уголок 50х5', '', '']), '2\tУголок 50х5');
    assert.equal(T.rowText(h, b[3], ['Раздел 2. Арматура']), 'Раздел 2. Арматура');
  });

  test('заголовок на всю ширину над шапкой («Заявка 03.11.2026 …») не приклеивается к названиям колонок', () => {
    const img = grid(blank(1200, 800), XS, [40, 100], [0]);
    grid(img, XS, YS);
    const b = T.findTable(img);
    assert.deepEqual(b.map((x) => x.cells.length).slice(0, 2), [1, 4]);
    const h = T.header(b, [['Заявка 03.11.2026 Паркинг'], ['№', 'Наименование', 'Кол-во', 'ед.изм'], ['1', 'Труба', '465', 'м']]);
    assert.equal(h.rows, 2);
    assert.equal(T.headerText(h), '№\tНаименование\tКол-во\tед.изм');
    assert.deepEqual(h.cols.map((c) => c.kind), ['text', 'text', 'qty', 'unit']);
  });

  test('номер строки таблицы: «1», «12.», «123» — да; «№», «1а», «1234», пусто — нет', () => {
    for (const t of ['1', '12.', '123', ' 7 ']) assert.equal(T.isRowNo(t), true, t);
    for (const t of ['№', '1а', '1234', '', null]) assert.equal(T.isRowNo(t), false, String(t));
  });

  test('вторая страница начинается с заголовка раздела или обрывка строки — это не шапка', () => {
    const b = T.findTable(grid(blank(1200, 800), XS, YS, [0]));
    assert.equal(T.header(b, [['Трубы'], ['12', 'Труба ВГП 40х3,5', '120', 'м']]), null);
    assert.equal(T.header(b, [['', 'ГОСТ 3262-75 (продолжение)', '', ''], ['12', 'Труба ВГП 40х3,5', '120', 'м']]), null);
  });

  test('шапка прошлой страницы подходит, только если колонки на тех же местах', () => {
    const h = T.header(bands(), TEXTS);
    assert.equal(T.fits(h, bands()[1]), true);
    const other = T.findTable(grid(blank(1200, 800), [100, 500, 600, 1100], [100, 160, 220]));
    assert.equal(T.fits(h, other[0]), false, 'другая таблица — колонки не совпадают');
    assert.equal(T.fits(null, bands()[1]), false);
  });

  test('«Кол-во, ед.» — колонка количества; «Ед. изм.», «Количество / Ед. изм.» — единица', () => {
    const b = bands();
    const kinds = (t) => T.header(b, [['№', 'Наименование', t, 'x'], ['1', 'a', '1', 'x']]).cols[2].kind;
    assert.equal(kinds('Кол-во, ед.'), 'qty');
    assert.equal(kinds('Ед. изм.'), 'unit');
    assert.equal(kinds('Количество / Ед. изм.'), 'unit');
    assert.equal(kinds('Дефицит вес, TH'), 'qty', '«тн» латиницей со скриншота');
  });

  test('шапка без колонки «№» (письмо НЗТМ): данные — первая строка с числами без слов шапки; пустые строки и «вес, тн» — шапка', () => {
    const img = grid(blank(1200, 900), XS, [100, 160, 220, 280, 340, 400]);
    const b = T.findTable(img);
    const texts = [['Наименование', 'ГОСТ', 'Марка стали', 'Дефицит'], ['', '', '', ''], ['', '', '', 'вес, тн'],
      ['Двутавр 24М', 'ГОСТ 19425-74', 'С345-6', '0,460'], ['Двутавр 25Ш1', 'ГОСТ Р 57837-2017', 'С345-6', '8,466']];
    assert.equal(T.dataStart(b, texts), 3);
    const h = T.header(b, texts);
    assert.equal(h.rows, 3);
    assert.equal(T.headerText(h), 'Наименование\tГОСТ\tМарка стали\tДефицит вес, тн');
    assert.deepEqual(h.cols.map((c) => c.kind), ['text', 'text', 'text', 'qty']);
  });

  test('строка данных — с номером или с числами без слов шапки; «Цена за 1 т» в шапке — не данные', () => {
    const b = bands();
    assert.equal(T.dataStart(b, [['№', 'Наименование', 'Кол-во', 'Ед. изм.'], ['1', 'Лист', '2', 'т']]), 1);
    assert.equal(T.dataStart(b, [['Наименование', 'Цена за 1 т', 'Кол-во', 'Ед.'], ['Лист 10', '80000', '2', 'т']]), 1);
    assert.equal(T.dataStart(b, [['Наименование', 'ГОСТ', 'Кол-во', 'Ед.']]), -1);
  });

  test('нет строки с номером сверху — шапки нет (продолжение таблицы со следующей страницы)', () => {
    assert.equal(T.header(bands(), [['1', 'Полоса 40х4', '0,559', 'т']]), null);
  });

  test('шапка прошлой страницы раскладывает строки новой страницы по тем же колонкам', () => {
    const h = T.header(bands(), TEXTS);
    const next = grid(blank(1200, 800), [100, 200, 700, 1100], [50, 110]); // на новой странице колонка единицы слилась с количеством
    const b = T.findTable(grid(next, [100, 200, 700, 1100], [110, 170]));
    assert.equal(T.rowText(h, b[0], ['7', 'Круг 10', '0,30']), '7\tКруг 10\t0,30');
  });

  test('без шапки — клетки по порядку через табуляцию', () => {
    const b = bands();
    assert.equal(T.rowText(null, b[1], ['1', 'Полоса', '', '']), '1\tПолоса');
  });
});
