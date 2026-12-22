import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const H = require('../helper-core.js');

// Андрей 2026-12-22: у курса НБРБ — вырос он или упал к прошлому дню, чтобы сразу видеть, куда движется.
// Динамика НБРБ — без Cur_Scale; на выходные курс не меняется, поэтому сравнение — с последним другим курсом.
const NOW = { Cur_ID: 456, Cur_Abbreviation: 'RUB', Cur_Scale: 100, Cur_OfficialRate: 3.6565, Date: '2026-12-22T00:00:00' };
const day = (d, r) => ({ Cur_ID: 456, Date: d + 'T00:00:00', Cur_OfficialRate: r });
// Настоящий ответ НБРБ 22.12.2026 (хвост)
const DYN = [day('2026-12-18', 3.6622), day('2026-12-19', 3.6622), day('2026-12-20', 3.6622), day('2026-12-21', 3.661), day('2026-12-22', 3.6565)];
const trend = (state) => H.evaluate({ text: '', nbrb: NOW, ...state }).rateInfo.trend;

describe('Курс НБРБ к прошлому', () => {
  test('упал к вчера: знак, разница, проценты, прошлый курс, «рубль дешевле»', () => {
    const t = trend({ nbrbDynamics: DYN });
    assert.equal(t.dir, 'down');
    assert.equal(t.delta, -0.0045);
    assert.equal(t.pct, -0.12);
    assert.equal(t.prevDate, '21.12');
    assert.equal(t.text, '▼ −0,0045 (−0,12 %) к 21.12 (3,661) — рубль дешевле');
  });

  test('понедельник после выходных — сравнение с пятницей, а не «без изменений» к воскресенью', () => {
    const mon = { ...NOW, Cur_OfficialRate: 3.661, Date: '2026-12-21T00:00:00' };
    const dyn = [day('2026-12-18', 3.6622), day('2026-12-19', 3.6622), day('2026-12-20', 3.6622), day('2026-12-21', 3.661)];
    const t = trend({ nbrb: mon, nbrbDynamics: dyn });
    assert.equal(t.prevDate, '20.12');
    assert.equal(t.prevRate, 3.6622);
    assert.equal(t.dir, 'down');
  });

  test('вырос — «рубль дороже»', () => {
    const dyn = [day('2026-12-21', 3.65), day('2026-12-22', 3.6565)];
    const t = trend({ nbrbDynamics: dyn });
    assert.equal(t.dir, 'up');
    assert.match(t.text, /^▲ \+0,0065 \(\+0,18 %\) к 21\.12 .* рубль дороже$/);
  });

  test('курс не менялся все дни в ответе — «без изменений с»', () => {
    const dyn = [day('2026-12-20', 3.6565), day('2026-12-21', 3.6565), day('2026-12-22', 3.6565)];
    assert.deepEqual(trend({ nbrbDynamics: dyn }), { dir: 'same', text: 'без изменений с 20.12' });
  });

  test('нет динамики, нет дня курса в ней, нет курса НБРБ — строки нет', () => {
    assert.equal(trend({}), null);
    assert.equal(trend({ nbrbDynamics: 'мусор' }), null);
    assert.equal(trend({ nbrbDynamics: DYN.slice(0, 3) }), null);
    assert.equal(trend({ nbrb: 'failed', nbrbDynamics: DYN }), null);
  });
});
