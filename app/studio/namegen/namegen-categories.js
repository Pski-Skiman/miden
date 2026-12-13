/* 非人物类取名：地点 / 势力 / 招式 / 装备 / 怪物 / 道具。
 * 设计参考阅文《作家助手》快速取名的分类与选项（左侧类别、文化源、子类型、数量），
 * 但生成完全本地：用文明资料里的构词语素 + 通用通名后缀组合，可复现、可过滤，不联网。
 */
(function (root) {
  'use strict';
  const EAST_CIVS = new Set(['han', 'japanese', 'mongol', 'indian']);
  const OCEAN_CIVS = new Set(['malay', 'polynesian']);

  const ADJ_EAST = ['玄', '青', '赤', '白', '素', '幽', '紫', '金', '银', '苍', '墨', '碧', '朱', '霜', '流云', '惊雷', '寒霜', '离火', '太虚', '九幽', '长风', '孤月', '千山', '飞星', '沉云', '沧澜'];
  const ADJ_WEST = ['苍', '银', '黑', '赤', '白', '金', '灰', '霜', '血', '暗', '光辉', '晨曦', '暮色', '风暴', '雷霆', '寒铁', '秘银', '古老', '禁忌', '虚空'];
  const EAST = {
    place: ['城', '关', '谷', '岭', '湖', '渡', '州', '府', '村', '港', '岛', '渊', '林', '原', '峰', '泽', '丘', '川', '塞'],
    org: ['宗', '门', '派', '阁', '教', '盟', '帮', '会', '殿', '楼', '堂', '山庄', '书院', '商会'],
    skill: ['剑法', '刀法', '掌法', '拳法', '指法', '步法', '身法', '心法', '阵法', '秘术', '真诀', '神功'],
    weapon: ['剑', '刀', '枪', '矛', '斧', '弓', '锤', '鞭', '棍', '匕首', '钺'],
    armor: ['甲', '盔', '盾', '靴', '护腕', '战袍', '披风'],
    charm: ['珠', '印', '幡', '塔', '鼎', '镜', '符', '尺', '环', '葫芦'],
    monster: ['龙', '兽', '妖', '鬼', '蛟', '鹏', '蛇', '蛛', '狼', '虎', '狐', '鹰'],
    treasure: ['图谱', '残卷', '秘宝', '古匣', '灵匣', '宝鉴'],
    herb: ['花', '草', '果', '参', '石', '晶', '髓', '玉', '芝', '莲', '藤', '苔'],
    pill: ['丹', '丸', '散', '膏', '露'],
  };
  const WEST = {
    place: ['堡', '港', '镇', '郡', '王城', '要塞', '海湾', '森林', '山脉', '平原', '修道院', '海峡', '角'],
    org: ['骑士团', '公会', '教团', '王庭', '议会', '家族', '商会', '军团', '修会', '同盟', '兄弟会'],
    skill: ['咒术', '仪式', '战技', '圣言', '咏唱', '秘法', '剑技', '奥术', '祷言'],
    weapon: ['长剑', '短剑', '战斧', '长枪', '战锤', '猎弓', '匕首', '骑枪'],
    armor: ['铠甲', '头盔', '盾', '战靴', '护腕', '披风', '胸甲'],
    charm: ['护符', '指环', '权杖', '水晶', '圣物', '魔典', '令牌'],
    monster: ['兽', '龙', '魔', '巨怪', '守望者', '猎手', '腐尸', '元素'],
    treasure: ['遗物', '秘典', '圣器', '古匣', '护符'],
    herb: ['草', '花', '根', '晶', '髓', '苔'],
    pill: ['药剂', '药水', '霭剂', '酊'],
  };
  const CATEGORIES = [
    { id: 'person', name: '人物', label: '人物' },
    { id: 'place', name: '地点', label: '地点' },
    { id: 'org', name: '势力', label: '势力 / 组织' },
    { id: 'skill', name: 'skill', label: '招式 / 功法' },
    { id: 'equipment', name: '装备', label: '装备' },
    { id: 'monster', name: '怪物', label: '怪物' },
    { id: 'item', name: '道具', label: '道具' },
  ];
  CATEGORIES[3].label = '招式 / 功法';
  const SUBTYPES = {
    skill: [['martial', '武功'], ['cultivation', '修真'], ['magic', '魔法']],
    equipment: [['weapon', '冷兵器'], ['armor', '护具'], ['charm', '法宝']],
    monster: [['beast', '东方妖兽'], ['western', '西方怪物']],
    item: [['herb', '天材地宝'], ['pill', '丹药'], ['treasure', '奇物']],
    place: [['settlement', '城镇'], ['landmark', '山河']],
    org: [['sect', '门派'], ['state', '王庭 / 政体']],
  };

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function pick(list, random) { return list[Math.floor(random() * list.length) % list.length]; }
  function unique(list) { return [...new Set(list.filter(Boolean))]; }
  function chars(civ, key) {
    const entries = civ && civ.lexicon && civ.lexicon[key] && civ.lexicon[key].entries;
    return entries ? entries.map(e => e.cn || e.w).filter(v => typeof v === 'string' && v.length <= 4) : [];
  }
  function orient(civ) {
    const id = civ && civ.id;
    if (EAST_CIVS.has(id)) return 'east';
    if (OCEAN_CIVS.has(id)) return 'east';
    return 'west';
  }
  function prefixPool(civ, category, random) {
    const specific = { item: 'itemChar', skill: 'skillChar', monster: 'monsterStem', org: 'orgChar', place: 'placeStem' }[category];
    const nameChars = unique(chars(civ, 'nameChar')).filter(v => v.length === 1);
    if (specific) {
      const list = unique(chars(civ, specific)).filter(v => v.length <= 4);
      if (list.length >= 6) return [pick(list, random)];
      const extras = [];
      for (let i = 0; i < 6 && nameChars.length >= 2; i += 1) extras.push(pick(nameChars, random) + pick(nameChars, random));
      extras.push(...(orient(civ) === 'east' ? ADJ_EAST : ADJ_WEST).slice(0, 6));
      const merged = unique([...list, ...extras]);
      if (merged.length) return [pick(merged, random)];
    }

    const stems = unique([...chars(civ, 'placeStem'), ...chars(civ, 'stateStem')]).filter(v => v.length <= 3);
    const parts = [];
    if (nameChars.length >= 2) parts.push(pick(nameChars, random) + pick(nameChars, random));
    if (stems.length) parts.push(pick(stems, random));
    parts.push(pick(orient(civ) === 'east' ? ADJ_EAST : ADJ_WEST, random));
    return unique(parts);
  }
  function tails(civ, category, orientKind, subtype) {
    const keys = category === 'org' ? ['orgTail']
      : category === 'place' ? ['placeTail']
      : category === 'item' ? ['itemTail', subtype + 'Tail']
      : category === 'skill' ? ['skillTail', subtype + 'Tail']
      : category === 'monster' ? ['monsterTail']
      : category === 'equipment' ? [subtype + 'Tail']
      : [];
    const lexiconTail = keys.flatMap(key => chars(civ, key));
    const generic = (orientKind === 'east' ? EAST : WEST)[category] || [];
    if (subtype === 'weapon' || subtype === 'armor' || subtype === 'charm' || subtype === 'herb' || subtype === 'pill' || subtype === 'treasure') {
      return unique([...((orientKind === 'east' ? EAST : WEST)[subtype] || []), ...chars(civ, subtype + 'Tail')]);
    }
    return unique([...generic, ...lexiconTail]);
  }

  function generate(civ, category, options) {
    options = options || {};
    const count = Math.max(1, Math.min(200, Number(options.count) || 20));
    const subtype = options.subtype || { equipment: 'weapon', item: 'herb', skill: 'martial', monster: 'beast' }[category] || '';
    const random = mulberry32(Number(options.seed) || (Date.now() % 1000000007));
    if (!civ) return [];
    if (category === 'person') return [];
    const kind = orient(civ);
    const pool = tails(civ, category, kind, subtype);
    const names = [];
    const used = new Set();
    let guard = 0;
    while (names.length < count && guard < count * 200) {
      guard += 1;
      const prefix = pick(prefixPool(civ, category, random), random);
      let tail = pick(pool, random);
      if (category === 'skill' && subtype === 'magic') tail = pick(kind === 'east' ? EAST.skill : WEST.skill, random);
      let name;
      if (category === 'place') name = prefix + tail;
      else if (category === 'org') name = prefix + tail + (/(盟|会|殿|阁|宗|门|派|教|团|楼|堂)$/.test(tail) ? '' : (random() < 0.25 ? pick(['盟', '会', '殿', '阁'], random) : ''));
      else if (category === 'skill') name = prefix + tail;
      else if (category === 'equipment') name = prefix + tail;
      else if (category === 'monster') name = prefix + tail;
      else name = prefix + tail;
      if (name.length < 2 || used.has(name)) continue;
      used.add(name);
      names.push({ name, category, subtype, source: '本地规则', civ: civ.id, note: '构词语素 + 通名后缀组合' });
    }
    return names;
  }

  function optionsFor(category) { return SUBTYPES[category] || []; }

  root.SkimanNamegenCategories = { CATEGORIES, SUBTYPES, optionsFor, generate, orient };
})(typeof window !== 'undefined' ? window : globalThis);
