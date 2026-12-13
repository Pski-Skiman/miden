/* 概率抽奖机引擎：可自定义稀有度、权重、保底与奖池条目；纯函数，便于单测。 */
(function (root) {
  'use strict';

  function mulberry32(seed) {
    let a = seed >>> 0;
    const next = function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      let t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
    next.state = () => a >>> 0;
    return next;
  }

  const DEFAULT_POOL = [
    { id: 'C', name: 'C', rate: 30, pity: 0, color: '#8f9aa8', items: ['寻常物'] },
    { id: 'B', name: 'B', rate: 25, pity: 0, color: '#6fa8c8', items: ['可用之物'] },
    { id: 'A', name: 'A', rate: 20, pity: 0, color: '#7fc2a0', items: ['少见之物'] },
    { id: 'S', name: 'S', rate: 15, pity: 10, color: '#f0c671', items: ['稀有之物'] },
    { id: 'SS', name: 'SS', rate: 8, pity: 25, color: '#e0915a', items: ['传说之物'] },
    { id: 'SSS', name: 'SSS', rate: 2, pity: 50, color: '#e05a6b', items: ['界律之物'] },
  ];

  function normalize(rows) {
    const list = rows.map((r, i) => ({
      id: String(r.id || r.name || 'R' + i),
      name: String(r.name || r.id || 'R' + i),
      rate: Math.max(0, Number(r.rate) || 0),
      pity: Math.max(0, Math.floor(Number(r.pity) || 0)),
      color: r.color || '#9aa4b2',
      items: (r.items && r.items.length ? r.items : [String(r.name || '奖励')]).map(String).filter(Boolean),
    }));
    const total = list.reduce((s, r) => s + r.rate, 0);
    list.forEach(r => { r.weight = total > 0 ? r.rate / total : 1 / list.length; });
    return list;
  }

  function createRunner(rows, options = {}) {
    const pool = normalize(rows);
    if (!pool.length) throw Error('奖池不能为空');
    const mode = options.mode === 'book' ? 'book' : 'generic';
    const rank = id => ['C','B','A','S','SS','SSS'].indexOf(id);
    if (mode === 'book' && pool.some(p => rank(p.id) < 0)) throw Error('工程模式使用 C 至 SSS 固定稀有度');
    let seed = options.seed == null ? Math.floor(Math.random() * 1e9) : Number(options.seed) >>> 0;
    let rng = mulberry32(seed);
    let counters = pool.map(() => 0);
    const history = [];
    const stats = new Map(pool.map(p => [p.id, 0]));
    let total = 0;

    let forcedDraw = false;
    function pickRarity() {
      // 保底优先：谁的“下一次就是保底”最稀有，谁先触发
      let forced = -1;
      pool.forEach((p, i) => {
        if (!p.pity) return;
        if (counters[i] + 1 >= p.pity && (forced < 0 || (mode === 'book' ? rank(p.id) > rank(pool[forced].id) : p.weight < pool[forced].weight))) forced = i;
      });
      forcedDraw = forced >= 0;
      if (forcedDraw) return forced;
      const roll = rng();
      let acc = 0;
      for (let i = 0; i < pool.length; i++) {
        acc += pool[i].weight;
        if (roll < acc) return i;
      }
      return pool.length - 1;
    }

    function drawOnce() {
      const index = pickRarity();
      const rarity = pool[index];
      const item = rarity.items[Math.floor(rng() * rarity.items.length) % rarity.items.length];
      counters = counters.map((c, i) => (i === index ? 0 : (mode === 'book' && forcedDraw ? c : (pool[i].pity ? c + 1 : 0))));
      total += 1;
      stats.set(rarity.id, (stats.get(rarity.id) || 0) + 1);
      const record = { n: total, rarity: rarity.id, name: rarity.name, item, color: rarity.color, forced: forcedDraw };
      history.push(record);
      if (history.length > 2000) history.shift();
      return record;
    }

    function draw(count = 1) {
      const out = [];
      for (let i = 0; i < Math.max(1, Math.min(1000, Number(count) || 1)); i++) out.push(drawOnce());
      return out;
    }

    if (options.snapshot) {
      const s = options.snapshot;
      if (s.version !== 1 || s.mode !== mode || JSON.stringify(s.pool) !== JSON.stringify(pool) || !Number.isSafeInteger(s.total) || s.total < 0 || !Array.isArray(s.counters) || s.counters.length !== pool.length || s.counters.some(c => !Number.isSafeInteger(c) || c < 0) || !Number.isInteger(s.rngState) || !Array.isArray(s.history) || !Array.isArray(s.actual) || s.actual.length !== pool.length || s.actual.some(c => !Number.isSafeInteger(c) || c < 0) || s.actual.reduce((a,b)=>a+b,0) !== s.total) throw Error('抽奖快照无效或规则不一致');
      seed = s.seed >>> 0; rng = mulberry32(s.rngState); total = s.total; counters = [...s.counters];
      pool.forEach((p,i) => stats.set(p.id,s.actual[i])); history.push(...s.history.slice(-2000));
    }
    return {
      pool,
      draw,
      snapshot() { return {version:1,mode,pool,seed,rngState:rng.state(),total,counters:[...counters],actual:pool.map(p=>stats.get(p.id)),history:[...history]}; },
      get seed() { return seed; },
      get total() { return total; },
      get counters() { return [...counters]; },
      get history() { return [...history]; },
      stats() {
        return pool.map(p => ({
          id: p.id, name: p.name, rate: p.weight,
          expected: total * p.weight,
          actual: stats.get(p.id) || 0,
          actualRate: total ? (stats.get(p.id) || 0) / total : 0,
          pity: p.pity, counter: counters[pool.indexOf(p)],
        }));
      },
      reset(newSeed) {
        seed = newSeed == null ? Math.floor(Math.random() * 1e9) : Number(newSeed) >>> 0;
        rng = mulberry32(seed);
        counters = pool.map(() => 0);
        history.length = 0;
        stats.clear(); pool.forEach(p => stats.set(p.id, 0));
        total = 0;
      },
    };
  }

  root.SkimanGacha = { DEFAULT_POOL, normalize, createRunner, mulberry32 };
})(typeof window !== 'undefined' ? window : globalThis);

if (typeof module !== 'undefined') module.exports = SkimanGacha;
