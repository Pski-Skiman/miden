/* 取名器引擎：按类别 + 风格 + 约束生成名字。纯函数，便于单测；UI 在 tools-page.js。 */
(function (root) {
  'use strict';

  const S = {
    cnSurname: ['沈', '余', '陆', '顾', '谢', '江', '温', '宁', '裴', '霍', '周', '唐', '许', '孟', '祁', '傅', '程', '闻', '薛', '商', '卫', '荀'],
    cnDoubleSurname: ['上官', '司徒', '欧阳', '夏侯', '端木', '呼延', '慕容', '独孤', '长孙', '南宫', '申屠', '皇甫'],
    cnMale: ['澈', '珩', '翊', '煜', '骁', '琰', '屿', '湛', '砚', '逍', '祁', '峥', '澈', '临', '彻', '野', '霄', '朔', '弈', '衍'],
    cnFemale: ['昭', '绾', '棠', '岚', '泠', '霁', '萱', '禾', '苓', '栖', '筝', '芜', '妤', '湄', '珑', '知', '予', '昀', '晚', '眠'],
    cnNeutral: ['言', '川', '归', '南', '岚', '序', '栖', '白', '一', '临', '澜', '澈', '季', '元', '舟', '陌', '溪', '聿', '雪', '青'],
    westFirst: ['艾', '奥', '伊', '塞', '维', '洛', '兰', '诺', '瑟', '德', '卡', '玫', '菲', '莉', '安', '佛', '凯', '蒂'],
    westMid: ['伦', '瑞', '林', '德', '维', '兰', '斯', '拉', '诺', '米'],
    westTail: ['安', '尔', '恩', '娅', '斯', '德', '林', '娜', '亚', '丝', '顿', '文'],
    placeRoot: ['云', '岚', '澜', '朔', '霜', '镜', '沉', '断', '合', '翠', '铁', '曙', '庭', '中', '雾', '赤', '苍', '长', '幽', '沧'],
    placeSuffix: ['洲', '岛', '群岛', '海峡', '海湾', '海', '河', '江', '高原', '山脉', '谷', '关', '港', '城', '原', '岭', '盆地', '荒漠', '列岛', '台地'],
    countryRoot: ['晟', '庭', '汐', '安', '兰', '林', '洛', '萨', '昭', '幽', '澜', '泰', '斯', '瑞', '尔', '德'],
    countryPrefix: ['大', '新', '西', '东', '北', '南', '海', '霜', '苍', '高'],
    countrySuffix: ['国', '王国', '汗国', '海国', '诸邦', '帝国', '联盟', '公国', '城邦'],
    factionRoot: ['青', '黑', '白', '赤', '玄', '苍', '九', '天', '渊', '月', '血', '星', '无', '孤', '烬', '潮'],
    factionSuffix: ['门', '宗', '阁', '堂', '会', '盟', '家', '殿', '司', '教', '帮', '坊', '阁'],
    skillPrefix: ['断', '听', '逐', '镇', '燃', '溯', '锁', '引', '照', '焚', '眠', '回', '叠'],
    skillSuffix: ['式', '诀', '印', '阵', '斩', '术', '律', '章', '诀', '符', '咒', '势'],
    weaponMaterial: ['玄铁', '寒铁', '星砂', '沉香', '白骨', '磷', '陨', '霜', '界', '镜'],
    weaponForm: ['剑', '刀', '枪', '弓', '佩', '铃', '灯', '扇', '甲', '簪', '环'],
    weaponTag: ['断潮', '听霜', '无咎', '不归', '长明', '沉月', '止水', '留云'],
    monsterShape: ['蛛', '兽', '蛟', '雀', '藤', '傀', '鲸', '虫', '鹿', '狼', '鸦', '蝶'],
    monsterTag: ['雾', '沼', '岩', '骨', '烬', '潮', '霜', '影', '血', '幽'],
    itemBase: ['铜钱', '旅行笔记', '罗盘', '定海锚', '引魂香', '守夜灯', '护身符', '水晶核', '古碑拓本', '石门钥匙'],
    ghostA: ['幽', '阴', '葬', '枯', '鬼', '夜', '冥'],
    ghostB: ['都', '渡', '川', '渊', '岭', '祠', '市', '巷'],
    grassA: ['朔', '狼', '草', '毡', '马', '鹰', '汗', '苍'],
    grassB: ['庭', '原', '骑', '帐', '狼', '鹰', '部', '孙'],
    seaA: ['沧', '澜', '珊', '潮', '汐', '鲸', '礁', '渊'],
    seaB: ['海', '国', '邦', '岛', '庭', '港', '湾', '汐'],
    sysA: ['风', '光', '月', '火', '冰', '梦', '星', '影'],
    sysB: ['印', '符', '章', '式', '卷', '阵', '环', '谱'],
  };

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      let t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  const pick = (rng, list) => list[Math.floor(rng() * list.length) % list.length];
  const pickN = (rng, list, n) => {
    const pool = [...list], out = [];
    for (let i = 0; i < n && pool.length; i++) out.push(pool.splice(Math.floor(rng() * pool.length), 1)[0]);
    return out;
  };

  const STYLES = {
    cn: { label: '中式 · 现世' },
    ancient: { label: '中式 · 古风' },
    west: { label: '西式' },
    grass: { label: '草原风格' },
    sea: { label: '海洋风格' },
    ghost: { label: '幽冥风格' },
    sys: { label: '法术与系统' },
  };

  const CATEGORIES = {
    person: { label: '人物', options: ['gender', 'length', 'surname'] },
    place: { label: '地点', options: ['length'] },
    country: { label: '国家', options: ['length'] },
    faction: { label: '势力 / 组织', options: ['length'] },
    skill: { label: '招式 / 术式', options: ['length'] },
    weapon: { label: '装备', options: ['length'] },
    monster: { label: '怪物', options: ['length'] },
    item: { label: '道具', options: ['length'] },
  };

  function personName(rng, { style, gender, length, surname }) {
    let head = '';
    if (surname === 'single') head = pick(rng, S.cnSurname);
    else if (surname === 'double') head = pick(rng, S.cnDoubleSurname);
    const chars = gender === 'female' ? S.cnFemale : gender === 'male' ? S.cnMale : S.cnNeutral;
    if (style === 'west') {
      const parts = [pick(rng, S.westFirst)];
      if (length !== '1') parts.push(pick(rng, S.westMid));
      parts.push(pick(rng, S.westTail));
      return parts.join('');
    }
    const size = length === '1' ? 1 : 2;
    return head + pickN(rng, chars, size).join('');
  }

  function compose(rng, style, prefixPool, suffixPool, length) {
    const a = style === 'grass' ? pick(rng, S.grassA) : style === 'sea' ? pick(rng, S.seaA) : style === 'ghost' ? pick(rng, S.ghostA) : style === 'sys' ? pick(rng, S.sysA) : pick(rng, prefixPool);
    const b = style === 'grass' ? pick(rng, S.grassB) : style === 'sea' ? pick(rng, S.seaB) : style === 'ghost' ? pick(rng, S.ghostB) : style === 'sys' ? pick(rng, S.sysB) : null;
    const tail = pick(rng, suffixPool);
    if (length === '1') return a + tail;
    if (b) return a + b + tail;
    return pick(rng, prefixPool) + a + tail;
  }

  function generate(input = {}) {
    const o = Object.assign({ category: 'person', style: 'cn', gender: 'neutral', length: '2', surname: 'single', count: 12 }, input);
    const seed = o.seed == null ? Math.floor(Math.random() * 1e9) : Number(o.seed) >>> 0;
    const rng = mulberry32(seed);
    const exclude = new Set(o.exclude || []);
    const out = [];
    const keyword = (o.keywords || '').trim();
    let guard = 0;
    while (out.length < Math.min(200, Math.max(1, Number(o.count) || 12)) && guard++ < 4000) {
      let name;
      switch (o.category) {
        case 'person': name = personName(rng, o); break;
        case 'place': name = compose(rng, o.style, S.placeRoot, S.placeSuffix, o.length); break;
        case 'country': name = compose(rng, o.style, S.countryRoot, S.countrySuffix, o.length); break;
        case 'faction': name = compose(rng, o.style, S.factionRoot, S.factionSuffix, o.length); break;
        case 'skill': name = pick(rng, S.skillPrefix) + pick(rng, S.skillSuffix); break;
        case 'weapon': name = pick(rng, S.weaponMaterial) + pick(rng, S.weaponForm) + (o.length === '1' ? '' : '·' + pick(rng, S.weaponTag)); break;
        case 'monster': name = pick(rng, S.monsterTag) + pick(rng, S.monsterShape); break;
        case 'item': name = pick(rng, S.itemBase) + (o.length === '1' ? '' : '·' + pick(rng, S.weaponTag)); break;
        default: name = personName(rng, o);
      }
      if (keyword && !name.includes(keyword)) continue;
      if (exclude.has(name) || out.includes(name)) continue;
      out.push(name);
    }
    return { seed, style: o.style, category: o.category, names: out };
  }

  root.SkimanNameMaker = { generate, STYLES, CATEGORIES, mulberry32 };
})(typeof window !== 'undefined' ? window : globalThis);

if (typeof module !== 'undefined') module.exports = SkimanNameMaker;
