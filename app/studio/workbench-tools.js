/* Task workspaces and writing aids share the active project/document model. */
'use strict';
window.MidenTools = (() => {
  const ws=()=>NovelWorkspace, info=()=>ws().info(), scope=()=>ws().scope();
  const key=kind=>'miden-'+kind+':'+info().root.replaceAll('\\','/').toLowerCase();
  const stored=(kind,fallback)=>{try{return JSON.parse(localStorage.getItem(key(kind)))||fallback;}catch(_){return fallback;}};
  const put=(kind,value)=>{try{localStorage.setItem(key(kind),JSON.stringify(value));}catch(_){toast('界面设置未能保留');}};
  let trail=[],trailRoot='',navigating=false,compactPanel='',observedPage=null,treeRequested=false,inspectorRequested=false;
  const paneObserver=typeof ResizeObserver==='function'?new ResizeObserver(layout):null;
  function pushTrail(path){trail.push({path});if(trail.length>60)trail.shift();}
  function updateBackButton(){const button=$('#navigateBack');if(button)button.disabled=navigating||trail.length<2;}
  function rememberSearchPosition(path,position,revision){
    const previous=trail.at(-1);
    if(previous?.path!==path)return;
    Object.assign(previous,{position,revision});
    pushTrail(path);
    updateBackButton();
  }
  async function navigateBack(){
    const target=trail.at(-2),root=trailRoot;
    if(!target||navigating)return;
    navigating=true;updateBackButton();
    try{
      await ws().open(target.path);
      if(info()?.root!==root||ws().current()?.path!==target.path)return;
      trail.pop();
      const editor=ws().editor(),position=target.position;
      if(editor&&position&&ws().current().revision===target.revision){
        editor.dispatch({selection:{anchor:position.anchor,head:position.head}});
        editor.focus();
        requestAnimationFrame(()=>{if(ws().editor()===editor){editor.scrollDOM.scrollTop=position.scroll;ws().saveSession();}});
      }
    }finally{navigating=false;updateBackButton();}
  }
  function layout(){
    const page=$('.novel-workspace');if(!page)return;
    const data=stored('layout',{});
    const treeWidth=Math.max(150,Math.min(330,data.treeWidth||210));
    const inspectorWidth=Math.max(200,Math.min(420,data.inspectorWidth||270));
    const preferredTree=treeRequested||(data.tree??true);
    const preferredInspector=inspectorRequested||(data.inspector??(page.clientWidth>1050));
    const preview=page.classList.contains('reference-visible');
    const focused=page.classList.contains('focus');
    const calculator=page.dataset?.view==='calculator'&&!page.classList.contains('show-document-info');
    const compact=!document.body.hasAttribute('data-mobile')&&page.clientWidth<Math.max(800,510+(preferredTree?treeWidth:0)+(preferredInspector||preview?inspectorWidth:0));
    const tree=!focused&&(compact?compactPanel==='tree'&&!preview:preferredTree);
    const inspector=!calculator&&(compact?(compactPanel==='inspector'||preview):preview||(!focused&&preferredInspector));
    page.classList.toggle('compact-panes',compact);
    page.classList.toggle('hide-tree',!tree);page.classList.toggle('hide-inspector',!inspector);page.classList.toggle('hide-problems',!data.problems);
    page.style.setProperty('--tree-width',treeWidth+'px');page.style.setProperty('--inspector-width',inspectorWidth+'px');
    for(const [name,shown] of Object.entries({tree,inspector,problems:!!data.problems}))$('#toggle-'+name)?.setAttribute('aria-pressed',String(shown));
    if($('#workspacePreset'))$('#workspacePreset').value=data.preset||'write';
    window.MidenStory?.renderPinned();
  }
  function changeLayout(name){
    const page=$('.novel-workspace');
    if(name==='inspector'&&page.classList.contains('reference-visible')){ws().closeReference();return;}
    if(name==='tree')treeRequested=false;
    if(name==='inspector'){
      inspectorRequested=false;
      if(page.dataset?.view==='calculator')page.classList.toggle('show-document-info',page.classList.contains('hide-inspector'));
    }
    if(name!=='problems'&&page.classList.contains('compact-panes')){
      if(name==='tree'&&page.classList.contains('reference-visible'))ws().closeReference(false);
      compactPanel=compactPanel===name?'':name;
    }else{
      const data=stored('layout',{});
      data[name]=page.classList.contains('hide-'+name);
      put('layout',data);
    }
    layout();
    if(page.classList.contains('compact-panes')&&compactPanel===name)$('#workspace'+(name==='tree'?'Tree':'Inspector'))?.focus();
  }
  function mount(){
    if(!info()||!$('.novel-workspace'))return;
    if(trailRoot!==info().root){trailRoot=info().root;trail=[];compactPanel='';treeRequested=false;inspectorRequested=false;}
    const page=$('.novel-workspace');
    if(observedPage!==page){paneObserver?.disconnect();paneObserver?.observe(page);observedPage=page;}
    const doc=ws().current();if(doc&&!navigating&&trail.at(-1)?.path!==doc.path)pushTrail(doc.path);
    const bar=document.createElement('div');
    bar.className='workbench-actions';
    bar.innerHTML=`<button id="navigateBack" title="${uiText('workspace.backHint')}">${uiText('workspace.back')}</button>
      <button id="toggle-tree" aria-controls="workspaceTree"><img class="action-glyph" src="${window.SkimanMedia?.icon('directory_tree')||'assets/ui/book.png'}" alt="">${uiText('workspace.files')}</button>
      <button id="toggle-inspector" aria-controls="workspaceInspector"><img class="action-glyph" src="${window.SkimanMedia?.icon('index_cards')||'assets/ui/book.png'}" alt="">${uiText('workspace.references')}</button>
      <button id="readingPreview"><img class="action-glyph" src="${window.SkimanMedia?.icon('journal')||'assets/ui/book.png'}" alt="">${uiText('workspace.reading')}</button>
      <button id="chapterComments"><img class="action-glyph" src="${window.SkimanMedia?.icon('note_pin')||'assets/ui/book.png'}" alt="">${uiText('workspace.comments')}</button>
      <details class="workspace-menu" id="workspaceTools"><summary><img class="action-glyph" src="${window.SkimanMedia?.icon('toolbox')||'assets/ui/book.png'}" alt="">${uiText('workspace.tools')}</summary><div class="workspace-menu-items">
        <select id="workspacePreset" aria-label="工作区布局"><option value="write">${uiText('workspace.preset.write')}</option><option value="setting">${uiText('workspace.preset.setting')}</option><option value="review">${uiText('workspace.preset.review')}</option></select>
        <button id="chapterContext">本章上下文</button><button id="toggle-problems">问题栏</button><button id="layoutSettings">布局尺寸</button>
        <button id="mobileHandoff">双端同步</button><button id="actionPalette">全部操作</button><button id="writingGoal">${uiText('manuscript.goal')}</button>
      </div></details><span id="goalProgress" class="muted"></span>`;
    $('.workspace-head').after(bar);
    updateBackButton();$('#navigateBack').onclick=act(navigateBack);
    for(const name of ['tree','inspector','problems'])$('#toggle-'+name).onclick=()=>changeLayout(name);
    $('#workspacePreset').onchange=e=>{const preset=e.target.value;compactPanel=preset==='setting'?'inspector':'';put('layout',{...stored('layout',{}),preset,tree:true,inspector:preset!=='write',problems:preset==='review'});layout();};
    const tools=$('#workspaceTools');
    tools.addEventListener('click',event=>{
      if(!event.target.closest('button'))return;
      const close=()=>{tools.open=false;if(tools.contains(document.activeElement))tools.querySelector('summary').focus();};
      const dialog=$('#dialog');
      if(dialog?.open)dialog.addEventListener('close',close,{once:true});else close();
    });
    tools.addEventListener('keydown',event=>{if(event.key==='Escape'&&tools.open){tools.open=false;tools.querySelector('summary').focus();event.stopPropagation();}});
    page.addEventListener('keydown',event=>{
      if(event.key!=='Escape'||!page.classList.contains('compact-panes'))return;
      const panel=event.target.closest('.project-tree,.inspector');
      if(!panel)return;
      if(panel.matches('.inspector')&&page.classList.contains('reference-visible'))ws().closeReference();
      else{compactPanel='';layout();$('#toggle-'+(panel.matches('.inspector')?'inspector':'tree'))?.focus();}
      event.stopPropagation();
    });
    $('#layoutSettings').onclick=()=>{const data=stored('layout',{}),d=modal('布局尺寸',`<label>文件树宽度<input id="treeWidth" type="range" min="150" max="330" value="${data.treeWidth||210}"></label><label>资料栏宽度<input id="inspectorWidth" type="range" min="200" max="420" value="${data.inspectorWidth||270}"></label><button id="resetLayout">恢复默认布局</button>`);for(const n of ['treeWidth','inspectorWidth'])$('#'+n).oninput=e=>{put('layout',{...stored('layout',{}),[n]:+e.target.value});layout();};$('#resetLayout').onclick=()=>{localStorage.removeItem(key('layout'));layout();d.close();};};
    $('#chapterContext').onclick=act(()=>MidenStory.board());$('#readingPreview').onclick=reading;$('#chapterComments').onmousedown=e=>e.preventDefault();$('#chapterComments').onclick=act(comments);$('#mobileHandoff').onclick=()=>MidenSync.open();$('#actionPalette').onclick=commands;$('#writingGoal').onclick=act(goal);layout();updateGoal();
  }
  function revealProblems(){const data=stored('layout',{});data.problems=true;put('layout',data);layout();}
  function reading(){
    const doc=ws().current();if(!doc)return;
    const d=modal('阅读预览 · '+doc.title,'<div class="toolbar"><select id="readingWidth"><option value="360px">手机宽度</option><option value="720px">宽屏阅读</option></select><label>字号 <input id="readingSize" type="range" min="16" max="28" value="20"></label></div><p class="muted">本地只读预览；实际发布平台排版可能不同。</p><article id="readingText"></article>');
    const article=$('#readingText');MidenDocument.render(article,doc.text,{path:doc.path,scope:doc.scope,onLink:url=>{d.close();MidenDocument.navigate(url,doc.path);}});const apply=()=>{article.style.maxWidth=$('#readingWidth').value;article.style.fontSize=$('#readingSize').value+'px';};$('#readingWidth').onchange=$('#readingSize').oninput=apply;apply();d.classList.add('reading-dialog');const add=document.createElement('button');add.onmousedown=e=>e.preventDefault();add.id='readingAnnotate';add.textContent='批注选文';article.before(add);add.onclick=()=>{try{const r=MidenMarkdown.selection(article);const ed=ws().editor();if(ws().current()!==doc||doc.text!==article._markdownText)throw Error('原文已变化，请重新打开阅读');ed.dispatch({selection:{anchor:r.start,head:r.end}});d.close();comments();}catch(e){toast(e.message);}};
  }
  function commandChoices(){
    return [
      ['本章上下文',()=>MidenStory.board()],
      ['创作记录与来源',()=>MidenStory.board('记录与来源')],
      ['事件泳道',()=>MidenStory.board('事件泳道')],
      ['人物状态与资产',()=>MidenStory.board('人物状态')],
      ['秘密与角色认知',()=>MidenStory.board('秘密认知')],
      ['伏笔账本',()=>MidenStory.board('伏笔')],
      ['工程未解决批注',()=>MidenStory.board('全书批注')],
      ['卷章与场景顺序',()=>MidenStory.organization()],
      ['美术与界面样板',()=>window.open('art-preview.html','_blank','noopener')],
      ['新建章节',()=>$('#newChapter').click()],
      ['按当前大纲选文建章',outlineChapter],
      ['新建内容',()=>ws().newResource()],
      ['快速查找',()=>ws().palette()],
      [MidenLanguage.text('search.title'),()=>ws().references()],
      ['人物与地点提及章节',mentions],
      ['阅读预览',reading],
      ['批注',comments],
      ['正文检查',()=>$('#check').click()],
      ['自定义校对词表',proofWords],
      ['文件历史',()=>ws().historyView()],
      [MidenLanguage.text('manuscript.export'),()=>$('#exportBook').click()],
      ['完整工程备份',()=>backup()],
      ['恢复工程备份',()=>restoreBackup()],
      [MidenLanguage.text('project.library'),()=>ws().library()],
      ['今日目标',goal],
      [S.focus?'退出专注':'专注模式',()=>$('#focus').click()]];
  }

  // 文件和操作共用筛选、空结果、键盘与焦点逻辑。每次打开只收集一次候选项。
  function searchDialog(files=null){
    const all=files===null,queryId=all?'commandQuery':'jumpTerm',resultsId=all?'commandResults':'jumpResults';
    const prompt=all?'搜索操作':'搜索文件、人物或操作';
    const dialog=modal(all?'全部操作':'快速查找',`<div class="quick-search">
      <input id="${queryId}" type="search" aria-label="${prompt}" placeholder="${prompt}" autocomplete="off">
      <div id="${resultsId}"></div></div>`);
    const input=$('#'+queryId,dialog),results=$('#'+resultsId,dialog);
    const actions=commandChoices().map(([label,run],index)=>({label,run,kind:'command',index}));
    const entries=[...(files||[]),...actions];
    for(const item of entries)item.search=[item.label,item.detail,item.aliases].join(' ').toLowerCase();
    function filter(){
      const query=input.value.trim().toLowerCase();
      const matches=entries.filter(e=>e.search.includes(query));
      if(query)matches.sort((a,b)=>Number(b.label.startsWith(query))-Number(a.label.startsWith(query)));
      results.innerHTML=matches.map((item,i)=>`<button class="result-row" data-${item.kind}="${item.index}" data-match="${i}">
        ${esc(item.label)}<small>${esc(item.detail||'操作')}</small></button>`).join('')||
        '<p class="muted" role="status">没有找到结果，请换个关键词。</p>';
      results.scrollTop=0;
      results.onclick=act(event=>{
        const button=event.target.closest('[data-match]');
        if(!button)return;
        dialog.close();
        return matches[Number(button.dataset.match)].run();
      });
    }
    input.oninput=filter;
    $('.quick-search',dialog).onkeydown=event=>{
      if(event.isComposing)return;
      const current=event.target;
      if(event.key==='Enter'&&current===input){event.preventDefault();results.querySelector('button')?.click();}
      if(event.key==='ArrowDown'||event.key==='ArrowUp'){
        event.preventDefault();
        if(current===input)(event.key==='ArrowDown'?results.firstElementChild:results.lastElementChild)?.focus();
        else ((event.key==='ArrowDown'?current.nextElementSibling:current.previousElementSibling)||input).focus();
      }
    };
    filter();input.focus();
  }
  function commands(){searchDialog();}
  async function comments(){
    const doc=ws().current(),editor=ws().editor();if(!doc||!editor)return toast('请先打开正文或文字资料');
    const read=$('#markdownReading');if(read&&!read.hidden&&!window.getSelection()?.isCollapsed){try{const selected=MidenMarkdown.selection(read);editor.dispatch({selection:{anchor:selected.start,head:selected.end}});}catch(e){return toast(e.message);}}
    const range=editor.state.selection.main,quote=doc.text.slice(range.from,range.to);await ws().flush(true);
    let data=await api(query('/api/w/review',scope()));
    const d=modal('文档批注',`<p class="muted">批注保存在本工程；原文变化后需重新核对定位。</p><blockquote>${esc(quote||'选择一段文字后可添加批注')}</blockquote>${quote?'<textarea id="reviewComment" maxlength="3000" placeholder="填写批注"></textarea><button id="addReviewComment">添加批注</button>':''}<div id="reviewList"></div>`);
    async function update(payload){data=await api('/api/w/review',{...scope(),revision:data.revision,...payload});draw();}
    function draw(){const rows=data.comments.filter(c=>c.docId===doc.docId);$('#reviewList').innerHTML=rows.map(c=>`<section class="review-item"><blockquote>${esc(c.quote)}</blockquote><p>${esc(c.comment)}</p><small>${c.resolved?'已解决':'待处理'} · ${c.documentRevision===doc.revision?'原版本位置':'原文已变化，请核对'}</small><div><button data-review-jump="${c.id}">定位原文</button><button data-review-resolve="${c.id}">${c.resolved?'重新打开':'解决'}</button><button data-review-delete="${c.id}">删除</button></div></section>`).join('')||'<p>当前文档暂无批注。</p>';
      $$('[data-review-jump]').forEach(b=>b.onclick=act(()=>jumpComment(rows.find(c=>c.id===b.dataset.reviewJump),d)));
      for(const action of ['resolve','delete'])$$('[data-review-'+action+']').forEach(b=>b.onclick=act(()=>update({action,id:b.dataset[action==='resolve'?'reviewResolve':'reviewDelete']})));
    }
    if(quote)$('#addReviewComment').onclick=act(async()=>{await update({action:'add',path:doc.path,documentRevision:doc.revision,start:range.from,end:range.to,quote,comment:$('#reviewComment').value});$('#reviewComment').value='';});draw();
  }
  async function jumpComment(c,dialog){
    const doc=ws().current(),ed=ws().editor();if(!doc||!ed)return toast('请先打开文字文档');
    const text=doc.text,bytes=await crypto.subtle.digest('SHA-1',new TextEncoder().encode(text)),hash=[...new Uint8Array(bytes)].map(b=>b.toString(16).padStart(2,'0')).join('');
    if(ws().current()!==doc)return;
    const stable=c.textHash?c.textHash===hash:c.documentRevision===doc.revision;
    const at=stable?c.start:text.indexOf(c.quote);
    if(at<0||text.slice(at,at+c.quote.length)!==c.quote||!stable&&text.indexOf(c.quote,at+1)>=0)return toast('原文已修改或存在多处相同文字，请手动核对');
    dialog?.close();ed.dispatch({selection:{anchor:at,head:at+c.quote.length},scrollIntoView:true});ed.focus();
  }
  async function updateGoal(){const target=stored('goal',0);if(!$('#goalProgress'))return;if(!target){$('#goalProgress').textContent='';return;}try{const data=await api(query('/api/w/progress',scope()));if($('#goalProgress'))$('#goalProgress').textContent=`今日净增 ${data.net} / ${target} 字`;}catch(_){if($('#goalProgress'))$('#goalProgress').textContent='今日进度暂不可用';}}
  function revealTree(){treeRequested=true;compactPanel='tree';layout();}
  function revealInspector(details=false){
    if(!details){
      const data=stored('layout',{});data.inspector=true;put('layout',data);
      ws().showInspectorView('references');
    }
    inspectorRequested=true;compactPanel='inspector';
    $('.novel-workspace')?.classList.add('show-document-info');layout();
  }
  function diagnostics(text){
    const rows=[];for(const match of text.matchAll(/[^。！？\n]{100,}[。！？]?/g))rows.push({from:match.index,to:match.index+match[0].length,message:'长句超过100字，请核对断句',severity:'warning'});
    const paragraphs=new Map();for(const match of text.matchAll(/[^\n]+/g)){const phrase=match[0].trim();if(phrase.length<15)continue;if(paragraphs.has(phrase))rows.push({from:match.index,to:match.index+match[0].length,message:'与前文存在完全相同的段落，请核对',severity:'warning'});else paragraphs.set(phrase,match.index);}
    for(const line of stored('proofWords','').split('\n')){const [term,suggestion]=line.split('=>').map(s=>s.trim());if(!term)continue;let at=-1;while((at=text.indexOf(term,at+1))>=0){rows.push({from:at,to:at+term.length,message:'自定义校对：'+term+(suggestion?'，建议核对为 '+suggestion:''),severity:'warning'});if(rows.length>=500)return rows;}}return rows;
  }
  function proofWords(){const d=modal('自定义校对词表','<p>每行一个待核对词，可写“词语=&gt;建议”。仅提示，不自动替换。</p><textarea id="proofWordList" maxlength="10000" rows="12"></textarea><button id="saveProofWords">保存词表</button>');$('#proofWordList').value=stored('proofWords','');$('#saveProofWords').onclick=()=>{put('proofWords',$('#proofWordList').value);d.close();toast('词表已保存在本机当前工程设置中');};}
  async function mentions(initial){
    const symbols=initial?[initial]:ws().symbols(),root=info()?.root,projectScope={...scope()};
    if(!symbols.length||!root)return toast(MidenLanguage.text('mentions.noDefinitions'));
    if(!initial)await ws().flush(true);
    if(info()?.root!==root)return;
    const picker=initial?`<h3>${esc(initial.title)}</h3>`:`<div class="toolbar"><select id="mentionSymbol" aria-label="${uiText('mentions.definition')}">${symbols.map((symbol,index)=>`<option value="${index}">${esc(symbol.title+' · '+symbol.kind+' · '+(symbol.doc||symbol.path||''))}</option>`).join('')}</select><button id="findMentions">${uiText('mentions.find')}</button></div>`;
    const dialog=modal(MidenLanguage.text('mentions.title'),`<p class="muted">${uiText('mentions.help')}</p>${picker}<div id="mentionResults" aria-live="polite"></div>`);
    const panel=$('#mentionResults',dialog), selector=$('#mentionSymbol',dialog);
    let controller;
    const onClose=()=>{if(dialog.open&&panel.isConnected)return;controller?.abort();dialog.removeEventListener('close',onClose);};
    dialog.addEventListener('close',onClose);
    async function find(symbol){
      controller?.abort();
      const active=controller=new AbortController();
      const isCurrent=()=>dialog.open&&panel.isConnected&&controller===active&&info()?.root===root;
      panel.textContent=MidenLanguage.text('mentions.loading');
      const groups=new Map(),seen=new Set();
      let limited=false;
      try{
        for(const name of new Set([symbol.title,...(symbol.aliases||[])].map(name=>name?.trim()).filter(Boolean))){
          const hits=await api(query('/api/w/search',{...projectScope,q:name,manuscript:1}),undefined,{signal:active.signal});
          if(!isCurrent())return;
          limited||=hits.length>=200;
          for(const hit of hits){
            const key=hit.path+':'+hit.from;
            if(seen.has(key))continue;
            seen.add(key);
            if(!groups.has(hit.path))groups.set(hit.path,[]);
            groups.get(hit.path).push(hit);
          }
        }
      }catch(error){
        if(isCurrent()&&error.name!=='AbortError')panel.textContent=MidenLanguage.text('mentions.failed',{error:error.message});
        return;
      }
      const rows=[...groups];
      panel.innerHTML=(limited?`<p class="muted">${uiText('mentions.limited')}</p>`:'')+(rows.map(([path,hits],index)=>`<button class="result-row" data-mention="${index}"><strong>${esc(path)}</strong><small>${uiText('mentions.count',{count:hits.length})} · ${esc(hits[0].excerpt)}</small></button>`).join('')||`<p>${uiText('mentions.empty')}</p>`);
      $$('[data-mention]',panel).forEach(button=>button.onclick=act(async()=>{
        if(!isCurrent())return;
        const hit=rows[+button.dataset.mention][1][0];
        dialog.close();
        await ws().openSearchHit(hit,root);
      }));
    }
    if(initial)await find(initial);
    else{
      $('#findMentions',dialog).onclick=act(()=>find(symbols[+selector.value]));
      selector.onchange=()=>{controller?.abort();controller=null;panel.replaceChildren();};
    }
  }
  function outlineChapter(){const doc=ws().current(),editor=ws().editor();if(!doc||!editor||doc.resourceType!=='outline')return toast('请打开大纲并选中一段章纲');const selection=editor.state.selection.main,excerpt=doc.text.slice(selection.from,selection.to).trim();if(!excerpt)return toast('请先选择要建章的章纲');const max=Math.max(0,...info().nodes.filter(n=>n.resourceType==='chapter').map(n=>+(n.name.match(/第(\d+)章/)?.[1]||0)));const d=modal('由选定大纲新建章节',`<p>原大纲保留；新章节正文留空，章纲另存为梗概。</p><label>章号<input id="outlineChapterNo" type="number" min="1" value="${max+1}"></label><label>标题<input id="outlineChapterTitle" maxlength="60" value="${esc(excerpt.split('\n')[0].replace(/^#+\s*/, '').slice(0,40))}"></label><button id="createOutlineChapter">新建章与梗概</button>`);$('#createOutlineChapter').onclick=act(async()=>{await ws().flush(true);const title=$('#outlineChapterTitle').value,no=+$('#outlineChapterNo').value;const chapter=await api('/api/w/new',{...scope(),kind:'chapter',title,params:{no}});const synopsis=await api('/api/w/new',{...scope(),kind:'synopsis',title:'第'+no+'章_'+title+'_章纲'});await api('/api/w/save',{...scope(),path:synopsis.path,revision:synopsis.revision,text:excerpt});d.close();await ws().open(chapter.path);toast('已创建章节与独立梗概，原大纲保留');});}
  async function goal(){const d=modal(MidenLanguage.text('manuscript.goal'),`<p>按当前工程当天保存的正文章节中文净增计数；粘贴/导入计入，删除/撤销后保存会扣减。试算与设定不计入。</p><input id="goalValue" type="number" min="0" max="100000" value="${stored('goal',0)}"><p>0 表示关闭目标。</p><button id="saveGoal">保存目标</button>`);$('#saveGoal').onclick=()=>{const value=+$('#goalValue').value;if(!Number.isInteger(value)||value<0||value>100000)return toast('请输入0至100000的整数');put('goal',value);d.close();updateGoal();};}
  function mobileHandoff(){
    const d=modal('手机接续','<p>保持同一本MIDEN工程的身份。先将工程包带到手机，离线编辑后再带回修改包。当前采用文件交换，不需要常驻服务端。</p><button id="mobileExport">带出到手机</button><hr><input id="mobilePacket" type="file" accept=".json,application/json"><button id="mobilePreview">预览手机修改</button><div id="mobileSummary"></div><button id="mobileApply" hidden>确认接回修改</button>');
    let packet,preview;
    $('#mobileExport').onclick=act(async()=>{await ws().flush(true);const value=await api('/api/w/mobile-export',{...scope(),fullText:true});const url=URL.createObjectURL(new Blob([JSON.stringify(value)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download=info().name+'-MIDEN手机工程.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);});
    $('#mobilePacket').onchange=()=>{packet=null;preview=null;$('#mobileApply').hidden=true;$('#mobileSummary').textContent='';};
    $('#mobilePreview').onclick=act(async()=>{await ws().flush(true);$('#mobileApply').hidden=true;preview=null;const file=$('#mobilePacket').files[0];if(!file||file.size>16000000)throw Error('请选择16MB以内的手机修改包');packet=JSON.parse(await file.text());preview=await api('/api/w/mobile-preview',{...scope(),packet});$('#mobileSummary').innerHTML=preview.items.map(r=>`<p>${esc(r.title)} · ${esc(({update:'更新',create:'新章',conflict:'冲突',unchanged:'无修改','already-applied':'已接回'})[r.status])}${r.reason?' · '+esc(r.reason):''}</p>`).join('')||'<p>没有需要接回的修改。</p>';for(const row of preview.items.filter(r=>r.comparison)){const detail=document.createElement('details');const summary=document.createElement('summary');summary.textContent=row.title+' · 三方对比';detail.append(summary);for(const [label,text] of Object.entries(row.comparison)){const heading=document.createElement('strong');heading.textContent=({base:'带出时',desktop:'电脑稿',phone:'手机稿'})[label];const pre=document.createElement('pre');pre.style.whiteSpace='pre-wrap';pre.textContent=text;detail.append(heading,pre);}$('#mobileSummary').append(detail);}$('#mobileApply').hidden=Boolean(preview.counts.conflict)||!(preview.counts.update+preview.counts.create);});
    $('#mobileApply').onclick=act(async()=>{await ws().flush(true);const result=await api('/api/w/mobile-apply',{...scope(),packet,token:preview.token});if(!result.ok){$('#mobileApply').hidden=true;throw Error(result.message+'：'+result.error);}d.close();await ws().refreshAfterChange();const current=ws().current();if(current&&result.applied.includes(current.docId)&&!current.dirty&&!current.saving)await ws().reloadDisk();toast('手机修改已接回，原文件历史已保留');});
  }
  async function backup(){await ws().flush(true);const response=await fetch('/api/w/backup',{method:'POST',headers:{'Content-Type':'application/json','X-Workspace-Token':S.token},body:JSON.stringify(scope())});if(!response.ok)throw Error((await response.json()).error);const a=document.createElement('a'),url=URL.createObjectURL(await response.blob());a.href=url;a.download=info().name+'-工程备份.zip';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
  function restoreBackup(){const d=modal('恢复为新工程','<p>备份将恢复为一个独立工程。</p><input id="backupFile" type="file" accept=".zip"><input id="restoreBookName" placeholder="恢复后的工程名称"><button id="restoreBackupNow">恢复</button>');$('#restoreBackupNow').onclick=act(async()=>{const file=$('#backupFile').files[0],name=$('#restoreBookName').value;if(!file||!name)return toast('请选择备份并填写新名称');if(file.size>80*1024*1024)return toast('当前支持80MB以内的备份，请拆分大体积附件后重试');const bytes=new Uint8Array(await file.arrayBuffer());let encoded='';for(let i=0;i<bytes.length;i+=32768)encoded+=String.fromCharCode(...bytes.subarray(i,i+32768));const result=await api('/api/restore-backup',{name,archive:btoa(encoded)});d.close();S.books=(await api('/api/books')).books;try{localStorage.setItem('miden-books-changed',String(Date.now()));}catch(_){}if(S.page==='home')render();toast('工程已恢复，可从项目管理器打开：'+result.name);});}
  document.addEventListener('keydown',e=>{if(e.isComposing||e.defaultPrevented||$('#dialog').open)return;if((e.ctrlKey||e.metaKey)&&e.shiftKey&&e.key.toLowerCase()==='p'&&ws().active()){e.preventDefault();commands();}});
  return {jumpComment,mount,layout,commands,searchDialog,mentions,rememberSearchPosition,revealProblems,revealTree,revealInspector,diagnostics,updateGoal,restoreBackup,backup,offlineHandoff:mobileHandoff};
})();
