/* 取名器引擎单测：可复现、去重、约束、类别覆盖。 */
const assert = require('node:assert/strict');
const Name = require('../app/studio/name-maker.js');

let passed = 0;
function ok(name, fn) { fn(); passed += 1; console.log('  ✓', name); }

ok('同一 seed 结果一致', () => {
  const a = Name.generate({ category: 'person', seed: 1234, count: 10 });
  const b = Name.generate({ category: 'person', seed: 1234, count: 10 });
  assert.deepEqual(a.names, b.names);
  assert.equal(a.seed, 1234);
});

ok('不同 seed 结果不同', () => {
  const a = Name.generate({ category: 'person', seed: 1, count: 8 }).names.join();
  const b = Name.generate({ category: 'person', seed: 2, count: 8 }).names.join();
  assert.notEqual(a, b);
});

ok('数量与去重', () => {
  const result = Name.generate({ category: 'place', seed: 9, count: 24 });
  assert.equal(result.names.length, 24);
  assert.equal(new Set(result.names).size, 24);
});

ok('排除名单生效', () => {
  const first = Name.generate({ category: 'faction', seed: 5, count: 5 }).names;
  const second = Name.generate({ category: 'faction', seed: 5, count: 5, exclude: first }).names;
  for (const name of second) assert(!first.includes(name), '不应重复 ' + name);
});

ok('关键词过滤', () => {
  const result = Name.generate({ category: 'place', seed: 3, count: 6, keywords: '岚' });
  assert(result.names.length > 0);
  for (const name of result.names) assert(name.includes('岚'), name);
});

ok('人物：单姓 / 复姓 / 无姓', () => {
  const single = Name.generate({ category: 'person', surname: 'single', length: '2', seed: 11, count: 6 }).names;
  const double = Name.generate({ category: 'person', surname: 'double', length: '2', seed: 11, count: 6 }).names;
  const none = Name.generate({ category: 'person', surname: 'none', length: '2', seed: 11, count: 6 }).names;
  assert(single.some(n => n.length === 3));
  assert(double.some(n => n.length === 4));
  assert(none.every(n => n.length === 2));
});

ok('西式风格产出音译名', () => {
  const names = Name.generate({ category: 'person', style: 'west', seed: 21, count: 6 }).names;
  for (const name of names) assert(/^[\u4e00-\u9fa5]{2,5}$/.test(name), name);
  assert(new Set(names).size === names.length);
});

ok('八个类别都能出名字', () => {
  for (const category of Object.keys(Name.CATEGORIES)) {
    const result = Name.generate({ category, seed: 77, count: 6 });
    assert(result.names.length > 0, category + ' 应有结果');
    for (const name of result.names) assert(name.length >= 2, category + ' 名字太短：' + name);
  }
});

ok('海域 / 草原 / 幽都风格有专属字根', () => {
  const sea = Name.generate({ category: 'place', style: 'sea', seed: 4, count: 6 }).names;
  const grass = Name.generate({ category: 'place', style: 'grass', seed: 4, count: 6 }).names;
  const ghost = Name.generate({ category: 'place', style: 'ghost', seed: 4, count: 6 }).names;
  assert(sea.some(n => /[沧澜珊潮汐鲸礁渊]/.test(n)));
  assert(grass.some(n => /[朔狼草毡马鹰汗苍]/.test(n)));
  assert(ghost.some(n => /[幽阴葬枯鬼夜冥]/.test(n)));
});

console.log('name-maker 通过 ' + passed);
