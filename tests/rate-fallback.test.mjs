import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const H = require('../helper-core.js');
const Q = require('../quote-core.js');

// Курс НБРБ не всегда отвечает (2026-12-16 api.nbrb.by с рабочего компьютера не отвечал вовсе). Страница запоминает последний
// успешный ответ; если НБРБ молчит, расчёт идёт по нему — не старше nbrbSavedMaxDays, с заметным предупреждением, чтобы
// сохранённый курс нельзя было принять за свежий. Свой курс, вписанный вручную, по-прежнему главнее всего.
const resp = (date, rate = 3.6645) => ({ Cur_Abbreviation: 'RUB', Cur_Scale: 100, Cur_OfficialRate: rate, Date: date + 'T00:00:00' });
const TODAY = '2026-12-16';
const LINE = 'Лист 10 мм 1,5×6 — 5 т';
const KEY = H.evaluate({ text: LINE }).rows[0].key;
const calc = (state) => H.evaluate({ text: LINE, today: TODAY, prices: { [KEY]: '92000' }, ...state });
const SAVED = { resp: resp('2026-12-15'), savedAt: '2026-12-15T09:00:00.000Z' };

describe('НБРБ не ответил — сохранённый курс', () => {
  test('курс берётся из сохранённого ответа, подпись и предупреждение говорят, что он не свежий', () => {
    const r = calc({ nbrb: 'failed', nbrbSaved: SAVED });
    assert.equal(r.rate, 3.6645);
    assert.equal(r.rateInfo.source, 'nbrb-saved');
    assert.equal(r.rateInfo.alert, true, 'подпись красная');
    assert.match(r.rateInfo.label, /Курс НБРБ на 15\.12\.2026/);
    assert.match(r.rateInfo.label, /не отвечает|не ответил/);
    assert.ok(r.warnings.some((w) => /НБРБ не ответил/.test(w) && /15\.12\.2026/.test(w) && /сохранён/.test(w)), r.warnings.join(' | '));
    assert.ok(r.rows[0].entryPerTon > 0, 'вход считается');
  });

  test('есть кнопка «Повторить запрос курса»', () => {
    assert.equal(calc({ nbrb: 'failed', nbrbSaved: SAVED }).rateInfo.canRetry, true);
    assert.equal(calc({ nbrb: 'failed' }).rateInfo.canRetry, true, 'и когда сохранённого нет');
    assert.equal(calc({ nbrb: resp('2026-12-16') }).rateInfo.canRetry, false, 'курс пришёл — повторять нечего');
  });

  test('расчёт по шагам, сводка для копирования и КП называют курс сохранённым', () => {
    const r = calc({ nbrb: 'failed', nbrbSaved: SAVED });
    assert.match(r.steps.rate, /сохранённый курс НБРБ на 15\.12\.2026/i);
    assert.match(r.copy, /Курс: 3,6645 BYN за 100 RUB — сохранённый НБРБ на 15\.12\.2026/);
    const q = Q.build(r, {}, { client: 'Стройтрест', today: TODAY });
    assert.ok(q.warnings.some((w) => /сохранённ/.test(w) && /15\.12\.2026/.test(w)), q.warnings.join(' | '));
  });

  test('слишком старый сохранённый курс (больше nbrbSavedMaxDays дней) не берётся: курса нет, впишите вручную', () => {
    const r = calc({ nbrb: 'failed', nbrbSaved: { resp: resp('2026-12-01'), savedAt: '2026-12-01T09:00:00.000Z' } });
    assert.equal(r.rate, null);
    assert.equal(r.rateInfo.source, null);
    assert.match(r.warnings[0], /впишите курс вручную/i);
  });

  test('ровно nbrbSavedMaxDays дней — ещё можно, на день больше — нельзя', () => {
    assert.equal(calc({ nbrb: 'failed', nbrbSaved: { resp: resp('2026-12-09') } }).rateInfo.source, 'nbrb-saved');
    assert.equal(calc({ nbrb: 'failed', nbrbSaved: { resp: resp('2026-12-08') } }).rateInfo.source, null);
  });

  test('мусор вместо сохранённого ответа (не рубль, нет даты, не объект) игнорируется', () => {
    for (const bad of [null, 'x', { resp: null }, { resp: { Cur_Abbreviation: 'USD', Cur_Scale: 1, Cur_OfficialRate: 3, Date: '2026-12-15' } },
      { resp: { Cur_Abbreviation: 'RUB', Cur_Scale: 100, Cur_OfficialRate: 3.66 } }, { resp: resp('2026-13-45') }])
      assert.equal(calc({ nbrb: 'failed', nbrbSaved: bad }).rate, null, JSON.stringify(bad));
  });
});

describe('сохранённый курс не мешает остальному', () => {
  test('свежий курс НБРБ главнее сохранённого', () => {
    const r = calc({ nbrb: resp('2026-12-16', 3.7), nbrbSaved: SAVED });
    assert.equal(r.rateInfo.source, 'nbrb');
    assert.equal(r.rate, 3.7);
    assert.ok(!r.warnings.some((w) => /сохранён/.test(w)));
  });

  test('пока курс грузится — ждём, сохранённый не подставляем (ответ может прийти через секунду)', () => {
    const r = calc({ nbrb: 'loading', nbrbSaved: SAVED });
    assert.equal(r.rate, null);
    assert.equal(r.rateInfo.nbrbStatus, 'loading');
  });

  test('свой курс, вписанный вручную, главнее сохранённого; предупреждения о сохранённом нет', () => {
    const r = calc({ nbrb: 'failed', nbrbSaved: SAVED, rate: '3,70' });
    assert.equal(r.rateInfo.source, 'manual');
    assert.equal(r.rate, 3.7);
    assert.ok(!r.warnings.some((w) => /сохранённ/.test(w)));
  });

  test('запроса не было (тесты, nbrb не задан) — как раньше: сохранённый курс не используется', () => {
    assert.equal(calc({ nbrbSaved: SAVED }).rate, null);
  });
});
