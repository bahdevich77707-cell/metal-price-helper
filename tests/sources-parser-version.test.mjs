import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const S = require('../sources-core.js');
const html = readFileSync(new URL('../helper.html', import.meta.url), 'utf8');

// 2026-12-17: сайт хранит в браузере РАЗОБРАННЫЙ результат файла и перечитывает файл, только когда он изменился на Диске.
// Разбор улучшили (Металлоторг, «Круг Ст40ХН»), а у менеджера остался старый — позиция не находилась. Теперь у разбора есть версия:
// файл, разобранный прежней версией, перечитывается при следующем обновлении и сразу помечается предупреждением.

describe('версия разбора в кеше источников', () => {
  const FILE = { id: 'a', name: 'СП.xlsx', modifiedTime: '2026-12-13T10:00:00Z' };

  test('файл не менялся, но разобран прежней версией разбора (или без версии) — качается заново', () => {
    const old = { a: { name: 'СП.xlsx', modifiedTime: FILE.modifiedTime, parser: S.PARSER_VERSION - 1, result: {} } };
    const none = { a: { name: 'СП.xlsx', modifiedTime: FILE.modifiedTime, result: {} } };
    assert.deepEqual(S.plan([FILE], old).download, ['a']);
    assert.deepEqual(S.plan([FILE], none).download, ['a']);
  });

  test('файл не менялся и разобран текущей версией — из кеша', () => {
    const cache = { a: { name: 'СП.xlsx', modifiedTime: FILE.modifiedTime, parser: S.PARSER_VERSION, result: {} } };
    assert.deepEqual(S.plan([FILE], cache), { download: [], keep: ['a'], drop: [] });
  });

  test('outdated: сколько файлов разобрано прежней версией и что сказать менеджеру', () => {
    const cache = {
      a: { name: 'a.xlsx', parser: S.PARSER_VERSION, result: {} },
      b: { name: 'b.xlsx', parser: S.PARSER_VERSION - 1, result: {} },
      c: { name: 'c.xlsx', result: {} }
    };
    const o = S.outdated(cache);
    assert.equal(o.count, 2);
    assert.match(o.warning, /2 файл/);
    assert.match(o.warning, /Войти через Google и обновить/);
  });

  test('outdated: всё разобрано текущей версией или кеш пуст — предупреждения нет', () => {
    assert.deepEqual(S.outdated({ a: { name: 'a', parser: S.PARSER_VERSION, result: {} } }), { count: 0, warning: null });
    assert.deepEqual(S.outdated({}), { count: 0, warning: null });
    assert.deepEqual(S.outdated(null), { count: 0, warning: null });
  });

  test('страница записывает версию разбора вместе с результатом и показывает предупреждение', () => {
    assert.match(html, /parser: SC\.PARSER_VERSION/);
    assert.match(html, /SC\.outdated\(sourceCache\)/);
  });
});

// Сторож архива динамики (2026-12-20): чтение прайса МС (текст строки, раздел, цена) — mc-price-core, xls-core, zip-core.
// Поменяли их — поднимите MC_VERSION в sources-core.js: страница динамики перечитает архив. Правка разбора заявок и СП архив не трогает
describe('сторож версии чтения прайса МС (архив динамики)', () => {
  const MC_STAMP = { version: 2, hash: '29a99a847881' };
  const hashOf = () => {
    const h = createHash('sha1');
    ['mc-price-core.js', 'xls-core.js', 'zip-core.js'].forEach((f) => {
      h.update(f + '\n' + readFileSync(new URL('../' + f, import.meta.url), 'utf8').replace(/\r\n/g, '\n') + '\n');
    });
    return h.digest('hex').slice(0, 12);
  };
  test('код чтения прайса МС не менялся без повышения MC_VERSION', () => {
    assert.equal(hashOf(), MC_STAMP.hash, 'Чтение прайса МС изменилось. Если меняются раздел, текст строки, цена или «неконд» у позиций МС — поднимите MC_VERSION в sources-core.js; впишите сюда { version: N, hash: ' + hashOf() + ' }');
    assert.equal(S.MC_VERSION, MC_STAMP.version);
  });
});

// Сторож: поменяли код, который разбирает файлы, — версию надо поднять, иначе у менеджеров останется старый разбор в кеше
describe('сторож версии разбора', () => {
  // Метка 2027-01-02: в butb-core изменён только отбор строк экрана (сетка видна по умолчанию), разбор тот же — версия прежняя
  const STAMP = { version: 25, hash: '3417451517bf' }; // volumes: новая выборка для экрана, разбор файлов не менялся — версия прежняя
  const hashOf = () => {
    const h = createHash('sha1');
    ['parse-core.js', 'grades-core.js', 'offer-core.js', 'mc-price-core.js', 'market-core.js', 'ntpz-core.js', 'saryarka-core.js', 'mechel-core.js', 'butb-core.js', 'xls-core.js', 'zip-core.js'].forEach((f) => {
      h.update(f + '\n' + readFileSync(new URL('../' + f, import.meta.url), 'utf8').replace(/\r\n/g, '\n') + '\n');
    });
    return h.digest('hex').slice(0, 12);
  };

  test('код разбора не менялся без повышения версии', () => {
    assert.equal(hashOf(), STAMP.hash, 'Код разбора файлов изменился. Поднимите PARSER_VERSION в sources-core.js и впишите сюда новую версию и хеш: { version: N, hash: ' + hashOf() + ' }');
  });

  test('версия в sources-core.js — та, что записана в сторожевой метке', () => {
    assert.equal(S.PARSER_VERSION, STAMP.version);
  });
});
