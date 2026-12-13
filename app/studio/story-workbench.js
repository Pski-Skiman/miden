/* Author records stay readable Markdown; all writes require an explicit action. */
'use strict';
window.MidenStory=(()=>{
  const ws=()=>NovelWorkspace,scope=()=>ws().scope(),get=(route,params={})=>api(query('/api/w/'+route,{...scope(),...params}));
  const fields=['采用状态','章ID','关联实体','视角','可见范围','故事时间','叙述顺序','身体年龄','记忆经历','事件ID','所属','实例ID','字段','值','阶段','来源','可靠性','前置条件','原记录ID'];
  const kinds=['设定','事件','人物状态','秘密认知','伏笔','来源对照','空间设施','抽奖采纳','规则核对','作者反馈'];
  let pinned=null;
  function renderPinned(){
    const existing=document.getElementById('pinnedChapterContext');
    const active=pinned&&pinned.root===ws().info()?.root&&pinned.docId===ws().current()?.docId;
    if(active&&existing?.pinnedData===pinned)return;
    existing?.remove();
    if(!active)return;
    const anchor=document.getElementById('chapterLinkedNotes');if(!anchor)return;
    const panel=document.createElement('section');panel.id='pinnedChapterContext';panel.className='pinned-context';
    panel.pinnedData=pinned;
    panel.innerHTML='<h3>本章资料快照 <button id="unpinContext" aria-label="取消固定本章资料">×</button></h3><small>修改来源后，重新查询可更新快照。</small>'+pinned.records.map(r=>`<details><summary>${esc(r.title)} · ${writingState(r.fields['采用状态'])}</summary><pre>${esc(r.text)}</pre><small>${esc(r.fields['来源']||'来源未登记')}</small></details>`).join('')+pinned.symbols.map(s=>`<p>${esc(s.name)} · ${writingState(s.status)}<small>${esc(s.doc)}:${s.line}</small></p>`).join('');
    anchor.after(panel);document.getElementById('unpinContext').onclick=()=>{pinned=null;panel.remove();};
  }
  const select=(id,rows,value='')=>`<select id="${id}">${rows.map(([v,label])=>`<option value="${esc(v)}" ${v===value?'selected':''}>${esc(label)}</option>`).join('')}</select>`;
  async function board(initial='本章上下文'){
    await ws().flush(true);
    const doc=ws().current(),root=ws().info().root,sc={...scope()};
    let rows=await get('story'),tab=initial;
    const dialog=modal('故事工作台',`<div class="toolbar story-tabs">${['本章上下文','记录与来源','事件泳道','人物状态','秘密认知','伏笔','空间设施','全书批注'].map(t=>`<button data-story-tab="${t}">${t==='全书批注'?'工程批注':t}</button>`).join('')}</div><div class="toolbar"><input id="storyQuery" placeholder="筛选标题、人物或来源"><button id="newStoryRecord">登记记录</button></div><div id="storyContent"></div>`);dialog.classList.add('story-dialog');
    const current=()=>dialog.open&&ws().info().root===root;
    async function draw(){
      if(!current())return;
      $$('[data-story-tab]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.storyTab===tab)));
      const content=$('#storyContent'),q=$('#storyQuery').value;
      let list=rows.filter(r=>!q||JSON.stringify(r).includes(q));
      if(tab==='本章上下文'){
        if(!doc){content.textContent='请先打开章节。';return;}
        content.innerHTML='<label>当前视角<input id="contextViewpoint" placeholder="留空仅看读者已知"></label><button id="refreshChapterContext">查询</button><button id="copyChapterPackage" disabled>复制本章任务包</button><button id="pinChapterContext" disabled>固定到资料栏</button><div id="chapterContextRows"></div>';
        $('#refreshChapterContext').onclick=act(async()=>{const data=await get('context',{path:doc.path,viewpoint:$('#contextViewpoint').value});if(!current())return;const box=$('#chapterContextRows');if(!box)return;box.innerHTML=`<p class="muted">${data.hiddenSecrets} 条秘密记录按视角隐藏。</p><h3>明确关联本章的记录</h3>`+cards(data.records)+'<h3>名称命中的设定来源</h3>'+data.symbols.map(s=>`<button class="result-row" data-story-source="${esc(s.doc)}">${esc(s.name)} · ${writingState(s.status)}<small>${esc(s.doc)}:${s.line}</small></button>`).join('');bindSources();bindCards(data.records);$('#copyChapterPackage').disabled=false;$('#copyChapterPackage').onclick=act(async()=>{const pack='# 本章任务包\n\n当前章：'+doc.path+'\n视角：'+($('#contextViewpoint').value||'读者已知')+'\n\n'+data.records.map(r=>'## '+r.kind+' · '+r.title+'\n状态：'+writingState(r.fields['采用状态'])+'\n来源：'+(r.fields['来源']||'未登记')+'\n'+r.text).join('\n\n')+'\n\n## 当前章节\n'+doc.text;await navigator.clipboard.writeText(pack);toast('已复制本章及明确关联的可见记录；未发送到模型');});$('#pinChapterContext').disabled=false;$('#pinChapterContext').onclick=()=>{pinned={root,docId:doc.docId,...data};dialog.close();MidenTools.revealInspector();renderPinned();};});await $('#refreshChapterContext').onclick();return;
      }
      if(tab==='全书批注'){
        const data=await get('review'),nodes=ws().info().nodes; if(!current())return;
        const comments=data.comments.filter(c=>!c.resolved&&(!q||c.comment.includes(q)||c.quote.includes(q)));
        content.innerHTML=`<p>${comments.length} 条未解决批注，包含来源文件已移出的孤立批注。</p>`+comments.map(c=>{const matches=nodes.filter(n=>n.docId===c.docId),n=matches.length===1?matches[0]:null;return `<section class="review-item"><b>${esc(n?.path||'文件已移出或身份有歧义')}</b><blockquote>${esc(c.quote)}</blockquote><p>${esc(c.comment)}</p>${n?`<button data-comment-open="${c.id}">定位并核对</button>`:''}<button data-comment-resolve="${c.id}">标记解决</button></section>`;}).join('');
        $$('[data-comment-resolve]').forEach(b=>b.onclick=act(async()=>{await api('/api/w/review',{...sc,revision:data.revision,action:'resolve',id:b.dataset.commentResolve});await draw();}));
        $$('[data-comment-open]').forEach(b=>b.onclick=act(async()=>{const c=comments.find(c=>c.id===b.dataset.commentOpen),n=nodes.find(n=>n.docId===c.docId);dialog.close();await ws().open(n.path);await MidenTools.jumpComment(c);}));return;
      }
      if(tab==='事件泳道'){
        list=list.filter(r=>r.kind==='事件');const lanes=[...new Set(list.map(r=>r.fields['视角']||'视角未定'))];
        content.innerHTML='<p class="muted">故事时间与叙述顺序独立登记；不推算年龄、时间流速或同时关系。</p><div class="story-lanes">'+lanes.map(l=>`<section><h3>${esc(l)}</h3>${cards(list.filter(r=>(r.fields['视角']||'视角未定')===l).sort((a,b)=>{const x=a.fields['叙述顺序'],y=b.fields['叙述顺序'];return x&&y&&Number.isFinite(+x)&&Number.isFinite(+y)?+x-+y:0;}))}</section>`).join('')+'</div>';
      }else{
        if(['人物状态','秘密认知','伏笔','空间设施'].includes(tab))list=list.filter(r=>r.kind===tab);
        content.innerHTML=(tab==='秘密认知'?'<p>作者视图：这里包含作者事实与未公开秘密。本章上下文会按视角过滤。</p>':'')+cards(list);
      }
      bindCards(list);bindSources();
    }
    function cards(list){return list.map(r=>`<section class="story-record"><div><b>${esc(r.title)}</b><span class="story-state">${writingState(r.fields['采用状态'])} · ${esc(r.kind)}</span></div><dl>${fields.filter(k=>k!=='采用状态'&&r.fields[k]).map(k=>`<dt>${esc(k)}</dt><dd>${esc(r.fields[k])}</dd>`).join('')}</dl><pre>${esc(r.text)}</pre><button data-story-edit="${esc(r.id)}">编辑记录</button><button data-story-source="${esc(r.path)}">打开文档</button></section>`).join('')||'<p class="muted">暂无记录。</p>';}
    function bindCards(list){$$('[data-story-edit]').forEach(b=>b.onclick=()=>{const r=list.find(r=>r.id===b.dataset.storyEdit);dialog.close();record(r);});}
    function bindSources(){$$('[data-story-source]').forEach(b=>b.onclick=act(async()=>{dialog.close();await ws().open(b.dataset.storySource);}));}
    $$('[data-story-tab]').forEach(b=>b.onclick=act(async()=>{tab=b.dataset.storyTab;await draw();}));$('#storyQuery').oninput=act(draw);$('#newStoryRecord').onclick=()=>{dialog.close();record(null,doc);};await draw();
  }
  async function record(existing=null,chapter=ws().current(),preset={}){
    const sc={...scope()},nodes=ws().info().nodes.filter(n=>['chapter','scene'].includes(n.resourceType)).sort((a,b)=>a.manuscriptOrder-b.manuscriptOrder);
    const values={采用状态:'草稿',章ID:chapter&&['chapter','scene'].includes(chapter.resourceType)?chapter.docId:'',...existing?.fields,...preset.fields};
    // 表单分组只影响展示。折叠字段仍使用原值，避免编辑标题时丢掉时间、来源或关联。
    const labels={'章ID':'关联章节','关联实体':'关联对象','事件ID':'事件编号','实例ID':'实例编号','原记录ID':'原记录编号'};
    function field(i){
      const k=fields[i],v=esc(values[k]||'');
      return `<label>${labels[k]||k}<input id="recordField${i}" maxlength="2000" value="${v}"></label>`;
    }
    const group=(label,ids)=>`<details><summary>${label}</summary><div class="record-row">${ids.map(field).join('')}</div></details>`;
    const chapters=nodes.map(n=>[n.docId,MidenWorkspaceSession.displayTitle(n.title||n.path)]);
    const dialog=modal(existing?'编辑创作记录':'新建创作记录',`<form id="storyRecordForm" class="note-create-form">
      <fieldset class="note-create-fields">
        <label>标题<input id="recordTitle" required maxlength="120" autofocus value="${esc(existing?.title||preset.title||'')}"></label>
        <div class="record-row">
          <label>类型${select('recordKind',kinds.map(x=>[x,x]),existing?.kind||preset.kind||'设定')}</label>
          <label>状态<select id="recordField0">${stateOptions(values['采用状态'])}</select></label>
        </div>
        <label>内容<textarea id="recordText" rows="4" maxlength="100000">${esc(existing?.text||preset.text||'')}</textarea></label>
        <label>关联章节${select('recordField1',[['','不关联'],...chapters],values['章ID'])}</label>
        ${group('人物与时间',[2,3,4,5,6,7,8])}
        ${group('事件与属性',[9,10,11,12,13,14])}
        ${group('来源与关联',[15,16,17,18])}
      </fieldset>
      <footer class="note-create-actions"><button type="button" id="cancelRecord">取消</button><button class="primary">保存记录</button></footer>
    </form>`);
    dialog.classList.add('note-create-dialog');
    $('#cancelRecord').onclick=()=>dialog.close();
    $('#storyRecordForm').onsubmit=act(async e=>{e.preventDefault();const data={...sc,kind:$('#recordKind').value,title:$('#recordTitle').value,text:$('#recordText').value,fields:Object.fromEntries(fields.map((k,i)=>[k,$('#recordField'+i).value]))};if(existing){
      Object.assign(data,{path:existing.path,revision:existing.revision});
      // 老记录的事实类型有独立语义，未切换状态时保留。
      const before=existing.fields['采用状态'];
      if(before&&data.fields['采用状态']===writingState(before))data.fields['采用状态']=before;
    }const result=await api('/api/w/story',data);dialog.close();if(ws().current()?.path===result.path)await ws().reloadDisk();await ws().refreshAfterChange();toast('记录已保存');});
  }
  async function organization(){
    await ws().flush(true);const sc={...scope()};let data=await get('organization'),nodes=data.chapters;
    const dialog=modal('卷章与场景顺序','<p>调整后，正文目录和默认导出会使用相同顺序。</p><div id="manuscriptOrder"></div><button id="saveManuscriptOrder" class="primary">保存顺序</button><details><summary>关联大纲 / 梗概 / 场景</summary><label>资料<select id="chapterLinkSource"></select></label><label>所属章节<select id="chapterLinkTarget"></select></label><button id="linkChapterResource">保存关联</button></details>');
    function draw(){
      $('#manuscriptOrder').innerHTML=nodes.map((n,i)=>`<section><div class="export-chapter"><button data-manuscript-open="${i}">${esc(n.path)}</button><button data-manuscript-up="${i}" ${i===0?'disabled':''}>↑</button><button data-manuscript-down="${i}" ${i===nodes.length-1?'disabled':''}>↓</button></div>${data.related.filter(r=>r.chapterId===n.docId).map(r=>`<button class="result-row manuscript-related" data-related-source="${esc(r.path)}">↳ ${esc(r.resourceType+' · '+r.title)}</button>`).join('')}</section>`).join('');
      for(const [name,d]of [['up',-1],['down',1]])$$('[data-manuscript-'+name+']').forEach(b=>b.onclick=()=>{const i=+b.dataset[name==='up'?'manuscriptUp':'manuscriptDown'];[nodes[i],nodes[i+d]]=[nodes[i+d],nodes[i]];draw();});
      $$('[data-manuscript-open]').forEach(b=>b.onclick=act(async()=>{dialog.close();await ws().open(nodes[+b.dataset.manuscriptOpen].path);}));
      $$('[data-related-source]').forEach(b=>b.onclick=act(async()=>{dialog.close();await ws().open(b.dataset.relatedSource);}));
      $('#chapterLinkSource').innerHTML=data.related.map((r,i)=>`<option value="${i}">${esc(r.path)}</option>`).join('');
      $('#chapterLinkTarget').innerHTML='<option value="">取消关联</option>'+nodes.filter(n=>n.resourceType==='chapter').map(n=>`<option value="${esc(n.docId)}">${esc(n.path)}</option>`).join('');
      $('#chapterLinkSource').onchange=()=>{$('#chapterLinkTarget').value=data.related[+$('#chapterLinkSource').value]?.chapterId||'';};$('#chapterLinkSource').onchange();
    }draw();
    $('#linkChapterResource').onclick=act(async()=>{const r=data.related[+$('#chapterLinkSource').value];if(!r)return toast('先创建大纲、梗概或场景');const result=await api('/api/w/chapter-link',{...sc,path:r.path,revision:r.revision,chapterId:$('#chapterLinkTarget').value});r.chapterId=result.meta['章ID']||'';r.revision=result.revision;if(ws().current()?.path===r.path){ws().current().revision=result.revision;ws().current().meta=result.meta;}draw();toast('关联已保存，正文未改动');});
    $('#saveManuscriptOrder').onclick=act(async()=>{await api('/api/w/organization',{...sc,revision:data.revision,order:nodes.map(n=>n.docId)});dialog.close();await ws().refreshAfterChange();toast('长期顺序已保存');});
  }
  async function gacha(){
    if(!ws().info())return toast('请先打开工程');
    await ws().flush(true);const sc={...scope()},preference='miden-book-gacha:'+JSON.stringify(sc);let loaded=null,runner=null,owner='',pool='',busy=false,ticket=0;const profiles=await api(query('/api/w/gacha',{...sc,profiles:1}));
    const bookRows=SkimanGacha.DEFAULT_POOL.map(r=>({...r,items:['条目未定']}));
    const dialog=modal('工程抽奖模拟',`<p>独立人物、独立池分别保存保底。保底抽选最高档并冻结其他计数；自然抽只清中选档。每抽消耗未定，不扣除资产。模拟不会成为正式剧情。</p><label>选择人物／已有档案<select id="bookGachaProfile"><option value="">手动输入其他人物</option>${profiles.owners.map(p=>`<option value="${esc(p.owner)}">${esc(p.label)}${p.legacy?'（历史名称档案）':''} · 界律 ${p.pools.界律||0} / 转生 ${p.pools.转生||0}抽</option>`).join('')}</select></label><details id="bookGachaManual"><summary>手动人物标识</summary><input id="bookGachaOwner" placeholder="其他人物的明确名称" maxlength="120"></details><label>卡池<select id="bookGachaPool"><option>界律</option><option>转生</option></select></label><button id="loadBookGacha">重新载入</button><p id="bookGachaStatus" role="status"></p><div id="bookGachaControls" hidden><div class="toolbar"><button data-book-draw="1">模拟1抽</button><button data-book-draw="10">模拟10抽</button><button data-book-draw="100">模拟100抽</button><button id="acceptBookDraw">登记选中的采纳记录</button></div><p id="bookGachaCounters"></p><div id="bookGachaResults"></div><details><summary>完整长期历史</summary><p id="bookGachaArchiveInfo"></p><button id="bookGachaPrev">上一页</button><button id="bookGachaNext">下一页</button><pre id="bookGachaArchive" style="max-height:360px;overflow:auto"></pre></details></div>`);
    const controls=$('#bookGachaControls'),alive=()=>dialog.open&&controls.isConnected;let archiveOffset=0;
    function renderArchive(data){if(!alive())return;$('#bookGachaArchiveInfo').textContent=`已保存 ${data.recordCount} 条 · 当前 ${data.recordCount?data.offset+1:0}–${data.offset+data.records.length}`+(data.recordStart>1?`；旧版本早于第${data.recordStart}抽的记录已缺失，不能还原`:'');$('#bookGachaArchive').textContent=data.records.map(r=>`#${r.n} ${r.rarity} ${r.forced?'保底':'自然'} · ${r.item||'条目未定'}`).join('\n');archiveOffset=data.offset;}
    for(const [id,delta] of [['bookGachaPrev',-200],['bookGachaNext',200]])$('#'+id).onclick=act(async()=>{if(!loaded||busy)return;const version=ticket;const offset=Math.max(0,Math.min(Math.floor(Math.max(0,loaded.recordCount-1)/200)*200,archiveOffset+delta));const result=await api(query('/api/w/gacha',{...sc,owner,pool,offset}));if(alive()&&version===ticket)renderArchive(result);});
    function draw(){if(!alive())return;const profile=profiles.owners.find(p=>p.owner===owner);if(profile){profile.pools[pool]=runner.total;const option=[...$('#bookGachaProfile').options].find(o=>o.value===owner);if(option)option.textContent=profile.label+(profile.legacy?'（历史名称档案）':'')+' · 界律 '+(profile.pools.界律||0)+' / 转生 '+(profile.pools.转生||0)+'抽';}$('#bookGachaCounters').textContent=`${profiles.owners.find(p=>p.owner===owner)?.label||owner} · ${pool} · 已模拟 ${runner.total} 抽 · `+runner.pool.filter(p=>p.pity).map(p=>p.name+':'+runner.counters[runner.pool.indexOf(p)]).join(' / ');$('#bookGachaResults').innerHTML=runner.history.slice(-100).reverse().map(r=>`<label class="story-draw"><input type="checkbox" data-accept-draw="${r.n}">#${r.n} ${esc(r.rarity)} ${r.forced?'保底':'自然'} · 条目未定</label>`).join('');}
    const invalidate=()=>{ticket++;$('#bookGachaControls').hidden=true;runner=null;loaded=null;};$('#bookGachaOwner').oninput=()=>{invalidate();$('#bookGachaProfile').value='';$('#bookGachaStatus').textContent='人物已修改，请载入该人物卡池';};
    async function load(){
      if(busy)return;const chosen=$('#bookGachaOwner').value.trim(),chosenPool=$('#bookGachaPool').value;
      invalidate();const requestVersion=++ticket;if(!chosen){$('#bookGachaStatus').textContent='请选择人物或输入其他人物名称';return;}
      $('#bookGachaStatus').textContent='正在载入…';
      try{const result=await api(query('/api/w/gacha',{...sc,owner:chosen,pool:chosenPool}));
        if(!alive()||requestVersion!==ticket)return;
        owner=chosen;pool=chosenPool;loaded=result;runner=SkimanGacha.createRunner(bookRows,{mode:'book',snapshot:result.snapshot||undefined});
        $('#bookGachaControls').hidden=false;draw();renderArchive(loaded);
        $('#bookGachaStatus').textContent='当前：'+($('#bookGachaProfile').selectedOptions[0]?.value?$('#bookGachaProfile').selectedOptions[0].textContent.split(' · ')[0]:owner)+' · '+pool+' · 续抽自动保存';
        try{localStorage.setItem(preference,JSON.stringify({owner,pool}));}catch(_){}
      }catch(e){if(alive()&&requestVersion===ticket)$('#bookGachaStatus').textContent='载入失败：'+e.message;throw e;}
    }
    $('#loadBookGacha').onclick=act(load);
    $('#bookGachaPool').onchange=act(load);
    $('#bookGachaProfile').onchange=act(async()=>{$('#bookGachaOwner').value=$('#bookGachaProfile').value;$('#bookGachaManual').open=!$('#bookGachaProfile').value;await load();});
    $$('[data-book-draw]').forEach(b=>b.onclick=act(async()=>{if(!runner||!loaded||busy)return;busy=true;for(const e of [...$$('[data-book-draw]'),$('#bookGachaOwner'),$('#bookGachaProfile'),$('#bookGachaPool'),$('#loadBookGacha'),$('#acceptBookDraw')])e.disabled=true;const before=runner.snapshot();try{runner.draw(+b.dataset.bookDraw);loaded=await api('/api/w/gacha',{...sc,owner,pool,revision:loaded.revision,snapshot:runner.snapshot()});draw();renderArchive(loaded);}catch(e){runner=SkimanGacha.createRunner(bookRows,{mode:'book',snapshot:before});throw e;}finally{busy=false;if(alive())for(const e of [...$$('[data-book-draw]'),$('#bookGachaOwner'),$('#bookGachaProfile'),$('#bookGachaPool'),$('#loadBookGacha'),$('#acceptBookDraw')])if(e)e.disabled=false;}}));
    $('#acceptBookDraw').onclick=()=>{const selected=$$('[data-accept-draw]:checked').map(b=>runner.history.find(r=>r.n===+b.dataset.acceptDraw));if(!selected.length)return toast('请先选择需要登记的结果');dialog.close();record(null,null,{kind:'抽奖采纳',title:(profiles.owners.find(p=>p.owner===owner)?.label||owner)+' · '+pool+'抽奖采纳',fields:{关联实体:owner,采用状态:'草稿',来源:`工程模拟 seed=${runner.seed}；抽次=${selected.map(r=>r.n).join(',')}；卡池=${pool}`},text:selected.map(r=>`- #${r.n}：${r.rarity}（${r.forced?'保底':'自然'}）`).join('\n')});};
    let remembered;try{remembered=JSON.parse(localStorage.getItem(preference));}catch(_){}
    const initial=profiles.owners.find(p=>p.owner===remembered?.owner)||(!remembered&&profiles.owners[0]);
    if(initial){$('#bookGachaProfile').value=initial.owner;$('#bookGachaOwner').value=initial.owner;$('#bookGachaPool').value=remembered?.pool==='转生'?'转生':'界律';await load();}
    else{$('#bookGachaManual').open=true;$('#bookGachaStatus').textContent='请选择人物或输入其他人物名称';}

  }
  return {board,record,organization,gacha,renderPinned};
})();
