/* 抽奖机引擎单测：概率归一、保底、统计、自定义奖池、可复现。 */
const assert = require('node:assert/strict');
const Gacha = require('../app/studio/gacha.js');

let passed = 0;
function ok(name, fn) { fn(); passed += 1; console.log('  ✓', name); }

ok('权重归一成概率', () => {
  const pool = Gacha.normalize([{ name: 'A', rate: 1 }, { name: 'B', rate: 3 }]);
  assert.equal(pool.length, 2);
  assert(Math.abs(pool[0].weight - 0.25) < 1e-9);
  assert(Math.abs(pool[1].weight - 0.75) < 1e-9);
});

ok('同一 seed 抽奖序列一致', () => {
  const a = Gacha.createRunner(Gacha.DEFAULT_POOL, { seed: 99 }).draw(12).map(d => d.name + d.item);
  const b = Gacha.createRunner(Gacha.DEFAULT_POOL, { seed: 99 }).draw(12).map(d => d.name + d.item);
  assert.deepEqual(a, b);
});

ok('无保底池：大样本概率接近权重（±2%）', () => {
  const pool = Gacha.DEFAULT_POOL.map(row => ({ ...row, pity: 0 }));
  const runner = Gacha.createRunner(pool, { seed: 2026 });
  for (let i = 0; i < 20; i++) runner.draw(1000); // draw() 单次上限 1000
  for (const row of runner.stats()) {
    assert(Math.abs(row.actualRate - row.rate) < 0.02, row.name + ' 偏差过大：' + row.actualRate.toFixed(3) + ' vs ' + row.rate.toFixed(3));
  }
});

ok('保底：每 10 抽内必出 S 及以上', () => {
  const runner = Gacha.createRunner(Gacha.DEFAULT_POOL, { seed: 5 });
  let sinceHigh = 0;
  for (let i = 1; i <= 500; i++) {
    const draw = runner.draw(1)[0];
    sinceHigh += 1;
    if (['S', 'SS', 'SSS'].includes(draw.name)) sinceHigh = 0;
    assert(sinceHigh <= 10, '第 ' + i + ' 抽已连续 ' + sinceHigh + ' 抽没有 S 及以上');
  }
});

ok('SSS 保底 50 抽内必出', () => {
  const runner = Gacha.createRunner(Gacha.DEFAULT_POOL, { seed: 11 });
  let sinceSSS = 0;
  for (let i = 1; i <= 300; i++) {
    const draw = runner.draw(1)[0];
    sinceSSS += 1;
    if (draw.name === 'SSS') sinceSSS = 0;
    assert(sinceSSS <= 50, '第 ' + i + ' 抽已连续 ' + sinceSSS + ' 抽没有 SSS');
  }
});

ok('自定义奖池条目生效', () => {
  const runner = Gacha.createRunner([{ name: '测试', rate: 100, pity: 0, items: ['甲', '乙'] }], { seed: 1 });
  const items = new Set(runner.draw(200).map(d => d.item));
  assert.deepEqual([...items].sort(), ['乙', '甲'].sort());
});

ok('统计与重置', () => {
  const runner = Gacha.createRunner(Gacha.DEFAULT_POOL, { seed: 3 });
  runner.draw(30);
  assert.equal(runner.total, 30);
  assert(runner.stats().every(row => row.counter >= 0));
  runner.reset(8);
  assert.equal(runner.total, 0);
  assert.equal(runner.history.length, 0);
  assert(runner.stats().every(row => row.actual === 0));
  assert.equal(runner.seed, 8);
});

ok('单抽次数上限保护', () => {
  const runner = Gacha.createRunner(Gacha.DEFAULT_POOL, { seed: 1 });
  assert.equal(runner.draw(0).length, 1);
  assert.equal(runner.draw(99999).length, 1000);
});

console.log('gacha 通过 ' + passed);
