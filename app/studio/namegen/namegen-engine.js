/* 多文明取名引擎（纯函数，可在 Node 与浏览器中运行）。
 *
 * 数据模型：
 *   civ = { id, name, lexicon: {pool: {entries:[string|{w,cn,meaning,confidence,source}], confidence, source}},
 *           historical: [{name, original, category, era, meaning, source, confidence}],
 *           famous: [string], rules: {type: [ {id, template:[{pool,count?,index?}], filters:{gender,role,era,style}, note} ]} }
 *
 * 生成结果：
 *   { name, cn, translit, civ, type, mode, confidence, rationale, slots:[{pool,w,cn,meaning,confidence,source}] }
 */
(function (root) {
  'use strict';

  const TYPES = {
    person: '人物', country: '国家 / 政体', place: '地理', org: '组织',
    deity: '神明 / 宗教', item: '装备 / 物品', skill: '技能 / 术法', monster: '怪物 / 妖兽',
  };
  const MODES = {
    historical: 'A · 历史名称参考',
    rules: 'B · 历史规则创作',
    ai: 'C · AI 辅助（需配置模型）',
  };

  function hashSeed(value) {
    let h = 2166136261 >>> 0;
    const text = String(value);
    for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function mulberry32(seed) {
    let a = seed >>> 0;
    return () => {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      let t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  function normalizeEntry(entry, pool) {
    if (typeof entry === 'string') {
      return { w: entry, cn: entry, meaning: '', confidence: pool.confidence || '通识·待核对', source: pool.source || '' };
    }
    return {
      w: String(entry.w ?? entry.value ?? ''),
      cn: String(entry.cn ?? entry.w ?? ''),
      meaning: String(entry.meaning ?? ''),
      confidence: entry.confidence || pool.confidence || '通识·待核对',
      source: entry.source || pool.source || '',
    };
  }

  function poolsOf(civ) {
    const out = {};
    for (const [name, pool] of Object.entries(civ.lexicon || {})) {
      out[name] = (pool.entries || []).map(e => normalizeEntry(e, pool)).filter(e => e.w);
    }
    return out;
  }

  function ruleMatches(rule, filters) {
    const f = rule.filters || {};
    const wanted = filters || {};
    if (wanted.gender) {
      if (wanted.gender === 'neutral') {
        if (f.gender && f.gender !== 'any' && f.gender !== 'neutral') return false;
      } else if (f.gender && f.gender !== 'any' && f.gender !== wanted.gender) {
        return false;
      }
    }
    if (wanted.role && Array.isArray(f.role) && f.role.length && !f.role.includes(wanted.role)) return false;
    if (wanted.era && Array.isArray(f.era) && f.era.length && !f.era.includes(wanted.era)) return false;
    if (wanted.style && Array.isArray(f.style) && f.style.length && !f.style.includes(wanted.style)) return false;
    return true;
  }

  /** 选择模板：优先更具体的规则（性别匹配优先），同优先级随机 */
  function pickRule(civ, type, filters, rng) {
    const all = (civ.rules && civ.rules[type]) || [];
    const candidates = all.filter(rule => ruleMatches(rule, filters));
    if (!candidates.length) return null;
    const scored = candidates.map(rule => {
      const f = rule.filters || {};
      let score = 0;
      if (f.gender && f.gender !== 'any') score += 2;
      if (Array.isArray(f.role) && f.role.length) score += 1;
      return { rule, score };
    });
    const best = Math.max(...scored.map(s => s.score));
    const top = scored.filter(s => s.score === best).map(s => s.rule);
    return top[Math.floor(rng() * top.length)];
  }

  function build(civ, type, filters, rng, options) {
    const pools = poolsOf(civ);
    const rule = pickRule(civ, type, filters, rng);
    if (!rule) return null;
    const locks = options.locks || [];
    const slots = [];
    rule.template.forEach((segment, index) => {
      if (segment.literal) {
        slots.push({ pool: 'literal', w: segment.literal, cn: segment.literal, meaning: '', confidence: '格式', source: '' });
        return;
      }
      const pool = pools[segment.pool];
      if (!pool || !pool.length) return;
      const lock = locks.find(l => l.slot === index || (l.pool && l.pool === segment.pool));
      const count = Math.max(1, Math.min(4, Number(segment.count) || 1));
      for (let i = 0; i < count; i++) {
        if (i === 0 && lock && lock.value) {
          slots.push({ pool: segment.pool, w: String(lock.value), cn: String(lock.value), meaning: '', confidence: '用户锁定', source: '' });
          continue;
        }
        const entry = segment.index != null ? pool[Number(segment.index) % pool.length] : pool[Math.floor(rng() * pool.length)];
        slots.push({ pool: segment.pool, ...entry });
      }
    });
    if (!slots.length) return null;
    const name = slots.map(s => s.w).join('');
    const cn = slots.map(s => s.cn || s.w).join('');
    const confidences = slots.map(s => s.confidence).filter(Boolean);
    const confidence = confidences.includes('用户锁定') && confidences.length === 1 ? '用户锁定'
      : confidences.some(c => c.includes('待核对')) ? '通识·待核对'
        : confidences[0] || '推测';
    return { name, cn, slots, rule, confidence };
  }

  function generate(civ, input, options) {
    const opts = Object.assign({ type: 'person', count: 12, mode: 'rules', filters: {}, locks: [], excludes: [], avoidFamous: true, usedInProject: 0 }, input || {});
    const seed = opts.seed == null ? Math.floor(Math.random() * 1e9) : Number(opts.seed) >>> 0;
    const rng = mulberry32(seed);
    const type = opts.type;
    const mode = opts.mode || 'rules';

    if (mode === 'ai') {
      const error = new Error('AI 辅助模式未配置：当前平台没有可用的模型服务，A/B 两种离线模式照常可用。');
      error.code = 'AI_UNAVAILABLE';
      throw error;
    }

    if (mode === 'historical') {
      const pool = (civ.historical || []).filter(item => !opts.type || !item.category || item.category === type || type === 'person');
      const names = [];
      const seen = new Set();
      for (let guard = 0; guard < 400 && names.length < Math.min(200, opts.count); guard++) {
        const item = pool[Math.floor(rng() * pool.length)];
        if (!item) break;
        if (seen.has(item.name) || (opts.excludes || []).includes(item.name)) continue;
        seen.add(item.name);
        names.push({
          name: item.name,
          original: item.original && item.original !== item.name ? item.original : '',
          cn: item.name,
          civ: civ.id,
          civName: civ.name,
          type: item.category || type,
          mode: 'historical',
          confidence: item.confidence || '史实',
          meaning: item.meaning || '',
          rationale: '历史名称：' + (item.source || '来源未标注'),
          source: item.source || '',
          slots: [],
        });
      }
      return { seed, mode, civ: civ.id, type, items: names };
    }

    const famous = opts.avoidFamous === false ? [] : (civ.famous || []).map(n => n.toLowerCase());
    const historicalNames = new Set((civ.historical || []).map(item => String(item.name || '').toLowerCase()));
    const excludes = new Set((opts.excludes || []).map(n => String(n).toLowerCase()));
    const out = [];
    const seen = new Set();
    for (let guard = 0; guard < Math.max(600, opts.count * 80) && out.length < Math.min(200, opts.count); guard++) {
      const built = build(civ, type, opts.filters || {}, rng, opts);
      if (!built) break;
      const plain = built.name.replace(/\s+/g, ' ');
      const lower = plain.toLowerCase();
      if (seen.has(lower) || excludes.has(lower)) continue;
      if (historicalNames.has(lower)) continue;          // 规则创作不直接复制资料里的史实名
      if (famous.some(f => f && lower.includes(f))) continue;
      if (famous.includes(lower)) continue;
      seen.add(lower);
      out.push({
        name: plain,
        cn: built.cn,
        civ: civ.id,
        civName: civ.name,
        type,
        mode: 'rules',
        confidence: built.confidence,
        meaning: built.slots.map(s => s.meaning).filter(Boolean).join('；'),
        rationale: (built.rule.note || '按该文明的命名结构组合') + '：' + built.slots.map(s => `${s.pool}「${s.w}」${s.meaning ? '（' + s.meaning + '）' : ''}`).join(' + '),
        ruleId: built.rule.id,
        slots: built.slots.map(s => ({ pool: s.pool, w: s.w, cn: s.cn, meaning: s.meaning, confidence: s.confidence, source: s.source })),
        source: [...new Set(built.slots.map(s => s.source).filter(Boolean))].join('；'),
        sourceCount: opts.usedInProject || 0,
      });
    }
    return { seed, mode, civ: civ.id, type, items: out };
  }

  /** 校验一份文明数据的结构，返回问题列表（供导入与测试使用） */
  function validateCiv(civ) {
    const problems = [];
    if (!civ || typeof civ !== 'object') return ['文明数据不是对象'];
    if (!civ.id) problems.push('缺少 id');
    if (!civ.lexicon || !Object.keys(civ.lexicon).length) problems.push('缺少 lexicon');
    for (const [name, pool] of Object.entries(civ.lexicon || {})) {
      if (!Array.isArray(pool.entries) || !pool.entries.length) problems.push(`词池 ${name} 没有 entries`);
      for (const entry of pool.entries || []) {
        if (typeof entry === 'string') continue;
        if (!entry.w) problems.push(`词池 ${name} 有条目缺少 w`);
        if (!entry.confidence && !pool.confidence) problems.push(`词池 ${name} 条目缺少 confidence（应标「通识·待核对」或「史实」等）`);
      }
    }
    for (const [type, rules] of Object.entries(civ.rules || {})) {
      if (!TYPES[type]) problems.push(`未知名称类型 ${type}`);
      if (!Array.isArray(rules) || !rules.length) problems.push(`类型 ${type} 没有规则`);
      for (const rule of rules || []) {
        if (!rule.id) problems.push(`类型 ${type} 有规则缺少 id`);
        if (!rule.template || !rule.template.length) problems.push(`规则 ${rule.id} 缺少 template`);
        for (const segment of rule.template || []) {
          if (segment.literal) continue;
          if (!civ.lexicon[segment.pool]) problems.push(`规则 ${rule.id} 引用了不存在的词池 ${segment.pool}`);
        }
      }
    }
    for (const item of civ.historical || []) {
      if (!item.name) problems.push('历史名称缺少 name');
      if (!item.source) problems.push(`历史名称 ${item.name} 缺少来源（不允许无出处的史实条目）`);
    }
    return problems;
  }

  root.SkimanNamegen = { TYPES, MODES, generate, validateCiv, hashSeed, mulberry32, poolsOf };
  if (typeof module !== 'undefined') module.exports = root.SkimanNamegen;
})(typeof window !== 'undefined' ? window : globalThis);
