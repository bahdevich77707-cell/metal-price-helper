import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const S = require('../sources-core.js');

// Подсветка новых файлов (Андрей 2026-12-20): файл, появившийся в папке за newFileHours (24) часа, — «новое»;
// прайс Промстроя приходит каждое утро — не подсвечивается
describe('SourcesCore.summary: новые файлы', () => {
  const NOW = '2026-12-20T12:00:00Z';
  const offer = (name, supplier, times) => ({ name, ...times,
    result: { kind: 'offer', error: null, result: { supplier, parsed: true, items: [], date: '2026-12-10', period: null } } });
  const market = (times) => ({ name: 'Промстрой 2026-12-20.xlsx', ...times,
    result: { kind: 'market', error: null, result: { supplier: 'Промстрой', date: '2026-12-20', items: [] } } });
  const cfg = { newFileHours: 24 };

  test('СП 3 часа назад — новое и первым в списке; 30 часов — не новое', () => {
    const s = S.summary({
      a: offer('А старое.xlsx', 'Альфа', { modifiedTime: '2026-12-19T06:00:00Z', createdTime: '2026-12-19T06:00:00Z' }),
      b: offer('Б свежее.xlsx', 'Бета', { modifiedTime: '2026-12-20T09:00:00Z', createdTime: '2026-12-20T09:00:00Z' })
    }, '2026-12-20', cfg, NOW);
    assert.deepEqual(s.list.map((r) => [r.id, r.isNew]), [['b', true], ['a', false]]);
    assert.deepEqual(s.newLabels, ['СП Бета']);
  });

  test('дата файла с компьютера старая, но в папку он попал сейчас — новое', () => {
    const s = S.summary({ a: offer('СП.xlsx', 'Альфа', { modifiedTime: '2026-12-01T08:00:00Z', createdTime: '2026-12-20T11:00:00Z' }) }, '2026-12-20', cfg, NOW);
    assert.equal(s.list[0].isNew, true);
  });

  test('файл заменили новой версией (тот же id) — новое по modifiedTime', () => {
    const s = S.summary({ a: offer('СП.xlsx', 'Альфа', { modifiedTime: '2026-12-20T10:00:00Z', createdTime: '2026-11-01T08:00:00Z' }) }, '2026-12-20', cfg, NOW);
    assert.equal(s.list[0].isNew, true);
  });

  test('прайс Промстроя свежий — не подсвечивается', () => {
    const s = S.summary({ p: market({ modifiedTime: '2026-12-20T05:00:00Z', createdTime: '2026-12-20T05:00:00Z' }) }, '2026-12-20', cfg, NOW);
    assert.equal(s.list[0].isNew, false);
    assert.deepEqual(s.newLabels, []);
  });

  test('неразобранный свежий файл тоже новое — снабжению видно, что его надо проверить', () => {
    const s = S.summary({ x: { name: 'фото.pdf', modifiedTime: '2026-12-20T10:00:00Z', result: { kind: null, error: null } } }, '2026-12-20', cfg, NOW);
    assert.equal(s.list[0].isNew, true);
  });

  test('без «сейчас» новых нет (как раньше); без настройки — 24 часа', () => {
    const c = { b: offer('СП.xlsx', 'Бета', { modifiedTime: '2026-12-20T09:00:00Z' }) };
    assert.equal(S.summary(c, '2026-12-20', cfg).list[0].isNew, false);
    assert.equal(S.summary(c, '2026-12-20', {}, NOW).list[0].isNew, true);
    assert.equal(S.summary(c, '2026-12-21', {}, '2026-12-21T10:00:00Z').list[0].isNew, false);
  });
});
