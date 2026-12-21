import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const S = require('../sources-core.js');

// Подсветка новых файлов (Андрей 2026-12-20): файл, появившийся в папке за newFileHours (24) рабочих часа, — «новое»;
// суббота и воскресенье не считаются — СП, положенное в пятницу, менеджер увидит новым в понедельник.
// Прайс Промстроя подсвечивается, как все (Андрей 2026-12-21; днём раньше решали не подсвечивать).
// Время без «Z» — местное: выходные считаются по часам компьютера менеджера, тест не зависит от пояса машины.
// 2026-12-16 — среда, 18 — пятница, 19–20 — выходные, 21 — понедельник.
describe('SourcesCore.summary: новые файлы', () => {
  const WED_NOON = '2026-12-16T12:00:00';
  const offer = (name, supplier, times) => ({ name, ...times,
    result: { kind: 'offer', error: null, result: { supplier, parsed: true, items: [], date: '2026-12-10', period: null } } });
  const market = (times) => ({ name: 'Промстрой 2026-12-16.xlsx', ...times,
    result: { kind: 'market', error: null, result: { supplier: 'Промстрой', date: '2026-12-16', items: [] } } });
  const cfg = { newFileHours: 24 };
  const isNew = (times, now) => S.summary({ a: offer('СП.xlsx', 'Альфа', times) }, now.slice(0, 10), cfg, now).list[0].isNew;

  test('СП 3 часа назад — новое и первым в списке; 30 часов в будни — не новое', () => {
    const s = S.summary({
      a: offer('А старое.xlsx', 'Альфа', { modifiedTime: '2026-12-15T06:00:00', createdTime: '2026-12-15T06:00:00' }),
      b: offer('Б свежее.xlsx', 'Бета', { modifiedTime: '2026-12-16T09:00:00', createdTime: '2026-12-16T09:00:00' })
    }, '2026-12-16', cfg, WED_NOON);
    assert.deepEqual(s.list.map((r) => [r.id, r.isNew]), [['b', true], ['a', false]]);
    assert.deepEqual(s.newLabels, ['СП Бета']);
  });

  test('дата файла с компьютера старая, но в папку он попал сейчас — новое', () => {
    assert.equal(isNew({ modifiedTime: '2026-12-01T08:00:00', createdTime: '2026-12-16T11:00:00' }, WED_NOON), true);
  });

  test('файл заменили новой версией (тот же id) — новое по modifiedTime', () => {
    assert.equal(isNew({ modifiedTime: '2026-12-16T10:00:00', createdTime: '2026-11-01T08:00:00' }, WED_NOON), true);
  });

  test('пятница 15:00 → новое до понедельника 15:00: выходные не считаются', () => {
    const fri = { modifiedTime: '2026-12-18T15:00:00' };
    assert.equal(isNew(fri, '2026-12-20T20:00:00'), true);
    assert.equal(isNew(fri, '2026-12-21T14:00:00'), true);
    assert.equal(isNew(fri, '2026-12-21T16:00:00'), false);
  });

  test('положили в субботу — сутки идут с понедельника 00:00', () => {
    const sat = { createdTime: '2026-12-19T10:00:00', modifiedTime: '2026-12-01T08:00:00' };
    assert.equal(isNew(sat, '2026-12-21T23:00:00'), true);
    assert.equal(isNew(sat, '2026-12-22T01:00:00'), false);
  });

  test('прайс Промстроя свежий — тоже новое, вчерашнее «не подсвечивать» отменено', () => {
    const s = S.summary({ p: market({ modifiedTime: '2026-12-16T05:00:00', createdTime: '2026-12-16T05:00:00' }) }, '2026-12-16', cfg, WED_NOON);
    assert.equal(s.list[0].isNew, true);
    assert.deepEqual(s.newLabels, ['Прайс Промстрой']);
  });

  test('неразобранный свежий файл тоже новое — снабжению видно, что его надо проверить', () => {
    const s = S.summary({ x: { name: 'фото.pdf', modifiedTime: '2026-12-16T10:00:00', result: { kind: null, error: null } } }, '2026-12-16', cfg, WED_NOON);
    assert.equal(s.list[0].isNew, true);
  });

  test('без «сейчас» новых нет (как раньше); без настройки — 24 часа; Диск отдаёт время в UTC', () => {
    const c = { b: offer('СП.xlsx', 'Бета', { modifiedTime: new Date('2026-12-16T09:00:00').toISOString() }) };
    assert.equal(S.summary(c, '2026-12-16', cfg).list[0].isNew, false);
    assert.equal(S.summary(c, '2026-12-16', {}, WED_NOON).list[0].isNew, true);
    assert.equal(S.summary(c, '2026-12-17', {}, '2026-12-17T10:00:00').list[0].isNew, false);
  });

  test('очень старый файл — не новое (и без долгого счёта по дням)', () => {
    assert.equal(isNew({ modifiedTime: '2020-01-01T00:00:00' }, WED_NOON), false);
  });
});
