/* 工具页：取名器 + 概率抽奖机。挂在主界面「工具」导航。 */
(function (root) {
  'use strict';
  const $ = s => document.querySelector(s);
  const $$ = s => [...document.querySelectorAll(s)];
  const esc = value => String(value == null ? '' : value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = {
    get(key, fallback) { try { return JSON.parse(localStorage.getItem('skiman-tools:' + key)) ?? fallback; } catch (_) { return fallback; } },
    set(key, value) { try { localStorage.setItem('skiman-tools:' + key, JSON.stringify(value)); } catch (_) { } },
  };

  const NAME_STATE = { category: 'person', style: 'cn', gender: 'neutral', length: '2', surname: 'single', count: 12, seed: '', result: null, favorites: [] };
  const GACHA_STATE = { rows: null, runner: null, lastDraw: [], history: [] };
  let archive=null, archiveScope=null, archiveBusy=false, historyOffset=0, archiveSession=0;
  const archiveKey=()=>JSON.stringify(archiveScope);
  function archiveQuery(params={}) { return query('/api/w/gacha-runs',{...archiveScope,...params}); }
  function archiveStatus(text) { if($('#gachaArchiveStatus')) $('#gachaArchiveStatus').textContent=text; }
  function activeArchive(){
    if(!$('#gachaActiveArchive'))return;
    const project=$('#gachaProjectPick').selectedOptions[0]?.textContent||'临时模拟';
    $('#gachaActiveArchive').textContent=archive?`${project} · ${archive.title} · 已抽 ${GACHA_STATE.runner.total} 次 · 自动保存续抽`:`${project} · 未绑定档案（当前抽奖尚未存档）`;
    $('#gachaArchiveTitle').readOnly=Boolean(archive);
  }
  async function archiveAction(fn){
    if(archiveBusy)return;archiveBusy=true;
    const session=archiveSession,buttons=$$('.tools-panel button,.tools-panel input,.tools-panel select,[data-tools-tab]');
    buttons.forEach(b=>b.disabled=true);
    try{return await fn(session);}finally{if(session===archiveSession){archiveBusy=false;buttons.forEach(b=>b.disabled=false);if(archive&&$('#gachaArchivePrev')){$('#gachaArchivePrev').disabled=historyOffset===0;$('#gachaArchiveNext').disabled=historyOffset+200>=archive.recordCount;}}}
  }
  function discardTemporary(){return archive||!GACHA_STATE.runner?.total||confirm('当前临时模拟尚未存档。继续切换会放弃这些临时抽奖记录，是否继续？');}
  async function refreshArchives(){
    if(!archiveScope)return;
    const scope=archiveScope,session=archiveSession,result=await api(archiveQuery());
    if(scope!==archiveScope||session!==archiveSession||!$('#gachaArchivePick'))return;
    $('#gachaArchivePick').innerHTML='<option value="">选择已存档案</option>'+result.runs.map(r=>`<option value="${esc(r.id)}">${esc(r.title)} · ${r.total}抽</option>`).join('');
    if(archive)$('#gachaArchivePick').value=archive.id;
    return result.runs;
  }
  function detachArchive(){
    archive=null;historyOffset=0;
    if($('#gachaArchivePick'))$('#gachaArchivePick').value='';
    if($('#gachaArchiveTitle'))$('#gachaArchiveTitle').value='';
    if($('#gachaArchiveHistory'))$('#gachaArchiveHistory').textContent='';
    if($('#gachaArchivePage'))$('#gachaArchivePage').textContent='';
    if(!GACHA_STATE.runner){$('#gachaResult').innerHTML='';$('#gachaStats').innerHTML='';$('#gachaHistory').textContent='暂无';$('#gachaTotal').textContent='奖池已修改，下次抽取从新模拟开始';}
    archiveStatus('临时模拟；新建档案后每抽自动保存，旧档案保留。');activeArchive();
  }
  function clearSimulation(){
    GACHA_STATE.runner=SkimanGacha.createRunner(GACHA_STATE.rows||poolPreset('gatha'));
    GACHA_STATE.lastDraw=[];$('#gachaSeed').value=String(GACHA_STATE.runner.seed);
    $('#gachaResult').innerHTML='<p class="muted">还没有抽奖。</p>';renderGacha();
  }
  async function saveArchive(){
    if(!archiveScope)throw Error('请先选择所属工程');
    if(!GACHA_STATE.runner)syncRunner(true);
    if(!GACHA_STATE.runner)throw Error('请先初始化奖池');
    if(archive && archive.snapshot.total===GACHA_STATE.runner.total){archiveStatus('档案已保存；继续抽奖会自动记录。');return;}
    const session=archiveSession,scope=archiveScope,panel=$('#gachaArchiveTitle');
    const saved=await api('/api/w/gacha-runs',{...scope,title:archive?.title||panel.value.trim(),id:archive?.id,revision:archive?.revision,snapshot:GACHA_STATE.runner.snapshot()});
    if(!panel.isConnected||session!==archiveSession||scope!==archiveScope)return;
    archive=saved;historyOffset=saved.offset;store.set('gachaArchive:'+archiveKey(),saved.id);
    archiveStatus('已保存到本工程 · '+saved.title+' · 完整记录 '+saved.recordCount+' 条');
    renderArchiveHistory(saved);activeArchive();
    const pick=$('#gachaArchivePick');let option=[...pick.options].find(o=>o.value===saved.id);
    if(!option){option=document.createElement('option');option.value=saved.id;pick.append(option);}
    option.textContent=saved.title+' · '+saved.recordCount+'抽';pick.value=saved.id;
  }
  function renderArchiveHistory(result){
    $('#gachaArchiveHistory').textContent=result.records.map(r=>`#${r.n} ${r.name} · ${r.item}${r.forced?'（保底）':''}`).join('\n')||'暂无记录';
    $('#gachaArchivePage').textContent=result.recordCount?`${result.offset+1}–${result.offset+result.records.length} / ${result.recordCount}`:'0 / 0';
    $('#gachaArchivePrev').disabled=result.offset===0;$('#gachaArchiveNext').disabled=result.offset+result.records.length>=result.recordCount;
  }
  async function loadArchive(id){
    if(!archiveScope||!id)return;
    const session=archiveSession,scope=archiveScope,panel=$('#gachaArchivePick');
    archiveStatus('正在载入所选档案…');
    const result=await api(archiveQuery({id}));
    if(session!==archiveSession||scope!==archiveScope||!panel.isConnected)return;
    const runner=SkimanGacha.createRunner(result.snapshot.pool,{snapshot:result.snapshot});
    archive=result;GACHA_STATE.runner=runner;GACHA_STATE.rows=runner.pool;historyOffset=result.offset;
    $('#gachaEditor').innerHTML=rowsHtml();$('#gachaSeed').value=String(runner.seed);$('#gachaArchiveTitle').value=result.title;
    panel.value=result.id;store.set('gachaArchive:'+archiveKey(),result.id);
    showDraw(runner.history.slice(-10));renderArchiveHistory(result);activeArchive();
    archiveStatus('已读取 '+result.title+'，续抽将自动保存到该档案');
  }
  async function bindArchives(){
    const session=archiveSession,picker=$('#gachaProjectPick'),current=root.NovelWorkspace?.info?.(),books=(await api('/api/books')).books;
    if(!picker.isConnected||session!==archiveSession)return;
    const currentBook=root.NovelWorkspace?.scope?.()?.book;
    const options=books.map(b=>['book:'+b.name,b.name]);
    if(current&&!currentBook)options.unshift(['root','当前文件夹 · '+(current.name||'当前工程')]);
    picker.innerHTML='<option value="">临时模拟（不保存）</option>'+options.map(([id,name])=>`<option value="${esc(id)}">${esc(name)}</option>`).join('');
    let selected='';
    async function selectProject(value){
      selected=value;archiveScope=value==='root'?{root:current.root}:value.startsWith('book:')?{book:value.slice(5)}:null;
      detachArchive();clearSimulation();store.set('gachaProject',value);
      $('#gachaArchivePick').innerHTML='<option value="">选择已存档案</option>';
      if(archiveScope){const runs=await refreshArchives();const remembered=store.get('gachaArchive:'+archiveKey(),'');if(runs?.some(r=>r.id===remembered))await loadArchive(remembered);}
    }
    picker.onchange=act(()=>archiveAction(async()=>{if(!discardTemporary()){picker.value=selected;return;}await selectProject(picker.value);}));
    $('#gachaArchiveSave').onclick=act(()=>archiveAction(saveArchive));
    $('#gachaArchiveNew').onclick=act(()=>archiveAction(async()=>{if(!discardTemporary())return;detachArchive();clearSimulation();if(archiveScope)store.set('gachaArchive:'+archiveKey(),'');$('#gachaArchiveTitle').focus();}));
    $('#gachaArchiveRefresh').onclick=act(()=>archiveAction(refreshArchives));
    $('#gachaArchivePick').onchange=act(()=>archiveAction(async()=>{const id=$('#gachaArchivePick').value;if(!id||!discardTemporary()){$('#gachaArchivePick').value=archive?.id||'';return;}try{await loadArchive(id);}catch(e){$('#gachaArchivePick').value=archive?.id||'';archiveStatus('载入失败，仍保留当前模拟：'+e.message);throw e;}}));
    $('#gachaArchiveLoad').onclick=act(()=>archiveAction(async()=>{const id=$('#gachaArchivePick').value;if(!id)throw Error('请选择档案');if(discardTemporary())await loadArchive(id);}));
    for(const [id,delta] of [['gachaArchivePrev',-200],['gachaArchiveNext',200]])$('#'+id).onclick=act(()=>archiveAction(async()=>{
      if(!archive)return;const session=archiveSession,run=archive;
      const offset=Math.max(0,Math.min(Math.floor(Math.max(0,run.recordCount-1)/200)*200,historyOffset+delta));
      const result=await api(archiveQuery({id:run.id,offset}));
      if(session!==archiveSession||run!==archive)return;
      if(result.revision!==run.revision)throw Error('档案已变化，请重新载入');historyOffset=result.offset;renderArchiveHistory(result);
    }));
    const preferred=current?(currentBook?'book:'+currentBook:'root'):store.get('gachaProject',options.length===1?options[0][0]:'');
    picker.value=options.some(([v])=>v===preferred)?preferred:'';
    await selectProject(picker.value);
  }

  function poolPreset(kind) {
    if (kind === 'gatha') {
      return SkimanGacha.DEFAULT_POOL.map(row => ({ ...row, items: row.items.slice() }));
    }
    if (kind === 'lite') {
      return [
        { id: 'N', name: 'N', rate: 60, pity: 0, color: '#8f9aa8', items: ['普通奖励'] },
        { id: 'R', name: 'R', rate: 30, pity: 0, color: '#6fa8c8', items: ['优秀奖励'] },
        { id: 'SR', name: 'SR', rate: 9, pity: 10, color: '#f0c671', items: ['稀有奖励'] },
        { id: 'SSR', name: 'SSR', rate: 1, pity: 60, color: '#e05a6b', items: ['传说奖励'] },
      ];
    }
    return SkimanGacha.DEFAULT_POOL.map(row => ({ ...row, items: row.items.slice() }));
  }

  /* ---------------- 取名器 ---------------- */
  function namePanel() {
    const categoryOptions = Object.entries(SkimanNameMaker.CATEGORIES).map(([id, info]) => `<option value="${id}" ${id === NAME_STATE.category ? 'selected' : ''}>${info.label}</option>`).join('');
    const styleOptions = Object.entries(SkimanNameMaker.STYLES).map(([id, info]) => `<option value="${id}" ${id === NAME_STATE.style ? 'selected' : ''}>${info.label}</option>`).join('');
    return `<section class="tools-panel">
      <div class="tools-row">
        <label>类别<select id="nameCategory">${categoryOptions}</select></label>
        <label>风格<select id="nameStyle">${styleOptions}</select></label>
        <label id="nameGenderRow">性别<select id="nameGender"><option value="neutral">中性</option><option value="male">男</option><option value="female">女</option></select></label>
        <label id="nameLengthRow">字数<select id="nameLength"><option value="2">2</option><option value="1">1</option></select></label>
        <label id="nameSurnameRow">姓氏<select id="nameSurname"><option value="single">单姓</option><option value="double">复姓</option><option value="none">不要姓</option></select></label>
        <label>数量<select id="nameCount"><option>8</option><option selected>12</option><option>24</option><option>40</option></select></label>
        <label>种子<input id="nameSeed" placeholder="留空随机" style="width:110px"></label>
        <label>关键词<input id="nameKeyword" placeholder="可留空，如 澜" style="width:120px"></label>
        <label class="check-label"><input type="checkbox" id="nameExcludeUsed" checked>排除工程里已有的名字</label>
        <button type="button" id="nameGenerate" class="primary">生成</button>
        <button type="button" id="nameCopyAll">全部复制</button>
      </div>
      <div class="name-grid" id="nameGrid"><p class="muted">点「生成」出一批候选；点名字复制。</p></div>
      <h3 class="tools-sub">收藏（点收藏夹里的可复制/删除）</h3>
      <div class="name-favorites" id="nameFavorites"></div>
    </section>`;
  }

  function renderNames(result) {
    NAME_STATE.result = result;
    const grid = $('#nameGrid');
    if (!grid) return;
    if (!result || !result.names.length) { grid.innerHTML = '<p class="muted">没有生成结果（关键词太苛刻？）</p>'; return; }
    grid.innerHTML = result.names.map(name => `<button type="button" class="name-chip" data-name="${esc(name)}">${esc(name)}<span>收藏</span></button>`).join('');
    $$('#nameGrid .name-chip').forEach(chip => {
      const name = chip.dataset.name;
      chip.onclick = async () => {
        await copyText(name);
        toast('已复制：' + name);
      };
      chip.querySelector('span').onclick = event => {
        event.stopPropagation();
        if (!NAME_STATE.favorites.includes(name)) NAME_STATE.favorites.unshift(name);
        NAME_STATE.favorites = NAME_STATE.favorites.slice(0, 60);
        store.set('nameFavorites', NAME_STATE.favorites);
        renderFavorites();
        toast('已收藏：' + name);
      };
    });
  }

  function renderFavorites() {
    const box = $('#nameFavorites');
    if (!box) return;
    box.innerHTML = NAME_STATE.favorites.length
      ? NAME_STATE.favorites.map(name => `<button type="button" class="name-chip small" data-fav="${esc(name)}">${esc(name)}</button>`).join('')
      : '<p class="muted">还没有收藏。</p>';
    $$('#nameFavorites [data-fav]').forEach(chip => {
      chip.onclick = async () => { await copyText(chip.dataset.fav); toast('已复制：' + chip.dataset.fav); };
      chip.oncontextmenu = event => {
        event.preventDefault();
        NAME_STATE.favorites = NAME_STATE.favorites.filter(n => n !== chip.dataset.fav);
        store.set('nameFavorites', NAME_STATE.favorites);
        renderFavorites();
      };
    });
  }

  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; }
    catch (_) {
      const area = document.createElement('textarea');
      area.value = text; document.body.append(area); area.select();
      const ok = document.execCommand('copy'); area.remove(); return ok;
    }
  }

  function bindNames() {
    const sync = () => {
      const person = $('#nameCategory').value === 'person';
      $('#nameGenderRow').hidden = !person;
      $('#nameSurnameRow').hidden = !person;
    };
    $('#nameCategory').onchange = sync;
    sync();
    const run = () => {
      const usedNames = [];
      try {
        const list = NovelWorkspace?.symbols?.() || [];
        for (const item of list) usedNames.push(item.title);
      } catch (_) { }
      const category = $('#nameCategory').value;
      const result = SkimanNameMaker.generate({
        category,
        style: $('#nameStyle').value,
        gender: $('#nameGender').value,
        length: $('#nameLength').value,
        surname: $('#nameSurname').value,
        count: Number($('#nameCount').value),
        seed: $('#nameSeed').value.trim() ? Number($('#nameSeed').value.trim()) : undefined,
        keywords: $('#nameKeyword').value,
        exclude: $('#nameExcludeUsed').checked ? usedNames : [],
      });
      renderNames(result);
      $('#nameSeed').value = String(result.seed);
    };
    $('#nameGenerate').onclick = run;
    $('#nameCopyAll').onclick = async () => {
      if (!NAME_STATE.result?.names.length) return toast('先生成一批');
      await copyText(NAME_STATE.result.names.join('\n'));
      toast('已复制 ' + NAME_STATE.result.names.length + ' 个名字');
    };
    run();
  }

  /* ---------------- 抽奖机 ---------------- */
  function gachaPanel() {
    return `<section class="tools-panel">
      <div class="tools-row"><label>所属工程<select id="gachaProjectPick"><option>读取工程列表…</option></select></label><label>档案名称<input id="gachaArchiveTitle" maxlength="120" placeholder="如：主角·装备池·第一卷"></label><button id="gachaArchiveSave">新建 / 保存档案</button><select id="gachaArchivePick" aria-label="已存抽奖档案"></select><button id="gachaArchiveLoad">重新载入</button><button id="gachaArchiveRefresh">刷新列表</button><button id="gachaArchiveNew">新建模拟</button></div>
      <p id="gachaActiveArchive" class="gacha-active" role="status"></p><p id="gachaArchiveStatus" class="muted">临时模拟；选择工程并新建档案后自动保存每次抽奖。改卡池或重置会开始临时新模拟，旧档案保留。</p>
      <div class="tools-row">
        <button type="button" id="gachaPresetDefault">通用预设（C30 B25 A20 S15 SS8 SSS2）</button>
        <button type="button" id="bookGachaMode">工程独立保底模拟</button>
        <button type="button" id="gachaLite">预设：简易卡池</button>
        <button type="button" id="gachaAddRow">＋ 稀有度</button>
        <label>种子<input id="gachaSeed" placeholder="留空随机" style="width:110px"></label>
        <button type="button" id="gachaReset" class="primary">重置保底与统计</button>
      </div>
      <div class="gacha-editor" id="gachaEditor"></div>
      <div class="tools-row">
        <button type="button" id="gachaDraw1" class="primary">抽 1 次</button>
        <button type="button" id="gachaDraw10">抽 10 次</button>
        <button type="button" id="gachaDraw100">抽 100 次</button>
        <button type="button" id="gachaExport">导出记录</button>
        <span id="gachaTotal" class="muted"></span>
      </div>
      <div id="gachaResult" class="gacha-result"><p class="muted">还没有抽奖。</p></div>
      <h3 class="tools-sub">期望 vs 实际</h3>
      <table class="gacha-stats" id="gachaStats"></table>
      <h3 class="tools-sub">最近记录（最新在前）</h3>
      <div id="gachaHistory" class="gacha-history muted">暂无</div>
      <details><summary>工程完整历史（每页200条，早期记录不会截断）</summary><button id="gachaArchivePrev">上一页</button><button id="gachaArchiveNext">下一页</button><span id="gachaArchivePage"></span><pre id="gachaArchiveHistory" style="max-height:360px;overflow:auto"></pre></details>
    </section>`;
  }

  function rowsHtml() {
    const rows = GACHA_STATE.rows || [];
    return rows.map((row, index) => `<div class="gacha-row" data-index="${index}">
      <input class="gacha-color" type="color" value="${esc(row.color || '#9aa4b2')}" title="颜色">
      <input class="gacha-name" value="${esc(row.name)}" placeholder="名称" style="width:76px">
      <input class="gacha-rate" type="number" step="0.1" min="0" value="${esc(row.rate)}" placeholder="权重" style="width:80px" title="权重（会自动归一成概率）">
      <input class="gacha-pity" type="number" step="1" min="0" value="${esc(row.pity || 0)}" placeholder="保底" style="width:76px" title="多少抽必出，0 = 无保底">
      <input class="gacha-items" value="${esc((row.items || []).join('、'))}" placeholder="奖池条目，用、或,分隔" style="flex:1">
      <button type="button" class="gacha-remove" data-remove="${index}" aria-label="删除第 ${index + 1} 档" ${rows.length === 1 ? 'disabled' : ''}>删除</button>
    </div>`).join('');
  }

  function readRows() {
    return $$('#gachaEditor .gacha-row').map(rowEl => ({
      color: rowEl.querySelector('.gacha-color').value,
      name: rowEl.querySelector('.gacha-name').value.trim() || '未命名',
      rate: Number(rowEl.querySelector('.gacha-rate').value) || 0,
      pity: Number(rowEl.querySelector('.gacha-pity').value) || 0,
      items: rowEl.querySelector('.gacha-items').value.split(/[、,，\n]/).map(s => s.trim()).filter(Boolean),
    }));
  }

  function savePoolEdit() {
    GACHA_STATE.rows = readRows();
    store.set('gachaRows', GACHA_STATE.rows);
    GACHA_STATE.runner = null;
    detachArchive();
    $('#gachaResult').innerHTML = '';
    $('#gachaTotal').textContent = '奖池已保存，下次抽取从新模拟开始';
    $('#gachaStats').innerHTML = '';
    $('#gachaHistory').textContent = '暂无';
  }

  function syncRunner(recreate) {
    GACHA_STATE.rows = readRows();
    if (!GACHA_STATE.rows.length) { toast('至少要有一个稀有度'); return; }
    if (recreate || !GACHA_STATE.runner) {
      const seed = $('#gachaSeed').value.trim() ? Number($('#gachaSeed').value.trim()) : undefined;
      GACHA_STATE.runner = SkimanGacha.createRunner(GACHA_STATE.rows, { seed });
      $('#gachaSeed').value = String(GACHA_STATE.runner.seed);
    }
    renderGacha();
  }

  function renderGacha() {
    const runner = GACHA_STATE.runner;
    const editor = $('#gachaEditor');
    if (editor && !editor.dataset.bound) {
      editor.dataset.bound = '1';
      editor.oninput = savePoolEdit;
      editor.onclick = event => {
        const button = event.target.closest('[data-remove]');
        if (!button || button.disabled) return;
        GACHA_STATE.rows = readRows().filter((_, i) => i !== Number(button.dataset.remove));
        editor.innerHTML = rowsHtml();
        savePoolEdit();
      };
    }
    if (!runner) return;
    const totalLine = $('#gachaTotal');
    if (totalLine) totalLine.textContent = `已抽 ${runner.total} 次 · 保底计数 ${runner.counters.map((c, i) => runner.pool[i].name + ':' + c).join(' ')}`;
    const stats = runner.stats();
    const table = $('#gachaStats');
    if (table) {
      table.innerHTML = '<tr><th>稀有度</th><th>理论概率</th><th>期望</th><th>实际</th><th>实际概率</th><th>保底</th><th>当前计数</th></tr>' + stats.map(s => `<tr><td><span class="gacha-dot" style="background:${esc(GACHA_STATE.runner.pool.find(p => p.id === s.id)?.color || '#999')}"></span>${esc(s.name)}</td><td>${(s.rate * 100).toFixed(2)}%</td><td>${s.expected.toFixed(1)}</td><td>${s.actual}</td><td>${(s.actualRate * 100).toFixed(2)}%</td><td>${s.pity || '—'}</td><td>${s.counter}</td></tr>`).join('');
    }
    const history = runner.history.slice(-40).reverse();
    const box = $('#gachaHistory');
    if (box) box.innerHTML = history.length ? history.map(h => `<span class="gacha-log"><b>#${h.n}</b> <i style="color:${esc(h.color)}">${esc(h.name)}</i> ${esc(h.item)}</span>`).join('') : '暂无';
  }

  function showDraw(records) {
    GACHA_STATE.lastDraw = records;
    const box = $('#gachaResult');
    if (!box) return;
    box.innerHTML = records.map((r, i) => `<div class="gacha-card" style="--rarity:${esc(r.color)}"><b>${esc(r.name)}</b><span>${esc(r.item)}</span><small>#${r.n}</small></div>`).join('');
    renderGacha();
  }

  function bindGacha() {
    archiveSession++;archive=null;archiveScope=null;archiveBusy=false;

    $('#bookGachaMode').onclick=()=>window.MidenStory?.gacha().catch(e=>toast(e.message));
    const seed = $('#gachaSeed').value.trim();
    GACHA_STATE.rows = store.get('gachaRows', null) || poolPreset('gatha');
    $('#gachaEditor').innerHTML = rowsHtml();
    GACHA_STATE.runner = SkimanGacha.createRunner(GACHA_STATE.rows, { seed: seed ? Number(seed) : undefined });
    $('#gachaSeed').value = String(GACHA_STATE.runner.seed);
    $('#gachaSeed').oninput=()=>{GACHA_STATE.runner=null;detachArchive();$('#gachaResult').innerHTML='';$('#gachaTotal').textContent='种子已修改，下次抽取从新模拟开始';$('#gachaStats').innerHTML='';$('#gachaHistory').textContent='暂无';};
    const applyPreset = name => {
      GACHA_STATE.rows = poolPreset(name);
      $('#gachaEditor').innerHTML = rowsHtml();
      savePoolEdit();
    };
    $('#gachaPresetDefault').onclick = () => applyPreset('gatha');
    $('#gachaLite').onclick = () => applyPreset('lite');
    $('#gachaAddRow').onclick = () => {
      GACHA_STATE.rows = readRows();
      GACHA_STATE.rows.push({ name: 'UR', rate: 1, pity: 0, color: '#c48bd8', items: ['自定义奖励'] });
      $('#gachaEditor').innerHTML = rowsHtml();
      savePoolEdit();
      const name = $('#gachaEditor .gacha-row:last-child .gacha-name');
      name.focus();
      name.select();
    };
    $('#gachaReset').onclick = () => {
      detachArchive();
      store.set('gachaRows', readRows());
      const s = $('#gachaSeed').value.trim();
      GACHA_STATE.runner = SkimanGacha.createRunner(readRows(), { seed: s ? Number(s) : undefined });
      $('#gachaSeed').value = String(GACHA_STATE.runner.seed);
      $('#gachaResult').innerHTML = '<p class="muted">还没有抽奖。</p>';
      renderGacha();
      toast('已重置');
    };
    const drawWith = async count => {
      if(archiveBusy)return;
      syncRunner(false);
      if (!GACHA_STATE.runner) return;
      store.set('gachaRows', GACHA_STATE.rows);
      const session=archiveSession,before=GACHA_STATE.runner.snapshot();
      archiveBusy=true;
      const buttons=$$('.tools-panel button,.tools-panel input,.tools-panel select');buttons.forEach(b=>b.disabled=true);
      try{
        const records=GACHA_STATE.runner.draw(count);
        if(archive)await saveArchive();
        if(session!==archiveSession||!buttons[0]?.isConnected)return;
        showDraw(records);activeArchive();
      }catch(e){if(session!==archiveSession)return;GACHA_STATE.runner=SkimanGacha.createRunner(before.pool,{snapshot:before});renderGacha();archiveStatus('未保存，本次抽奖已撤回：'+e.message);toast(e.message);}
      finally{if(session===archiveSession){archiveBusy=false;buttons.forEach(b=>b.disabled=false);if(archive&&$('#gachaArchivePrev')){$('#gachaArchivePrev').disabled=historyOffset===0;$('#gachaArchiveNext').disabled=historyOffset+200>=archive.recordCount;}}}
    };
    $('#gachaDraw1').onclick = () => drawWith(1);
    $('#gachaDraw10').onclick = () => drawWith(10);
    $('#gachaDraw100').onclick = () => drawWith(100);
    $('#gachaExport').onclick = act(async () => {
      if (!GACHA_STATE.runner) return;
      let records=GACHA_STATE.runner.history;
      if(archive){
        records=[];const run=archive,sc={...archiveScope};
        for(let offset=0;offset<run.recordCount;offset+=200){
          const page=await api(query('/api/w/gacha-runs',{...sc,id:run.id,offset}));
          if(page.revision!==run.revision)throw Error('档案已变化，请重新读取后导出');
          records.push(...page.records);
        }
      }
      const csv=v=>'"'+String(v).replaceAll('"','""')+'"';
      const lines = ['序号,稀有度,条目'].concat(records.map(h => [h.n,h.name,h.item].map(csv).join(',')));
      await copyText(lines.join('\n'));
      toast('记录已复制到剪贴板（' + records.length + ' 条）');
    });
    renderGacha();
    archiveAction(bindArchives).catch(e=>archiveStatus('读取档案失败：'+e.message));
  }

  function mount(pageRoot, openAiSettings) {
    pageRoot.innerHTML = `<div class="page tools-page">
      <h1>工具</h1>
      <div id="toolsBody"></div>
    </div>`;
    const body = $('#toolsBody');
    if (root.SkimanNamegenPage) root.SkimanNamegenPage.mount(body, openAiSettings);
    else body.innerHTML = '<p class="muted">取名器模块未载入，请重启弥灯MIDEN。</p>';
  }

  root.SkimanTools = { mount };
})(typeof window !== 'undefined' ? window : globalThis);
