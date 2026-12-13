/* 多文明取名器页面：数据来自 /namegen/data/*.json，规则引擎在 namegen/namegen-engine.js。 */
(function (root) {
  'use strict';
  const $ = s => document.querySelector(s);
  const $$ = s => [...document.querySelectorAll(s)];
  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = {
    get(k, d) { try { return JSON.parse(localStorage.getItem('skiman-namegen:' + k)) ?? d; } catch (_) { return d; } },
    set(k, v) { try { localStorage.setItem('skiman-namegen:' + k, JSON.stringify(v)); } catch (_) { } },
  };

  const S = {
    catalog: null, civs: new Map(), book: '', state: { favorites: [], history: [] },
    result: null, selected: null, favoritesOnly: false, search: '', exportKind: 'txt', ai: null, favoriteScope: 'project', category: 'person',
  };

  async function api(url, payload, signal) {
    const options = payload == null ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' } };
    if (signal) options.signal = signal;
    if (payload != null) {
      const boot = await fetch('/api/bootstrap').then(r => r.json());
      options.headers['X-Workspace-Token'] = boot.token;
      options.body = JSON.stringify(payload);
    }
    const response = await fetch(url, options);
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw Error(data.error || ('请求失败：' + response.status));
    return data;
  }

  async function loadCatalog() {
    const catalog = await api('/api/namegen/catalog');
    S.catalog = catalog;
    S.civs = new Map();
    const loadable = [...(catalog.civilizations || []).filter(c => c.status === 'ready'), ...(catalog.samples || [])];
    for (const civ of loadable) {
      if (!civ.dataFile) continue;
      try {
        const data = await api('/namegen/data/' + civ.dataFile);
        data.sample = !!civ.sample;
        S.civs.set(civ.id, data);
      } catch (error) { console.warn('文明数据加载失败', civ.id, error); }
    }
    return catalog;
  }

  function readyCivs() { return (S.catalog?.civilizations || []).filter(c => c.status === 'ready'); }
  function sampleCivs() { return (S.catalog?.samples || []); }
  function pendingCivs() { return (S.catalog?.civilizations || []).filter(c => c.status !== 'ready'); }
  function currentCiv() { return S.civs.get($('#namegenCiv').value) || null; }

  function optionsFor(type) {
    const civ = currentCiv();
    if (!civ) return [];
    return Object.entries(civ.rules || {})
      .filter(([, rules]) => rules.length)
      .map(([id]) => id);
  }

  function fillTypeOptions() {
    const civ = currentCiv();
    const types = civ ? Object.keys(civ.rules || {}) : [];
    const labels = { person: '人物', country: '国家 / 政体', place: '地理', org: '组织', deity: '神明 / 宗教', item: '装备 / 物品', skill: '技能 / 术法' };
    const keep = $('#namegenType').value;
    $('#namegenType').innerHTML = types.map(t => `<option value="${t}">${labels[t] || t}</option>`).join('') || '<option value="person">人物</option>';
    if (types.includes(keep)) $('#namegenType').value = keep;
  }

  function projectNames() {
    if (!S.book) return [];
    const names = [];
    for (const fav of S.state.favorites) names.push(fav.name);
    for (const item of S.state.history.slice(-200)) names.push(item.name);
    return [...new Set(names.filter(Boolean))];
  }

  function updateRoleHint() {
    const civ = currentCiv();
    const select = $('#namegenRole');
    if (!select) return;
    const hint = $('#namegenRoleHint');
    const notes = $('#namegenRoleNotes');
    const covered = !!(civ && civ.rolesCovered);
    select.disabled = !!civ && !covered;
    hint.textContent = covered ? '该文明资料覆盖阶层差异，可按身份筛选。'
      : '该文明资料未覆盖阶层差异，身份筛选暂不可用（只按通用规则生成）。';
    const list = (civ && civ.roleNotes) || [];
    notes.hidden = !list.length;
    notes.querySelector('ul').innerHTML = list.map(note => `<li>${esc(note)}</li>`).join('');
  }

  function applyAiStatus() {
    const radio = $$('input[name=ngMode][value=ai]')[0];
    if (!radio) return;
    if (S.ai && S.ai.available) {
      radio.disabled = false;
      radio.closest('label').classList.remove('disabled');
      radio.closest('label').title = S.ai.note || '';
    } else {
      radio.disabled = true;
      radio.closest('label').classList.add('disabled');
    }
  }

  function runGenerate(kind) {
    const civ = currentCiv();
    if (!civ) return toast('该文明资料尚未导入');
    if (S.category && S.category !== 'person') {
      const categories = root.SkimanNamegenCategories;
      if (!categories) return toast('分类取名模块未载入，请重启弥灯MIDEN');
      const count = Math.max(1, Math.min(200, Number($('#namegenCount').value) || 20));
      const subtype = $('#namegenSubtype') ? $('#namegenSubtype').value : '';
      const seed = $('#namegenSeed').value.trim() ? Number($('#namegenSeed').value.trim()) : undefined;
      const items = categories.generate(civ, S.category, { count, subtype, seed });
      S.result = { items: items.map(item => ({ ...item, name: item.name, meaning: item.note, confidence: '本地规则' })), category: S.category, civ: civ.id };
      S.selected = null;
      renderResults();
      $('#namegenMeta').textContent = `${civ.name} · ${categories.CATEGORIES.find(c => c.id === S.category)?.label || S.category} · 本地规则 ${items.length} 个`;
      return;
    }
    const type = $('#namegenType').value || 'person';
    const mode = $$('input[name=ngMode]').find(input => input.checked)?.value || 'historical';
    if (mode === 'ai') {
      toast(S.ai && S.ai.available ? '请在提示词面板点击「发送给 AI」。' : '请在设置 → AI API 配置 AI API Key。');
      return;
    }
    const count = Math.max(1, Math.min(200, Number($('#namegenCount').value) || 20));
    const locks = [];
    const lockText = $('#namegenLock').value.trim();
    if (lockText) locks.push({ slot: 0, value: lockText });
    const payload = {
      type, mode, count,
      seed: $('#namegenSeed').value.trim() ? Number($('#namegenSeed').value.trim()) : undefined,
      filters: {
        gender: $('#namegenGender').value,
        role: $('#namegenRole').value,
        style: $('#namegenStyle').value,
      },
      locks,
      excludes: $('#namegenExcludeProject').checked ? projectNames() : [],
      avoidFamous: $('#namegenAvoidFamous').checked,
    };
    if (mode === 'ai') { sendToAi(); return; }
    try {
      const result = SkimanNamegen.generate(civ, payload);
      S.result = result;
      if (kind === 'one' && S.selected) S.selected = null;
      renderResults();
      $('#namegenSeed').value = String(result.seed);
      const sampleNote = civ.sample ? ' · 示例数据（非考据）' : '';
      $('#namegenMeta').textContent = `${result.items.length} 个 · ${SkimanNamegen.MODES[mode] || mode}${sampleNote}${result.items.length ? '' : '（规则过窄或无匹配）'}`;
    } catch (error) {
      toast(error.message);
      $('#namegenMeta').textContent = error.message;
    }
  }

  function regenerateOne(index) {
    const civ = currentCiv();
    if (!civ || !S.result) return;
    const result = SkimanNamegen.generate(civ, {
      type: S.result.type, mode: S.result.mode, count: 1,
      seed: (S.result.seed * 7919 + index + Date.now()) % 2147483647,
      filters: { gender: $('#namegenGender').value, role: $('#namegenRole').value, style: $('#namegenStyle').value },
      excludes: S.result.items.map(i => i.name).concat($('#namegenExcludeProject').checked ? projectNames() : []),
      avoidFamous: $('#namegenAvoidFamous').checked,
    });
    if (result.items[0]) { S.result.items[index] = result.items[0]; renderResults(); }
  }

  function confidenceBadge(confidence) {
    const tone = /史实/.test(confidence) ? 'ok' : /通识/.test(confidence) ? 'warn' : 'muted';
    return `<span class="ng-badge ${tone}" title="可信度：${esc(confidence)}">${esc(confidence || '推测')}</span>`;
  }

  function card(item, index) {
    const nameShown = item.name === item.cn ? item.name : `${item.name}<small>${esc(item.cn)}</small>`;
    const sourceText = item.source ? `<p class="ng-src">出处：${esc(item.source)}</p>` : `<p class="ng-src">出处：未考证</p>`;
    return `<article class="ng-card" data-index="${index}">
      <header><b>${esc(item.name)}</b>${item.name !== item.cn ? `<small>${esc(item.cn)}</small>` : ''}</header>
      <p class="ng-tags"><span>${esc(item.civName || item.civ)}</span><span>${esc(SkimanNamegen.TYPES[item.type] || item.type)}</span>${confidenceBadge(item.confidence)}</p>
      <p class="ng-meaning">${esc(item.meaning || '含义：未考证')}</p>
      <details><summary>命名依据</summary>${item.original ? `<p class="ng-src">原文：${esc(item.original)}</p>` : ''}<p>${esc(item.rationale || '—')}</p>${sourceText}${item.slots && item.slots.length ? `<p class="ng-slots">${item.slots.map(s => `<span>${esc(s.w)} · ${esc(s.pool)}${s.meaning ? '（' + esc(s.meaning) + '）' : ''}</span>`).join('')}</p>` : ''}</details>
      <footer>
        <button type="button" data-act="copy" data-index="${index}">复制</button>
        <button type="button" data-act="fav" data-index="${index}">${isFavorite(item) ? '已收藏' : '收藏'}</button>
        <button type="button" data-act="insert" data-index="${index}">插入正文</button>
        <button type="button" data-act="refresh" data-index="${index}">换一个</button>
      </footer>
    </article>`;
  }

  function isFavorite(item) {
    return S.state.favorites.some(f => f.name === item.name && f.civ === item.civ);
  }

  function renderResults() {
    const box = $('#namegenResults');
    if (!box) return;
    if (!S.result || !S.result.items.length) {
      box.innerHTML = '<p class="muted">暂无结果：选好文明与类型后点「生成」。</p>';
      return;
    }
    if (S.result.category && S.result.category !== 'person') {
      box.innerHTML = `<div class="ng-chips">${S.result.items.map((item, i) => `<button type="button" class="ng-chip" data-chip="${i}"><span>${esc(item.name)}</span><em>收藏</em></button>`).join('')}</div>`;
      $$('[data-chip]').forEach(button => {
        button.onclick = (event) => {
          const item = S.result.items[+button.dataset.chip];
          if (event.target.closest('em')) { saveFavorite({ name: item.name, meaning: item.meaning, civ: item.civ, category: item.category }); return; }
          copy(item.name);
        };
      });
      return;
    }
    box.innerHTML = S.result.items.map((item, i) => card(item, i)).join('');
  }

  function renderFavorites() {
    const box = $('#namegenFavorites');
    if (!box) return;
    const list = S.state.favorites.filter(f => {
      if (S.favoritesOnly && !isFavoriteIn(f)) return false;
      if (S.search && !(String(f.name).toLowerCase().includes(S.search) || String(f.cn || '').includes(S.search) || String(f.meaning || '').includes(S.search))) return false;
      return true;
    });
    if (!list.length) { box.innerHTML = '<p class="muted">还没有收藏。</p>'; return; }
    box.innerHTML = list.map(f => `<div class="ng-fav" data-name="${esc(f.name)}" data-civ="${esc(f.civ)}">
      <b>${esc(f.name)}</b>${f.cn && f.cn !== f.name ? `<small>${esc(f.cn)}</small>` : ''}
      <span class="ng-fav-meta">${esc(f.civName || '')} · ${esc(SkimanNamegen.TYPES[f.type] || '')}</span>
      <button type="button" data-act="fav-copy">复制</button>
      <button type="button" data-act="fav-remove">移出</button></div>`).join('');
  }
  function isFavoriteIn() { return true; }

  async function loadState() {
    try {
      if (S.favoriteScope === 'global') S.state = await api('/api/namegen/state?global=1');
      else if (S.book) S.state = await api('/api/namegen/state?book=' + encodeURIComponent(S.book));
      else S.state = { favorites: [], history: [] };
    } catch (error) { S.state = { favorites: [], history: [] }; toast(error.message); }
    if (!$('#namegenCiv')) return;
    renderFavorites();
    renderResults();
  }

  async function saveFavorite(item, remove) {
    if (S.favoriteScope !== 'global' && !S.book) { toast('先选择创作工程，或切到「全局收藏」'); return; }
    try {
      const payload = { action: remove ? 'unfavorite' : 'favorite', entry: item };
      if (S.favoriteScope === 'global') payload.global = true; else payload.book = S.book;
      S.state = await api('/api/namegen/state', payload);
      renderFavorites();
      renderResults();
    } catch (error) { toast(error.message); }
  }

  async function record(item) {
    if (S.favoriteScope !== 'global' && !S.book) return;
    try {
      const payload = { action: 'history', entry: item };
      if (S.favoriteScope === 'global') payload.global = true; else payload.book = S.book;
      S.state = await api('/api/namegen/state', payload);
    } catch (error) { /* 历史失败不阻断复制 */ }
  }

  async function copy(text) {
    try { await navigator.clipboard.writeText(text); return true; }
    catch (_) {
      const area = document.createElement('textarea'); area.value = text; document.body.append(area); area.select();
      const ok = document.execCommand('copy'); area.remove(); return ok;
    }
  }

  function exportText(kind) {
    const items = (S.result?.items || []);
    if (!items.length) return toast('先生成结果');
    if (kind === 'json') return JSON.stringify({ civ: S.result.civ, type: S.result.type, mode: S.result.mode, seed: S.result.seed, items }, null, 2);
    if (kind === 'md') {
      return '# 取名结果\n\n| 名称 | 中文写法 | 文明 | 类型 | 含义 | 依据 | 可信度 |\n| --- | --- | --- | --- | --- | --- | --- |\n' +
        items.map(i => `| ${i.name} | ${i.cn || ''} | ${i.civName || i.civ} | ${SkimanNamegen.TYPES[i.type] || i.type} | ${(i.meaning || '').replace(/\|/g, '\\|')} | ${(i.rationale || '').replace(/\|/g, '\\|')} | ${i.confidence || ''} |`).join('\n') + '\n';
    }
    return items.map(i => `${i.name}\t${i.cn || ''}\t${i.civName || i.civ}\t${i.meaning || ''}\t${i.confidence || ''}`).join('\n');
  }

  function download(name, text) {
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function defaultPrompt() {
    const civ = currentCiv();
    const categories = root.SkimanNamegenCategories;
    const category = S.category && S.category !== 'person' ? S.category : 'person';
    const categoryLabel = categories ? (categories.CATEGORIES.find(c => c.id === category)?.label || category) : '名称';
    const subtype = $('#namegenSubtype') && !$('#namegenSubtypeWrap').hidden ? ($('#namegenSubtype').selectedOptions[0]?.textContent || '') : '';
    const civName = civ ? civ.name : '某个文明';
    const typeLabel = SkimanNamegen.TYPES[$('#namegenType').value] || '名称';
    const count = Number($('#namegenCount').value) || 20;
    const requirement = $('#namegenRequirement')?.value.trim();
    const gender = $('#namegenGender').value;
    const genderText = gender === 'male' ? '男性' : gender === 'female' ? '女性' : '不限性别';
    return `请以「${civName}」的历史命名风格为原型，生成 ${count} 个${categoryLabel}${subtype ? '（' + subtype + '）' : ''}的中文名。\n` +
      (requirement ? `- 具体要求：${requirement}\n` : '') +
      `- 性别倾向：${genderText}\n- 避免直接使用著名历史人物、真实国家或真实地名\n` +
      `- 每个名字给出 1 句可能的含义或构词依据（不确定就写「推测」）\n` +
      `- 只输出 JSON 数组：[{"name":"...","meaning":"..."}]`;
  }

  function refreshAiPanel() {
    const aiMode = $$('input[name=ngMode]').find(input => input.checked)?.value === 'ai';
    const panel = $('#namegenAiPanel');
    if (!panel) return;
    panel.hidden = !aiMode;
    const generateButton = $('#namegenGenerate');
    if (generateButton) generateButton.hidden = aiMode;
    if (aiMode && !$('#namegenPrompt').value.trim()) $('#namegenPrompt').value = defaultPrompt();
    if (aiMode) $('#namegenAiStatus').textContent = S.ai?.available
      ? [S.ai.provider, S.ai.model].filter(Boolean).join(' · ')
      : '请配置 AI API Key';
  }

  async function sendToAi() {
    const civ = currentCiv();
    if (!civ) return toast('先选文明');
    const type = $('#namegenType').value || 'person';
    const meta = { civName: civ.name, typeLabel: SkimanNamegen.TYPES[type] || type, count: Number($('#namegenCount').value) || 20 };
    const prompt = $('#namegenPrompt').value.trim();
    if (!prompt) return toast('提示词不能为空');
    const started = Date.now();
    $('#namegenAiStatus').textContent = '发送中…';
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 120000);
    try {
      const data = await api('/api/namegen/ai/generate', { prompt, meta }, controller.signal);
      const items = (data.items || []).map((entry, index) => ({
        name: entry.name, cn: entry.name, civ: civ.id, civName: civ.name, type,
        mode: 'ai', confidence: 'AI 建议·非考据', meaning: entry.meaning || 'AI 未给出依据',
        rationale: 'AI 生成（模型 ' + (data.model || S.ai?.model || '未知') + '），需人工核对；提示词已保存。',
        source: '', slots: [],
      }));
      S.result = { seed: 0, mode: 'ai', civ: civ.id, type, items };
      renderResults();
      $('#namegenMeta').textContent = `${items.length} 个 · AI 建议（非史实）`;
      $('#namegenAiStatus').textContent = `已返回 ${items.length} 个 · ${((Date.now() - started) / 1000).toFixed(1)}s`;
    } catch (error) {
      const elapsed = ((Date.now() - started) / 1000).toFixed(1);
      const message = error.name === 'AbortError' ? `请求超时（120s）` : error.message;
      $('#namegenAiStatus').textContent = `失败 · ${elapsed}s`;
      toast('AI 调用失败：' + message + '；可点「测试连接」检查网络');
    } finally {
      clearTimeout(timer);
    }
  }

  function updateCategoryUI() {
    const cats = root.SkimanNamegenCategories;
    if (!cats) return;
    const category = S.category || 'person';
    $$('.ng-cat').forEach(button => button.classList.toggle('selected', button.dataset.cat === category));
    $$('[data-person-only]').forEach(label => { label.hidden = category !== 'person'; });
    const subtypeWrap = $('#namegenSubtypeWrap');
    const subtype = $('#namegenSubtype');
    const options = cats.optionsFor(category);
    if (subtypeWrap && subtype) {
      subtypeWrap.hidden = !options.length;
      subtype.innerHTML = options.map(([value, label]) => `<option value="${value}">${esc(label)}</option>`).join('');
    }
    if (category !== 'person') $('#namegenType').value = category === 'org' ? 'country' : 'place';
    refreshAiPanel();
  }

  function bind() {
    const cats = root.SkimanNamegenCategories;
    const catsBox = $('.ng-cats');
    if (cats && catsBox) {
      catsBox.innerHTML = cats.CATEGORIES.map(c => `<button type="button" class="ng-cat ${c.id === 'person' ? 'selected' : ''}" data-cat="${c.id}">${esc(c.label)}</button>`).join('');
      $$('.ng-cat').forEach(button => {
        button.onclick = () => { S.category = button.dataset.cat; updateCategoryUI(); };
      });
    }
    updateCategoryUI();
    $('#namegenCiv').onchange = () => { fillTypeOptions(); updateRoleHint(); store.set('civ', $('#namegenCiv').value); updateCategoryUI(); };
    $('#namegenGenerate').onclick = () => runGenerate('batch');
    $('#namegenSendAI').onclick = () => sendToAi();
    $('#namegenPing').onclick = async () => {
      const message = $('#namegenAiStatus'), button = $('#namegenPing');
      button.disabled = true;
      message.textContent = '测试中…';
      try {
        const result = await api('/api/namegen/ai/ping', {});
        message.textContent = result.ok
          ? `连接正常 · ${result.elapsedMs}ms${result.proxy ? ' · 代理' : ''}`
          : `连接失败：${result.error || ('HTTP ' + (result.status || '?'))}`;
      } catch (error) {
        message.textContent = '测试失败：' + error.message;
      } finally { button.disabled = false; }
    };
    $$('input[name=ngMode]').forEach(input => { input.onchange = refreshAiPanel; });
    $('#namegenCiv').addEventListener('change', refreshAiPanel);
    ['#namegenType', '#namegenCount', '#namegenGender'].forEach(selector => $(selector).addEventListener('change', () => {
      const aiMode = $$('input[name=ngMode]').find(input => input.checked)?.value === 'ai';
      if (aiMode) $('#namegenPrompt').value = defaultPrompt();
    }));
    $('#namegenClear').onclick = () => { S.result = null; renderResults(); $('#namegenMeta').textContent = ''; };
    $('#namegenCopyAll').onclick = async () => {
      const items = S.result?.items || []; if (!items.length) return toast('先生成结果');
      await copy(items.map(i => i.name).join('\n')); toast('已复制 ' + items.length + ' 个名字');
    };
    $('#namegenExport').onclick = () => {
      const kind = $('#namegenExportKind').value;
      if (kind === 'clipboard') return copy(exportText('txt')).then(() => toast('已复制到剪贴板'));
      download(`取名结果-${S.result ? S.result.civ : 'name'}.${kind === 'md' ? 'md' : kind}`, exportText(kind));
    };
    $('#namegenScope').onchange = async () => {
      S.favoriteScope = $('#namegenScope').value;
      store.set('scope', S.favoriteScope);
      $('#namegenScopeHint').textContent = S.favoriteScope === 'global' ? '（全局收藏，所有工程共用）' : '（写入所选工程）';
      await loadState();
    };
    $('#namegenBook').onchange = async () => {
      S.book = $('#namegenBook').value;
      store.set('book', S.book);
      await loadState();
    };
    $('#namegenSearch').oninput = () => { S.search = $('#namegenSearch').value.trim().toLowerCase(); renderFavorites(); };
    $('#namegenOnlyFav').onchange = () => { S.favoritesOnly = $('#namegenOnlyFav').checked; renderFavorites(); };
    $('#namegenResults').onclick = async event => {
      const button = event.target.closest('button[data-act]');
      if (!button) return;
      const item = S.result.items[Number(button.dataset.index)];
      const act = button.dataset.act;
      if (act === 'copy') { await copy(item.name); toast('已复制：' + item.name); record(item); }
      else if (act === 'fav') { await saveFavorite(item, isFavorite(item)); }
      else if (act === 'insert') {
        const editor = window.NovelWorkspace?.editor?.();
        if (editor?.insertText) { editor.insertText(item.name); toast('已插入正文：' + item.name); record(item); }
        else { await copy(item.name); toast('当前不在正文编辑页，已复制：' + item.name); record(item); }
      } else if (act === 'refresh') { regenerateOne(Number(button.dataset.index)); }
    };
    $('#namegenFavorites').onclick = async event => {
      const button = event.target.closest('button[data-act]');
      if (!button) return;
      const card = button.closest('.ng-fav');
      const item = S.state.favorites.find(f => f.name === card.dataset.name && f.civ === card.dataset.civ);
      if (!item) return;
      if (button.dataset.act === 'fav-copy') { await copy(item.name); toast('已复制：' + item.name); }
      if (button.dataset.act === 'fav-remove') {
        if (!S.book) return toast('未选择工程');
        try { S.state = await api('/api/namegen/state', { book: S.book, action: 'unfavorite', entry: item }); renderFavorites(); renderResults(); }
        catch (error) { toast(error.message); }
      }
    };
  }

  async function fillProjectSelect() {
    const select = $('#namegenBook');
    let books = [];
    try { const boot = await fetch('/api/bootstrap').then(r => r.json()); books = boot.books || []; } catch (_) { }
    if (!select) return;
    select.innerHTML = '<option value="">不关联工程（本次仅浏览）</option>' + books.map(b => { const title = typeof b === 'string' ? b : (b.name || b.title || ''); return `<option value="${esc(title)}">${esc(title)}</option>`; }).join('');
    const saved = store.get('book', '');
    const titles = books.map(b => (typeof b === 'string' ? b : (b.name || b.title || '')));
    if (saved && titles.includes(saved)) { select.value = saved; S.book = saved; }
  }

  async function mount(pageRoot, openAiSettings) {
    pageRoot.innerHTML = `<div class="page namegen-page">
      <header class="ng-head">
        <h1>多文明取名器</h1>
        <div class="ng-head-actions">
          <label class="ng-inline">工程<select id="namegenBook"></select></label>
          <label class="ng-inline">导出<select id="namegenExportKind"><option value="txt">TXT</option><option value="md">Markdown</option><option value="json">JSON</option><option value="clipboard">复制到剪贴板</option></select></label>
          <button type="button" id="namegenExport">导出</button>
        </div>
      </header>
      <div class="ng-layout">
        <aside class="ng-config">
          <fieldset class="ng-modes"><legend>生成模式</legend>
            <label><input type="radio" name="ngMode" value="historical" checked> 历史名称参考</label>
            <label><input type="radio" name="ngMode" value="ai" disabled> AI 辅助创作（可改提示词）</label>
          </fieldset>
          ${openAiSettings ? '<button type="button" id="namegenAiSettings">配置 AI API</button>' : ''}

          <div class="ng-cats" role="group" aria-label="取名类别"></div>
          <label id="namegenSubtypeWrap" hidden>子类型<select id="namegenSubtype"></select></label>
          <label>具体要求（可选，AI 模式会带进提示词）<input id="namegenRequirement" maxlength="120" placeholder="如：带水意象、适合女性、含火、古风"></label>
          <label>文明<select id="namegenCiv"></select></label>
          <label data-person-only>名称类型<select id="namegenType"></select></label>
          <label>数量<select id="namegenCount"><option>10</option><option selected>20</option><option>50</option><option>100</option></select></label>
          <div id="namegenAiPanel" hidden>
            <label>提示词<textarea id="namegenPrompt" rows="7"></textarea></label>
            <div class="ng-actions"><button type="button" id="namegenSendAI" class="primary">发送给 AI</button><button type="button" id="namegenPing">测试连接</button><span class="muted" id="namegenAiStatus"></span></div>
            <p class="ng-meta muted">AI 结果标注为「AI 建议」，不是史实；提示词会原样发送到 DeepSeek 接口。</p>
          </div>
          <details class="ng-advanced">
            <summary>高级选项（性别 / 身份 / 风格 / 锁定 / 种子 / 排除）</summary>
            <div class="ng-grid2">
              <label data-person-only>性别倾向<select id="namegenGender"><option value="">不限</option><option value="male">男性</option><option value="female">女性</option><option value="neutral">中性</option></select></label>
              <label data-person-only>身份<select id="namegenRole"><option value="">不限</option><option value="common">平民</option><option value="noble">贵族</option><option value="royal">王室</option><option value="official">官员</option><option value="warrior">武士</option><option value="priest">祭司</option><option value="merchant">商人</option></select></label>
              <label>风格<select id="namegenStyle"><option value="">不限</option><option value="plain">普通</option><option value="elegant">典雅</option><option value="ancient">古老</option><option value="mystic">神秘</option><option value="majestic">威严</option></select></label>
            </div>
            <label data-person-only>锁定首段（姓 / 前缀）<input id="namegenLock" placeholder="留空=不锁定"></label>
            <label>种子<input id="namegenSeed" placeholder="留空随机"></label>
            <p class="ng-meta muted" id="namegenRoleHint"></p>
            <details id="namegenRoleNotes" hidden><summary>本章关于阶层 / 身份的说明</summary><ul class="ng-roles"></ul></details>
            <label class="check-label"><input type="checkbox" id="namegenAvoidFamous" checked>避免著名历史人物全名</label>
            <label class="check-label"><input type="checkbox" id="namegenExcludeProject" checked>排除本项目已用名称</label>
          </details>
          <div class="ng-actions">
            <button type="button" id="namegenGenerate" class="primary">生成</button>
            <button type="button" id="namegenCopyAll">全部复制</button>
            <button type="button" id="namegenClear">清空结果</button>
          </div>
          <p class="ng-meta muted" id="namegenMeta"></p>
          <p class="ng-note muted">「历史名称参考」取资料库中的史实中文译名并附出处；「AI 辅助创作」把提示词发给模型，结果只是 AI 建议，不是史实，也不会写入资料库。</p>
        </aside>
        <section class="ng-results-wrap">
          <div class="ng-results" id="namegenResults"><p class="muted">暂无结果。</p></div>
        </section>
        <aside class="ng-side">
          <h3>收藏 <small class="muted" id="namegenScopeHint">（写入所选工程）</small></h3>
          <div class="ng-fav-tools">
            <label>收藏位置<select id="namegenScope"><option value="project">本项目</option><option value="global">全局收藏</option></select></label>
            <input id="namegenSearch" placeholder="搜索名称 / 含义">
            <label class="check-label"><input type="checkbox" id="namegenOnlyFav">只看收藏</label>
          </div>
          <div id="namegenFavorites" class="ng-fav-list"><p class="muted">还没有收藏。</p></div>
        </aside>
      </div>
    </div>`;
    const page = pageRoot.firstElementChild;
    bind();
    if (openAiSettings) $('#namegenAiSettings').onclick = openAiSettings;
    await loadCatalog();
    if (!page.isConnected) return;
    const saved = store.get('civ', 'han');
    const readyOptions = readyCivs().map(c => `<option value="${c.id}">${esc(c.name)}（${c.group}）</option>`).join('');
    const sampleOptions = sampleCivs().filter(c => S.civs.has(c.id)).map(c => `<option value="${c.id}">${esc(c.name)} · 示例</option>`).join('');
    const pendingOptions = pendingCivs().map(c => `<option value="${c.id}" disabled>${esc(c.name)}（资料待导入）</option>`).join('');
    $('#namegenCiv').innerHTML = (readyOptions ? `<optgroup label="已导入资料">${readyOptions}</optgroup>` : '') +
      (sampleOptions ? `<optgroup label="示例（演示框架，非考据）">${sampleOptions}</optgroup>` : '') +
      (pendingOptions ? `<optgroup label="资料待导入">${pendingOptions}</optgroup>` : '');
    if (S.civs.has(saved)) $('#namegenCiv').value = saved;
    fillTypeOptions();
    const ai = await api('/api/namegen/ai').catch(() => ({ available: false }));
    if (!page.isConnected) return;
    S.ai = ai;
    applyAiStatus();
    S.favoriteScope = store.get('scope', 'project') === 'global' ? 'global' : 'project';
    $('#namegenScope').value = S.favoriteScope;
    $('#namegenScopeHint').textContent = S.favoriteScope === 'global' ? '（全局收藏，所有工程共用）' : '（写入所选工程）';
    updateRoleHint();
    refreshAiPanel();
    await fillProjectSelect();
    if (!page.isConnected) return;
    await loadState();
    if (page.isConnected && !S.civs.size) $('#namegenMeta').textContent = '没有可用文明数据：请把研究资料导入 namegen/data/civs/';
  }

  root.SkimanNamegenPage = { mount };
})(typeof window !== 'undefined' ? window : globalThis);
