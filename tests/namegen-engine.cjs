/* 取名引擎测试（资料来自豆包研究，已转成 data/civs/*.json）。 */
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const Engine = require('../app/studio/namegen/namegen-engine.js');

const dir = path.join(__dirname, '..', 'app/studio/namegen/data');
const catalog = JSON.parse(fs.readFileSync(path.join(dir, 'civilizations.json'), 'utf8'));
const load = file => JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
const civs = catalog.civilizations.map(meta => ({ meta, civ: load(meta.dataFile) }));

let passed = 0;
const ok = (name, fn) => { fn(); passed += 1; console.log('  ✓', name); };

ok('13 个文明全部 ready 且有数据文件', () => {
  assert.equal(catalog.civilizations.length, 13);
  assert(catalog.civilizations.every(c => c.status === 'ready' && c.dataFile));
  assert(civs.every(({ civ }) => civ.lexicon && Object.keys(civ.lexicon).length));
});

ok('所有文明数据通过结构校验（引用词池、史实出处）', () => {
  for (const { meta, civ } of civs) {
    const problems = Engine.validateCiv(civ);
    assert.deepEqual(problems, [], meta.id + '：' + problems.join('｜'));
  }
});

ok('每个文明至少能生成人物或地理，且结果唯一', () => {
  for (const { meta, civ } of civs) {
    const types = Object.keys(civ.rules);
    assert(types.length > 0, meta.id + ' 没有规则');
    const type = types.includes('person') ? 'person' : types[0];
    const result = Engine.generate(civ, { type, count: 8, seed: 1 });
    assert(result.items.length > 0, `${meta.id} ${type} 无结果`);
    assert.equal(new Set(result.items.map(i => i.name)).size, result.items.length, meta.id + ' 有重复');
  }
});

ok('生成结果全部是中文写法', () => {
  for (const { civ } of civs) {
    const type = Object.keys(civ.rules)[0];
    for (const item of Engine.generate(civ, { type, count: 6, seed: 3 }).items) {
      assert(/^[\u4e00-\u9fff·]+$/.test(item.name), civ.id + '：' + item.name);
    }
  }
});

ok('A 模式以中文译名为主，原文单独保留（有才存）', () => {
  const { civ } = civs.find(c => c.meta.id === 'roman');
  const result = Engine.generate(civ, { type: 'person', mode: 'historical', count: 3, seed: 2 });
  assert(result.items.length > 0);
  for (const item of result.items) {
    assert(/^[\u4e00-\u9fff·]+$/.test(item.name), '名称应为中文：' + item.name);
    assert(item.source, '必须带出处');
    assert(item.confidence.includes('史实'));
    if (item.original) assert(!/^[\u4e00-\u9fff]+$/.test(item.original), '原文应是原语言');
  }
});

ok('阶层：资料未覆盖时不声称覆盖，但保留说明', () => {
  for (const { meta, civ } of civs) {
    assert.equal(civ.rolesCovered, false, meta.id);
    assert(Array.isArray(civ.roleNotes));
  }
  assert(civs.some(({ civ }) => civ.roleNotes.length > 0), '至少部分文明有阶层说明');
});

ok('去重：项目已用名称被排除', () => {
  const { civ } = civs[0];
  const type = Object.keys(civ.rules)[0];
  const first = Engine.generate(civ, { type, count: 6, seed: 9 }).items.map(i => i.name);
  const second = Engine.generate(civ, { type, count: 6, seed: 9, excludes: first }).items.map(i => i.name);
  for (const name of second) assert(!first.includes(name), name);
});

ok('锁定首段与同种子复现', () => {
  const { civ } = civs.find(c => c.meta.id === 'japanese');
  const pool = Engine.poolsOf(civ).familyName;
  const first = pool[0].w;
  const result = Engine.generate(civ, { type: 'person', count: 5, seed: 4, locks: [{ slot: 0, value: first }] });
  assert(result.items.every(i => i.name.startsWith(first)));
  const a = Engine.generate(civ, { type: 'person', count: 5, seed: 4 }).items.map(i => i.name).join('|');
  const b = Engine.generate(civ, { type: 'person', count: 5, seed: 4 }).items.map(i => i.name).join('|');
  assert.equal(a, b);
});

ok('C 模式未接通时不伪造结果', () => {
  assert.throws(() => Engine.generate(civs[0].civ, { type: Object.keys(civs[0].civ.rules)[0], mode: 'ai' }), /AI 辅助模式未配置/);
});

ok('结果带依据、词池与可信度', () => {
  for (const { civ } of civs) {
    const type = Object.keys(civ.rules)[0];
    for (const item of Engine.generate(civ, { type, count: 3, seed: 6 }).items) {
      assert(item.rationale && item.slots.length && item.confidence);
      assert(item.slots.every(s => s.pool));
    }
  }
});

console.log('namegen-engine 通过 ' + passed);
