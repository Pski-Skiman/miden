'use strict';
// 工作区缓存按工程根和文档路径区分。编辑视图消费当前文档，切换视图仍使用同一个缓冲。
const NovelWorkspace = (() => {
 let treeScrollTop=0,sidebarSaveTimer;
 const W={scope:null,info:null,docs:new Map(),current:null,selectedFolder:null,collapsed:new Set(),mounted:false,mode:'',filter:'',detail:null,treeRoot:null,symbolQuery:'',symbolKind:'',definitionLookup:false,definitionCollapsed:new Set(),referenceTicket:0,referenceOrigin:null,requestedMap:null,view:null,directoryView:'files',inspectorView:'details'};
 const cleanTitle=value=>String(value).replace(/\s+[a-f0-9]{32}(?=\.[^.]+$|$)/i,'').replace(/\.(md|midengraph|midenmap|midentable|midencalc|midentree)$/i,'');
 function readTreeState(){
  if(W.treeRoot===W.info.root)return;
  W.treeRoot=W.info.root;W.symbolQuery='';W.symbolKind='';W.definitionLookup=false;W.definitionCollapsed=new Set();
  let side={};
  try{side=JSON.parse(localStorage.getItem('miden-sidebars:'+W.treeRoot))||{};}catch(_){}
  W.directoryView=side.directory==='manuscript'?'manuscript':'files';
  W.inspectorView=['references','details'].includes(side.inspector)?side.inspector:'writing';
  W.comparison=typeof side.comparison==='string'?side.comparison:'';
  W.filter=typeof side.filter==='string'?side.filter:'';
  treeScrollTop=Math.max(0,Number(side.scroll)||0);
  try{const saved=JSON.parse(localStorage.getItem('skiman-definition-tree:'+W.treeRoot));if(Array.isArray(saved)&&saved.every(p=>typeof p==='string'))W.definitionCollapsed=new Set(saved);}catch(_){}
  W.collapsed=new Set(W.info.nodes.filter(n=>n.directory&&n.path.split('/').includes('来源快照')).map(n=>n.path));
  try{const saved=JSON.parse(localStorage.getItem('skiman-tree:'+W.treeRoot));if(Array.isArray(saved)&&saved.every(p=>typeof p==='string'))W.collapsed=new Set(saved);}catch(_){}
 }
 function saveSidebarViews(){
  if(!W.treeRoot)return;
  try{localStorage.setItem('miden-sidebars:'+W.treeRoot,JSON.stringify({directory:W.directoryView,inspector:W.inspectorView,comparison:W.comparison,filter:W.filter,scroll:treeScrollTop}));}catch(_){}
 }
 function bindTreeScroll(){
  const box=$('.project-tree');
  if(!box)return;
  const top=treeScrollTop,root=W.treeRoot;
  box.onscroll=()=>{
   if(!box.isConnected||root!==W.treeRoot)return;
   treeScrollTop=box.scrollTop;
   clearTimeout(sidebarSaveTimer);
   sidebarSaveTimer=setTimeout(()=>{if(root===W.treeRoot)saveSidebarViews();},180);
  };
  box.scrollTop=top;
 }
 function saveTreeState(){try{localStorage.setItem('skiman-tree:'+W.treeRoot,JSON.stringify([...W.collapsed]));}catch(_){} }
 const uid=()=>crypto.randomUUID().replaceAll('-','');
 const scopeKey=scope=>JSON.stringify(scope);
 const request=(path,extra={})=>query(path,{...W.scope,...extra});
 const current=()=>W.current;
 const descriptor=d=>W.info?.types?.[d?.resourceType]||{label:'Markdown',view:'text'};
 /* 页脚字数与统计页同一口径：字符数（不含空白，含标点）+ 汉字数。 */
 const countsLabel=text=>window.SkimanTextTools?.countsLabel?.(text)||(String(text||'').length+' 字符');
 function setBook(book){saveSession();saveSidebarViews();W.restoredRoot=null;W.scope=book?{book}:null;W.info=null;W.current=null;W.selectedFolder=null;W.detail=null;W.mode='';}
 async function refresh(){
  const scope=W.scope;if(!scope)return;
  const info=await api(query('/api/w/state',scope));
  if(W.scope===scope){W.info=info;readTreeState();}
 }
 function capturePosition(){if(W.current&&S.editor){const r=S.editor.state.selection.main;W.current.position={anchor:r.anchor,head:r.head,scroll:S.editor.scrollDOM.scrollTop,readScroll:document.querySelector('#markdownReading')?.scrollTop||W.current.position?.readScroll||0};}}
  function saveSession(){
   if(!W.info||W.restoring)return;
   capturePosition();
   try{MidenWorkspaceSession.write(W.info.root,W.current?.path,[...W.docs.values()]);}
   catch(_){indicator(MidenLanguage.text('save.recoveryUnavailable'));}
  }
  function rememberWorkspace(){
   if(W.info&&!W.restoring&&S.page==='write')MidenWorkspaceSession.remember(W.scope,W.info.name,W.current);
  }
  async function restoreSession(){
   // 恢复的草稿保留当时的版本并暂停自动保存，由用户核对后继续。
   if(!W.info||W.restoredRoot===W.info.root)return;
   W.restoredRoot=W.info.root;
   const saved=MidenWorkspaceSession.read(W.info.root);
   if(!saved)return;
   const collapsedBefore=new Set(W.collapsed);
   W.restoring=true;
   try{
    for(const item of saved.docs){
     if(!item||!W.info.nodes.some(n=>n.path===item.path&&!n.directory))continue;
     const d=await load(item.path),draft=item.draft;
     d.position=item.position||{};
     if(typeof draft?.text!=='string'||(draft.text===d.text&&!Object.keys(draft.metadata||{}).length))continue;
     d.conflict=draft.revision!==d.revision;
     d.text=draft.text;d.metadata=draft.metadata||{};d.revision=draft.revision;
     d.dirty=true;d.version++;d.blocked=true;d.editorState=null;
    }
    if(saved.active&&saved.docs.some(doc=>doc?.path===saved.active)&&W.info.nodes.some(n=>n.path===saved.active&&!n.directory))await load(saved.active);
   }finally{W.restoring=false;W.collapsed=collapsedBefore;}
  }
 let sessionTimer;
 function scheduleSession(){clearTimeout(sessionTimer);sessionTimer=setTimeout(saveSession,250);}
 window.addEventListener('pagehide',saveSession);
 window.addEventListener('blur',saveSession);
  window.addEventListener('focus',rememberWorkspace);
 document.addEventListener('scroll',e=>{if(e.target?.classList?.contains('cm-scroller'))scheduleSession();},true);
 document.addEventListener('keyup',scheduleSession);
 document.addEventListener('mouseup',scheduleSession);
async function prepare(){if(!W.scope&&S.book)setBook(S.book);if(!W.scope)return;await refresh();await restoreSession();if(!W.current){const n=W.info.nodes.find(n=>n.resourceType==='chapter')||W.info.nodes.find(n=>!n.directory);if(n)await load(n.path);}}
  async function load(path,beforeActivate){
   // 等待加载时工程可能已经切换。先核对请求所属作用域，再接入当前窗口的缓存。
   const scope=W.scope,root=W.info.root;
   const data=await api(query('/api/w/doc',{...scope,path})),key=root+':'+data.path;
   const book=scope.book||'',match=book&&data.resourceType==='chapter'?data.path.match(/第(\d+)章(?:_|\.md$)/i):null;
   const no=match?+match[1]:null;
   const chapter=no?await api(query('/api/chapter',{book,no})):null;
   if(W.scope!==scope||W.info?.root!==root)throw Error(MidenLanguage.text('workspace.changed'));
  let d=W.docs.get(key);
   if(!d||(!d.dirty&&!d.saving&&d.revision!==data.revision)){d={...data,projectRoot:root,_workspace:true,scope:{...scope},book,dirty:false,metadata:{},version:0,editorState:null};W.docs.set(key,d);}
   beforeActivate?.();
  if(W.current!==d){W.detail=null;W.referenceOrigin=null;W.referenceTicket++;}
  d.scope={...W.scope};W.current=d;W.mode='';for(let parent=path.split('/').slice(0,-1);parent.length;parent.pop())W.collapsed.delete(parent.join('/'));W.selectedFolder=path.includes('/')?path.slice(0,path.lastIndexOf('/')):'';
   if(chapter){d.no=no;d.links=chapter.links;d.linkedNotes=chapter.linkedNotes;d.status=d.meta['状态']||'草稿';S.doc=d;S.docs.set(book+':'+no,d);}else S.doc=null;
  return d;
 }
  async function readChapterLinks(doc){
   const chapter=await api(query('/api/chapter',{book:doc.book,no:doc.no}));
   doc.links=chapter.links;
   doc.linkedNotes=chapter.linkedNotes;
  }
 async function loadChapter(no){if(!W.scope||W.scope.book!==S.book)setBook(S.book);await refresh();const n=W.info.nodes.find(n=>n.resourceType==='chapter'&&+n.name.match(/第(\d+)章(?:_|\.md$)/i)?.[1]===+no);if(!n)throw Error('没有找到该章节');return load(n.path);}
 function active(){return W.mounted;}
 function detach(){capturePosition();W.view?.destroy?.();W.view=null;if(S.editor){if(W.current)W.current.editorState=S.editor.state.doc.toString()===W.current.text?S.editor.state:null;S.editor.destroy();S.editor=null;}if(window.SkimanGraph)SkimanGraph.destroy();W.mounted=false;}
 const AUTOSAVE_DELAY=1200, AUTOSAVE_MAXWAIT=6000;
function autosaveOn(){try{return localStorage.getItem('skiman-autosave')!=='off';}catch(_){return true;}}
function stamp(){const d=new Date();return String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0')+':'+String(d.getSeconds()).padStart(2,'0');}
function saveFeedback(doc,key,values={},suffix=''){
 doc.saveFeedback={key,values,suffix};
 if(W.current===doc){
  const state=key==='save.saving'||key==='save.pending'?'saving':
   (key==='save.failed'||key==='save.conflict'||key==='save.pendingAction'||key==='save.unsaved')?'error':'ok';
  indicator(MidenLanguage.text(key,values)+suffix,state);
 }
}
function dirty(d=W.current){
 d.version++;d.dirty=true;scheduleSession();d.firstDirty=d.firstDirty||Date.now();
  if(d.blocked){saveFeedback(d,'save.pendingAction');return;}
  if(!autosaveOn()){saveFeedback(d,'save.unsaved',{title:d.title});return;}
 // Word 式：停手 1.2 秒就存；一直打字也最多等 6 秒
 const waited=Date.now()-d.firstDirty,delay=Math.max(200,Math.min(AUTOSAVE_DELAY,AUTOSAVE_MAXWAIT-waited));
  saveFeedback(d,'save.pending');
 clearTimeout(d.timer);d.timer=setTimeout(act(()=>save(d,false)),delay);
}
 async function save(d=W.current,manual=false){
  if(!d||!d.dirty)return;clearTimeout(d.timer);if(d.blocked&&!manual){const e=Error(MidenLanguage.text('save.pendingAction'));e.code=d.conflict?409:503;if(d.conflict)e.errorCode='stale_document';e.workspaceDocument=d;throw e;}if(manual){d.blocked=false;d.conflict=false;}
  if(d.saving){await d.saving;if(d.dirty)return save(d);return;}
  // revision 代表后端读到的文件版本，version 记录当前编辑缓冲变更，用于识别保存期间的新输入。
  const snap={...d.scope,path:d.path,text:d.text,revision:d.revision,metadata:{...d.metadata}},version=d.version;
   saveFeedback(d,'save.saving');
   d.saving=(async()=>{
    const result=await api('/api/w/save',snap).catch(error=>{
     // 失败后保留脏缓冲和恢复副本，自动保存暂停，交由用户处理冲突或主动重试。
     d.blocked=true;d.conflict=error.errorCode==='stale_document';if(d.conflict)error.workspaceDocument=d;
     saveSession();saveFeedback(d,d.conflict?'save.conflict':'save.failed');window.play?.('error');
     throw error;
    });
    d.revision=result.revision;
   for(const[k,v]of Object.entries(snap.metadata))if(d.metadata[k]===v)delete d.metadata[k];
   if(d.version===version){d.dirty=false;d.meta=result.meta;d.title=result.title;}
   if(d.version===version)d.firstDirty=0;saveSession();window.MidenTools?.updateGoal();
    saveFeedback(d,d.dirty?'save.edited':manual?'save.saved':'save.autoSaved',{},d.dirty?'':' · '+stamp());
    if(result.warnings?.length)toast(result.warnings.map(code=>MidenLanguage.text('save.warning.'+code)).join(' '));
    if(scopeKey(W.scope)===scopeKey(d.scope)){
     try{
      if(!['chapter','scene'].includes(d.resourceType)){await refresh();if(d.scope.book)await refreshBook();}
      else{const node=W.info.nodes.find(n=>n.path===d.path);if(node){node.title=d.title;node.status=d.meta['状态'];}}
      updateTree();updateInspector();
     }catch(_){toast(MidenLanguage.text('save.refreshFailed'));}
    }
   })().finally(()=>{d.saving=null;});
  await d.saving;if(d.dirty)return save(d);
 }
 // 关闭窗口、导出、自动保存也会调用 flush。只对用户主动保存且确实写入的操作提示一次。
 async function saveByUser(doc=null){
  if(!doc)window.SkimanGraph?.commit();
  const changed=doc?[doc].filter(d=>d.dirty):[...W.docs.values()].filter(d=>d.dirty);
  if(doc)await save(doc,true);else await flush(true);
  if(changed.length&&changed.every(d=>!d.dirty))play('save');
 }
 async function switchFromList(path){
  const before=W.current;
  await open(path);
  if(W.current!==before&&W.current?.path===path)play('page');
 }
 async function flush(manual=false){window.SkimanGraph?.commit();for(const d of W.docs.values())if(d.dirty||d.saving)await save(d,manual);}
 window.addEventListener('blur',()=>{const d=W.current;if(autosaveOn()&&d&&d.dirty)save(d,false).catch(()=>{});});
document.addEventListener('visibilitychange',()=>{if(autosaveOn()&&document.hidden)flush().catch(()=>{});});
window.addEventListener('beforeunload',()=>{saveSession();if(autosaveOn())for(const d of W.docs.values())if(d.dirty)save(d,false).catch(()=>{});});
function hasUnsaved(){window.SkimanGraph?.commit();return [...W.docs.values()].some(d=>d.dirty||d.saving);}
 function symbols(){
  const indexed=W.info?.symbols||[],counts=new Map();for(const s of indexed)counts.set(s.entryId,(counts.get(s.entryId)||0)+1);const list=indexed.map(s=>({...s,id:s.entryId,title:s.name,kind:s.type,source:s.doc,origin:'resource',ambiguous:counts.get(s.entryId)>1,insertable:s.insertable!==false&&counts.get(s.entryId)===1}));
  if(W.scope?.book)for(const n of S.usable){const local='作品/'+W.scope.book+'/';const rel=n.path.replaceAll('\\','/').replace(local,'');if(!list.some(s=>s.doc===rel&&s.title===n.title))list.push({...n,id:'note:'+n.id,origin:'note'});}
  return list;
 }
 function resourceName(node){
  // 仅简化内置目录的显示。自定义同名目录并存时保留编号，拖放和查找始终使用原路径。
  const name=cleanTitle(node.name||node.title);
  if(!node.directory)return MidenWorkspaceSession.displayTitle(name);
  return node.path===name&&/^(01_设定|02_角色|03_大纲|03_素材与灵感|04_正文|05_梗概|06_连续性|07_评价)$/.test(name)
    &&!W.info.nodes.some(other=>other.path===name.slice(3))?name.slice(3):name;
 }
 function matchesResource(node){
  const filter=W.filter.trim().toLowerCase();
  return !filter||[resourceName(node),node.title,node.type,node.path].join(' ').toLowerCase().includes(filter);
 }
 function treeHTML(){
  const nodes=W.info?.nodes||[],names=new Map();
  for(const n of nodes)if(!n.directory)names.set(resourceName(n),(names.get(resourceName(n))||0)+1);
  function fileRow(n,order=false){
   const active=W.current?.path===n.path,name=resourceName(n);
   return `<button ${order?'data-order-resource':'draggable="true" data-resource'}="${esc(n.path)}" class="resource-file${active?' current':''}" ${active?'aria-current="true"':''} title="${esc(n.path)}">
    <span class="resource-icon">${order?n.manuscriptOrder+1:`<img src="${SkimanMedia.icon(n.resourceType)}" alt="">`}</span>
    <span>${esc(name)}</span>${names.get(name)>1?`<small>${esc(n.path)}</small>`:''}</button>`;
  }
  const empty=`<p class="muted">${uiText(W.filter?'side.noFiles':'side.emptyFiles')}</p>`;
  if(W.directoryView==='manuscript'){
   const rows=nodes.filter(n=>n.manuscriptOrder!=null&&matchesResource(n)).sort((a,b)=>a.manuscriptOrder-b.manuscriptOrder);
   return rows.map(n=>fileRow(n,true)).join('')||empty;
  }
  const map=new Map();
  for(const n of nodes){
   const parent=n.path.includes('/')?n.path.slice(0,n.path.lastIndexOf('/')):'';
   if(!map.has(parent))map.set(parent,[]);
   map.get(parent).push(n);
  }
  function children(parent,matched=false){
   return (map.get(parent)||[]).sort((a,b)=>Number(b.directory)-Number(a.directory)||window.SkimanSort.compare(a.name,b.name)).map(n=>{
    const match=matched||matchesResource(n);
    if(!n.directory)return match?fileRow(n):'';
    const nested=children(n.path,match);
    if(W.filter&&!match&&!nested)return '';
    return `<details data-folder="${esc(n.path)}" ${!W.collapsed.has(n.path)||W.filter?'open':''}>
     <summary draggable="true" data-folder-select="${esc(n.path)}" class="${W.selectedFolder===n.path?'selected-folder':''}"><span class="resource-icon"><img class="folder-shut" src="${SkimanMedia.icon('folder')}" alt=""><img class="folder-open" src="${SkimanMedia.icon('folderOpen')}" alt=""></span>${esc(resourceName(n))}</summary>
     <div class="tree-children">${nested}</div></details>`;
   }).join('');
  }
  return children('')||empty;
 }
 function tabsHTML(){return [...W.docs.values()].filter(d=>d.projectRoot===W.info.root).map(d=>`<button data-resource-tab="${esc(d.path)}" class="${d===W.current?'selected resource-address':''}" title="${esc(d.path)}">${esc(MidenWorkspaceSession.displayTitle(cleanTitle(d.title)))}${d.dirty?' •':''}<span data-close-tab="${esc(d.path)}" role="button" aria-label="关闭 ${esc(MidenWorkspaceSession.displayTitle(cleanTitle(d.title)))}">×</span></button>`).join('');}
 function page(){
  if(!W.info)return `<div class="page empty-actions"><h1>我的作品</h1><button id="newBook" class="primary">新建作品</button><button id="openNovelFolder">打开文件夹</button></div>`;
  const d=W.current,view=descriptor(d).view,kind=descriptor(d).label;
  return `<div class="page novel-workspace ${S.focus?'focus':''} ${W.detail?'reference-visible':''} ${''}" data-view="${view}"><div class="workspace-head"><div class="project-heading">${windowRole==='project'?`<strong title="${esc(W.info.root)}">${esc(cleanTitle(W.info.name))}</strong>`:`<select id="bookSelect" aria-label="选择工程">${W.scope.root?`<option value="">${esc(cleanTitle(W.info.name))}</option>`:''}${bookOptions(S.book)}</select>`}</div><div class="toolbar"><button id="newChapter" class="primary">新建章节</button><button id="newResource">新建内容</button><button id="command" title="搜索文件、人物和操作 (Ctrl+P)">快速查找</button><button id="save">保存</button><button id="focus">${S.focus?'退出专注':'专注'}</button><details class="workspace-menu"><summary>更多</summary><div class="workspace-menu-items"><button id="documentInfo">文档信息</button><button id="searchBook">${uiText('search.title')}</button><button id="check">检查正文</button><button id="context">整理参考资料</button><button id="openNovelFolder">打开其他工程窗口</button></div></details></div></div>
   <div class="writing-grid"><aside id="workspaceTree" class="tree project-tree" tabindex="-1" aria-label="资源管理器">
    <header class="sidebar-header">
     <div class="sidebar-switch" role="group" aria-label="资源视图">
      <button type="button" data-directory-view="files" aria-controls="resourceTree"><img src="${SkimanMedia.icon('directory_tree')}" alt="">${uiText('side.files')}</button>
      <button type="button" data-directory-view="manuscript" aria-controls="resourceTree"><img src="${SkimanMedia.icon('manuscript')}" alt="">${uiText('side.manuscript')}</button>
     </div>
     <div class="sidebar-tools">
      <button id="locateCurrentResource" ${!d?'disabled':''}>${uiText('side.locateCurrent')}</button>
      <details class="workspace-menu"><summary>${uiText('side.actions')}</summary><div class="workspace-menu-items">
       <button id="newFolder">新建文件夹</button><button id="newInFolder">在选中文件夹新建</button><button id="refreshResources">刷新外部修改</button>
       <button id="resourceHistory">当前文件历史</button><button id="renameResource">改名 / 移动当前文件</button><button id="exportResource">导出当前文件</button>
       <button id="exportBook">${uiText('manuscript.export')}</button><button id="findBook">${uiText('search.title')}</button><button id="deleteResource">删除当前文件</button><button id="workspaceRecycle">回收站</button>
      </div></details>
     </div>
     <input type="search" id="resourceFilter" aria-label="${uiText('side.filter')}" placeholder="${uiText('side.filter')}" value="${esc(W.filter)}">
     <button id="resourceRootDrop" class="tree-root">${uiText('side.root')}</button><div class="tree-location" id="selectedFolderLabel"></div>
    </header><div id="resourceTree" aria-label="工程资源">${treeHTML()}</div>
   </aside>
   <section class="editor-center" data-resource-type="${esc(d?.resourceType||'')}"><div class="doc-tabs">${tabsHTML()}</div>${d?`<div class="resource-viewbar">${['catalog','graph','map','table','calculator','tree'].includes(view)?`<button id="specialView" class="${W.mode!=='source'?'selected':''}">${({catalog:'条目',graph:'关系图',map:'地图',table:'表格',calculator:'计算器',tree:'树视图'})[view]}</button><button id="sourceView" class="${W.mode==='source'?'selected':''}">源文件</button>`:''}</div><div id="specialEditor"></div><div id="formatBarHost" class="ribbon-host" hidden></div><div id="findBar" class="find-bar" hidden></div><div id="editor" aria-label="资源编辑器" ${['catalog','graph','map','table','calculator','tree'].includes(view)&&W.mode!=='source'?'hidden':''}></div><div class="editor-footer"><span id="docCount">${countsLabel(d.text)}</span><span class="editor-location" title="${esc(d.path)}">${esc(kind)}</span></div>`:'<div class="empty-actions"><h2>未打开文件</h2><button id="emptyNewResource" class="primary">新建内容</button></div>'}</section>
   <aside id="workspaceInspector" class="inspector" tabindex="-1" aria-label="写作与资料">
    <header class="sidebar-header">
     <strong id="inspectorObject">${esc(d?MidenWorkspaceSession.displayTitle(cleanTitle(d.title)):MidenLanguage.text('side.noObject'))}</strong>
     <small id="inspectorObjectType" class="muted">${d?esc(kind):''}</small>
     <div class="sidebar-switch" role="group" aria-label="右栏视图">
      ${isManuscript(d)?'<button type="button" data-inspector-view="writing" aria-controls="chapterTools">本章</button>':''}
      <button type="button" data-inspector-view="references" aria-controls="referencePanel">${uiText('side.references')}</button>
      <button type="button" data-inspector-view="details" aria-controls="resourceProperties">${uiText('side.details')}</button>
     </div>
    </header>
    <section id="chapterTools" hidden></section>
    <section id="resourceProperties"></section>
    <section id="referencePanel">
     <div id="entryDetail"></div><div id="chapterLinkedNotes"></div>
     <details id="definitionLookup" ${W.definitionLookup||W.symbolQuery||!d?.linkedNotes?.length?'open':''}>
      <summary>${uiText('side.definitions')} <span class="tag">${symbols().length}</span></summary>
      <label class="sr-only" for="symbolFilter">${uiText('side.definitionType')}</label>
      <select id="symbolFilter"><option value="">${uiText('side.allTypes')}</option>${[...new Set(symbols().map(s=>s.kind))].map(k=>`<option ${W.symbolKind===k?'selected':''}>${esc(k)}</option>`).join('')}</select>
      <input id="symbolSearch" aria-label="${uiText('side.definitionSearch')}" placeholder="${uiText('side.definitionSearch')}" value="${esc(W.symbolQuery)}">
      <div id="entryList"></div>
     </details>
    </section></aside></div><section class="problems"><header><span>检查结果</span></header><div id="problems"></div></section></div>`;
 }
 function renderPage(){detach();$('#view').innerHTML=page();bind();applySettings();W.mounted=true;bindWorkspace();mount();rememberWorkspace();window.MidenTools?.mount();requestAnimationFrame(bindTreeScroll);}
 function updateTree(){
  const tree=$('#resourceTree');if(!tree)return;
  tree.innerHTML=treeHTML();bindTree();bindTreeScroll();
 }
 function locateResource(path){
  const n=W.info?.nodes.find(node=>node.path===path&&!node.directory);
  if(!n)return false;
  if(W.detail)closeReference(false);
  if(S.focus)$('#focus')?.click();
  W.directoryView='files';
  if(!matchesResource(n)){W.filter='';$('#resourceFilter').value='';}
  const ancestors=path.split('/').slice(0,-1);
  W.selectedFolder=ancestors.join('/');
  for(let i=1;i<=ancestors.length;i++)W.collapsed.delete(ancestors.slice(0,i).join('/'));
  saveTreeState();updateTree();window.MidenTools?.revealTree();
  const row=$$('[data-resource]').find(item=>item.dataset.resource===path);
  row?.focus({preventScroll:true});row?.scrollIntoView({block:'nearest'});
  saveSidebarViews();
  return true;
 }
 function updateFolderLabel(){
  const label=$('#selectedFolderLabel');
  if(!label)return;
  const folder=W.info.nodes.find(n=>n.directory&&n.path===W.selectedFolder);
  label.textContent=folder?'当前文件夹 · '+(folder.path.includes('/')?folder.path:resourceName(folder)):'';
  label.title=W.selectedFolder||'';
 }
 function bindTree(){
  updateFolderLabel();bindTreeDrag();
   for(const button of $$('[data-directory-view]'))button.setAttribute('aria-pressed',String(button.dataset.directoryView===W.directoryView));
   if($('#resourceRootDrop'))$('#resourceRootDrop').hidden=W.directoryView!=='files';
   if($('#selectedFolderLabel'))$('#selectedFolderLabel').hidden=W.directoryView!=='files';
  $$('[data-resource],[data-order-resource]').forEach(b=>b.onclick=act(async()=>{await switchFromList(b.dataset.resource||b.dataset.orderResource);}));
   const root=W.treeRoot,filtered=Boolean(W.filter);
   $$('[data-folder]').forEach(el=>{el.ontoggle=()=>{
    if(!el.isConnected||filtered||W.filter||W.treeRoot!==root)return;
    el.open?W.collapsed.delete(el.dataset.folder):W.collapsed.add(el.dataset.folder);
    saveTreeState();
   };});
  $$('[data-folder-select]').forEach(el=>{el.addEventListener('click',()=>{W.selectedFolder=el.dataset.folderSelect;$$('.selected-folder').forEach(x=>x.classList.remove('selected-folder'));el.classList.add('selected-folder');updateFolderLabel();});});

 }
 function bindTreeDrag(){
  const tree=$('.project-tree'),root=$('#resourceRootDrop');if(!tree)return;
  let drag=null,hover=null,hoverTimer=null,scrollFrame=null,scrollStep=0;
  function clearHover(){clearTimeout(hoverTimer);hoverTimer=null;hover=null;tree.querySelectorAll('.drop-target').forEach(el=>el.classList.remove('drop-target'));}
  function end(){clearHover();cancelAnimationFrame(scrollFrame);scrollFrame=null;scrollStep=0;drag=null;tree.classList.remove('dragging');}
  function scroll(){if(!drag)return;tree.scrollTop+=scrollStep;scrollFrame=requestAnimationFrame(scroll);}
  function destination(event){const el=event.target;if(el.closest('#resourceRootDrop'))return root;if(!el.closest('#resourceTree'))return null;return el.closest('[data-folder]')?.querySelector(':scope > summary')||root;}
  function allowed(parent){return drag&&parent!==drag.path&&(!drag.directory||!parent.startsWith(drag.path+'/'))&&parent!==(drag.path.includes('/')?drag.path.slice(0,drag.path.lastIndexOf('/')):'');}
  tree.querySelectorAll('[data-resource],[data-folder-select]').forEach(el=>{
   el.ondragstart=event=>{if(W.moving){event.preventDefault();return;}const path=el.dataset.resource||el.dataset.folderSelect,node=W.info.nodes.find(n=>n.path===path);if(!node){event.preventDefault();return;}drag={path,directory:node.directory,root:W.info.root};event.stopPropagation();event.dataTransfer.effectAllowed='move';event.dataTransfer.setData('application/x-novel-resource',path);event.dataTransfer.setData('text/plain',path);tree.classList.add('dragging');scrollFrame=requestAnimationFrame(scroll);};
   el.ondragend=end;
  });
  root.onclick=()=>{W.selectedFolder='';tree.querySelectorAll('.selected-folder').forEach(el=>el.classList.remove('selected-folder'));updateFolderLabel();};
  tree.ondragover=event=>{if(!drag)return;event.preventDefault();const target=destination(event),parent=target===root?'':target?.dataset.folderSelect;
   if(parent===undefined||!allowed(parent)){event.dataTransfer.dropEffect='none';clearHover();scrollStep=0;return;}
   event.dataTransfer.dropEffect='move';const bounds=tree.getBoundingClientRect();scrollStep=event.clientY<bounds.top+35?-10:event.clientY>bounds.bottom-35?10:0;
   if(target!==hover){clearHover();hover=target;target.classList.add('drop-target');if(target!==root)hoverTimer=setTimeout(()=>{if(hover===target)target.parentElement.open=true;},600);}
  };
  tree.ondragleave=event=>{if(!tree.contains(event.relatedTarget)){clearHover();scrollStep=0;}};
  tree.ondrop=event=>{if(!drag)return;event.preventDefault();event.stopPropagation();const target=destination(event),parent=target===root?'':target?.dataset.folderSelect,source=drag;const valid=parent!==undefined&&allowed(parent);end();if(valid)act(()=>moveToFolder(source,parent))();};
 }
 function moveToFolder(source,parent){
  if(W.moving)return Promise.resolve();W.moving=true;
  const task=(W.opening||Promise.resolve()).catch(()=>{}).then(async()=>{
   $('#view').classList.add('busy');
   try{
    if(W.info.root!==source.root)throw Error('工程已切换，请在当前工程重新拖动');
    const path=source.path,to=(parent?parent+'/':'')+path.split('/').pop();
    if(W.info.nodes.some(n=>n.path.toLowerCase()===to.toLowerCase()))throw Error('目标已有同名文件或文件夹，未移动');
    await flush();let result;
    if(source.directory){const preview=await api('/api/recycle/preview',{...W.scope,kind:'resource',path});result=await api('/api/w/move-folder',{...W.scope,path,to,token:preview.token});}
    else{const doc=W.docs.get(W.info.root+':'+path)||await api(request('/api/w/doc',{path}));result=await api('/api/w/rename',{...W.scope,path,to,revision:doc.revision});}
    // Detach before remapping so the active editor state follows the moved document.
    detach();const moved=p=>p===path||source.directory&&p.startsWith(path+'/'),remap=p=>moved(p)?result.path+p.slice(path.length):p;
    for(const[key,doc]of [...W.docs])if(scopeKey(doc.scope)===scopeKey(W.scope)&&moved(doc.path)){W.docs.delete(key);doc.path=remap(doc.path);if(!source.directory)doc.revision=result.revision;W.docs.set(W.info.root+':'+doc.path,doc);}
    W.collapsed=new Set([...W.collapsed].map(remap));W.definitionCollapsed=new Set([...W.definitionCollapsed].map(remap));
    W.selectedFolder=source.directory?result.path:parent;W.detail=null;
    for(let parts=W.selectedFolder.split('/');parts.length;parts.pop())W.collapsed.delete(parts.join('/'));
    saveTreeState();try{localStorage.setItem('skiman-definition-tree:'+W.treeRoot,JSON.stringify([...W.definitionCollapsed]));}catch(_){}
    await refresh();if(W.scope.book)await refreshBook();renderPage();toast('已移动到 '+(parent||'工程根目录'));
   }finally{W.moving=false;$('#view').classList.remove('busy');}
  });W.opening=task.catch(()=>{});return task;
 }
 function bindWorkspace(){
  const on=(id,fn)=>{if($('#'+id))$('#'+id).onclick=act(fn);};bindTree();
   $$('.workspace-menu-items button').forEach(button=>button.addEventListener('click',()=>button.closest('details').open=false));
  $$('[data-resource-tab]').forEach(b=>b.onclick=act(e=>{if(!e.target.closest('[data-close-tab]')){return switchFromList(b.dataset.resourceTab);}}));
  $$('[data-close-tab]').forEach(b=>b.onclick=act(async e=>{e.stopPropagation();await flush();const doc=[...W.docs.values()].find(d=>d.path===b.dataset.closeTab&&d.projectRoot===W.info.root);if(!doc)return;detach();for(const[k,v]of W.docs)if(v===doc)W.docs.delete(k);for(const[k,v]of S.docs)if(v===doc)S.docs.delete(k);if(W.current===doc){W.current=[...W.docs.values()].find(d=>d.projectRoot===W.info.root)||null;S.doc=W.current?.no?W.current:null;}renderPage();saveSession();}));
  on('documentInfo',()=>{showInspectorView('details');window.MidenTools?.revealInspector(true);$('#workspaceInspector')?.focus();});on('newResource',()=>newResource());on('emptyNewResource',()=>newResource());on('newChapter',()=>W.scope.book?newChapter():newResource('chapter',{quick:true}));on('newFolder',newFolder);on('newInFolder',()=>newResource('chapter',{parent:W.selectedFolder||''}));on('openNovelFolder',openFolder);on('save',()=>saveByUser());
  on('refreshResources',async()=>{await flush();await refresh();if(W.current){const path=W.current.path;detach();const d=W.current;for(const[k,v]of W.docs)if(v===d)W.docs.delete(k);await load(path);}renderPage();});
  on('specialView',()=>{detach();W.mode='';renderPage();});on('sourceView',()=>{detach();W.mode='source';renderPage();});
  on('deleteResource',()=>W.current&&removeResource(W.current.path));on('workspaceRecycle',()=>IDEActions.recycleBin());
  on('resourceHistory',historyView);on('renameResource',rename);on('exportBook',exportBook);on('findBook',()=>references());on('exportResource',()=>{if(W.current)download(W.current.path.split('/').pop(),W.current.text);});
  on('command',palette);on('check',check);on('context',contextView);on('searchBook',()=>references(''));
  on('locateCurrentResource',()=>{if(W.current)locateResource(W.current.path);});
   $$('[data-directory-view]').forEach(button=>button.onclick=()=>{
    W.directoryView=button.dataset.directoryView;treeScrollTop=0;updateTree();saveSidebarViews();
   });
   const filter=$('#resourceFilter');
   if(filter){
    filter.oninput=()=>{W.filter=filter.value;treeScrollTop=0;updateTree();saveSidebarViews();};
    filter.onkeydown=event=>{
     if(event.isComposing||event.key!=='Enter')return;
     const rows=$$('#resourceTree button[data-resource],#resourceTree button[data-order-resource]');
     if(rows.length===1){rows[0].click();event.preventDefault();}
    };
   }
   if($('#resourceTree'))$('#resourceTree').onkeydown=event=>{
    if(!['ArrowUp','ArrowDown','Home','End'].includes(event.key))return;
    const rows=$$('button[data-resource],button[data-order-resource],summary[data-folder-select]',$('#resourceTree')).filter(el=>el.getClientRects().length);
    const index=rows.indexOf(event.target);if(index<0)return;
    event.preventDefault();
    const next={ArrowUp:index-1,ArrowDown:index+1,Home:0,End:rows.length-1}[event.key];
    rows[Math.max(0,Math.min(rows.length-1,next))]?.focus();
   };
  $$('[data-inspector-view]').forEach(button=>button.onclick=()=>showInspectorView(button.dataset.inspectorView));
  if($('#definitionLookup'))$('#definitionLookup').ontoggle=event=>{W.definitionLookup=event.target.open;};
  if($('#symbolFilter'))$('#symbolFilter').onchange=e=>{W.symbolKind=e.target.value;updateInspector();};
  if($('#symbolSearch'))$('#symbolSearch').oninput=e=>{W.symbolQuery=e.target.value;updateInspector();};
 }
 function open(path,line){if(typeof cancelNoteOpen==='function')cancelNoteOpen();const task=(W.opening||Promise.resolve()).catch(()=>{}).then(async()=>{$('#view').classList.add('busy');try{saveSession();await flush();const loaded=await load(path,detach);if(descriptor(loaded).view==='map')W.requestedMap=loaded;if(line)loaded.position=null;if(S.page!=='write')S.page='write';renderPage();saveSession();if(line&&S.editor){const pos=S.editor.state.doc.line(Math.min(line,S.editor.state.doc.lines)).from;S.editor.dispatch({selection:{anchor:pos},scrollIntoView:true});S.editor.focus();}}finally{$('#view').classList.remove('busy');}});W.opening=task;return task;}
 async function waitNavigation(){if(W.opening)await W.opening;}
 async function openSearchHit(hit,root=W.info?.root){
  if(W.opening)await W.opening.catch(()=>{});
  if(W.info?.root!==root)return;
  const origin=W.current;
  capturePosition();
  const originalPosition=origin?.position;
  await open(hit.path);
  if(W.info?.root!==root||W.current?.path!==hit.path)return;
  if(W.current.revision!==hit.revision){toast(MidenLanguage.text('mentions.stale'));return;}
  if(!S.editor){W.mode='source';renderPage();}
  if(!S.editor)return;
  if(origin?.path===hit.path&&originalPosition){
   window.MidenTools?.rememberSearchPosition(hit.path,originalPosition,hit.revision);
  }
  S.editor.dispatch({selection:{anchor:hit.from,head:hit.to},scrollIntoView:true});
  S.editor.focus();
  saveSession();
 }
 function mount(){
  const d=W.current;if(!d){updateInspector();return;}
   const feedback=d.saveFeedback;
   if(feedback)indicator(MidenLanguage.text(feedback.key,feedback.values)+feedback.suffix);
   else if(d.dirty)saveFeedback(d,d.blocked?(d.conflict?'save.conflict':'save.recovered'):'save.unsaved',{title:d.title});
   else saveFeedback(d,'save.ready');
  const view=descriptor(d).view;
  if(view==='catalog'&&W.mode!=='source')mountCatalog(d);
  else if(view==='graph'&&W.mode!=='source')mountGraph(d);
  else if(view==='calculator'&&W.mode!=='source')W.view=SkimanCalculator.mount({root:$('#specialEditor'),data:JSON.parse(d.text),scope:{...d.scope},onChange:data=>{d.text=JSON.stringify(data,null,2);d.editorState=null;dirty(d);}});
  else if(view==='tree'&&W.mode!=='source'){W.view=SkimanTree.mount({root:$('#specialEditor'),data:JSON.parse(d.text),symbols:symbols,onDefinition:act(id=>previewDefinition(id)),onChange:json=>{d.text=json;d.editorState=null;dirty(d);}});}
  else if(view==='map'&&W.mode!=='source'){mountMapStandalone(d);}
  else if(view==='table'&&W.mode!=='source'){const options={root:$('#specialEditor'),data:JSON.parse(d.text),symbols:symbols(),nodes:W.info.nodes,onChange:data=>{d.text=JSON.stringify(data,null,2);d.editorState=null;dirty(d);},onDefinition:act(view==='map'?previewDefinition:definition),onOpen:open};W.view=view==='map'?SkimanResourceViews.mountMap(options):SkimanResourceViews.mountTable(options);}
  else {const rich=window.SkimanRichText||null;
    mountRibbon(d);
    S.editor=SkimanEditor.create({parent:$('#editor'),doc:d.text,previous:d.editorState,
   onHistory:(undo,redo)=>{const u=$('#undoText'),r=$('#redoText');if(u)u.disabled=!undo;if(r)r.disabled=!redo;},
   documentLinks:async typed=>{const [file,hash]=typed.split('#');if(hash!=null){const n=W.info.nodes.find(n=>n.path===file||n.path.replace(/\.md$/,'')===file);const d=n?(W.docs.get(W.info.root+':'+n.path)||await api(request('/api/w/doc',{path:n.path}))):W.current;return d?MidenMarkdown.headings(d.text).filter(h=>h.label.startsWith(hash)).map(h=>file+'#'+h.label):[];}return W.info.nodes.filter(n=>!n.directory&&n.path.endsWith('.md')&&n.path.includes(typed)).map(n=>n.path);},
   notes:symbols,completionNotes:()=>symbols().filter(s=>s.insertable!==false&&(!$('#symbolFilter')?.value||s.kind===$('#symbolFilter').value)),richText:rich,textTools:window.SkimanTextTools||null,
    onChange:text=>{d.text=text;dirty(d);scheduleChapterTools(d);if($('#docCount'))$('#docCount').textContent=countsLabel(text);},onDefinition:act(definitionFromText),onReferences:act(references),onSave:act(()=>saveByUser(d))});
    if(W.findVisible)openFind(false,true);}
  if(S.editor&&d.position){const p=d.position,limit=S.editor.state.doc.length;S.editor.dispatch({selection:{anchor:Math.min(limit,Math.max(0,p.anchor||0)),head:Math.min(limit,Math.max(0,p.head||0))}});requestAnimationFrame(()=>{if(S.editor&&W.current===d)S.editor.scrollDOM.scrollTop=p.scroll||0;});}updateInspector();renderIssues();window.MidenDocument?.mount();
 }
 /* 文件窗口上方的功能区（Word 式）：字体 / 符号表 / 查找替换。
    凡是能在文本编辑器里写字的资源窗口（设定、资料、卡片、大纲、正文等）都显示同一套功能区。 */
 function mountRibbon(d){
  const host=$('#formatBarHost');if(!host)return;
  host.hidden=false;
  const formatting=true;
  const font=formatting&&window.SkimanRichText?window.SkimanRichText.fontGroupHTML():'';
  host.innerHTML=`<div class="ribbon" role="toolbar" aria-label="文字与编辑">
    ${font?`<div class="ribbon-group">${font}<div class="ribbon-label">字体</div></div>`:''}
    <div class="ribbon-group"><div class="ribbon-row"><button type="button" id="symbolToggle" title="符号表">符号表</button></div><div class="ribbon-label">符号</div></div>
    <div class="ribbon-group"><div class="ribbon-row"><button type="button" id="outdent" title="减少缩进（Shift+Tab）">⇤ 减少</button><button type="button" id="indent" title="增加缩进（Tab）">⇥ 增加</button></div><div class="ribbon-label">段落</div></div>
    <div class="ribbon-group"><div class="ribbon-row"><button type="button" id="undoText" title="撤销（Ctrl+Z）" disabled>撤销</button><button type="button" id="redoText" title="重做（Ctrl+Y / Ctrl+Shift+Z）" disabled>重做</button><button type="button" id="findOpen" title="查找（Ctrl+F）">查找</button><button type="button" id="replaceOpen" title="替换">替换</button></div><div class="ribbon-label">编辑</div></div>
  </div><div class="symbol-body" id="symbolBody" hidden></div>`;
  const body=$('#symbolBody');
  if($('#symbolToggle'))$('#symbolToggle').onclick=()=>{if(!body)return;body.hidden=!body.hidden;if(!body.hidden)body.scrollIntoView({block:'nearest'});};
  if(body&&window.SkimanTextTools){
    body.innerHTML=window.SkimanTextTools.symbolPanelHTML();
    body.querySelectorAll('[data-sym-cat]').forEach(chip=>chip.onclick=()=>{
      body.querySelectorAll('[data-sym-cat]').forEach(x=>x.classList.toggle('active',x===chip));
      body.querySelectorAll('[data-sym-grid]').forEach(grid=>{grid.hidden=grid.dataset.symGrid!==chip.dataset.symCat;});
    });
    body.querySelectorAll('[data-sym]').forEach(button=>button.onclick=()=>{
      if(S.editor&&S.editor.insertText)S.editor.insertText(button.dataset.sym);
      else toast('先打开一个文本资源');
    });
  }
  host.querySelectorAll('[data-rt]').forEach(button=>button.onclick=()=>{
    if(S.editor&&S.editor.applyFormat)S.editor.applyFormat(button.dataset.rt);
  });
  host.querySelectorAll('[data-rt-color]').forEach(swatch=>swatch.onclick=()=>{
    if(!S.editor||!S.editor.applyFormat)return;
    S.editor.applyFormat('color',swatch.dataset.rtColor);
    const menu=swatch.closest('details');if(menu)menu.open=false;
  });
  if($('#indent'))$('#indent').onclick=()=>{if(S.editor&&S.editor.indentLines)S.editor.indentLines(1);};
  if($('#outdent'))$('#outdent').onclick=()=>{if(S.editor&&S.editor.indentLines)S.editor.indentLines(-1);};
  host.querySelectorAll('button').forEach(button=>button.addEventListener('mousedown',event=>event.preventDefault()));
  if($('#undoText'))$('#undoText').onclick=()=>{S.editor?.undoText?.();};
if($('#redoText'))$('#redoText').onclick=()=>{S.editor?.redoText?.();};
if($('#findOpen'))$('#findOpen').onclick=()=>openFind(false);
  if($('#replaceOpen'))$('#replaceOpen').onclick=()=>openFind(true);
 }
 /* 查找/替换条：字面量匹配，选中即定位；全部替换走一次事务，可整体撤销。 */
 function openFind(withReplace,restore){
  if(!S.editor){toast('先打开一个文本资源');return;}
  const bar=$('#findBar');if(!bar)return;
  bar.hidden=false;W.findVisible=true;
  if(!bar.dataset.ready){
    bar.dataset.ready='1';
    bar.innerHTML='<input id="findQuery" placeholder="查找…" aria-label="查找内容"><span id="findCount" class="find-count">0/0</span>'+
      '<button type="button" id="findPrev" title="上一个">上一个</button><button type="button" id="findNext" title="下一个">下一个</button>'+
      '<input id="findReplace" placeholder="替换为…" aria-label="替换内容"><button type="button" id="replaceOne">替换</button><button type="button" id="replaceAll">全部替换</button>'+
      '<button type="button" id="findClose" title="关闭">×</button>';
    const state={matches:[],index:-1};
    W.find=state;
    const refresh=(jump)=>{
      const text=S.editor?S.editor.docText():'';
      state.matches=window.SkimanTextTools?window.SkimanTextTools.findMatches(text,$('#findQuery').value):[];
      if(jump&&state.matches.length&&state.index<0){
        const caret=S.editor.state.selection.main.from;
        state.index=Math.max(0,state.matches.findIndex(m=>m.from>=caret));
      }
      if(state.index>=state.matches.length)state.index=state.matches.length-1;
      $('#findCount').textContent=(state.matches.length?state.index+1:0)+'/'+state.matches.length;
      if(jump&&state.matches.length){
        const m=state.matches[state.index];
        S.editor.selectRange(m.from,m.to);
      }
    };
    const step=(delta)=>{
      if(!state.matches.length)return;
      state.index=(state.index+delta+state.matches.length)%state.matches.length;
      const m=state.matches[state.index];
      S.editor.selectRange(m.from,m.to);
      $('#findCount').textContent=(state.index+1)+'/'+state.matches.length;
    };
    $('#findQuery').oninput=()=>{W.findQuery=$('#findQuery').value;state.index=-1;refresh(true);};
    $('#findReplace').oninput=()=>{W.findReplace=$('#findReplace').value;};
    $('#findNext').onclick=()=>step(1);
    $('#findPrev').onclick=()=>step(-1);
    $('#replaceOne').onclick=()=>{
      const m=state.matches[state.index];
      if(!m){refresh(false);return;}
      S.editor.replaceMatches([m],$('#findReplace').value);
      state.index=-1;refresh(false);
    };
    $('#replaceAll').onclick=()=>{
      refresh(false);
      const count=state.matches.length;
      if(!count){toast('没有匹配内容');return;}
      S.editor.replaceMatches(state.matches,$('#findReplace').value);
      toast('已替换 '+count+' 处');
      state.index=-1;refresh(false);
    };
    $('#findClose').onclick=()=>{bar.hidden=true;W.findVisible=false;};
    $('#findQuery').onkeydown=(e)=>{if(e.key==='Escape')bar.hidden=true;else if(e.key==='Enter'){e.preventDefault();step(e.shiftKey?-1:1);}};
    $('#findReplace').onkeydown=(e)=>{if(e.key==='Escape')bar.hidden=true;};
  }
  if(W.findQuery!==undefined)$('#findQuery').value=W.findQuery;
  if(W.findReplace!==undefined)$('#findReplace').value=W.findReplace;
  if(!restore){
    const selection=S.editor.state.selection.main;
    if(selection.from!==selection.to&&selection.to-selection.from<80&&!$('#findQuery').value)$('#findQuery').value=S.editor.docText().slice(selection.from,selection.to);
  }
  W.findQuery=$('#findQuery').value;
  ($('#findQuery').oninput||(()=>{}))();
  (withReplace?$('#findReplace'):$('#findQuery')).focus();
 }
 const isManuscript=d=>['chapter','scene'].includes(d?.resourceType);
 function compareWith(path){
  const node=W.info.nodes.find(n=>n.path===path);
  if(!node||!isManuscript(W.current)||path===W.current.path)return;
  W.comparison=node.docId;
  showInspectorView('writing');
  const panel=$('#chapterTools');
  if($('.novel-workspace').classList.contains('hide-inspector'))$('#toggle-inspector')?.click();
  panel.querySelector('#compareSource')?.focus();
 }
 let chapterTimer;
 function scheduleChapterTools(doc){
  if(!isManuscript(doc))return;
  clearTimeout(chapterTimer);
  // 等连续输入停下再更新命中，保留正在阅读的对照内容与滚动位置。
  chapterTimer=setTimeout(()=>{
   const root=$('#chapterTools');
   if(root&&!root.hidden&&W.current===doc)updateChapterLinks(root,doc);
  },400);
 }
 function updateChapterLinks(root,doc){
  const box=$('#chapterNames',root),nav=$('#chapterHeadings',root);
  if(!box||!nav)return;
  const text=doc.text;root.sourceText=text;
  const hits=[];
  for(const s of symbols()){
   const at=[s.title,...(s.aliases||[])].filter(Boolean).map(word=>text.indexOf(word)).filter(i=>i>=0);
   if(at.length)hits.push({s,at:Math.min(...at)});
  }
  hits.sort((a,b)=>a.at-b.at);
  const counts=new Map();
  for(const {s} of hits)counts.set(s.title,(counts.get(s.title)||0)+1);
  const names=hits.map(({s},i)=>`<button type="button" data-mention="${i}" title="${esc(s.doc||s.path||s.kind)}">${esc(s.title)}${counts.get(s.title)>1?'<small>'+esc(s.doc||s.path)+'</small>':''}</button>`).join('');
  if(box.innerHTML!==names)box.innerHTML=names;
  box.closest('section').hidden=!hits.length;
  box.onclick=act(e=>{
   const button=e.target.closest('[data-mention]');
   if(button){const {s}=hits[button.dataset.mention];return previewDefinition(s.id,s.doc,button);}
  });
  // 沿用阅读模式的目录和字符位置，代码块、同名标题与选区使用同一套解析。
  const headings=/^ {0,3}(?:#|={2,}|-{2,})/m.test(text)?MidenMarkdown.headings(text):[];
  nav.closest('section').hidden=!headings.length;
  const outline=headings.map((h,i)=>`<button type="button" data-heading="${i}">${esc(h.label)}</button>`).join('');
  if(nav.innerHTML!==outline)nav.innerHTML=outline;
  nav.onclick=e=>{
   const hit=headings[e.target.closest('[data-heading]')?.dataset.heading];
   if(!hit||doc!==W.current||!S.editor)return;
   if(doc.text!==text){updateChapterLinks(root,doc);return;}
   const reading=$('#markdownReading');
   if(reading&&!reading.hidden){
    const title=reading.querySelector('[id="'+CSS.escape(hit.id)+'"]');
    if(title)title.scrollIntoView({block:'start'});
    return;
   }
   S.editor.dispatch({selection:{anchor:hit.from},scrollIntoView:true});S.editor.focus();
  };
 }
 function mountChapterTools(root,doc){
  if(root.doc===doc&&root.info===W.info&&root.comparison===W.comparison){
   if(root.sourceText!==doc.text)updateChapterLinks(root,doc);
   return;
  }
  const files=W.info.nodes.filter(n=>!n.directory&&n.path!==doc.path&&/\.(md|txt)$/i.test(n.path));
  const current=W.info.nodes.find(n=>n.path===doc.path);
  const previous=files.find(n=>n.manuscriptOrder===current?.manuscriptOrder-1);
  const related=files.filter(n=>n.chapterId===doc.docId);
  const chosen=files.find(n=>n.docId===W.comparison);
  const label=n=>n.linkedTitle||resourceName(n);
  const quick=[...new Set([previous,...related.filter(n=>n.resourceType!=='note'),...files.filter(n=>n.resourceType==='outline')].filter(Boolean))].slice(0,4);
  root.doc=doc;root.info=W.info;root.comparison=W.comparison;
  root.innerHTML=`<section class="chapter-section">
   <header><strong>对照阅读</strong>${chosen?'<button id="closeCompare">收起</button>':''}</header>
   <details id="comparePicker">
    <summary id="compareSource">${chosen?esc(label(chosen)):'选择文档'}</summary>
    <input type="search" aria-label="查找对照文档" placeholder="查找文档">
    <div class="chapter-list" id="comparisonMatches"></div>
   </details>
   ${chosen?' <div id="compareBody" tabindex="0">正在读取…</div><button id="openCompare">打开原文</button>':
    `<div class="chapter-list">${quick.map((n,i)=>`<button type="button" data-compare="${i}">${n===previous?(n.resourceType==='chapter'?'上一章 · ':'上一场景 · '):''}${esc(label(n))}</button>`).join('')}</div>`}
   </section>
   <section class="chapter-section" hidden><header><strong>本章提及</strong></header><div id="chapterNames"></div></section>
   <section class="chapter-section" hidden><header><strong>小标题</strong></header><div id="chapterHeadings" class="chapter-list"></div></section>
   <section class="chapter-section"><header><strong>本章记录</strong><button id="addChapterRecord">新建记录</button></header>
   <div class="chapter-list">${related.filter(n=>n.resourceType==='note').map(n=>`<button data-record-path="${esc(n.path)}">${esc(label(n))}</button>`).join('')}</div></section>`;
  const pick=id=>{W.comparison=id;saveSidebarViews();mountChapterTools(root,doc);};
  const search=$('#comparePicker input',root),matches=$('#comparisonMatches',root);
  const counts=new Map();
  for(const n of files)counts.set(label(n),(counts.get(label(n))||0)+1);
  search.oninput=()=>{
   const term=search.value.trim().toLowerCase();
   matches.innerHTML=files.filter(n=>(label(n)+' '+n.path).toLowerCase().includes(term)).map(n=>
    `<button title="${esc(n.path)}" data-doc="${esc(n.docId)}">${esc(label(n))}${counts.get(label(n))>1?'<small>'+esc(n.path)+'</small>':''}</button>`).join('')||'<p class="muted">没有匹配的文档</p>';
  };
  $('#comparePicker',root).ontoggle=e=>{if(e.target.open){search.oninput();search.focus();}};
  matches.onclick=e=>{const btn=e.target.closest('button');if(btn)pick(btn.dataset.doc);};
  search.onkeydown=e=>{if(!e.isComposing&&e.key==='Enter')matches.querySelector('button')?.click();};
  for(const el of $$('[data-compare]',root))el.onclick=()=>pick(quick[el.dataset.compare].docId);
  for(const el of $$('[data-record-path]',root))el.onclick=()=>compareWith(el.dataset.recordPath);
  $('#addChapterRecord',root).onclick=()=>MidenStory.record(null,doc);
  updateChapterLinks(root,doc);
  if(!chosen)return;
  $('#closeCompare',root).onclick=()=>pick('');
  $('#openCompare',root).onclick=act(()=>open(chosen.path));
  const body=$('#compareBody',root);
  // 对照只读，不切换正文编辑器。已打开的文档优先看当前缓冲，其他文档按需加载。
  const cached=W.docs.get(W.info.root+':'+chosen.path);
  Promise.resolve(cached||api(request('/api/w/doc',{path:chosen.path}))).then(source=>{
   if(!body.isConnected||W.current!==doc)return;
   if(!source.text||/\.txt$/i.test(chosen.path))body.textContent=source.text||'暂无内容';
   else MidenDocument.render(body,source.text,{path:chosen.path,scope:doc.scope});
  }).catch(error=>{if(body.isConnected)body.textContent=error.message;});
 }
 function updateInspectorViews(){
  const view=W.detail?'references':W.inspectorView==='writing'&&!isManuscript(W.current)?'details':W.inspectorView;
  const tools=$('#chapterTools');
  if(tools){
   tools.hidden=view!=='writing';
   if(!tools.hidden)mountChapterTools(tools,W.current);
  }
  if($('#resourceProperties'))$('#resourceProperties').hidden=view!=='details';
  if($('#referencePanel'))$('#referencePanel').hidden=view!=='references';
  for(const button of $$('[data-inspector-view]'))button.setAttribute('aria-pressed',String(button.dataset.inspectorView===view));
 }
 function showInspectorView(view){
  if(view!=='references'&&W.detail)closeReference(false);
  W.inspectorView=view;
  updateInspectorViews();saveSidebarViews();
 }
 function updateInspector(){
  updateInspectorViews();
  const root=$('#resourceProperties');if(!root)return;const d=W.current;
  $('#inspectorObject').textContent=d?MidenWorkspaceSession.displayTitle(cleanTitle(d.title)):MidenLanguage.text('side.noObject');
  $('#inspectorObjectType').textContent=d?descriptor(d).label:'';
  if(root.contains(document.activeElement))return;
  root.innerHTML=d?`<details class="document-properties" open><summary>${uiText('side.properties')}</summary><label>标题<input id="resourceTitle" value="${esc(d.meta['标题']||d.title)}"></label><label>状态<select id="resourceStatus">${stateOptions(d.meta.midenRecord==='1'?d.meta['采用状态']:d.meta['状态'])}</select></label>${descriptor(d).view==='card'?'<label>别名<input id="resourceAliases" value="'+esc(d.meta['别名']||'')+'"></label>'+(descriptor(d).fields?.length?descriptor(d).fields:['身份','动机','外貌','用途','所属']).map(k=>'<label>'+k+'<input data-meta="'+k+'" value="'+esc(d.meta[k]||'')+'"></label>').join(''):''}<details class="file-details"><summary>文件信息</summary><p class="file-status">${esc(d.path)}<br>ID: ${esc(d.docId)}</p><button id="locateInspectedResource">${uiText('side.locate')}</button></details></details>`:`<p class="muted">${uiText('side.noObject')}</p>`;
   if($('#locateInspectedResource',root))$('#locateInspectedResource',root).onclick=()=>locateResource(d.path);
   for(const[id,key]of [['resourceTitle','标题'],['resourceStatus','状态'],['resourceAliases','别名']])if($('#'+id))$('#'+id).oninput=e=>{d.meta[key]=e.target.value;d.metadata[key]=e.target.value;if(key==='状态'&&d.meta.midenRecord==='1')d.meta['采用状态']=e.target.value;if(key==='标题'){d.title=e.target.value;$('#inspectorObject').textContent=e.target.value;}dirty(d);};
  $$('[data-meta]').forEach(el=>el.oninput=()=>{d.meta[el.dataset.meta]=el.value;d.metadata[el.dataset.meta]=el.value;dirty(d);});
   renderLinkedNotes(d);
   const kind=$('#symbolFilter')?.value||'';
  const term=W.symbolQuery.trim().toLowerCase(),items=symbols().filter(s=>(!kind||s.kind===kind)&&(!term||[s.title,...(s.aliases||[]),s.doc,s.path,s.description].join(' ').toLowerCase().includes(term)));
  const tree={folders:new Map(),items:[]};
  for(const symbol of items){let node=tree;const parts=(symbol.doc||symbol.path||'未分类资料').replaceAll('\\','/').split('/').filter(Boolean);let key='';for(const part of parts){key+=(key?'/':'')+part;if(!node.folders.has(part))node.folders.set(part,{folders:new Map(),items:[],key});node=node.folders.get(part);}node.items.push(symbol);}
  function definitionTree(node){return [...node.folders].sort(([a],[b])=>a.localeCompare(b,'zh')).map(([name,child])=>`<details class="definition-group" data-definition-group="${esc(child.key)}" ${term||!W.definitionCollapsed.has(child.key)?'open':''}><summary>${esc(cleanTitle(name))}</summary><div class="definition-children">${definitionTree(child)}</div></details>`).join('')+node.items.map(s=>`<div class="entry-row"><button class="entry-title" data-w-symbol="${esc(s.id)}" data-w-source="${esc(s.doc||'')}" title="${esc(s.doc||s.path||'')}">${esc(s.title)}</button><small>${esc(s.kind)} · ${writingState(s.status)}</small></div>`).join('');}
  $('#entryList').innerHTML=definitionTree(tree)||'<p class="muted">'+(term?'没有匹配的定义。':'保存名库条目或人物卡后，定义会出现在这里。')+'</p>';
  $$('[data-definition-group]').forEach(el=>el.ontoggle=()=>{if(term)return;el.open?W.definitionCollapsed.delete(el.dataset.definitionGroup):W.definitionCollapsed.add(el.dataset.definitionGroup);try{localStorage.setItem('skiman-definition-tree:'+W.treeRoot,JSON.stringify([...W.definitionCollapsed]));}catch(_){} });
  $$('[data-w-symbol]').forEach(el=>el.onclick=act(()=>previewDefinition(el.dataset.wSymbol,el.dataset.wSource)));
    renderReferencePreview();
  }
   function referenceEntity(detail){
    const entries=W.info?.symbols||[];
    let id=detail.id;
    if(detail.origin==='note'){
     if(!W.scope?.book||detail.book!==W.scope.book||!detail.path)return null;
     const prefix='作品/'+W.scope.book+'/', path=detail.path.replaceAll('\\','/');
     if(!path.startsWith(prefix))return null;
     const direct=entries.filter(entry=>entry.doc===path.slice(prefix.length));
     if(direct.length!==1)return null;
     id=direct[0].entryId;
    }
    return id&&entries.filter(entry=>entry.entryId===id).length===1?id:null;
   }
   function renderReferencePreview(){
    const root=$('#entryDetail'),detail=W.detail;
    if(!detail){root.replaceChildren();return;}
    const source=detail.doc||detail.path,entity=referenceEntity(detail);
    const doc=W.current;
    const noteId=detail.origin==='note'&&doc?.book&&doc.no?detail.id.slice(5):null;
    const linked=noteId&&doc.links?.includes(noteId);
    const canInsert=isManuscript(doc)&&S.editor&&!$('#editor')?.hidden&&detail.insertable!==false;
    const path=source?.replaceAll('\\','/')||'';
    const prefix=W.scope?.book?'作品/'+W.scope.book+'/':'';
    const relative=detail.origin==='note'&&prefix&&path.startsWith(prefix)?path.slice(prefix.length):path;
    const canLocate=W.info?.nodes.some(n=>n.path===relative&&!n.directory);
    root.innerHTML=`<section class="entry-row reference-preview" aria-labelledby="referencePreviewTitle">
     <header><h3 id="referencePreviewTitle">${esc(detail.title)}</h3><button id="closeReference" aria-label="${uiText('references.close')}">×</button></header>
     <p class="muted">${[detail.kind,detail.status&&writingState(detail.status)].filter(Boolean).map(esc).join(' · ')}</p>
     ${source?`<p class="reference-source">${uiText('references.source',{path:source})}</p>`:''}
     ${detail.aliases?.length?`<p class="reference-source">${uiText('references.aliases',{names:detail.aliases.join(MidenLanguage.current()==='en'?', ':'、')})}</p>`:''}
     <pre class="entry-detail">${esc(detail.previewText||detail.description||detail.text||MidenLanguage.text('references.noDescription'))}</pre>
     <div class="toolbar reference-actions">
      ${canInsert?'<button id="insertMention">插入名称</button>':''}
      ${noteId?`<button id="toggleChapterNote">${linked?'解除本章关联':'关联本章'}</button>`:''}
      <button id="openDefinitionSource">${uiText('references.openSource')}</button>
      ${canLocate?`<button id="locateDefinitionSource">${uiText('side.locate')}</button>`:''}
      ${detail.card&&detail.card!==detail.doc?`<button id="openEntityCard">${uiText('references.openCard')}</button>`:''}
      <button id="findDefinitionMentions">${uiText('mentions.action')}</button>
      ${entity?`<button id="findDefinitionUsage">${uiText('usage.action')}</button>`:''}
     </div></section>`;
    $('#closeReference',root).onclick=()=>closeReference();
    if(canInsert)$('#insertMention',root).onclick=()=>{
     if(W.current!==doc||!S.editor||$('#editor')?.hidden)return;
     // 保留原有选中文字，插入位置跟随当前光标。
     const pos=S.editor.state.selection.main.head;
     S.editor.dispatch({changes:{from:pos,insert:detail.title},selection:{anchor:pos+detail.title.length},scrollIntoView:true,userEvent:'input'});
     S.editor.focus();
    };
    if(noteId)$('#toggleChapterNote',root).onclick=act(async e=>{
     const button=e.currentTarget;button.disabled=true;
     try{
      await api('/api/link',{book:doc.book,no:doc.no,id:noteId,remove:!!linked});
      await readChapterLinks(doc);
      if(W.current===doc){renderLinkedNotes(doc);if(W.detail===detail)renderReferencePreview();}
     }finally{button.disabled=false;}
    });
    $('#openDefinitionSource',root).onclick=act(()=>detail.origin==='note'?openNote(detail.id.slice(5)):definition(detail.id,detail.doc));
    if(canLocate)$('#locateDefinitionSource',root).onclick=()=>locateResource(relative);
    if($('#openEntityCard',root))$('#openEntityCard',root).onclick=act(()=>open(detail.card));
    $('#findDefinitionMentions',root).onclick=act(()=>MidenTools.mentions(detail));
    if(entity)$('#findDefinitionUsage',root).onclick=act(()=>showEntityUsage(entity,detail.title));
   }
   async function showEntityUsage(entity,title){
    const root=W.info.root, controller=new AbortController();
    const dialog=modal(MidenLanguage.text('usage.title',{title}),`<p class="muted">${uiText('usage.help')}</p><div id="entityUsageResults" role="status">${uiText('usage.loading')}</div>`);
    const panel=$('#entityUsageResults',dialog);
    const close=()=>{if(dialog.open&&panel.isConnected)return;controller.abort();dialog.removeEventListener('close',close);};
    dialog.addEventListener('close',close);
    try{
     const data=await api(request('/api/w/entity-usage',{id:entity}),undefined,{signal:controller.signal});
     if(!dialog.open||!panel.isConnected||W.info?.root!==root)return;
     const notices=[data.unreadable?uiText('usage.unreadable',{count:data.unreadable}):'',data.truncated?uiText('usage.limited'):''].filter(Boolean);
     panel.innerHTML=(notices.length?`<p class="muted">${notices.join(' ')}</p>`:'')+(data.results.length?data.results.map((row,index)=>{
      const summary=Object.entries(row.counts).map(([kind,count])=>uiText('usage.'+kind,{count})).join(' · ');
      return `<button class="result-row" data-usage-result="${index}"><strong>${esc(row.title)}</strong><small>${esc(row.path)} · ${summary}</small></button>`;
     }).join(''):`<p>${uiText('usage.empty')}</p>`);
     $$('[data-usage-result]',panel).forEach(button=>button.onclick=act(async()=>{
      if(W.info?.root!==root)return;
      const result=data.results[+button.dataset.usageResult];
      dialog.close();
      await open(result.path);
     }));
    }catch(error){
     if(error.name!=='AbortError'&&dialog.open&&panel.isConnected&&W.info?.root===root)panel.textContent=MidenLanguage.text('usage.failed',{error:error.message});
    }
   }
  function renderLinkedNotes(doc){
   const detail=$('#entryDetail');
   if(!detail)return;
   let list=$('#chapterLinkedNotes');
   if(!list){list=document.createElement('div');list.id='chapterLinkedNotes';detail.before(list);}
   const notes=doc?.linkedNotes||[], label=key=>esc(MidenLanguage.text(key));
   list.innerHTML=notes.length?`<div class="toolbar"><h3>${label('references.linked')}</h3><button id="refreshChapterLinks">${label('references.refresh')}</button></div>`+notes.map(note=>{
    const title=esc(note.title||MidenLanguage.text('references.unknown'));
    if(!note.missing)return `<div class="entry-row"><button class="entry-title" data-linked-note="${esc(note.id)}">${title}</button></div>`;
    return `<div class="entry-row linked-note-missing"><strong>${title}</strong> <span class="tag">${label('references.missing')}</span><small>${esc(note.path||'')}</small><button data-unlink-note="${esc(note.id)}">${label('references.unlink')}</button></div>`;
   }).join(''):doc?.no?`<h3>${label('references.linked')}</h3><p class="muted">${uiText('side.noLinkedNotes')}</p>`:'';
   const refreshButton=$('#refreshChapterLinks',list);
   if(refreshButton)refreshButton.onclick=act(async()=>{
    await readChapterLinks(doc);
    if(W.current===doc){renderLinkedNotes(doc);$('#refreshChapterLinks')?.focus();}
   });
   $$('[data-linked-note]',list).forEach(button=>button.onclick=act(async()=>{
    try{await previewDefinition('note:'+button.dataset.linkedNote);}
    catch(error){
     if(error.errorCode!=='note_missing')throw error;
     await readChapterLinks(doc);
     if(W.current===doc){W.detail=null;updateInspector();}
     toast(error.message);
    }
   }));
   $$('[data-unlink-note]',list).forEach(button=>button.onclick=act(async()=>{
    const id=button.dataset.unlinkNote;
    await api('/api/link',{book:doc.book,no:doc.no,id,remove:true});
    doc.links=doc.links.filter(link=>link!==id);
    doc.linkedNotes=doc.linkedNotes.filter(note=>note.id!==id);
    if(W.current===doc)renderLinkedNotes(doc);
    toast(MidenLanguage.text('references.unlinked'));
   }));
  }
   function closeReference(restoreFocus=true){
    const origin=W.referenceOrigin;
    W.detail=null;W.referenceOrigin=null;W.referenceTicket++;
    $('.novel-workspace')?.classList.remove('reference-visible');
    renderReferencePreview();
    updateInspectorViews();
    window.MidenTools?.layout();
    if(!restoreFocus)return;
    if(origin?.isConnected&&origin.getClientRects().length){origin.focus({preventScroll:true});return;}
    if(S.editor)S.editor.focus();else $('#toggle-inspector')?.focus();
   }
   async function previewDefinition(id,doc,origin=document.activeElement){
    const ticket=++W.referenceTicket,scope=scopeKey(W.scope),current=W.current;
    let reference;
    if(id.startsWith('note:')){
     const note=await api(query('/api/note',{id:id.slice(5)}));
     reference={...note,id,origin:'note',previewText:note.text};
    }else{
     const symbol=symbols().find(s=>s.id===id&&(!doc||s.doc===doc));if(!symbol)return;
     const cached=W.docs.get(W.info.root+':'+symbol.doc),source=cached||await api(request('/api/w/doc',{path:symbol.doc}));
     const entry=blockEntries(source).find(e=>e.id===id);
     reference={...symbol,previewText:entry?entry.body.replace(/^[-*]\s*id[:：].*$/gm,'').trim():source.text};
    }
    if(ticket!==W.referenceTicket||scope!==scopeKey(W.scope)||W.current!==current)return;
    W.detail=reference;W.referenceOrigin=origin;updateInspectorViews();renderReferencePreview();
    $('.novel-workspace')?.classList.add('reference-visible');
    window.MidenTools?.layout();
    $('#closeReference')?.focus();
  }
  async function definition(id,doc){const s=symbols().find(x=>x.id===id&&(!doc||x.doc===doc));if(!s)return;W.detail=s;if(s.origin==='note'){const n=await api(query('/api/note',{id:id.slice(5)}));W.detail={...s,description:n.text};updateInspector();return;}await open(s.doc,s.line);W.detail=s;updateInspector();const row=$('[data-entry-id="'+s.id+'"]');if(row){row.classList.add('selected');row.scrollIntoView({block:'nearest'});}}
 async function definitionFromText(id,term){const found=symbols().filter(s=>s.title===term||s.aliases.includes(term));if(found.length<2)return previewDefinition(id);const dialog=modal('选择定义来源',found.map((s,i)=>`<button class="result-row" data-definition-choice="${i}">${esc(s.title)}<small>${esc(s.kind+' · '+writingState(s.status)+' · '+(s.doc||s.path))}</small></button>`).join(''));$$('[data-definition-choice]').forEach(el=>el.onclick=act(async()=>{dialog.close();await previewDefinition(found[+el.dataset.definitionChoice].id,found[+el.dataset.definitionChoice].doc);}));}
 function blockEntries(d){const matches=[...d.text.matchAll(/^#{2,3}\s*条目[:：]\s*(.+?)\s*$/gm)];return matches.map((m,i)=>{const end=matches[i+1]?.index??d.text.length,body=d.text.slice(m.index,end),kv={};for(const line of body.split('\n').slice(1)){const a=line.match(/^[-*]\s*([^:：]+)[:：]\s*(.*)$/);if(a)kv[a[1].trim()]=a[2];}return {name:m[1],from:m.index,to:end,body,kv,id:kv.id||'',line:d.text.slice(0,m.index).split('\n').length};});}
 function catalogExtraColumns(d){return String((d.meta&&d.meta['显示列'])||'').split(/[,，、;；]/).map(s=>s.trim()).filter(Boolean);}
 function mountCatalog(d){const entries=blockEntries(d),extra=catalogExtraColumns(d);
  const head=extra.length?`<th>名称 / 状态</th>${extra.map(c=>`<th>${esc(c)}</th>`).join('')}<th>操作</th>`:'<th>名称</th><th>类型 / 状态</th><th>别名</th><th>说明</th><th>操作</th>';
  const cells=e=>extra.length?extra.map(c=>`<td class="catalog-cell">${esc(e.kv[c]||'')}</td>`).join(''):`<td>${esc(e.kv['别名']||'')}</td><td>${esc(e.kv['说明']||'')}</td>`;
  const nameCell=e=>extra.length?`<td class="catalog-name">${esc(e.name)}<small>${writingState(e.kv['状态'])}</small></td>`:`<td>${esc(e.name)}</td><td>${esc(W.info.types[d.resourceType].symbol||e.kv['类型']||'设定')}<small>${writingState(e.kv['状态'])}</small></td>`;
  $('#specialEditor').innerHTML=`<div class="catalog-editor"><div class="toolbar"><h2>${esc(MidenWorkspaceSession.displayTitle(cleanTitle(d.title)))}</h2><button id="addCatalogEntry" class="primary">＋ 添加条目</button></div><p class="muted">一份库可有多个定义。条目与库文件拥有各自的身份，保存后本工程直接补全。${extra.length?'显示列由文件 front matter 的「显示列」决定，单元格自动换行。':'在 front matter 写「显示列: 字段1, 字段2」即可按字段分列显示。'}</p><div class="catalog-table"><table><thead><tr>${head}</tr></thead><tbody>${entries.map((e,i)=>`<tr data-entry-id="${esc(e.id)}">${nameCell(e)}${cells(e)}<td><button data-edit-entry="${i}">编辑</button>${d.resourceType==='person_names'?'<button data-card-entry="'+i+'">人物卡</button>':''}</td></tr>`).join('')}</tbody></table></div>${entries.length?'':'<div class="empty-actions">还没有条目。库文件名本身不会作为人名或物品名参与补全。</div>'}</div>`;
  $('#addCatalogEntry').onclick=()=>entryDialog(d);
  $$('[data-edit-entry]').forEach(el=>el.onclick=()=>entryDialog(d,entries[+el.dataset.editEntry]));
  $$('[data-card-entry]').forEach(el=>el.onclick=()=>{const e=entries[+el.dataset.cardEntry];if(!e.id)return toast('先编辑该条目并保存稳定 ID');newResource('character',{name:e.name,linkedEntityId:e.id});});
 }
 function entryDialog(d,entry){
  const desc=W.info.types[d.resourceType],extraCols=catalogExtraColumns(d);
  const extraFields=extraCols.map((col,i)=>`<label>${esc(col)}<input id="entryExtra${i}" value="${esc(entry?.kv[col]||'')}"></label>`).join('');
  const dialog=modal(entry?'编辑条目':'添加条目',`<form id="entryForm" class="note-create-form"><fieldset class="note-create-fields"><label>名称<input id="entryName" required value="${esc(entry?.name||'')}"></label>${desc.symbol?'':'<label>定义类型<select id="entryKind">'+[...new Set([entry?.kv['类型'], '人物','地点','地区','物品','组织','国家','派系','阵营','种族','职业','技能','规则','系统','设定'].filter(Boolean))].map(k=>'<option '+(entry?.kv['类型']===k?'selected':'')+'>'+k+'</option>').join('')+'</select></label>'}<label>别名<input id="entryAliases" value="${esc(entry?.kv['别名']||'')}"></label><label>说明<textarea id="entryDescription">${esc(entry?.kv['说明']||'')}</textarea></label><label>状态<select id="entryStatus">${stateOptions(entry?.kv['状态'])}</select></label>${extraFields?'<details><summary>更多属性</summary>'+extraFields+'</details>':''}</fieldset><footer class="note-create-actions"><button class="primary">保存条目</button>${entry?'<button type="button" id="removeEntry">删除此条目</button>':''}</footer></form>`);
  dialog.classList.add('note-create-dialog');
  $('#entryForm').onsubmit=act(async e=>{e.preventDefault();const name=$('#entryName').value.trim();if(!name||/[\n\r]/.test(name))throw Error('名称必须是单行文字');const kv={id:entry?.id||uid(),'类型':desc.symbol||$('#entryKind').value,'别名':$('#entryAliases').value,'状态':$('#entryStatus').value,'说明':$('#entryDescription').value.replaceAll('\n',' ')};extraCols.forEach((col,i)=>{kv[col]=$('#entryExtra'+i).value.trim();});
   let block=entry?.body||'';block=block.replace(/^#{2,3}[^\n]*\n?/,'');for(const[k,v]of Object.entries(kv)){const regex=new RegExp('^[-*]\\s*'+k+'[:：].*$','m');block=regex.test(block)?block.replace(regex,()=>'- '+k+': '+v):block.trimEnd()+'\n- '+k+': '+v;}
   const replacement='## 条目：'+name+'\n'+block.trim()+'\n\n';d.text=entry?d.text.slice(0,entry.from)+replacement+d.text.slice(entry.to):d.text.trimEnd()+'\n\n'+replacement;d.editorState=null;dirty(d);await save(d);dialog.close();renderPage();});
  if($('#removeEntry'))$('#removeEntry').onclick=act(async()=>{if(!confirm('删除“'+entry.name+'”的定义？相关引用可能失效，修改前内容将保留在文件历史。'))return;d.text=d.text.slice(0,entry.from)+d.text.slice(entry.to);d.editorState=null;dirty(d);await save(d);dialog.close();renderPage();});
 }
 // 新建后退出阅读状态，让光标直接落到可编辑的正文中。
 function focusCreatedDocument(){
  if(!S.editor||$('#dialog').open)return;
  const mode=$('#markdownMode');
  if(mode?.value==='read'){mode.value='live';mode.dispatchEvent(new Event('change'));}
  S.editor.focus();
 }
 function newResource(initial='chapter',prefill={}){
  if(!W.info)return newBook();const types=W.info.types,folders=W.info.nodes.filter(n=>n.directory);
  const labels=Object.fromEntries(Object.entries(types).map(([key,t])=>[key,({chapter:'章节',world_map:'世界地图',setting:'设定',note:'研究笔记',markdown:'普通文档'})[key]||t.label]));
  const dialog=modal('新建内容',`<form id="resourceForm" class="note-create-form">
   <fieldset class="note-create-fields">
    ${kindPicker('resource',prefill.quick)}
    <label>名称<input id="resourceName" required maxlength="80" value="${esc(prefill.name||'')}"></label>
    <details id="resourceOptions" ${prefill.linkedEntityId?'open':''}>
     <summary>保存位置与模板<span id="resourcePlan"></span></summary>
     <label>保存文件夹<select id="resourceParent"><option value="__default__">默认文件夹</option><option value="">工程根目录</option>${folders.map(f=>`<option value="${esc(f.path)}">${esc(f.path)}</option>`).join('')}</select></label>
     <label id="resourceTemplateLabel">模板<select id="resourceTemplate"><option value="">默认模板</option></select></label>
     <p id="resourceTemplateHint" class="file-status" role="status"></p><div id="resourceFields"></div>
    </details>
   </fieldset>
   <p id="resourceFeedback" class="note-create-feedback" role="status"></p>
   <footer class="note-create-actions"><button type="button" id="resourceCancel">取消</button><button id="resourceSubmit" class="primary">创建并打开</button></footer>
  </form>`);
  dialog.classList.add('note-create-dialog');
  const form=$('#resourceForm',dialog),submit=$('#resourceSubmit',form),feedback=$('#resourceFeedback',form);
  const folder=$('#resourceParent',form),title=$('#resourceName',form);
  const scope={...W.scope};
  let templateTicket=0,pending=false,created=null;
  if(prefill.parent!==undefined)folder.value=prefill.parent;
  const selectedKind=bindKindPicker(form,'resource',labels,initial,fields);
  const requestClose=()=>{if(!pending)dialog.close();};
  $('#resourceCancel').onclick=requestClose;
  $('#modalClose',dialog).onclick=requestClose;
  const blockPendingClose=event=>{if(form.isConnected&&pending)event.preventDefault();};
  dialog.addEventListener('cancel',blockPendingClose);
  dialog.addEventListener('close',()=>dialog.removeEventListener('cancel',blockPendingClose),{once:true});
  function fields(){const kind=selectedKind(),t=types[kind];$('#resourceFields').innerHTML=kind==='chapter'?'<label>章号<input id="resourceNo" type="number" min="1" max="9999" value="'+(Math.max(0,...W.info.nodes.filter(n=>n.resourceType==='chapter').map(n=>+n.name.match(/第(\d+)章(?:_|\.md$)/i)?.[1]||0))+1)+'"></label>':t.view==='card'?'<label>关联条目<select id="linkedEntity"><option value="">不关联</option>'+symbols().filter(s=>s.origin==='resource'&&s.kind===t.symbol).map(s=>'<option value="'+esc(s.id)+'" '+(s.id===prefill.linkedEntityId?'selected':'')+'>'+esc(s.title+' · '+s.doc)+'</option>').join('')+'</select></label>':'';plan();loadTemplates(kind);}
  /* 模板来自当前工程 `_模板/`：选择哪个就用哪个的正文；没有则用内置骨架。 */
  async function loadTemplates(kind){
   const select=$('#resourceTemplate',form),hint=$('#resourceTemplateHint',form);
   const ticket=++templateTicket;
   select.innerHTML='<option value="">默认模板</option>';
   hint.textContent='';
   try{
    const list=await api(query('/api/w/templates',{...scope,kind}));
    if(ticket!==templateTicket||!form.isConnected)return;
    const groups=new Map();
    for(const t of list){const key=(t.scope==='global'?'全局':'工程')+' · '+(t.category||'通用');if(!groups.has(key))groups.set(key,[]);groups.get(key).push(t);}
    select.innerHTML='<option value="">默认模板</option>'+[...groups.keys()].sort(window.SkimanSort.compare).map(label=>'<optgroup label="'+esc(label)+'">'+window.SkimanSort.sortNames(groups.get(label),'title').map(t=>'<option value="'+esc(t.path)+'"'+(t.default?' selected':'')+'>'+esc(t.title)+'</option>').join('')+'</optgroup>').join('');
   }catch(error){
    if(ticket===templateTicket&&form.isConnected)hint.textContent='模板读取失败：'+error.message;
   }
  }
  function plan(){const type=types[selectedKind()];$('#resourcePlan',form).textContent=' · '+((folder.value==='__default__'?type.folder:folder.value)||'作品根目录').replace(/^0[1-7]_/, '');}
  folder.onchange=plan;fields();title.focus();
  form.onsubmit=async event=>{
   event.preventDefault();if(pending)return;
   const parent=folder.value,kind=selectedKind(),name=title.value;
   const params={no:$('#resourceNo',form)?.value,linkedEntityId:$('#linkedEntity',form)?.value,template:$('#resourceTemplate',form)?.value||''};
   const fields=$('fieldset',form);
   pending=true;fields.disabled=true;submit.disabled=true;feedback.textContent='正在打开…';
   try{
    if(!created){await flush();if(!form.isConnected||!dialog.open)return;created=await api('/api/w/new',{...scope,kind,title:name,...(parent==='__default__'?{}:{parent}),params});}
    if(!form.isConnected||!dialog.open)return;
    await refresh();if(S.book)await refreshBook();await open(created.path);
    if(form.isConnected)dialog.close();
    focusCreatedDocument();play('confirm');
   }catch(error){
    if(form.isConnected&&dialog.open){
     feedback.textContent=created?'文件已创建，打开失败：'+error.message:error.message;
     submit.textContent=created?'打开已创建的文件':'创建并打开';
    }
   }finally{pending=false;fields.disabled=!!created;submit.disabled=false;}
  };
 }
 async function newFolder(){if(!W.info)return;const folders=W.info.nodes.filter(n=>n.directory);const dialog=modal('新建文件夹',`<form id="folderForm"><label>保存到<select id="folderParent"><option value="">工程根目录</option>${folders.map(f=>`<option value="${esc(f.path)}">${esc(f.path)}</option>`).join('')}</select></label><label>文件夹名称<input id="folderName" required></label><button class="primary">创建</button></form>`);$('#folderParent').value=W.selectedFolder||'';$('#folderForm').onsubmit=act(async e=>{e.preventDefault();const r=await api('/api/w/folder',{...W.scope,parent:$('#folderParent').value,title:$('#folderName').value});W.selectedFolder=r.path;for(let parts=r.path.split('/');parts.length;parts.pop())W.collapsed.delete(parts.join('/'));saveTreeState();await refresh();dialog.close();updateTree();});}

 async function openRoot(root,local=false){if(!local&&windowRole!=='legacy')return openProjectWindow({root});await waitNavigation();saveSession();W.restoredRoot=null;await flush();const info=await api(query('/api/w/state',{root}));detach();W.scope={root:info.root};W.info=info;W.current=null;W.selectedFolder=null;W.detail=null;S.book='';S.doc=null;S.usable=[];await navigate('write');}
 async function openFolder(){
  const label=key=>esc(MidenLanguage.text(key));
  const picker=windowParams.get('native')==='1'?`<button type="button" id="chooseProjectFolder">${label('folder.choose')}</button>`:'';
  const dialog=modal(MidenLanguage.text('home.openFolder'),`<form id="openFolderForm" class="note-create-form">
   <fieldset class="note-create-fields">
    <label>${label('folder.path')}<input id="novelFolderPath" required autofocus></label>
    ${picker}
   </fieldset>
   <p class="note-create-feedback" role="status"></p>
   <footer class="note-create-actions"><button type="button" id="cancelOpen">${label('home.cancel')}</button>
    <button class="primary">${label('home.open')}</button></footer>
  </form>`);
  dialog.classList.add('note-create-dialog');
  const form=$('#openFolderForm',dialog),input=$('#novelFolderPath',form),choose=$('#chooseProjectFolder',form);
  const submit=$('.primary',form),feedback=$('[role=status]',form),setBusy=guardSubmission(dialog,form,submit);
  $('#cancelOpen').onclick=()=>dialog.close();
  if(choose)choose.onclick=async()=>{
   setBusy(true);
   try{const root=await desktopCall('choose_project_folder');if(root&&form.isConnected)input.value=root;}
   catch(error){feedback.textContent=error.message;}
   finally{setBusy(false);input.focus();}
  };
  form.onsubmit=async event=>{
   event.preventDefault();
   if(submit.disabled)return;
   const root=input.value.trim();
   if(!root)return input.focus();
   setBusy(true);feedback.textContent=MidenLanguage.text('home.opening');
   try{
    // 在当前窗口先确认路径，避免浏览器另开一个只能显示错误的空窗口。
    if(windowRole==='home'&&windowParams.get('native')!=='1')await api(query('/api/w/state',{root}));
    await openRoot(root);
    if(form.isConnected)dialog.close();
   }catch(error){feedback.textContent=error.message;}
   finally{setBusy(false);if(dialog.open&&form.isConnected)input.focus();}
  };
 }
 async function historyView(){if(!W.current)return;await flush();const doc=W.current,rows=await api(request('/api/w/history',{path:doc.path}));
 const restoreRange=S.editor?{from:S.editor.state.selection.main.from,to:S.editor.state.selection.main.to}:null;
 const dialog=modal('文件历史与差异',`<p class="muted">选择版本查看与当前编辑的逐行差异；恢复会写入当前编辑，保存后生成新版本。</p>${rows.map((r,i)=>`<button class="result-row" data-w-history="${i}">${esc(r.id)}</button>`).join('')||'<p>还没有修改前的历史版本。</p>'}<div id="historyDiff" class="diff-view"></div><label>历史原文（选中想恢复的文字）<textarea id="historySource" rows="6" readonly></textarea></label><button id="restoreHistorySelection" hidden>将历史选文恢复到打开面板前的选区</button><div class="toolbar"><span id="historyStats" class="muted"></span><button id="restoreResourceHistory" hidden>恢复此版本到当前编辑</button></div>`);
 let selected=null;
 $$('[data-w-history]').forEach(el=>el.onclick=act(async()=>{selected=rows[+el.dataset.wHistory];$('#historySource').value=selected.text;$('#restoreHistorySelection').hidden=!restoreRange;$('#historyStats').textContent='正在计算差异…';const diff=await api('/api/w/diff',{a:selected.text,b:doc.text});if(!dialog.open)return;renderDiff(diff);$('#historyStats').textContent=`+${diff.added} / -${diff.removed} 行`;$('#restoreResourceHistory').hidden=false;}));
 function renderDiff(diff){if(!diff.rows||!diff.rows.length){$('#historyDiff').innerHTML='<p class="muted">两个版本内容一致。</p>';return;}$('#historyDiff').innerHTML=diff.rows.map(r=>`<div class="diff-row ${r.type==='+'?'add':r.type==='-'?'del':r.type==='hunk'?'hunk':''}"><span class="ln">${r.old||''}</span><span class="ln">${r.new||''}</span><span class="code">${r.type==='hunk'?'⋯':esc(r.text)}</span></div>`).join('');}
 $('#restoreHistorySelection').onclick=()=>{const old=$('#historySource');const excerpt=old.value.slice(old.selectionStart,old.selectionEnd);if(!excerpt)return toast('先在历史原文中选中需要恢复的文字');const editor=S.editor;if(!editor||!restoreRange)return;dialog.close();editor.dispatch({changes:{from:restoreRange.from,to:restoreRange.to,insert:excerpt},selection:{anchor:restoreRange.from+excerpt.length},scrollIntoView:true});editor.focus();};
 $('#restoreResourceHistory').onclick=()=>{if(!selected)return;const editor=S.editor;if(editor){dialog.close();editor.dispatch({changes:{from:0,to:editor.state.doc.length,insert:selected.text},scrollIntoView:true});editor.focus();}else{doc.text=selected.text;doc.editorState=null;dirty(doc);dialog.close();renderPage();}saveSession();};
}
 async function reloadDisk(doc=W.current){
  if(!doc||doc.saving)return false;
  const {version,path,scope,projectRoot}=doc,key=projectRoot+':'+path;
  const disk=await api(query('/api/w/doc',{...scope,path}));
  if(W.docs.get(key)!==doc||doc.saving||doc.version!==version)return false;
  clearTimeout(doc.timer);
  const active=W.current===doc;
  if(active)detach();
  Object.assign(doc,disk,{dirty:false,blocked:false,conflict:false,metadata:{},editorState:null,firstDirty:0,saveFeedback:null,status:disk.meta['状态']||'草稿'});
  if(active)renderPage();
  saveSession();
  return true;
 }
 async function conflictDiff(doc=W.current){
  if(!doc)return null;
  const disk=await api(query('/api/w/doc',{...doc.scope,path:doc.path}));
  return api('/api/w/diff',{a:disk.text,b:doc.text});
 }
 async function rename(){
  if(!W.current)return;
  await flush();
  return moveDialog(W.current.path,W.current);
 }
 // 改名和移动共用表单。章号、扩展名和父目录由程序拼回，仍走各自的版本校验。
 function moveDialog(path,doc,preview){
  const folder=!doc,scope=W.scope,parts=path.split('/'),filename=parts.pop(),parent=parts.join('/');
  const suffix=folder?'':filename.match(/\.[^.]+$/)?.[0]||'';
  const prefix=doc?.resourceType==='chapter'?(filename.match(/^第\d+章_/)?.[0]||''):'';
  const stem=filename.slice(prefix.length,filename.length-suffix.length);
  const folders=W.info.nodes.filter(n=>n.directory&&(!folder||n.path!==path&&!n.path.startsWith(path+'/')));
  const base=folder?'moveFolder':'renameResource';
  const dialog=modal(folder?'文件夹改名或移动':'文件改名或移动',`<form id="${base}Form" class="note-create-form">
   <fieldset class="note-create-fields">
     <label>${folder?'文件夹名称':'文件名'}<input id="${base}Path" value="${esc(stem)}" required maxlength="80" autofocus></label>
     <label>所在文件夹<select id="moveParent"><option value="">作品主目录</option>
       ${folders.map(n=>`<option value="${esc(n.path)}">${esc(n.path)}</option>`).join('')}
     </select></label>
     <p id="moveDestination" class="reference-source"></p>
     <p class="muted">${folder?'里面的文件会一起移动。':'文档标题单独保留。'}指向原位置的文字链接可能需要手动更新。</p>
   </fieldset>
   <p class="note-create-feedback" role="status"></p>
   <footer class="note-create-actions"><button type="button" id="cancelMove">取消</button><button class="primary">确认</button></footer>
  </form>`);
  dialog.classList.add('note-create-dialog');
  const form=$('#'+base+'Form'),input=$('input',form),select=$('#moveParent',form);
  const submit=$('.primary',form),feedback=$('[role=status]',form),cancel=$('#cancelMove',form);
  const setBusy=guardSubmission(dialog,form,submit);
  select.value=parent;
  const target=()=>[select.value,prefix+input.value.trim()+suffix].filter(Boolean).join('/');
  input.oninput=select.onchange=()=>{$('#moveDestination',form).textContent=target();};
  input.oninput();input.select();
  cancel.onclick=()=>dialog.close();
  form.onsubmit=async event=>{
   event.preventDefault();
   if(submit.disabled||scope!==W.scope)return;
   const to=target();
   if(!input.value.trim()||/[\\/]/.test(input.value)){feedback.textContent='请填写名称，位置请在下方选择。';return;}
   if(to===path){dialog.close();return;}
   setBusy(true);
   feedback.textContent='正在更新…';
   let moved=false;
   try{
    const result=folder?await api('/api/w/move-folder',{...scope,path,to,token:preview.token}):
      await api('/api/w/rename',{...scope,path,to,revision:doc.revision});
    moved=true;
    if(scope!==W.scope)return;
    detach();
    for(const [key,item] of [...W.docs]){
     if(item.projectRoot!==W.info.root||!(folder?item.path.startsWith(path+'/'):item===doc))continue;
     W.docs.delete(key);
     item.path=result.path+item.path.slice(path.length);
     if(!folder){item.revision=result.revision;item.title=result.title;}
     W.docs.set(W.info.root+':'+item.path,item);
    }
    W.selectedFolder=folder?result.path:select.value;
    for(let parts=W.selectedFolder.split('/');parts.length;parts.pop())W.collapsed.delete(parts.join('/'));
    saveTreeState();saveSession();
    if(form.isConnected)dialog.close();
    await refresh();if(scope.book)await refreshBook();
    renderPage();saveSession();
    if(W.current)locateResource(W.current.path);
   }catch(error){
    if(moved){renderPage();toast('位置已更新，请重新打开作品刷新目录。');}
    else if(dialog.open&&form.isConnected)feedback.textContent=error.message;
    else reportActionError(error);
   }finally{setBusy(false);}
  };
 }
 function renderIssues(){const root=$('#problems');if(!root)return;const issues=W.info?.issues||[];root.innerHTML=issues.map((i,n)=>`<button class="result-row" data-resource-issue="${n}">${esc(i.message)}<small>${esc(i.path)}:${i.line}</small></button>`).join('')||'<p class="muted">索引与关系引用未发现问题。正文检查请点击“运行检查”。</p>';$$('[data-resource-issue]').forEach(el=>el.onclick=act(()=>open(issues[+el.dataset.resourceIssue].path,issues[+el.dataset.resourceIssue].line)));}
 async function check(){await flush();window.MidenTools?.revealProblems();renderIssues();if(!W.current||!S.editor)return;const text=W.current.text,problems=[];for(const m of text.matchAll(/[,:;!?]|([\u3400-\u9fff])\1\1+/g))problems.push({from:m.index,to:m.index+m[0].length,message:m[1]?'连续重复汉字，请核对':'正文中的半角标点，请核对',severity:'warning'});problems.push(...(window.MidenTools?.diagnostics(text)||[]));S.editor.dispatch(SkimanEditor.setDiagnostics(S.editor.state,problems));const root=$('#problems');root.innerHTML+=problems.map((p,i)=>`<button class="result-row" data-problem="${i}">${esc(p.message)}<small>第 ${text.slice(0,p.from).split('\n').length} 行</small></button>`).join('');$$('[data-problem]').forEach(el=>el.onclick=()=>{const p=problems[+el.dataset.problem];S.editor.dispatch({selection:{anchor:p.from,head:p.to},scrollIntoView:true});S.editor.focus();});}
 function palette(){
  if(!W.info)return newBook();
  const files=W.info.nodes.filter(n=>!n.directory).map((node,index)=>({
   label:resourceName(node),detail:node.type+' · '+node.path,kind:'palette-file',index,
   run:()=>open(node.path)
  }));
  const definitions=symbols().map((symbol,index)=>({
   label:symbol.title,detail:symbol.kind+' · '+(symbol.doc||symbol.path),aliases:(symbol.aliases||[]).join(' '),
   kind:'palette-symbol',index,run:()=>previewDefinition(symbol.id,symbol.doc)
  }));
  MidenTools.searchDialog([...files,...definitions]);
 }
 async function exportBook(){
 if(!W.info)return;await flush(true);
 let chapters=W.info.nodes.filter(n=>!n.directory&&['chapter','scene'].includes(n.resourceType)).sort((a,b)=>a.manuscriptOrder-b.manuscriptOrder).map(n=>({...n,picked:true}));
 const dialog=modal('导出正文',`<form id="exportForm"><label>格式<select id="exportFormat"><option value="docx">Word 文档（.docx）</option><option value="md">Markdown（.md）</option><option value="txt">纯文本（.txt）</option></select></label><p class="muted">勾选导出章节，调整组稿顺序；不修改原文件与资源树顺序。</p><div id="exportChapters"></div><div class="toolbar"><button class="primary">开始导出</button><span id="exportStatus" class="muted"></span></div></form>`);
 function draw(){$('#exportChapters').innerHTML=chapters.map((n,i)=>`<div class="export-chapter"><label><input type="checkbox" data-export-pick="${i}" ${n.picked?'checked':''}>${esc(cleanTitle(n.name))}</label><button type="button" data-export-up="${i}" ${i===0?'disabled':''}>↑</button><button type="button" data-export-down="${i}" ${i===chapters.length-1?'disabled':''}>↓</button></div>`).join('')||'<p>没有可导出的章节或场景。</p>';$$('[data-export-pick]').forEach(b=>b.onchange=()=>chapters[+b.dataset.exportPick].picked=b.checked);for(const [name,delta]of [['up',-1],['down',1]])$$('[data-export-'+name+']').forEach(b=>b.onclick=()=>{const i=+b.dataset[name==='up'?'exportUp':'exportDown'];[chapters[i],chapters[i+delta]]=[chapters[i+delta],chapters[i]];draw();});}draw();
 $('#exportForm').onsubmit=act(async e=>{e.preventDefault();const paths=chapters.filter(n=>n.picked).map(n=>n.path);if(!paths.length)return toast('请至少选择一个章节或场景');$('#exportStatus').textContent='正在生成…';const format=$('#exportFormat').value,response=await fetch('/api/w/export',{method:'POST',headers:{'Content-Type':'application/json','X-Workspace-Token':S.token},body:JSON.stringify({...W.scope,format,paths})});if(!response.ok)throw Error((await response.json()).error);const u=URL.createObjectURL(await response.blob()),a=document.createElement('a');a.href=u;a.download=W.info.name+'.'+format;a.click();setTimeout(()=>URL.revokeObjectURL(u),1500);dialog.close();toast('已按选定顺序导出');});
 }

 async function references(initial=''){
  if(!W.info)return;
  const root=W.info.root, scope={...W.scope};
  await flush();
  if(W.info?.root!==root)return;
  const dialog=modal(MidenLanguage.text('search.title'),`<form id="searchForm"><div class="toolbar">
   <input id="searchTerm" aria-label="${uiText('search.term')}" value="${esc(initial)}" placeholder="${uiText('search.placeholder')}">
   <select id="searchMode" aria-label="${uiText('search.mode')}"><option value="literal">${uiText('search.literal')}</option><option value="word">${uiText('search.word')}</option><option value="regex">${uiText('search.regex')}</option></select>
   <label class="muted"><input type="checkbox" id="searchCase"> ${uiText('search.case')}</label><label class="muted"><input type="checkbox" id="searchLibrary"> ${uiText('search.library')}</label><button class="primary">${uiText('search.submit')}</button></div>
   <p class="muted">${uiText('search.help')}</p></form><div id="searchResults" aria-live="polite"></div>`);
  const find=id=>$('#'+id,dialog),panel=find('searchResults');
  let controller;
  const onClose=()=>{if(dialog.open&&panel.isConnected)return;controller?.abort();dialog.removeEventListener('close',onClose);};
  dialog.addEventListener('close',onClose);
  async function run(){
   controller?.abort();
   const q=find('searchTerm').value.trim();
   if(!q){controller=null;panel.replaceChildren();return;}
   const active=controller=new AbortController();
   const isCurrent=()=>controller===active&&dialog.open&&panel.isConnected&&W.info?.root===root;
   const params={...scope,q,mode:find('searchMode').value,case:find('searchCase').checked?'1':'0'};
   if(find('searchLibrary').checked)params.library='1';
   panel.textContent=MidenLanguage.text('mentions.loading');
   let matches;
   try{matches=await api(query('/api/w/search',params),undefined,{signal:active.signal});}
   catch(error){if(isCurrent()&&error.name!=='AbortError')panel.textContent=MidenLanguage.text('mentions.failed',{error:error.message});return;}
   if(!isCurrent())return;
   const groups=new Map();
   matches.forEach((row,index)=>{if(!groups.has(row.path))groups.set(row.path,[]);groups.get(row.path).push({row,index});});
   panel.innerHTML=`<p class="muted">${uiText('search.summary',{count:matches.length,files:groups.size})}${matches.length>=200?' · '+uiText('mentions.limited'):''}</p>`+(groups.size?[...groups].map(([path,hits])=>`<section class="search-group"><h3>${esc(path)} <small>${uiText('search.hitCount',{count:hits.length})}</small></h3>${hits.map(({row,index})=>`<button class="result-row" data-result="${index}"><span class="search-line">${row.line}:${row.column||1}</span><small>${esc(row.excerpt)}</small></button>`).join('')}</section>`).join(''):`<p>${uiText('search.empty')}</p>`);
   $$('[data-result]',panel).forEach(button=>button.onclick=act(async()=>{
    if(!isCurrent())return;
    const row=matches[+button.dataset.result];
    dialog.close();
    await openSearchHit(row,root);
   }));
  }
  find('searchForm').onsubmit=act(event=>{event.preventDefault();return run();});
  find('searchTerm').focus();if(initial)await run();
 }

 async function contextView(){if(!W.current)return;await flush();const d=W.current;const selected=symbols();const dialog=modal('工程资料上下文',`<p>选择要附带的定义，预览后复制到豆包或其他客户端。</p><div class="context-definitions">${selected.map((s,i)=>`<label><input type="checkbox" data-context-symbol="${i}"> ${esc(s.title+' · '+s.kind+' · '+writingState(s.status))}</label>`).join('')}</div><textarea id="contextPreview" readonly></textarea><button id="copyWorkspaceContext">复制资料</button><button id="downloadWorkspaceContext">导出任务包</button>${d.no?'<button id="legacyAIContext">章节关联资料 / API</button>':''}`);const pack=()=>{const included=$$('[data-context-symbol]:checked').map(el=>selected[+el.dataset.contextSymbol]);return '工程：'+W.info.name+'\n当前资源：'+d.path+'\n\n'+included.map(s=>'【'+s.kind+'：'+s.title+'；状态：'+writingState(s.status)+'；来源：'+(s.doc||s.path)+'】\n'+(s.description||'')).join('\n\n')+'\n\n【当前资源】\n'+d.text;};const update=()=>$('#contextPreview').value=pack();$$('[data-context-symbol]').forEach(el=>el.onchange=update);update();$('#copyWorkspaceContext').onclick=act(async()=>{await navigator.clipboard.writeText(pack());toast('已复制工程上下文');});$('#downloadWorkspaceContext').onclick=()=>download(W.info.name+'-资料任务.md',pack());if($('#legacyAIContext'))$('#legacyAIContext').onclick=act(async()=>{dialog.close();await contextPack();});}
 function mountMapStandalone(d){
  const host=$('#specialEditor');
  host.innerHTML=`<div class="map-standalone"><h3>${esc(d.title)}</h3>
   <p class="muted">地图在独立窗口编辑，留出画布和工具空间。</p>
   <div class="toolbar"><button type="button" id="openMapWindow" class="primary">在地图窗口打开</button><button type="button" id="mapSourcePeek">查看源文件</button></div>
   <p class="muted" id="mapWindowHint" role="status"></p></div>`;
  const button=$('#openMapWindow'),hint=$('#mapWindowHint');
  const openWindow=async()=>{
   button.disabled=true;hint.textContent='正在打开地图窗口…';
   try{
    await desktopCall('open_map',{...d.scope,path:d.path,title:d.title,projectRoot:d.projectRoot});
    hint.textContent='地图窗口已打开。编辑状态请在地图窗口查看。';
   }catch(error){hint.textContent=error.message;}
   finally{button.disabled=false;}
  };
  button.onclick=openWindow;
  $('#mapSourcePeek').onclick=()=>{W.mode='source';renderPage();};
  if(W.requestedMap===d){W.requestedMap=null;openWindow();}
 }
 function mountGraph(d){
  const root=$('#specialEditor');root.innerHTML=`<div class="graph-editor"><div class="toolbar"><select id="graphEntity" aria-label="关系图实体"><option value="">选择已有定义</option>${symbols().filter(s=>s.origin==='resource'&&!s.ambiguous).map(s=>`<option value="${esc(s.id)}">${esc(s.title+' · '+s.kind)}</option>`).join('')}</select><button id="addGraphNode">添加节点</button><button id="addGraphRelation">添加关系</button><button id="graphConnectMode">连线模式：关</button><button id="graphZoomIn">＋</button><button id="graphZoomOut">－</button><button id="graphFit">适配</button><button id="graphUndo">撤销</button><button id="graphRedo">重做</button><button id="graphDelete">删除选中</button></div><p class="muted">拖动节点调整位置，双击节点跳转定义，双击关系修改文字。图内只引用实体，不复制人物定义。</p><div id="graphCanvas" tabindex="0" aria-label="实体关系图"></div><div id="graphMessage" role="status"></div></div>`;
  if(!window.SkimanGraph){$('#graphMessage').textContent='图编辑组件尚未载入，可以先用源文件视图编辑。';return;}
  try{SkimanGraph.mount({container:$('#graphCanvas'),data:JSON.parse(d.text),symbols:symbols().filter(s=>!s.ambiguous),onChange:data=>{d.text=JSON.stringify(data,null,2);d.editorState=null;dirty(d);},onOpen:act(definition)});
   $('#addGraphNode').onclick=()=>{const id=$('#graphEntity').value;if(id)SkimanGraph.addNode(id);else toast('先选择一个已有定义');};$('#addGraphRelation').onclick=()=>relationDialog();$('#graphConnectMode').onclick=()=>{$('#graphConnectMode').textContent='连线模式：'+(SkimanGraph.toggleConnect()?'开（从节点中心拉线）':'关');};
   for(const[id,fn]of Object.entries({graphZoomIn:'zoomIn',graphZoomOut:'zoomOut',graphFit:'fit',graphUndo:'undo',graphRedo:'redo',graphDelete:'remove'}))$('#'+id).onclick=()=>SkimanGraph[fn]();
  }catch(e){$('#graphMessage').textContent='图数据无法打开：'+e.message+'。可在源文件视图修正。';}
 }
 function relationDialog(){const nodes=JSON.parse(W.current.text).nodes;if(nodes.length<2)return toast('至少添加两个实体节点');const options=nodes.map(n=>`<option value="${esc(n.entityId)}">${esc(symbols().find(s=>s.id===n.entityId)?.title||'失效定义')}</option>`).join('');const dialog=modal('添加关系','<form id="relationForm"><label>起点<select id="relationFrom">'+options+'</select></label><label>终点<select id="relationTo">'+options+'</select></label><label>关系<input id="relationLabel" required placeholder="例如：青梅竹马、隶属、持有"></label><label><input type="checkbox" id="relationDirected" checked>有方向</label><button class="primary">添加</button></form>');$('#relationTo').selectedIndex=1;$('#relationForm').onsubmit=e=>{e.preventDefault();if($('#relationFrom').value===$('#relationTo').value)return toast('请选择不同端点');SkimanGraph.addEdge($('#relationFrom').value,$('#relationTo').value,$('#relationLabel').value,$('#relationDirected').checked);dialog.close();};}
 async function moveFolder(path){
  await flush();
  const preview=await api('/api/recycle/preview',{...W.scope,kind:'resource',path});
  return moveDialog(path,null,preview);
 }
 async function refreshAfterChange(){await flush();await refresh();if(W.scope?.book)await refreshBook();renderPage();}
 async function reloadFromSync(){
  await waitNavigation();if(hasUnsaved())throw Error('当前有未保存稿，已保留，请先对比后重新载入');
  if(!W.info)return;const pane=document.getElementById('view');pane.inert=true;try{const root=W.info.root,activePath=W.current?.path;
  const opened=[...W.docs.values()].filter(d=>d.projectRoot===root).map(d=>({path:d.path,position:d.position}));
  detach();for(const[k,d]of W.docs)if(d.projectRoot===root)W.docs.delete(k);for(const[k,d]of S.docs)if(d.projectRoot===root)S.docs.delete(k);
  W.current=null;S.doc=null;await refresh();const existing=new Set(W.info.nodes.filter(n=>!n.directory).map(n=>n.path));
  for(const old of opened)if(existing.has(old.path)){const d=await load(old.path);d.position=old.position;}
  if(activePath&&existing.has(activePath))await load(activePath);
  if(W.scope.book)await refreshBook();renderPage();saveSession();}finally{pane.inert=false;}
 }
 function createAt(parent,folder){W.selectedFolder=parent;return folder?newFolder():newResource('chapter',{parent});}
 async function closeTabs(mode,path){await flush();detach();for(const[k,d]of W.docs){if(scopeKey(d.scope)!==scopeKey(W.scope))continue;if(mode==='all'||(mode==='one'?d.path===path:d.path!==path)){W.docs.delete(k);for(const[key,value]of S.docs)if(value===d)S.docs.delete(key);}}if(![...W.docs.values()].includes(W.current))W.current=[...W.docs.values()].find(d=>d.projectRoot===W.info.root)||null;S.doc=W.current?.no?W.current:null;renderPage();}
 async function removeResource(path){await flush();const scope={...W.scope};return IDEActions.remove({...scope,kind:'resource',path},async()=>{detach();const removed=d=>scopeKey(d.scope)===scopeKey(scope)&&(d.path===path||d.path.startsWith(path+'/'));for(const[k,d]of W.docs)if(removed(d))W.docs.delete(k);for(const[k,d]of S.docs)if(removed(d))S.docs.delete(k);if(W.current&&removed(W.current))W.current=null;S.doc=W.current?.no?W.current:null;await refresh();if(W.scope?.book)await refreshBook();renderPage();});}
 function forgetBook(book,root){
  if(W.scope?.book===book||(root&&W.info?.root===root)){
   clearTimeout(sessionTimer);clearTimeout(sidebarSaveTimer);
   detach();W.scope=null;W.info=null;W.current=null;W.treeRoot=null;W.restoredRoot=null;
  }
  for(const [key,doc] of W.docs)if(doc.scope.book===book||(root&&doc.projectRoot===root))W.docs.delete(key);
  for(const [key,doc] of S.docs)if(doc.book===book||(root&&doc.projectRoot===root))S.docs.delete(key);
 }
 async function library(){
  if(!W.scope)return;
  const root=W.info?.root,scope=W.scope,page=S.page;await refresh();
  if(W.info?.root!==root||W.scope!==scope||S.page!==page)return;
  updateTree();
  SkimanBookLibrary.open({scope:{...W.scope},info:W.info,getDraft:path=>{const d=W.docs.get(root+':'+path);return d&&(d.dirty||d.saving)?d:null;},onEdit:open,onLocate:hit=>openSearchHit(hit,root)});
 }
 return {saveByUser,compareWith,focusCreatedDocument,setAutosave:on=>{try{localStorage.setItem('skiman-autosave',on?'on':'off');}catch(_){}},autosaveOn,
 saveSession,info:()=>W.info,scope:()=>W.scope,library,openRoot,waitNavigation,prepare,setBook,loadChapter,active,detach,renderPage,closeReference,showInspectorView,flush,save,hasUnsaved,current,editor:()=>S.editor,palette,references,symbols,newResource,open,openSearchHit,openFolder,rename,historyView,moveFolder,createAt,closeTabs,removeResource,forgetBook,refreshAfterChange,reloadDisk,reloadFromSync,conflictDiff};
})();
