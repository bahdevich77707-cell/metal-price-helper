import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const S = require('../sources-core.js');
const H = require('../helper-core.js');
const SETTINGS = require('../helper-settings.js');

// Время — местное, как у менеджера: new Date(год, месяц-1, день, ч, мин)
const at = (d, h, m) => new Date(2026, 11, d, h, m).toISOString();
const CFG = { sourcesStaleHours: 12 };

describe('SourcesCore.freshness: когда браузер последний раз сверялся с папкой', () => {
  test('сегодня — «Обновлено сегодня в 09:40», не устарело', () => {
    const f = S.freshness(at(15, 9, 40), at(15, 14, 0), CFG, true);
    assert.equal(f.text, 'Обновлено сегодня в 09:40');
    assert.equal(f.stale, false);
    assert.equal(f.warning, null);
  });

  test('вчера и раньше — «вчера в …», «12.12 в …»', () => {
    assert.equal(S.freshness(at(14, 18, 5), at(15, 5, 0), CFG, true).text, 'Обновлено вчера в 18:05');
    assert.equal(S.freshness(at(12, 8, 0), at(15, 9, 0), CFG, true).text, 'Обновлено 12.12 в 08:00');
  });

  test('дольше sourcesStaleHours — устарело, предупреждение с кнопкой', () => {
    const f = S.freshness(at(14, 18, 0), at(15, 6, 1), CFG, true);
    assert.equal(f.stale, true);
    assert.match(f.warning, /Источники цен не обновлялись больше 12 ч \(обновлено вчера в 18:00\)/);
    assert.match(f.warning, /«Войти через Google и обновить»/);
  });

  test('ровно на границе — ещё не устарело', () => {
    assert.equal(S.freshness(at(14, 18, 0), at(15, 6, 0), CFG, true).stale, false);
  });

  test('файлы есть, а времени сверки нет (кеш старой версии) — устарело, время неизвестно', () => {
    const f = S.freshness(null, at(15, 9, 0), CFG, true);
    assert.equal(f.text, 'Время обновления неизвестно');
    assert.equal(f.stale, true);
    assert.match(f.warning, /^Неизвестно, когда источники цен обновлялись/);
  });

  test('ничего не загружено — ни текста, ни предупреждения', () => {
    assert.deepEqual(S.freshness(null, at(15, 9, 0), CFG, false), { text: null, stale: false, warning: null });
  });

  test('настройка по умолчанию — 12 ч', () => {
    assert.equal(SETTINGS.sourcesStaleHours, 12);
  });
});

describe('SourcesCore.summary: несколько файлов СП одного поставщика', () => {
  const offerEntry = (name, supplier, extra = {}) => ({ name, modifiedTime: '2026-12-10T10:00:00Z',
    result: { kind: 'offer', error: null, result: { supplier, parsed: true, items: [], date: '2026-12-10', period: null, ...extra } } });

  test('два файла одного поставщика — у обоих пометка «оставьте один»', () => {
    const s = S.summary({ a: offerEntry('ОВЧМ 01.12.xlsx', 'ОВЧМ'), b: offerEntry('ОВЧМ 10.12.xlsx', 'ОВЧМ'),
      c: offerEntry('Северсталь.xlsx', 'Северсталь') }, '2026-12-13', { offerStaleDays: 7 });
    const notes = Object.fromEntries(s.list.map((r) => [r.name, r.note]));
    assert.equal(notes['ОВЧМ 01.12.xlsx'], 'несколько файлов СП ОВЧМ — оставьте один');
    assert.equal(notes['ОВЧМ 10.12.xlsx'], 'несколько файлов СП ОВЧМ — оставьте один');
    assert.equal(notes['Северсталь.xlsx'], null);
  });

  test('пометка добавляется к уже имеющейся («срок закончился»)', () => {
    const s = S.summary({ a: offerEntry('ОВЧМ сентябрь.xlsx', 'ОВЧМ', { period: { from: '2026-09-01', to: '2026-09-07' } }),
      b: offerEntry('ОВЧМ 10.12.xlsx', 'ОВЧМ') }, '2026-12-13', { offerStaleDays: 7 });
    const old = s.list.find((r) => r.name === 'ОВЧМ сентябрь.xlsx');
    assert.equal(old.note, 'срок закончился · несколько файлов СП ОВЧМ — оставьте один');
  });
});

describe('предупреждение о свежести — в предупреждениях расчёта', () => {
  test('state.sources.warning попадает в warnings и в расчёт по шагам', () => {
    const w = 'Источники цен не обновлялись больше 12 ч';
    const r = H.evaluate({ text: 'Лист 4 мм — 5 т', rate: '3,65', sources: { offers: [], mc: [], list: [], warning: w } });
    assert.ok(r.warnings.includes(w));
    assert.ok(r.steps.warnings.includes(w));
  });
});
