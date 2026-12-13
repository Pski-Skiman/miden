const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
require('../app/studio/namegen/namegen-categories.js');
const root = path.resolve(__dirname, '..');
const load = id => JSON.parse(fs.readFileSync(path.join(root, 'app/studio/namegen/data/civs', id + '.json'), 'utf8'));

for (const id of ['han', 'roman', 'japanese']) {
  const civ = load(id);
  for (const category of ['place', 'org', 'skill', 'equipment', 'monster', 'item']) {
    const items = SkimanNamegenCategories.generate(civ, category, { count: 20, seed: 99 });
    assert.equal(items.length, 20, `${id}/${category} 应生成 20 个`);
    assert.equal(new Set(items.map(i => i.name)).size, 20, `${id}/${category} 不应重复`);
    assert(items.every(i => i.name.length >= 2 && !i.name.includes('undefined')), `${id}/${category} 名称异常`);
  }
}

const civ = load('han');
for (const subtype of ['weapon', 'armor', 'charm']) {
  const items = SkimanNamegenCategories.generate(civ, 'equipment', { count: 10, subtype, seed: 5 });
  assert.equal(items.length, 10, subtype + ' 应生成 10 个');
  assert(items.every(i => i.name.length >= 2 && !i.name.includes('undefined')));
}
const pills = SkimanNamegenCategories.generate(civ, 'item', { count: 10, subtype: 'pill', seed: 6 });
assert.equal(pills.length, 10);
assert(pills.every(i => /[丹丸散膏露]$/.test(i.name)), '丹药后缀：' + pills.map(i => i.name).join(','));

const a = SkimanNamegenCategories.generate(civ, 'place', { count: 8, seed: 123 }).map(i => i.name);
const b = SkimanNamegenCategories.generate(civ, 'place', { count: 8, seed: 123 }).map(i => i.name);
assert.deepEqual(a, b, '同一种子应可复现');
assert.equal(SkimanNamegenCategories.optionsFor('equipment').length, 3);
assert.equal(SkimanNamegenCategories.CATEGORIES.length, 7);

const fake = { id: 'han', lexicon: {
  itemChar: { entries: [{ cn: '灵' }] }, itemTail: { entries: [{ cn: '玉' }] },
  skillChar: { entries: [{ cn: '游' }] }, skillTail: { entries: [{ cn: '剑诀' }] },
  monsterStem: { entries: [{ cn: '赤' }] }, monsterTail: { entries: [{ cn: '蛟' }] },
} };
const items = SkimanNamegenCategories.generate(fake, 'item', { count: 20, seed: 1, subtype: 'herb' });
assert(items.some(i => i.name.startsWith('灵')), '应使用 itemChar：' + items.map(i => i.name).join(','));
assert(items.every(i => /[花草果参石晶髓玉芝莲藤苔]$/.test(i.name)), '道具后缀应来自词池：' + items.map(i => i.name).join(','));
const skills = SkimanNamegenCategories.generate(fake, 'skill', { count: 60, seed: 2 });
assert(skills.some(i => i.name.startsWith('游')));assert(skills.some(i => i.name.endsWith('剑诀')));
const monsters = SkimanNamegenCategories.generate(fake, 'monster', { count: 60, seed: 3 });
assert(monsters.some(i => i.name.startsWith('赤')));assert(monsters.some(i => i.name.endsWith('蛟')));

console.log('namegen-categories 通过 11');
