/* Ядро калькулятора металлопроката: справочник сортамента и расчёт массы.
   Сталь, плотность 7850 кг/м³. Без зависимостей: работает в браузере (window.CalcCore)
   и в Node (module.exports) для тестов. */
(function (root) {
  'use strict';

  var DENSITY = 7850;          // кг/м³
  var K = DENSITY / 1e6;       // кг/м на 1 мм² площади сечения = 0.00785

  // --- Уголки: площадь по ГОСТ 8509/8510: A = t(B+b−t) + 0.2146(R² − 2r²), r = R/3
  function angleArea(B, b, t, R) {
    var r = R / 3;
    return t * (B + b - t) + 0.2146 * (R * R - 2 * r * r);
  }

  // Профиль ряда ГОСТа: полки B и b, радиус R и все толщины t, мм → один размер на каждую t
  function angleSizes(profiles) {
    var sizes = [];
    profiles.forEach(function (p) {
      p.ts.forEach(function (t) { sizes.push({ B: p.B, b: p.b, t: t, R: p.R }); });
    });
    return sizes;
  }

  // Весь ряд ГОСТ 8509-93, таблица 1: [полка, R, [толщины]], мм
  var EQUAL = angleSizes([[20,3.5,[3,4]],[25,3.5,[3,4]],[28,4,[3]],[30,4,[3,4]],
    [32,4.5,[3,4]],[35,4.5,[3,4,5]],[40,5,[3,4,5]],[45,5,[3,4,5]],[50,5.5,[3,4,5,6]],
    [56,6,[4,5]],[63,7,[4,5,6]],[70,8,[4.5,5,6,7,8]],[75,9,[5,6,7,8,9]],[80,9,[5.5,6,7,8]],
    [90,10,[6,7,8,9]],[100,12,[6.5,7,8,10,12,14,16]],[110,12,[7,8]],[125,14,[8,9,10,12,14,16]],
    [140,14,[9,10,12]],[160,16,[10,11,12,14,16,18,20]],[180,16,[11,12]],
    [200,18,[12,13,14,16,20,25,30]],[220,21,[14,16]],[250,24,[16,18,20,22,25,28,30,35]]]
    .map(function (g) { return { B: g[0], b: g[0], R: g[1], ts: g[2] }; }));

  // Весь ряд ГОСТ 8510-86, таблица 1: [B, b, R, [толщины]], мм. Ряд кончается на 200×125
  // (№ 20/12,5): уголка 250×160 в ГОСТе нет.
  var UNEQUAL = angleSizes([[25,16,3.5,[3]],[30,20,3.5,[3,4]],[32,20,3.5,[3,4]],
    [40,25,4,[3,4,5]],[40,30,4,[4,5]],[45,28,5,[3,4]],[50,32,5.5,[3,4]],[56,36,6,[4,5]],
    [63,40,7,[4,5,6,8]],[65,50,6,[5,6,7,8]],[70,45,7.5,[5]],[75,50,8,[5,6,7,8]],[80,50,8,[5,6]],
    [80,60,8,[6,7,8]],[90,56,9,[5.5,6,8]],[100,63,10,[6,7,8,10]],[100,65,10,[7,8,10]],
    [110,70,10,[6.5,8]],[125,80,11,[7,8,10,12]],[140,90,12,[8,10]],[160,100,13,[9,10,12,14]],
    [180,110,14,[10,12]],[200,125,14,[11,12,14,16]]]
    .map(function (g) { return { B: g[0], b: g[1], R: g[2], ts: g[3] }; }));

  // --- Трубы ВГП, ГОСТ 3262-75: Ду, дюймы, наружный Ø, стенка для серий лёгкая/обычная/усиленная
  var VGP_SERIES = [['light','лёгкая'],['normal','обычная'],['heavy','усиленная']];
  var VGP = [['6','1/8',10.2,[1.8,2.0,2.5]],['8','1/4',13.5,[2.0,2.2,2.8]],['10','3/8',17.0,[2.0,2.2,2.8]],
    ['15','1/2',21.3,[2.35,2.8,3.2]],['20','3/4',26.8,[2.35,2.8,3.2]],['25','1',33.5,[2.8,3.2,4.0]],
    ['32','1 1/4',42.3,[2.8,3.2,4.0]],['40','1 1/2',48.0,[3.0,3.5,4.0]],['50','2',60.0,[3.0,3.5,4.5]],
    ['65','2 1/2',75.5,[3.2,4.0,4.5]],['80','3',88.5,[3.5,4.0,4.5]],['90','3 1/2',101.3,[3.5,4.0,4.5]],
    ['100','4',114.0,[4.0,4.5,5.0]],['125','5',140.0,[4.0,4.5,5.5]],['150','6',165.0,[4.0,4.5,5.5]]];
  var ZINC = 1.03; // оцинкованные трубы по ГОСТ 3262 тяжелее на 3%

  function round3(x) { return Math.round(x * 1000) / 1000; }

  var TYPES = [
    { id: 'channel', name: 'Швеллер', gost: 'ГОСТ 8240-97', kind: 'table',
      sizes: [['5У',4.84],['6.5У',5.90],['8У',7.05],['10У',8.59],['12У',10.4],['14У',12.3],
        ['16У',14.2],['16аУ',15.3],['18У',16.3],['18аУ',17.4],['20У',18.4],['22У',21.0],
        ['24У',24.0],['27У',27.7],['30У',31.8],['33У',36.5],['36У',41.9],['40У',48.3],
        ['5П',4.84],['6.5П',5.90],['8П',7.05],['10П',8.59],['12П',10.4],['14П',12.3],
        ['16П',14.2],['18П',16.3],['20П',18.4],['22П',21.0],['24П',24.0],['27П',27.7],
        ['30П',31.8],['33П',36.5],['36П',41.9],['40П',48.3]] },
    { id: 'beam', name: 'Балка двутавровая', gost: 'ГОСТ 8239-89, СТО АСЧМ 20-93', kind: 'table',
      sizes: [['10',9.46],['12',11.5],['14',13.7],['16',15.9],['18',18.4],['20',21.0],
        ['22',24.0],['24',27.3],['27',31.5],['30',36.5],['33',42.2],['36',48.6],['40',57.0],
        ['45',66.5],['50',78.5],['55',92.6],['60',108],
        ['10Б1',8.1],['12Б1',8.7],['12Б2',10.4],['14Б1',10.5],['14Б2',12.9],['16Б1',12.7],
        ['16Б2',15.8],['18Б1',15.4],['18Б2',18.8],['20Б1',22.4],['25Б1',25.7],['25Б2',29.6],
        ['30Б1',32.9],['30Б2',36.6],['35Б1',38.9],['35Б2',43.3],['40Б1',48.1],['40Б2',54.7],
        ['20Ш1',30.6],['25Ш1',44.1],['30Ш1',53.6],
        ['20К1',41.5],['25К1',62.6],['30К1',84.8]] },
    { id: 'rebar', name: 'Арматура', gost: 'ГОСТ 34028-2016', kind: 'table',
      sizes: [['6',0.222],['8',0.395],['10',0.617],['12',0.888],['14',1.21],['16',1.58],
        ['18',2.0],['20',2.47],['22',2.98],['25',3.85],['28',4.83],['32',6.31],['36',7.99],
        ['40',9.87]] },
    { id: 'angle', name: 'Уголок равнополочный', gost: 'ГОСТ 8509-93', kind: 'table',
      sizes: EQUAL.map(function (s) {
        return [s.B + '×' + s.t, round3(angleArea(s.B, s.b, s.t, s.R) * K)];
      }) },
    { id: 'angle-uneq', name: 'Уголок неравнополочный', gost: 'ГОСТ 8510-86', kind: 'table',
      sizes: UNEQUAL.map(function (s) {
        return [s.B + '×' + s.b + '×' + s.t, round3(angleArea(s.B, s.b, s.t, s.R) * K)];
      }) },
    { id: 'pipe-prof', name: 'Труба профильная', gost: 'ГОСТ 30245-2003', kind: 'formula',
      fields: [['a','Ширина A, мм'],['b','Высота B, мм'],['s','Стенка s, мм']] },
    { id: 'pipe', name: 'Труба электросварная (по наружному Ø)', gost: 'ГОСТ 10704-91', kind: 'formula',
      fields: [['d','Наружный диаметр D, мм'],['s','Стенка s, мм']] },
    { id: 'vgp', name: 'Труба ВГП (по Ду)', gost: 'ГОСТ 3262-75', kind: 'vgp',
      series: VGP_SERIES,
      sizes: VGP.map(function (v) { return { du: v[0], inch: v[1], d: v[2], walls: v[3] }; }) },
    { id: 'round', name: 'Круг', gost: 'ГОСТ 2590-2006', kind: 'formula',
      fields: [['d','Диаметр, мм']] },
    { id: 'square', name: 'Квадрат', gost: 'ГОСТ 2591-2006', kind: 'formula',
      fields: [['a','Сторона, мм']] },
    { id: 'hex', name: 'Шестигранник', gost: 'ГОСТ 2879-2006', kind: 'formula',
      fields: [['s','Размер под ключ, мм']] },
    { id: 'strip', name: 'Полоса', gost: 'ГОСТ 103-2006', kind: 'formula',
      fields: [['b','Ширина, мм'],['t','Толщина, мм']] },
    { id: 'sheet', name: 'Лист', gost: 'ГОСТ 19903-2015', kind: 'sheet',
      fields: [['t','Толщина, мм'],['w','Ширина, м'],['l','Длина, м']] }
  ];

  function findType(id) {
    for (var i = 0; i < TYPES.length; i++) if (TYPES[i].id === id) return TYPES[i];
    throw new Error('Неизвестный сортамент: ' + id);
  }

  function positive(p, keys) {
    keys.forEach(function (k) {
      if (!(p[k] > 0)) throw new Error('Укажите размер: ' + k);
    });
  }

  // Площадь сечения профильной трубы по ГОСТ 30245: наружный радиус R = 2s / 2.5s / 3s
  function profPipeArea(a, b, s) {
    if (2 * s >= Math.min(a, b)) throw new Error('Стенка слишком толстая для такого сечения');
    var R = s <= 6 ? 2 * s : s <= 10 ? 2.5 * s : 3 * s;
    var r = R - s;
    return 2 * s * (a + b - 2 * s) - (4 - Math.PI) * (R * R - r * r);
  }

  /** Наружный Ø и стенка трубы ВГП по Ду и серии. */
  function vgpWall(t, du, series) {
    var idx = -1;
    for (var j = 0; j < t.series.length; j++) if (t.series[j][0] === series) idx = j;
    if (idx < 0) throw new Error('Неизвестная серия трубы: ' + series);
    for (var i = 0; i < t.sizes.length; i++) {
      if (t.sizes[i].du === du) return { d: t.sizes[i].d, s: t.sizes[i].walls[idx] };
    }
    throw new Error('Нет такого размера: Ду ' + du);
  }

  /** Масса 1 м, кг. params: {size:'10У'} для таблиц или размеры в мм для формул. */
  function kgPerMeter(typeId, params) {
    var t = findType(typeId), p = params || {};
    if (t.kind === 'table') {
      for (var i = 0; i < t.sizes.length; i++) if (t.sizes[i][0] === p.size) return t.sizes[i][1];
      throw new Error('Нет такого размера: ' + p.size);
    }
    if (t.kind === 'vgp') {
      var v = vgpWall(t, p.du, p.series);
      return Math.PI * v.s * (v.d - v.s) * K * (p.zinc ? ZINC : 1);
    }
    switch (typeId) {
      case 'pipe-prof': positive(p, ['a','b','s']); return profPipeArea(p.a, p.b, p.s) * K;
      case 'pipe':
        positive(p, ['d','s']);
        if (2 * p.s >= p.d) throw new Error('Стенка слишком толстая для такого диаметра');
        return Math.PI * p.s * (p.d - p.s) * K;
      case 'round': positive(p, ['d']); return Math.PI * p.d * p.d / 4 * K;
      case 'square': positive(p, ['a']); return p.a * p.a * K;
      case 'hex': positive(p, ['s']); return Math.sqrt(3) / 2 * p.s * p.s * K;
      case 'strip': positive(p, ['b','t']); return p.b * p.t * K;
    }
    throw new Error('Для листа используйте sheetKg');
  }

  /** Масса одного листа, кг: толщина t мм, ширина w м, длина l м. */
  function sheetKg(t, w, l) {
    positive({ t: t, w: w, l: l }, ['t','w','l']);
    return DENSITY / 1000 * t * w * l;
  }

  /** Метры × штуки → кг. */
  function massByLength(kgm, lengthM, qty) { return kgm * lengthM * qty; }

  /** Тонны → метры и число хлыстов длиной pieceLengthM. */
  function lengthByMass(kgm, tons, pieceLengthM) {
    var meters = tons * 1000 / kgm;
    return { meters: meters, pieces: pieceLengthM > 0 ? meters / pieceLengthM : null };
  }

  var api = { DENSITY: DENSITY, TYPES: TYPES, kgPerMeter: kgPerMeter, sheetKg: sheetKg, vgpWall: function (du, series) { return vgpWall(findType('vgp'), du, series); },
    massByLength: massByLength, lengthByMass: lengthByMass };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CalcCore = api;
})(this);
