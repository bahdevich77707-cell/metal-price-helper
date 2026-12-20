/* Тестовая книга в раскладке прайса psmet.by (Промстрой металл, образец 19.12.2026): раздел — B название, J «Цена без НДС»,
   M «Цена с НДС»; позиция — B размер, E марка, J и M числа. Сам файл поставщика в репозиторий не кладём. */
import { makeXlsx } from './make-xlsx.mjs';

const sec = (name) => [null, name, null, null, null, null, null, null, null, 'Цена без НДС', null, null, 'Цена с НДС'];
const row = (size, grade, price) => [null, size, null, null, grade, null, null, null, null, price,
  null, null, typeof price === 'number' ? Math.round(price * 120) / 100 : price];
const sub = (name) => [null, name];

export const SURCHARGE_ROWS = (rebar05 = 80) => [
  [null, 'К Оглавлению'], [], [null, 'Надбавки к прайсу'],
  [null, 'Арматура', null, null, null, null, 'Все склады Минск (кроме крыт склада)', null, null, null, null, 'до 0.1 т', null, 200],
  [null, null, null, null, null, null, null, null, null, null, null, 'до 0.5 т', null, rebar05],
  [null, null, null, null, null, null, null, null, null, null, null, 'до 1 т', null, 50],
  [null, 'от 1т - скидка'],
  [null, 'Сортовой прокат (кроме Балки, Швеллера, Уголка ), Лист (кроме Листа г/к)', null, null, null, null, 'Селицкого (откр склад)+Передовая', null, null, null, null, 'до 0.1 т', null, 200],
  [null, null, null, null, null, null, null, null, null, null, null, 'до 0.5 т', null, 30],
  [null, null, null, null, null, null, null, null, null, null, null, 'от 0,5 т  до  0,8 т цена прайса'],
  [null, 'Балка, Швеллер, Уголок, Лист г/к', null, null, null, null, 'Селицкого (откр склад)+Передовая', null, null, null, null, 'до 0.1 т', null, 200],
  [null, null, null, null, null, null, null, null, null, null, null, 'от 0,1т  до  0,8 т цена прайса'],
  [null, 'Трубы круглые', null, null, null, null, 'Селицкого (откр склад)', null, null, null, null, 'до 0,1 т', null, 200],
  [null, 'Трубы проф', null, null, null, null, 'Селицкого (откр склад)+Передовая', null, null, null, null, 'до 0,1 т', null, 200],
  [null, null, null, null, null, null, null, null, null, null, null, 'от 0,1 т  до  0,8 т цена прайса'],
  [null, 'Сортовой прокат, Лист, Трубы', null, null, null, null, 'от   0,8 т  - скидка']
];

export function psmetSheets(opts = {}) {
  const sheets = {
    'Оглавление': [[], [], [null, null, null, null, null, null, null, null, null, null, null, null, 'E-mail: info@psmet.by'],
      [null, null, null, null, null, null, null, null, null, null, null, null, 'Указанные цены актуальны на', null, null, '19.12.2026']],
    'Арматура Круг Проволока': [[null, 'К Оглавлению'], [],
      sec('Арматура А240'), row('12', 'А1; А240; А240С; S240', 1756.44),
      sec('Арматура А500'), row('12', 'А3; А500; А500С; S500', 1709.32),
      sec('Арматура А500 (бухты)'), row('8', 'А3; А500; А500С; S500, в бухтах', 1692.18),
      sec('Арматура А800'), row('16', 'По запросу', 1601.83),
      sec('Арматура A1000'), row('16', 'По запросу', 1700),
      sec('Круг оц.'), row('16', 'Ст3', 3773),
      sec('Катанка'), row('6,5', 'ст3', 1819.49),
      sec('Круг'), sub('ст20'), row('10', '20', 2326.21), row('28', 'По запросу', 'По запросу')],
    'Сортовой металлопрокат': [[null, 'К Оглавлению'], [],
      sec('Балка'), row('12Б1', 'С255', 3311.53),
      sec('Лист г/к'), sub('ст3'), row('10', 'Ст3сп5', 1874.68), sub('09Г2С'), row('10', '09Г2С-15', 2000.63), row('12', 'По запросу', 2150),
      sec('Лист оц.'), row('1', '08пс/08кп', 2600),
      sec('Лист ПВЛ'), row('406', 'ст3', 2968.81),
      sec('Лист х/к'), row('1', '08пс/08кп', 2171.99),
      sec('Полоса'), row('4x40', 'ст3', 2500),
      sec('Уголок'), row('50x5', 'ст3', 2300),
      sec('Швеллер'), row('10П', 'ст3', 2411.89),
      sec('Швеллер гнутый'), row('120x60x4', 'ст3', 2600)],
    'Стальная труба': [[null, 'К Оглавлению'], [],
      sec('Профиль гнутый сварной'), sub('ст3'), row('80x80x4', 'Ст3сп', 1836.13),
      sec('Труба б/ш г/д'), row('76x4', 'ст20', 4420.23),
      sec('Труба ВГП'), row('20x2,8', 'ст3', 1934.44),
      sec('Труба ВГП оц.'), row('20x2,8', 'ст3', 3845.32),
      sec('Труба проф. эл/св'), row('80x80x4', 'Ст3сп5', 1900), row('80x80x4', 'ст3', 1950),
      sec('Труба эл/св'), row('57x3', 'Ст3сп5', 1777.86),
      sec('Труба эл/св в изоляции'), row('57x3', 'ст3', 4508),
      sec('Труба эл/св оц.'), row('57x3', 'ст3', 3619.98)],
    'Краны': [[null, 'К Оглавлению'], [], sec('Кран шаровой латунный'), row('Кран шаровой 1 1/2"', null, 51.23)],
    'Надбавки к прайсу': SURCHARGE_ROWS(opts.rebar05)
  };
  if (opts.noSurcharges) delete sheets['Надбавки к прайсу'];
  return sheets;
}

export const psmetXlsx = (opts) => makeXlsx(psmetSheets(opts));
