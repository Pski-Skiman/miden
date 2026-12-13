'use strict';
const $=(s,p=document)=>p.querySelector(s), $$=(s,p=document)=>[...p.querySelectorAll(s)];
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const cn=s=>(s.match(/[\u3400-\u9fff]/g)||[]).length;
// 窗口级状态保存导航、当前工程、资料选择和会话令牌。创作工作区另外管理打开的文档缓冲。
const S={page:'home',token:'',books:[],book:'',chapters:[],notes:[],usable:[],docs:new Map(),doc:null,editor:null,note:null,noteDraft:null,noteDirty:false,selectedEntry:null,context:new Set(),focus:false,navigating:false,reading:false,settingsTab:'appearance',templateFilter:'all'};
const libraryView={filter:'',scope:'all',pane:'list',scroll:0};
let noteIntent=0,pageIntent=0;
const windowParams=new URLSearchParams(location.search),windowRole=windowParams.get('window')||'legacy';
const boundScope=windowRole==='project'?(windowParams.has('book')?{book:windowParams.get('book')}:{root:windowParams.get('root')}):null;
async function desktopCall(method,arg){
 if(windowParams.get('native')==='1'){
  if(!window.pywebview?.api)await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('客户端桥尚未就绪，请稍后重试')),8000);window.addEventListener('pywebviewready',()=>{clearTimeout(timer);resolve();},{once:true});});
  return arg===undefined?window.pywebview.api[method]():window.pywebview.api[method](arg);
 }
 if(method==='open_map'){
  const {path,title,projectRoot,...scope}=arg;
  return SkimanResourceViews.openMapWindow(scope,path,title,projectRoot);
 }
 const params=method==='show_home'?{window:'home'}:{window:'project',...arg};
 const opened=window.open('?'+new URLSearchParams(params),'_blank');if(!opened)throw Error('请允许打开独立工程窗口');
}
async function openProjectWindow(scope){await desktopCall('open_project',scope);if(windowRole==='home'){S.books=(await api('/api/books')).books;render();}toast('已打开作品窗口');}
function configureWindow(){
 document.body.dataset.windowRole=windowRole;
 applyNavigationLabels();
 if(windowRole==='legacy')return;
 $('.nav-label').textContent='工作台';
 document.title=windowRole==='home'?'弥灯MIDEN · '+MidenLanguage.text('home.title'):'弥灯MIDEN · '+(boundScope.book||boundScope.root?.split(/[\\/]/).pop()||'创作工程');
 if(windowRole==='project'){const button=document.createElement('button');button.id='showProjectManager';button.textContent='我的作品';button.onclick=act(()=>desktopCall('show_home'));$('.top-actions').prepend(button);const library=document.createElement('button');library.id='showBookLibrary';library.textContent=MidenLanguage.text('project.library');library.onclick=act(()=>NovelWorkspace.library());$('.top-actions').prepend(library);}
}

const defaults={theme:'dark',palette:'paperInk',sound:false,pageSound:false,volume:.18,uiFont:'yahei',novelFont:'song',size:18,line:2.05,autosave:true,language:'zh-CN'};
let settings={...defaults};
try{settings={...defaults,...JSON.parse(localStorage.getItem('skiman-settings')||'{}')};}catch(_){}
settings.language=MidenLanguage.set(settings.language);
const uiText=(key,values)=>esc(MidenLanguage.text(key,values));
const fonts={system:'"Segoe UI","Microsoft YaHei",sans-serif',yahei:'"Microsoft YaHei",sans-serif',song:'SimSun,serif',hei:'SimHei,sans-serif',deng:'DengXian,sans-serif'};
const fontNames={system:'系统字体',yahei:'微软雅黑',song:'宋体',hei:'黑体',deng:'等线'};
for(const key of ['uiFont','novelFont'])if(!fonts[settings[key]])settings[key]=defaults[key];
const labels={home:'项目管理器',write:'创作工作区',library:'资料库',templates:'模板',namegen:'取名器',tools:'工具',stats:'正文统计',settings:'设置'};
function applyNavigationLabels(){
 for(const [page,key] of Object.entries({home:'home.title',write:'workspace.title',library:'library.title',stats:'stats.title'})){
  labels[page]=MidenLanguage.text(key);
  const entry=$('nav [data-page='+page+']');
  if(entry)entry.lastChild.textContent=labels[page];
 }
 $('.brand span').textContent=MidenLanguage.text('app.subtitle');
 const library=$('#showBookLibrary');
 if(library)library.textContent=MidenLanguage.text('project.library');
 $('#breadcrumb').textContent=labels[S.page];
}
function toast(message,kind){const el=$('#toast');el.textContent=message;el.dataset.kind=kind||'info';el.classList.add('on');clearTimeout(toast.timer);toast.timer=setTimeout(()=>{el.classList.remove('on');el.dataset.kind='';},4000);}
function reportActionError(error){
 toast(error.message);
 if(error.editorConflict||error.errorCode==='stale_document')showConflict(error);
}
function act(fn){return (...args)=>{try{return Promise.resolve(fn(...args)).catch(reportActionError);}catch(error){reportActionError(error);}};}
async function api(path,body,options={}){
 // 约定无请求体的调用走 GET。带请求体的调用附带启动时取得的本机会话令牌。
 const response=await fetch(path,{...options,...(body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json','X-Workspace-Token':S.token},body:JSON.stringify(body)})});
 const data=await response.json();
 if(!response.ok){
  const fallback=data.error||'本地服务请求失败';
  const message=data.errorCode?MidenLanguage.text('api.'+data.errorCode,{},fallback):fallback;
  const error=new Error(message);
  error.code=response.status;
  error.errorCode=data.errorCode;
  throw error;
 }
 return data;
}
const query=(path,values)=>path+'?'+new URLSearchParams(values);
// 只在明确的业务事件上发声。文本输入、自动保存、普通点击和页面重绘保持静默。
function play(kind){
 if(settings.sound&&(kind!=='page'||settings.pageSound))SkimanMedia.effect(kind,settings.volume);
}
function syncSoundControls(){
 $('#sound').textContent=settings.sound?'音效：开':'音效：关';
 if($('#soundSetting'))$('#soundSetting').checked=settings.sound;
 if($('#pageSound'))$('#pageSound').checked=!!settings.pageSound;
 if($('#volume'))$('#volume').value=settings.volume;
 if($('#effectLevel'))$('#effectLevel').textContent=Math.round(settings.volume*200)+'%';
 SkimanMedia.effectVolume(settings.volume);
}
function enableSound(enabled){
 settings.sound=enabled;
 if(!enabled)SkimanMedia.stopEffects();
 applySettings();
 if(enabled)play('toggle');
}
// 项目管理器与独立编辑窗口共用音效偏好。只接收声音字段，避免重置另一个窗口的排版。
window.addEventListener('storage',event=>{
 if(event.key!=='skiman-settings')return;
 let value;
 try{value=JSON.parse(event.newValue||'{}');}catch(_){return;}
 if(!value)return;
 settings.sound=!!value.sound;
 settings.pageSound=!!value.pageSound;
 settings.volume=Number.isFinite(value.volume)?Math.max(0,Math.min(.5,value.volume)):defaults.volume;
 if(!settings.sound)SkimanMedia.stopEffects();
 syncSoundControls();
});
function applySettings(){if(S.page==='write'&&window.NovelWorkspace?.setAutosave)window.NovelWorkspace.setAutosave(settings.autosave!==false);
document.documentElement.dataset.theme=settings.theme==='light'?'light':'dark';document.documentElement.dataset.palette=settings.palette||'paperInk';for(const [key,value] of Object.entries({'--ui-font':fonts[settings.uiFont],'--novel-font':fonts[settings.novelFont],'--novel-size':Math.min(32,Math.max(14,+settings.size||18))+'px','--novel-line':Math.min(3,Math.max(1.4,+settings.line||2.05))}))document.documentElement.style.setProperty(key,value);$('#theme').textContent=settings.theme==='light'?'切换深色':'切换浅色';syncSoundControls();try{localStorage.setItem('skiman-settings',JSON.stringify(settings));}catch(_){toast('界面设置未能保存到本机');}}
function indicator(text,state){
 const el=$('#saveIndicator');
 el.textContent=text;
 el.dataset.state=state||'ok';
}
function modal(title,html){const d=$('#dialog');if(d.open)d.close();d.classList.remove('book-library-dialog','reading-dialog','note-create-dialog','template-dialog');d.setAttribute('aria-labelledby','dialogTitle');d.innerHTML=`<header><h2 id="dialogTitle">${esc(title)}</h2><button id="modalClose" aria-label="关闭窗口">关闭</button></header>${html}`;$('#modalClose').onclick=()=>d.close();d.showModal();return d;}
function download(filename,text,type='text/plain'){const u=URL.createObjectURL(new Blob([text],{type}));const a=document.createElement('a');a.href=u;a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(u),1500);}
function showConflict(error){
 const workspaceDoc=error.workspaceDocument||(!error.editorConflict&&NovelWorkspace.active()?NovelWorkspace.current():null);
 const local=()=>workspaceDoc?workspaceDoc.text:S.page==='library'?S.noteDraft?.text||'':S.doc?.text||'';
 const dialog=modal(MidenLanguage.text('conflict.title'),`
  <p class="danger-box">${esc(error.message)}</p>
  ${workspaceDoc?`<p class="file-status">${esc(workspaceDoc.path)}</p>`:''}
  <p class="muted">${uiText('conflict.help')}</p>
  <div id="conflictDiff" class="diff-view"><p class="muted">${uiText('conflict.loading')}</p></div>
  <div class="toolbar"><button id="exportConflict">${uiText('conflict.export')}</button><button id="saveConflictCopy">${uiText('conflict.copy')}</button><button id="reloadConflict">${uiText('conflict.reload')}</button></div>`);
 const content=$('#conflictDiff',dialog);
 $('#exportConflict',dialog).onclick=()=>download('未覆盖的编辑.md',local());
 $('#saveConflictCopy',dialog).onclick=()=>download((workspaceDoc?.title||S.doc?.title||S.noteDraft?.title||'资料')+'-副本.md',local());
 $('#reloadConflict',dialog).onclick=act(async()=>{
  if(!confirm(MidenLanguage.text('conflict.confirm')))return;
  if(!workspaceDoc){location.reload();return;}
  if(!await NovelWorkspace.reloadDisk(workspaceDoc)){
   toast(MidenLanguage.text('conflict.changed'));
   return;
  }
  toast(MidenLanguage.text('conflict.reloaded'));
  dialog.close();
 });
 (async()=>{
  try{
   const diff=workspaceDoc?await NovelWorkspace.conflictDiff(workspaceDoc):null;
   content.innerHTML=diff?`<p class="muted">${uiText('conflict.result',{added:diff.added,removed:diff.removed})}</p>`+
    (diff.rows||[]).slice(0,400).map(row=>`<div class="diff-row ${row.type==='+'?'add':row.type==='-'?'del':row.type==='hunk'?'hunk':''}"><span class="ln">${row.old||''}</span><span class="ln">${row.new||''}</span><span class="code">${row.type==='hunk'?'⋯':esc(row.text)}</span></div>`).join('')
    :`<p class="muted">${uiText('conflict.noDiff')}</p>`;
  }catch(failure){content.textContent=MidenLanguage.text('conflict.diffFailed',{error:failure.message});}
 })();
}
function bookOptions(value='',global=false){return (global?'<option value="">全局资料</option>':'')+S.books.map(b=>`<option value="${esc(b.name)}" ${b.name===value?'selected':''}>${esc(b.name)}</option>`).join('');}
function kindOptions(value='笔记'){return ['人物','地点','物件','组织','术语','设定','情节','笔记'].map(k=>`<option ${k===value?'selected':''}>${k}</option>`).join('');}
// 旧状态只在显示时归并。浏览旧作品不会写文件，作者主动改变状态时才使用新值。
function writingState(value){
 return ['定稿','完成','已完成','已确认','已采用','已采用设定','正文发生事实','已定稿','已审核'].includes(value)?'定稿':'草稿';
}
function stateOptions(value){
 return ['草稿','定稿'].map(k=>`<option ${k===writingState(value)?'selected':''}>${k}</option>`).join('');
}
async function refreshBook(){if(!S.book){S.chapters=[];S.usable=[];return;}[S.chapters,S.usable]=await Promise.all([api(query('/api/chapters',{book:S.book})),api(query('/api/notes',{book:S.book,usable:1}))]);}
function detachEditor(){if(NovelWorkspace.active()){NovelWorkspace.detach();return;}if(S.editor){if(S.doc)S.doc.editorState=S.editor.state;S.editor.destroy();S.editor=null;}}
async function saveDoc(doc=S.doc){
 if(doc?._workspace)return NovelWorkspace.save(doc);
 if(!doc||!doc.dirty)return;
 clearTimeout(doc.timer);
 if(doc.saving){await doc.saving;if(doc.dirty)return saveDoc(doc);return;}
 const snapshot={book:doc.book,no:doc.no,title:doc.title,text:doc.text,status:doc.status,revision:doc.revision};
 indicator(MidenLanguage.text('save.saving'));
 doc.saving=api('/api/chapter/save',snapshot).then(data=>{doc.revision=data.revision;if(doc.text===snapshot.text&&doc.title===snapshot.title&&doc.status===snapshot.status)doc.dirty=false;indicator(doc.dirty?'仍有新修改':'已保存到本地');const ch=S.chapters.find(c=>c.no===doc.no);if(ch&&doc.book===S.book)Object.assign(ch,{title:data.title,chars:cn(data.text),status:data.status});if(S.doc===doc&&$('#docCount'))$('#docCount').textContent=cn(doc.text)+' 字';}).catch(error=>{if(error.code===409)error.editorConflict=true;indicator('保存失败，编辑已保留');play('error');throw error;}).finally(()=>{doc.saving=null;});
 await doc.saving;
 if(doc.dirty)return saveDoc(doc);
}
async function saveNote(){
 if(!S.noteDirty||!S.noteDraft)return;
 if(S.noteSaving){await S.noteSaving;if(S.noteDirty)return saveNote();return;}
 const snapshot={...S.noteDraft,aliases:[...S.noteDraft.aliases]};indicator('正在保存资料…');
 S.noteSaving=(async()=>{const data=await api('/api/note/save',snapshot).catch(error=>{
  if(error.code===409)error.editorConflict=true;
  indicator('资料保存失败，编辑已保留');play('error');
  throw error;
 });
  const unchanged=['title','kind','status','text'].every(k=>S.noteDraft[k]===snapshot[k])&&JSON.stringify(S.noteDraft.aliases)===JSON.stringify(snapshot.aliases);
  S.note=data;S.noteDraft=unchanged?{...data}:{...S.noteDraft,revision:data.revision};S.noteDirty=!unchanged;
  const index=S.notes.findIndex(note=>note.id===data.id);
  if(index>=0)S.notes[index]=data;
  indicator(unchanged?'资料已保存到本地':'资料仍有新修改');
  try{S.notes=await api('/api/notes');await refreshBook();}catch(error){toast('资料已保存，列表刷新失败：'+error.message);}
 })().finally(()=>{S.noteSaving=null;});
 await S.noteSaving;if(S.noteDirty)return saveNote();
}
async function saveNoteByUser(){
 const changed=S.noteDirty;
 await saveNote();
 if(changed&&!S.noteDirty)play('save');
}
async function flush(){await NovelWorkspace.flush();await saveDoc();await saveNote();}
function cancelNoteOpen(){++noteIntent;}
async function navigate(page,noteTarget=null){
 // 每次导航领取新的编号。保存或读取等待期间，较早请求失效后便停止切换页面。
 if(!noteTarget)cancelNoteOpen();
 const ticket=++pageIntent;
 const current=()=>ticket===pageIntent&&(!noteTarget||noteTarget.ticket===noteIntent);
 if(windowRole==='project'&&page==='home')return desktopCall('show_home');
 if(windowRole==='home'&&page==='write')return S.book?openProjectWindow({book:S.book}):newBook();
 await NovelWorkspace.waitNavigation();
 while(current()&&S.navigating)await S.navigationFinished;
 if(!current())return false;
 S.navigating=true;
 let finishNavigation;S.navigationFinished=new Promise(resolve=>{finishNavigation=resolve;});
 try{
  const noteBeforeFlush=S.note;
  await flush();if(!current())return false;
  let data;
  if(page==='home'||page==='templates')data=(await api('/api/books')).books;
  if(page==='library')data=await api('/api/notes');
  if(page==='stats')data=await api('/api/stats');
  if(!current())return false;
  if(page==='write'){
   await refreshBook();if(!current())return false;
   detachEditor();await NovelWorkspace.prepare();
  }
  if(!current())return false;
  // The previous buffer remains editable while the destination is loading.
  if(S.noteDirty){
   await saveNote();
   if(!current())return false;
   if(page==='library')data=S.notes;
  }
  detachEditor();S.page=page;
  if(page==='home'||page==='templates')S.books=data;
  if(page==='stats')S.stats=data;
  if(page==='library'){
   S.notes=data;
   if(noteTarget){
    const incoming=noteTarget.note;
    S.note=S.note!==noteBeforeFlush&&S.note?.id===incoming.id?S.note:incoming;
    S.noteDraft={...S.note};S.noteDirty=false;
    S.reading=noteTarget.reading;libraryView.pane='document';indicator(MidenLanguage.text('save.ready'));
   }
  }
  try{const saved=JSON.parse(localStorage.getItem('skiman-ws-session')||'null')||{};
   localStorage.setItem('skiman-ws-session',JSON.stringify({...saved,page:page==='home'?'home':'write',book:S.book||saved.book||''}));
  }catch(_){}
  $('#breadcrumb').textContent=labels[page];$$('nav [data-page]').forEach(b=>{b.classList.toggle('active',b.dataset.page===page);b.setAttribute('aria-current',b.dataset.page===page?'page':'false');});
  render();
  return true;
 }finally{S.navigating=false;finishNavigation();}
}
async function selectBook(book){cancelNoteOpen();if(windowRole!=='legacy'&&(windowRole==='home'||boundScope?.book!==book))return openProjectWindow({book});await NovelWorkspace.waitNavigation();await flush();detachEditor();S.book=book;NovelWorkspace.setBook(book);S.doc=null;S.context.clear();await refreshBook();await navigate('write');}
async function loadDoc(no){return NovelWorkspace.loadChapter(no);}
async function openDoc(no){await NovelWorkspace.waitNavigation();await flush();detachEditor();await loadDoc(no);if(S.page!=='write')return navigate('write');render();}
// 原生对话框的 Esc 和关闭按钮都应遵守提交状态，避免用户误以为写入已经取消。
function guardSubmission(dialog,form,submit){
 const close=$('#modalClose',dialog);
 const block=event=>{if(submit.disabled&&form.isConnected)event.preventDefault();};
 dialog.addEventListener('cancel',block);
 dialog.addEventListener('close',()=>dialog.removeEventListener('cancel',block),{once:true});
 return busy=>{
  submit.disabled=close.disabled=busy;
  for(const control of $$('fieldset,button[type=button]',form))control.disabled=busy;
 };
}
function newBook(){return MidenProjectManager.newBook();}
function newChapter(){
 if(!S.book)return newBook();
 const dialog=modal('新建章节',`<form id="newChapterForm" class="note-create-form">
   <fieldset class="note-create-fields"><label>章节标题<input id="chapterName" maxlength="60" required autofocus></label></fieldset>
   <p class="note-create-feedback" role="status"></p>
   <footer class="note-create-actions"><button type="button" id="cancelChapter">取消</button><button class="primary">创建并打开</button></footer>
 </form>`);
 dialog.classList.add('note-create-dialog');
 const form=$('#newChapterForm'),title=$('#chapterName'),submit=$('.primary',form);
 const book=S.book,setBusy=guardSubmission(dialog,form,submit);
 let created=null;
 $('#cancelChapter').onclick=()=>dialog.close();
 form.onsubmit=async event=>{
  event.preventDefault();
  if(submit.disabled)return;
  const feedback=$('[role=status]',form);
  if(!title.value.trim()){feedback.textContent='请填写章节标题。';title.focus();return;}
  setBusy(true);
  feedback.textContent='正在打开…';
  try{
   await flush();
   if(!dialog.open||!form.isConnected||S.book!==book)return;
   // 章节已经落盘时，刷新或打开失败只能重试打开，避免再追加一章。
   if(!created)created=await api('/api/chapter/new',{book,title:title.value.trim()});
   if(!form.isConnected||!dialog.open||S.book!==book)return;
   await refreshBook();
   await openDoc(created.no);
   if(form.isConnected)dialog.close();
   NovelWorkspace.focusCreatedDocument();play('confirm');
  }catch(error){
   feedback.textContent=error.message;
   if(created)submit.textContent='重新打开章节';
   if(error.workspaceDocument||error.errorCode==='stale_document')reportActionError(error);
  }finally{setBusy(false);title.disabled=!!created;}
 };
}
/* ---------- 模板页：全局模板库 + 工程模板 ---------- */
const TEMPLATE_TYPES=[['chapter','正文'],['character','人物卡'],['place','地点卡'],['outline','大纲'],['synopsis','梗概'],['setting','设定'],['worldbook','世界书'],['note','资料/研究'],['rulebook','规则册'],['timeline','时间线'],['state_ledger','账本'],['nation','国家卡'],['faction','派系卡'],['race','种族卡'],['profession','职业卡'],['skill','技能卡'],['place_names','地名库'],['nation_names','国家名录'],['person_names','人名库'],['item_names','物品名库'],['organization_names','组织名库'],['term_names','术语库'],['tech_tree','科技树 / 市政树'],['skill_tree','技能树'],['progress_tree','发展线 / 时间线'],['world_map','全球地图'],['local_map','局部地图'],['relationships','关系图'],['economy','经济表'],['calculator','计算器'],['markdown','普通 Markdown']];
const typeLabel=id=>(TEMPLATE_TYPES.find(x=>x[0]===id)||[])[1]||id||'未指定类型';

const TEMPLATE_GROUPS=[['all','全部'],['common','常用'],['world','世界'],['data','数据'],['map','地图'],['names','名称库'],['other','其他']];
const TEMPLATE_GROUP_TYPES={common:['chapter','character','place','outline','synopsis','setting'],world:['worldbook','nation','faction','race','profession','skill'],data:['timeline','state_ledger','economy','relationships','calculator','tech_tree','skill_tree','progress_tree'],map:['world_map','local_map'],names:['place_names','nation_names','person_names','item_names','organization_names','term_names'],other:['rulebook','note','markdown']};
function templateGroupOf(kind){for(const [g,list] of Object.entries(TEMPLATE_GROUP_TYPES))if(list.includes(kind))return g;return 'other';}
function templateFilterChips(){const active=S.templateFilter||'all';return TEMPLATE_GROUPS.map(([id,label])=>`<button type="button" class="filter-chip${active===id?' active':''}" data-template-filter="${id}" role="tab" aria-selected="${active===id}">${label}</button>`).join('');}
function templatesPage(){
 const books=S.books||[];
 const current=$('#templateBookPick')?.value||S.book||books[0]?.name||'';
 return `<div class="page"><h1>模板</h1>
  <p class="muted">模板是普通 Markdown，决定新建资源时的初始正文。<b>全局模板</b>存在工作台根目录 <code>模板/</code>，所有工程均可使用；<b>工程模板</b>仅用于所属工程。</p>
  <div class="toolbar"><label for="templateBookPick" class="muted">所属工程</label><select id="templateBookPick">${books.map(b=>`<option ${b.name===current?'selected':''}>${esc(b.name)}</option>`).join('')}</select>
  <input id="templateFilter" placeholder="筛选名称 / 分类 / 路径" aria-label="筛选模板">
  <button id="templateExpand">展开全部</button><button id="templateCollapse">收起全部</button>
  <button id="newTemplate" class="primary">＋ 新建模板</button><button id="refreshTemplates">刷新</button></div><div class="filter-chips" role="tablist" aria-label="模板分类">${templateFilterChips()}</div>
  <h2 class="template-heading">全局模板</h2><div id="templateGlobal" class="template-list"><p class="muted">载入中…</p></div>
  <h2 class="template-heading">工程模板</h2><div id="templateLocal" class="template-list"><p class="muted">载入中…</p></div>
  <div id="templateTreePanel" class="template-tree-panel" hidden></div></div>`;
}
async function fillTemplates(){
 const select=$('#templateBookPick');
 if(select&&!select.dataset.bound){select.dataset.bound='1';select.onchange=()=>{S.book=select.value;void fillTemplates();};}
 const bind=(id,fn)=>{const el=$('#'+id);if(el&&!el.dataset.bound){el.dataset.bound='1';el.onclick=fn;}};
 bind('newTemplate',()=>newTemplateDialog());
 bind('refreshTemplates',()=>fillTemplates());
 bind('templateExpand',()=>$$('#templateGlobal details,#templateLocal details').forEach(d=>d.open=true));
 bind('templateCollapse',()=>$$('#templateGlobal details,#templateLocal details').forEach(d=>d.open=false));
 const filter=$('#templateFilter');
 if(filter&&!filter.dataset.bound){filter.dataset.bound='1';filter.oninput=()=>void fillTemplates();}
 const book=select?.value||S.book||S.books?.[0]?.name;
 const q=String(filter?.value||'').trim().toLowerCase();
 const group=S.templateFilter||'all';
 const match=t=>(group==='all'||templateGroupOf(t.appliesTo)===group)&&(!q||[t.title,t.category,t.path,typeLabel(t.appliesTo)].join(' ').toLowerCase().includes(q));
 const rowHTML=(t,scope)=>`<div class="template-row"><div class="template-meta"><strong>${esc(t.title)}</strong><small>适用：${esc(typeLabel(t.appliesTo))}${t.category?' · 分类：'+esc(t.category):''} · ${esc(t.path)}</small></div><span class="template-actions">${t.file==='tree'?`<button data-template-tree="${esc(t.path)}">用树视图编辑</button>`:`<button data-template-edit="${esc(t.path)}" data-template-scope="${scope}">编辑</button>`}${t.appliesTo&&t.file!=='tree'?`<button data-template-apply="${esc(t.path)}" data-template-kind="${esc(t.appliesTo)}" data-template-scope="${scope}">套用…</button>`:''}<button data-template-move="${esc(t.path)}" data-template-scope="${scope}">迁移…</button><button data-template-delete="${esc(t.path)}" data-template-scope="${scope}" data-template-title="${esc(t.title)}">删除</button></span></div>`;
 const rows=(list,scope,label)=>{
   const visible=list.filter(match);
   if(!list.length)return '<p class="muted">还没有模板。</p>';
   if(!visible.length)return '<p class="muted">没有匹配的模板。</p>';
   const groups=new Map();
   for(const item of visible){const key=item.category||'未分类';if(!groups.has(key))groups.set(key,[]);groups.get(key).push(item);}
   const inner=[...groups.keys()].sort(window.SkimanSort.compare).map(category=>{
     const items=window.SkimanSort.sortNames(groups.get(category),'title');
     return `<details class="lib-folder lib-template" open><summary>${esc(category)} <span class="lib-count">${items.length}</span></summary>`+items.map(item=>rowHTML(item,scope)).join('')+`</details>`;
   }).join('');
   return `<details class="lib-folder lib-scope" open><summary>📁 ${esc(label)} <span class="lib-count">${visible.length}</span></summary>${inner}</details>`;
 };
 $$('[data-template-filter]').forEach(b=>b.onclick=()=>{S.templateFilter=b.dataset.templateFilter;void fillTemplates();});
 $$('[data-template-filter]').forEach(b=>b.classList.toggle('active',b.dataset.templateFilter===(S.templateFilter||'all')));
 try{
  const global=await api('/api/templates');
  const g=$('#templateGlobal');if(g)g.innerHTML=rows(global,'global','全局模板');
  let local=[];
  if(book){try{const merged=await api(query('/api/w/templates',{book,kind:'all'}));local=merged.filter(t=>t.scope!=='global');}catch(_){local=[];}}
  const l=$('#templateLocal');if(l)l.innerHTML=rows(local,'book','工程模板：'+(book||'未选择'));
  $$('[data-template-edit]').forEach(b=>{b.onclick=()=>void openTemplateEditor(b.dataset.templateScope,book,b.dataset.templateEdit);});
  $$('[data-template-tree]').forEach(b=>{b.onclick=()=>void openTreeTemplate(b.dataset.templateTree);});
  $$('[data-template-apply]').forEach(b=>{b.onclick=()=>void applyTemplateDialog(book,b.dataset.templateApply,b.dataset.templateKind);});
  $$('[data-template-move]').forEach(b=>{b.onclick=()=>void moveTemplateDialog(b.dataset.templateScope,book,b.dataset.templateMove);});
  $$('[data-template-delete]').forEach(b=>{b.onclick=()=>void deleteTemplate(b.dataset.templateScope,book,b.dataset.templateDelete,b.dataset.templateTitle);});
 }catch(e){const g=$('#templateGlobal');if(g)g.innerHTML='<p class="muted">模板读取失败：'+esc(e.message)+'</p>';}
}
async function moveTemplateDialog(scope,book,path){
 const name=String(path).split('/').pop();
 const books=(S.books||[]).map(b=>b.name);
 const d=modal('迁移模板位置',`<form id="moveTemplateForm"><p class="muted">当前：${scope==='global'?'全局模板':'工程模板'} · ${esc(name)}</p>
  <label>目标位置<select id="moveTemplateScope"><option value="global">全局模板（所有工程可用）</option><option value="book">某本作品的本模板</option></select></label>
  <label>目标作品<select id="moveTemplateBook">${books.map(b=>`<option ${b===(book||S.book)?'selected':''}>${esc(b)}</option>`).join('')}</select></label>
  <p class="muted">同名模板不会被覆盖；迁移后可继续编辑或再次迁移。</p><button class="primary">迁移</button></form>`);
 $('#moveTemplateForm').onsubmit=act(async e=>{
  e.preventDefault();
  const targetScope=$('#moveTemplateScope').value;
  const targetBook=targetScope==='book'?$('#moveTemplateBook').value:'';
  const result=await api('/api/templates/move',{scope,book,name,targetScope,targetBook});
  d.close();await fillTemplates();
  toast((result.unchanged?'位置未变：':'已迁移到：')+(targetScope==='global'?'全局模板':'「'+targetBook+'」工程模板'));
 });
}
async function deleteTemplate(scope,book,path,title){
 const name=String(path).split('/').pop();
 if(!confirm('删除模板「'+(title||name)+'」？会移到回收目录，可恢复。'))return;
 await api('/api/templates/delete',{scope,book,name});
 await fillTemplates();
 toast('模板已移到回收目录：'+name);
}
// 新建内容与模板共用选择器。常用项直接点选，其余按用途分组，搜索只筛选列表，不改变已选类型。
const creationGroups=[
 ['写作',['chapter','scene','outline','synopsis','markdown','note','template']],
 ['设定',['setting','worldbook','rulebook','timeline','state_ledger']],
 ['人物与事物',['character','place','item','nation','faction','camp','race','profession','skill']],
 ['地图与图表',['world_map','local_map','relationships','tech_tree','skill_tree','progress_tree','economy','calculator']],
 ['名录',['person_names','place_names','item_names','nation_names','organization_names','term_names']]
];
function kindPicker(prefix,hidden=false){
 return `<div class="kind-picker" ${hidden?'hidden':''}>
  <div class="kind-heading"><span id="${prefix}Selected"></span>
   <button type="button" aria-expanded="false" aria-controls="${prefix}Browse" id="${prefix}AllTypes">全部类型</button></div>
  <div class="kind-common" role="group" aria-label="常用类型"></div>
  <div id="${prefix}Browse" hidden>
   <input type="search" aria-label="搜索类型" placeholder="搜索类型" autocomplete="off">
   <select size="6" aria-label="全部类型" id="${prefix}Kind"></select>
   <small role="status" hidden>没有匹配的类型</small>
  </div>
 </div>`;
}
function bindKindPicker(form,prefix,items,initial,onPick){
 const list=$('#'+prefix+'Kind',form),root=list.closest('.kind-picker'),toggle=$('#'+prefix+'AllTypes',root);
 const search=$('input',root),browse=list.parentElement,common=$('.kind-common',root);
 const keys=['chapter','outline','character','setting','place','relationships','world_map','note'];
 const groups=creationGroups.concat([['其他',Object.keys(items).filter(key=>!creationGroups.some(([,ids])=>ids.includes(key)))]]);
 let selected=initial;
 function display(){
  $('#'+prefix+'Selected',root).textContent=(prefix==='template'?'适用类型 · ':'类型 · ')+items[selected];
  for(const btn of $$('button',common))btn.setAttribute('aria-pressed',String(btn.dataset.kind===selected));
 }
 function filter(){
  const word=search.value.trim().toLowerCase();
  list.innerHTML=groups.map(([group,ids])=>{
   const matches=ids.filter(k=>items[k]&&(group+items[k]+({chapter:'正文',world_map:'全球',markdown:'普通文档',note:'资料'}[k]||'')).toLowerCase().includes(word));
   return matches.length?`<optgroup label="${group}">${matches.map(k=>`<option value="${esc(k)}">${esc(items[k])}</option>`).join('')}</optgroup>`:'';
  }).join('');
  list.value=selected;
  list.hidden=!list.options.length;
  $('small',browse).hidden=!list.hidden;
 }
 function expand(open){
  toggle.setAttribute('aria-expanded',String(open));
  toggle.textContent=open?'收起':'全部类型';
  common.hidden=open;browse.hidden=!open;
  if(open){search.value='';filter();search.focus();}
  else {list.replaceChildren();toggle.focus();}
 }
 function choose(key){
  if(!items[key])return;
  const changed=key!==selected;
  selected=key;display();
  if(!browse.hidden)expand(false);
  if(changed)onPick(key);
  $('#'+prefix+'Name',form).focus();
 }
 common.innerHTML=keys.filter(k=>items[k]).map(k=>`<button type="button" data-kind="${k}"><img src="${esc(SkimanMedia.icon(k))}" alt="">${esc(items[k])}</button>`).join('');
 common.onclick=e=>choose(e.target.closest('button')?.dataset.kind);
 toggle.onclick=()=>expand(browse.hidden);
 search.oninput=filter;
 search.onkeydown=e=>{
  if(e.isComposing)return;
  if(e.key==='Enter'){e.preventDefault();if(search.value.trim()&&list.options.length)choose(list.options[0].value);}
  if(e.key==='ArrowDown'&&list.options.length){e.preventDefault();list.selectedIndex=0;list.focus();}
 };
 // 列表中按方向键只移动高亮，回车或鼠标选择才会收起。
 let browsing=false;
 list.onchange=()=>{if(!browsing&&list.value)choose(list.value);};
 list.onpointerdown=()=>{browsing=false;};
 list.onclick=e=>{if(e.target.tagName==='OPTION')choose(e.target.value);};
 list.onkeydown=e=>{
  browsing=true;
  if(e.key==='Enter'){e.preventDefault();choose(list.value);}
 };
 list.onkeyup=()=>{browsing=false;};
 browse.onkeydown=e=>{if(e.key==='Escape'&&!e.isComposing){e.preventDefault();expand(false);}};
 display();
 return ()=>selected;
}

function newTemplateDialog(){
 const book=$('#templateBookPick')?.value||S.book;
 const d=modal('新建模板',`<form id="newTemplateForm" class="note-create-form">
  <fieldset class="note-create-fields">
   ${kindPicker('template')}
   <label>模板名称<input id="templateName" required maxlength="60" autofocus></label>
   <label>使用范围<select id="templateScope"><option value="global">所有作品</option>${book?' <option value="book">仅《'+esc(book)+'》</option>':''}</select></label>
   <details><summary>分类与初始内容</summary>
    <label>分类<input id="templateCategory" maxlength="20"></label>
    <label>初始内容<textarea id="templateBody" rows="5" spellcheck="false"></textarea></label>
   </details>
  </fieldset>
  <footer class="note-create-actions"><button type="button" id="cancelNewTemplate">取消</button><button class="primary">创建</button></footer>
 </form>`);
 d.classList.add('note-create-dialog');
 const selectedKind=bindKindPicker(d,'template',Object.fromEntries(TEMPLATE_TYPES),'chapter',()=>{});
 $('#cancelNewTemplate').onclick=()=>d.close();
 $('#newTemplateForm').onsubmit=act(async e=>{
  e.preventDefault();
  const scope=$('#templateScope').value,kind=selectedKind(),name=$('#templateName').value.trim(),category=$('#templateCategory').value.trim(),body=$('#templateBody')?.value||'';
  const result=scope==='global'
    ? await api('/api/templates/new',{title:name,appliesTo:kind,category,body})
    : await api('/api/w/new',{book,kind:'template',title:name,params:{appliesTo:kind,category,body}});
  d.close();await fillTemplates();
  toast((scope==='global'?'全局模板已创建：':'工程模板已创建：')+(result.path||result.name||name));
 });
}
async function applyTemplateDialog(book, template, kind){
 if(!book)return toast('先选择一个工程');
 let nodes=[];
 try{ nodes=(await api(query('/api/w/state',{book}))).nodes||[]; }catch(e){ return toast('读取工程失败：'+e.message); }
 const files=nodes.filter(n=>!n.directory&&String(n.path||'').endsWith('.md')&&n.resourceType===kind);
 if(!files.length)return toast('当前工程还没有「'+typeLabel(kind)+'」类型的文件');
 const d=modal('套用模板到已有文件',`<p class="muted">只会把模板里缺失的 <code>##</code> 小节补到文件末尾；不动已有文字与出处信息，可先预览。</p>
  <div class="toolbar"><button id="templateAll">全选</button><button id="templateNone">全不选</button></div>
  <div class="template-targets">${files.map((f,i)=>`<label><input type="checkbox" data-target="${i}"> ${esc(f.path)}</label>`).join('')}</div>
  <div class="toolbar"><button id="templatePreview">预览改动</button><button id="templateApply" class="primary">应用到选中文件</button></div>
  <pre id="templatePreviewOut" class="template-preview" hidden></pre>`);
 const picked=()=>$$('[data-target]').filter(el=>el.checked).map(el=>files[+el.dataset.target].path);
 const run=async dry=>{
  const paths=picked();
  if(!paths.length)return toast('先勾选文件');
  const results=[];
  for(const path of paths){
   try{ results.push(await api('/api/w/template/apply',{book,path,template,dry})); }
   catch(e){ results.push({path,error:e.message}); }
  }
  return results;
 };
 $('#templateAll').onclick=()=>$$('[data-target]').forEach(el=>{el.checked=true;});
 $('#templateNone').onclick=()=>$$('[data-target]').forEach(el=>{el.checked=false;});
 $('#templatePreview').onclick=act(async()=>{
  const results=await run(true);
  const out=$('#templatePreviewOut');
  out.hidden=false;
  out.textContent=results.map(r=>r.error?`${r.path}\n  ✗ ${r.error}`:`${r.path}\n  ${r.added.length?'将补：'+r.added.join(' / '):'已齐全，无需改动'}`).join('\n\n');
 });
 $('#templateApply').onclick=act(async()=>{
  const results=await run(false);
  const changed=results.filter(r=>!r.error&&r.added.length).length;
  const failed=results.filter(r=>r.error).length;
  d.close();
  toast(`已补齐 ${changed} 个文件`+(failed?`，${failed} 个失败`:''));
  await fillTemplates();
 });
}
async function openTreeTemplate(path){
 // 内联面板编辑：不新开窗口、不把 模板/ 当工程打开（那会生成 模板/.miden 并卡住主菜单）
 const name=String(path).replace(/^@全局\//,'');
 let data;
 try{ data=await api(query('/api/templates/tree',{name})); }catch(e){ return toast('读取树模板失败：'+e.message); }
 closeTreeTemplate();
 const panel=$('#templateTreePanel');
 if(!panel)return toast('模板页未就绪，请刷新');
 panel.hidden=false;
 panel.innerHTML=`<div class="template-tree-head"><h2>树模板 · ${esc(data.title)}</h2><p class="muted">这是新建「${esc(typeLabel(data.appliesTo)||'资源')}」时的起始内容${data.category?'（分类：'+esc(data.category)+'）':''}；改动写回模板库。</p>
  <div class="toolbar"><button id="saveTreeTemplate" class="primary">保存模板</button><button id="closeTreeTemplate">关闭</button><span id="treeTemplateStatus" class="muted"></span></div></div><div id="templateTreeHost" class="template-tree-host"></div>`;
 let latest=data.tree,dirty=false;
 S.templateTree=SkimanTree.mount({root:$('#templateTreeHost'),data:data.tree,symbols:()=>[],onDefinition:()=>{},
  onChange:json=>{try{latest=JSON.parse(json);dirty=true;}catch(_){ }const status=$('#treeTemplateStatus');if(status)status.textContent='有未保存改动';}});
 $('#saveTreeTemplate').onclick=act(async()=>{
  const result=await api('/api/templates/tree/save',{name,tree:latest,expected:data.revision});
  data.revision=result.revision;dirty=false;const status=$('#treeTemplateStatus');if(status)status.textContent='已保存到模板库';
  toast('树模板已保存');await fillTemplates();
 });
 $('#closeTreeTemplate').onclick=()=>{if(dirty&&!confirm('树模板改动未保存，仍要关闭？'))return;closeTreeTemplate();};
 $('#templateTreePanel').scrollIntoView({behavior:'smooth',block:'start'});
}
function closeTreeTemplate(){
 try{S.templateTree?.destroy?.();}catch(_){ }
 S.templateTree=null;
 const panel=$('#templateTreePanel');
 if(panel){panel.hidden=true;panel.innerHTML='';}
}
async function openTemplateEditor(scope,book,path){
 const name=path.replace(/^@全局\//,'');
 let data;
 if(scope==='global')data=await api(query('/api/templates/doc',{name}));
 else data=await api(query('/api/w/doc',{book,path}));
 const kindOpts=TEMPLATE_TYPES.map(([k,label])=>`<option value="${k}" ${k===data.appliesTo?'selected':''}>${esc(label)}</option>`).join('');
 const meta=scope==='global'
  ?`<label>标题<input id="templateMetaTitle" maxlength="60" value="${esc(data.title||'')}"></label>
    <label>适用类型<select id="templateMetaKind">${kindOpts}</select></label>
    <label>细分分类<input id="templateMetaCategory" maxlength="20" value="${esc(data.category||'')}" placeholder="例如：国家 / 主角 / 卷纲"></label>`
  :`<label>文件路径<input value="${esc(data.path||'')}" disabled></label>
    <label>适用类型<input value="${esc(typeLabel(data.appliesTo))}" disabled></label>`;
 const d=modal('编辑模板 · '+(scope==='global'?'全局':'工程'),`
  <div class="template-editor">
   <aside class="template-side">
    <section class="template-card"><h3>模板信息</h3>${meta}</section>
    <section class="template-card"><h3>说明</h3><p class="muted">这里是新建资源时的初始正文；支持 Markdown 与行内 HTML（加粗、颜色等）。保存后下一次新建资源生效，不会改动已有文件。</p></section>
    <div class="template-count" id="templateCount"></div>
   </aside>
   <section class="template-main">
    <textarea id="templateText" class="template-text" spellcheck="false" aria-label="模板正文"></textarea>
    <div class="template-actions"><span class="muted">Ctrl+S 保存</span><button id="cancelTemplate">取消</button><button id="saveTemplate" class="primary">保存</button></div>
   </section>
  </div>`);
 d.classList.add('template-dialog');
 const text=$('#templateText'),count=$('#templateCount');
 text.value=data.text;
 const updateCount=()=>{count.textContent=text.value.length+' 字符 · '+text.value.split('\n').length+' 行';};
 text.oninput=updateCount;updateCount();
 $('#cancelTemplate').onclick=()=>d.close();
 const save=act(async()=>{
  if(scope==='global'){
   await api('/api/templates/meta',{name,title:$('#templateMetaTitle')?.value,appliesTo:$('#templateMetaKind')?.value,category:$('#templateMetaCategory')?.value});
   const fresh=await api(query('/api/templates/doc',{name}));
   await api('/api/templates/save',{name,text:text.value,expected:fresh.revision});
  } else {
   await api('/api/w/save',{book,path,text:text.value,revision:data.revision});
  }
  d.close();play('bell');toast('模板已保存');await fillTemplates();
 });
 $('#saveTemplate').onclick=save;
 text.onkeydown=e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){e.preventDefault();save();}};
}
function home(){return MidenProjectManager.home();}
function writer(){return "";} // NovelWorkspace owns the unified writing UI.
function entryList(){return S.usable.map(n=>`<div class="entry-row"><label><input type="checkbox" data-context="${n.id}" ${S.context.has(n.id)?'checked':''}><span>${esc(n.title)} <span class="tag">${esc(n.kind)}</span><small> ${writingState(n.status)}</small></span></label><button data-definition="${n.id}">查看</button><button data-references="${n.id}">查提及</button>${S.doc?`<button data-link="${n.id}">${S.doc.links.includes(n.id)?'移除本章关联':'关联本章'}</button>`:''}</div>`).join('')||'<p class="muted">还没有资料。新建工程资料，或在资料库将全局资料“用于当前工程”，补全即可使用。</p>';}
function openAiSettings(){S.settingsTab='ai';return navigate('settings');}
function mountNamegenPage(){if(!window.SkimanNamegenPage)return toast('取名器模块未载入，请重启弥灯MIDEN');SkimanNamegenPage.mount($('#view'),act(openAiSettings));}
function mountToolsPage(){if(!window.SkimanTools)return toast('工具模块未载入，请重启弥灯MIDEN');SkimanTools.mount($('#view'),act(openAiSettings));}
function render(){if(S.page!=='templates')closeTreeTemplate();if(S.page==='write')return NovelWorkspace.renderPage();if(S.page==='namegen')return mountNamegenPage();
if(S.page==='tools')return mountToolsPage();detachEditor();$('#view').innerHTML=({home,write:writer,library,templates:templatesPage,stats,settings:settingsPage}[S.page])();bind();applySettings();if(S.page==='library')restoreLibraryScroll();if(S.page==='templates')void fillTemplates();if(S.page==='write'&&S.doc){const doc=S.doc;S.editor=SkimanEditor.create({parent:$('#editor'),doc:doc.text,previous:doc.editorState,notes:()=>S.usable,onChange:text=>{doc.text=text;doc.dirty=true;indicator('未保存');if($('#docCount'))$('#docCount').textContent=cn(text)+' 字';clearTimeout(doc.timer);doc.timer=setTimeout(act(()=>saveDoc(doc)),1700);},onDefinition:act(showDefinition),onReferences:act(searchBook),onSave:act(()=>saveDoc(doc))});}}
async function showDefinition(id){const note=await api(query('/api/note',{id}));if(!$('#entryDetail')){await navigate('library');return openNote(id);}S.selectedEntry=note;$('#entryDetail').innerHTML=`<div class="entry-row"><h3>${esc(note.title)}</h3><p>${esc(note.kind)} · ${writingState(note.status)}<br>别名：${esc(note.aliases.join('、')||'无')}</p><pre class="entry-detail">${esc(note.text)}</pre><p class="file-status">${esc(note.source||note.path)}</p><button id="editDefinition">编辑资料</button></div>`;$('#editDefinition').onclick=act(()=>openNote(id));}
function newNote(book=S.book,prefill=null){
 const seed=prefill?.text||'';
 const d=modal(MidenLanguage.text('note.new'),`<form id="newNoteForm" class="note-create-form">
  <fieldset class="note-create-fields">
   <label for="noteTitleNew">${uiText('note.name')}<input id="noteTitleNew" name="title" maxlength="60" required value="${esc(prefill?.title||'')}"></label>
   <label for="noteKindNew">${uiText('note.kind')}<select id="noteKindNew" name="kind">${kindOptions()}</select></label>
   <label for="noteBookNew">${uiText('note.scope')}<select id="noteBookNew" name="book">${bookOptions(book,true)}</select></label>
   ${prefill?.source?`<p class="reference-source">${uiText('references.source',{path:prefill.source})}</p>`:''}
   <details><summary>${uiText(seed?'note.seed':'note.optionalText')}</summary>
    <textarea id="noteTextNew" name="text" aria-label="资料正文" rows="4"></textarea>
   </details>
  </fieldset>
  <p id="noteCreateFeedback" class="note-create-feedback" role="status"></p>
  <footer class="note-create-actions"><button type="button" id="noteCreateCancel">${uiText('note.cancel')}</button><button type="submit" id="noteCreateSubmit" class="primary">${uiText('note.create')}</button></footer>
 </form>`);
 d.classList.add('note-create-dialog');
 const form=$('#newNoteForm',d),fields=$('fieldset',form),feedback=$('#noteCreateFeedback',form);
 $('#noteTextNew',form).value=seed;
 const cancel=$('#noteCreateCancel',form),submit=$('#noteCreateSubmit',form),close=$('#modalClose',d);
 const initial=new FormData(form);
 let pending=false,discard=false,created=null;
 const current=()=>d.open&&form.isConnected;
 function requestClose(){
  if(pending)return;
  if(!created&&!discard&&[...new FormData(form)].some(([key,value])=>initial.get(key)!==value)){
   discard=true;feedback.textContent=MidenLanguage.text('note.discardHint');
   cancel.textContent=MidenLanguage.text('note.discard');cancel.focus();return;
  }
  d.close();
 }
 const escape=event=>{if(current()){event.preventDefault();requestClose();}};
 d.addEventListener('cancel',escape);
 d.addEventListener('close',()=>d.removeEventListener('cancel',escape),{once:true});
 cancel.onclick=requestClose;close.onclick=requestClose;
 form.oninput=()=>{if(discard){discard=false;feedback.textContent='';cancel.textContent=MidenLanguage.text('note.cancel');}};
 form.onsubmit=async event=>{
  event.preventDefault();if(pending)return;
  const values=Object.fromEntries(new FormData(form));
  if(values.text===initial.get('text'))values.text=seed;
  pending=true;fields.disabled=true;submit.disabled=true;cancel.disabled=true;close.disabled=true;
  feedback.textContent=MidenLanguage.text('note.creating');
  try{
   if(!created){
    await flush();
    if(!current())return;
    created=await api('/api/note/save',{...values,source:prefill?.source||'',aliases:[],status:'草稿'});
   }
   if(!current())return;
   await openNote(created.id);
   if(current())d.close();
   ($('#noteBody')||$('#noteTitle'))?.focus();
  }catch(error){
   if(!current())return;
   feedback.textContent=created?MidenLanguage.text('note.createdOpenFailed',{error:error.message}):error.message;
   submit.textContent=MidenLanguage.text(created?'note.open':'note.create');
   submit.disabled=false;submit.focus();
  }finally{
   pending=false;
   if(current()){fields.disabled=!!created;submit.disabled=false;cancel.disabled=false;close.disabled=false;}
  }
 };
 $('#noteTitleNew',form).focus();
}
function openNote(id,{reading=false}={}){
 const ticket=++noteIntent;
 const task=(async()=>{
  try{
   await flush();if(ticket!==noteIntent)return false;
   const note=await api(query('/api/note',{id}));
   if(ticket!==noteIntent)return false;
   return await navigate('library',{ticket,note,reading});
  }catch(error){if(ticket===noteIntent)throw error;return false;}
 })();
 S.noteOpening=task;
 return task.finally(()=>{if(S.noteOpening===task)S.noteOpening=null;});
}
function noteMarks(){const note=S.note;if(!note)return '';let at=0,result='';for(const a of note.annotations.filter(a=>a.revision===note.revision).sort((a,b)=>a.start-b.start)){if(a.start<at)continue;result+=esc(note.text.slice(at,a.start))+`<mark>${esc(note.text.slice(a.start,a.end))}</mark>`;at=a.end;}return result+esc(note.text.slice(at));}
function libraryScope(){
 if(libraryView.scope==='global')return '';
 if(libraryView.scope==='project'&&S.book)return S.book;
}
function library(){
 const n=S.noteDraft;
 const scopeOptions=[['all','library.all'],...(S.book?[['project','library.project']]:[]),['global','library.global']];
 return `<div class="page desktop-library" data-library-pane="${n?libraryView.pane:'list'}">
  <div class="workspace-head"><h1>${uiText('library.title')}</h1><div class="toolbar">
   <button id="newNote" class="primary">${uiText('note.new')}</button>
   <button id="importSource">${uiText('library.import')}</button>
   <button id="searchNotes">${uiText('library.search')}</button>
  </div></div>
  <div class="library-grid">
   <aside class="panel library-list" aria-label="${uiText('library.list')}">
    <div class="library-list-controls">
     <label>${uiText('note.scope')}<select id="noteScope">${scopeOptions.map(([value,key])=>`<option value="${value}" ${libraryView.scope===value?'selected':''}>${uiText(key,value==='project'?{book:S.book}:{})}</option>`).join('')}</select></label>
     <label>${uiText('library.filter')}<input id="noteFilter" value="${esc(libraryView.filter)}" placeholder="${uiText('library.filterHint')}"></label>
    </div>
    <div id="noteList">${libraryList()}</div>
   </aside>
   <section class="panel library-document" aria-label="${uiText('library.selection')}">${n?`
    <div class="library-document-head">
     <div class="toolbar"><button id="backToNoteList">${uiText('library.back')}</button><h2 id="selectedNoteTitle">${esc(n.title)}</h2></div>
     <div class="toolbar"><span class="tag">${esc(n.book||MidenLanguage.text('library.global'))}</span>
      <button id="readingMode">${uiText(S.reading?'library.edit':'library.read')}</button>${S.reading?'':`<button id="saveNote" class="primary">${uiText('library.save')}</button>`}
     </div>
    </div>
    <div class="library-document-body">
     <details class="library-note-details"><summary>${uiText('library.details')}</summary>
      <div class="note-head">
       <label>${uiText('note.name')}<input id="noteTitle" value="${esc(n.title)}" maxlength="60" ${S.reading?'readonly':''}></label>
       <label>${uiText('note.kind')}<select id="noteKind" ${S.reading?'disabled':''}>${kindOptions(n.kind)}</select></label>
       <label>${uiText('library.status')}<select id="noteStatus" ${S.reading?'disabled':''}>${stateOptions(n.status)}</select></label>
      </div>
      <label>${uiText('library.aliases')}<input id="noteAliases" class="full-width" value="${esc(n.aliases.join('，'))}" ${S.reading?'readonly':''}></label>
      <p class="source-label">${uiText('references.source',{path:n.source||MidenLanguage.text('library.local')})}<br>${esc(n.path)}</p>
     </details>
     ${S.reading?`<div id="noteReading" class="note-reading" tabindex="0"></div><div class="link-tools"><button id="annotate">${uiText('library.annotate')}</button></div>`:
      `<textarea id="noteBody" class="note-body" aria-label="${uiText('library.body')}">${esc(n.text)}</textarea>`}
     <div class="link-tools">${S.book&&(!n.book||n.book===S.book)?`<button id="useInBook" >用于《${esc(S.book)}》工程</button>${S.doc?'<button id="linkFromLibrary">关联当前章节</button>':''}`:''}<button id="excerptToDraft">摘录选文到正文</button><button id="extractEntry">从选文建立条目</button>
      <details class="workspace-menu"><summary>${uiText('library.more')}</summary><div class="workspace-menu-items"><button id="exportNote">导出资料</button><button id="deleteNote">删除资料…</button></div></details>
     </div>
     <div>${S.note.annotations.map(a=>`<div class="note-note"><small>${a.revision===S.note.revision?'已定位原文':'原文已更新，保留旧选文供核对'}</small><blockquote>${esc(a.quote)}</blockquote><p>${esc(a.comment||'划重点')}</p></div>`).join('')}</div>
    </div>`:`<div class="empty-actions"><h2>${uiText('library.empty')}</h2><button id="firstNote" class="primary">${uiText('note.new')}</button></div>`}</section>
  </div></div>`;
}
function restoreLibraryScroll(){
 const list=document.querySelector('.library-list');
 if(!list)return;
 const target=libraryView.scroll;
 list.onscroll=()=>{if(list.getClientRects().length)libraryView.scroll=list.scrollTop;};
 const apply=()=>{if(list.isConnected&&list.getClientRects().length)list.scrollTop=target;};
 apply();requestAnimationFrame(apply);
}
function libraryList(){
 const q=libraryView.filter.trim().toLowerCase(),scope=libraryScope();
 const notes=S.notes.filter(n=>(scope===undefined||n.book===scope)&&[n.title,n.kind,n.book,...n.aliases].join(' ').toLowerCase().includes(q));
 if(!notes.length)return '<p class="muted">暂无匹配资料</p>';
 const groups=new Map();
 for(const n of notes){
   const bookKey=n.book||'';
   if(!groups.has(bookKey))groups.set(bookKey,new Map());
   const kinds=groups.get(bookKey);
   const kind=n.kind||'未分类';
   if(!kinds.has(kind))kinds.set(kind,[]);
   kinds.get(kind).push(n);
 }
 const books=[...groups.keys()].sort(window.SkimanSort.compare);
 return books.map(book=>{
   const kinds=groups.get(book);
   const total=[...kinds.values()].reduce((sum,list)=>sum+list.length,0);
   const kindHtml=[...kinds.keys()].sort(window.SkimanSort.compare).map(kind=>{
     const list=window.SkimanSort.sortNames(kinds.get(kind),'title');
     const titles=new Map();
     for(const note of list)titles.set(note.title,(titles.get(note.title)||0)+1);
     return `<details class="lib-folder lib-kind" open><summary>${esc(kind)} <span class="lib-count">${list.length}</span></summary>`+
       list.map(n=>{
         const active=S.note?.id===n.id;
         const source=titles.get(n.title)>1?n.source||n.path:'';
         return `<button data-note="${esc(n.id)}"${active?' class="active" aria-current="true"':''}><span>${esc(n.title)}</span>${source?`<small>${esc(source)}</small>`:''}</button>`;
       }).join('')+
       `</details>`;
   }).join('');
   return `<details class="lib-folder lib-book" open><summary>${esc(book||MidenLanguage.text('library.global'))} <span class="lib-count">${total}</span></summary>${kindHtml}</details>`;
 }).join('');
}
function stats(){const data=S.stats;return `<div class="page"><h1>${uiText('stats.title')}</h1><div class="stats-overview"><section class="panel metric"><b>${data.books.length}</b><span>工程</span></section><section class="panel metric"><b>${data.books.reduce((n,b)=>n+(b.characters||0),0)}</b><span>当前正文字符</span></section><section class="panel metric"><b>${data.books.reduce((n,b)=>n+(b.hanzi||b.chars||0),0)}</b><span>当前正文汉字</span></section><section class="panel metric"><b>${data.notes}</b><span>创作资料</span></section></div><section class="panel chart"><h2>保存与修订记录</h2>${data.days.map(d=>`<div class="list-line"><span>${esc(d.day)}</span><span>净变化 ${d.net>0?'+':''}${d.net} 汉字</span><small>${d.saves} 次有变化的保存</small></div>`).join('')||'<p class="muted">保存新章节内容后开始记录。</p>'}<p class="subtle">字符数不计空格与换行，标点计入；汉字数只统计中日韩统一表意文字。净变化按正文汉字计，包含删减；重复保存同样内容不增加字数。</p></section></div>`;}
const palettes=[['paperInk','纸墨灯','#E0A458','#211E1A'],['inkBlue','青黛墨','#7FB3C8','#1D2126'],['pineGreen','松烟','#9FBF7A','#1C211A'],['cinnabar','朱砂','#D97757','#241C19']];
function paletteOptions(){return palettes.map(([id,name,accent,panel])=>`<button type="button" class="palette-option${settings.palette===id?' selected':''}" data-palette-option="${id}" aria-pressed="${settings.palette===id}"><span class="palette-swatch" style="--sw-bg:${panel};--sw-accent:${accent}"></span>${name}</button>`).join('');}
function settingsPage(){
 const fontOptions=value=>Object.entries(fontNames).map(([id,label])=>`<option value="${id}" ${id===value?'selected':''}>${label}</option>`).join('');
 const tab=S.settingsTab||'appearance';
 const tabBtn=(id,label)=>`<button type="button" class="page-tab${tab===id?' active':''}" data-settings-tab="${id}" role="tab" aria-selected="${tab===id}">${label}</button>`;
 const tabs=[['appearance','外观与字体'],['writing','创作'],['ai','AI API'],['sound','声音与语言'],['data','数据与帮助']].map(([id,label])=>tabBtn(id,label)).join('');
 const appearance=`<section class="panel"><h2>界面与正文字体</h2><div class="form-row"><label for="uiFont">界面字体</label><select id="uiFont">${fontOptions(settings.uiFont)}</select></div><div class="form-row"><label for="novelFont">正文字体</label><select id="novelFont">${fontOptions(settings.novelFont)}</select></div><p class="font-novel-example">让文字以自己舒服的方式呈现。</p></section>
<section class="panel"><h2>界面主题配色</h2><p class="subtle">图标沿用纸墨灯配色。</p><div class="palette-grid">${paletteOptions()}</div></section>`;
 const writing=`<section class="panel"><h2>正文排版</h2><div class="form-row"><label for="size">正文字号</label><input id="size" type="number" min="14" max="32" value="${settings.size}"></div><div class="form-row"><label for="line">正文行距</label><input id="line" type="number" min="1.4" max="3" step=".05" value="${settings.line}"></div><label class="check-label"><input id="autosaveSetting" type="checkbox" ${settings.autosave!==false?'checked':''}>自动保存（停手约 1.2 秒写入，最多等 6 秒）</label></section>`;
 const sound=`<section class="panel"><h2>声音与语言</h2><div class="form-row"><label for="interfaceLanguage">${uiText('settings.language')}</label><select id="interfaceLanguage"><option value="zh-CN" ${settings.language==='zh-CN'?'selected':''}>简体中文</option><option value="en" ${settings.language==='en'?'selected':''}>${uiText('settings.english')}</option></select></div>
  <label class="check-label"><input id="soundSetting" type="checkbox" ${settings.sound?'checked':''}>开启交互音效</label>
  <label class="check-label"><input id="pageSound" type="checkbox" ${settings.pageSound?'checked':''}>切换文档时也播放</label>
  <div class="form-row"><label for="volume">音效音量</label><input id="volume" type="range" min="0" max=".5" step=".01" value="${settings.volume}"><output id="effectLevel" for="volume">${Math.round(settings.volume*200)}%</output></div>
  <div class="toolbar" role="group" aria-label="试听音效"><span>试听</span>
   <button id="testSound" data-preview-sound="save">保存</button><button data-preview-sound="confirm">新建</button>
   <button data-preview-sound="page">切换文档</button><button data-preview-sound="error">保存失败</button>
  </div></section>`;
 const data=`<section class="panel"><h2>数据与备份</h2><p class="subtle">正文与资料保存在工程文件夹。在作品中打开「快速查找」，搜索「备份」即可备份或恢复。字体和外观设置保存在本机。</p></section><section class="panel"><h2>快捷键</h2><p>F2 改名 · Ctrl+S 立即保存 · Ctrl+Z 撤销 · Ctrl+Y / Ctrl+Shift+Z 重做 · Ctrl+F 查找 · Ctrl+Space 补全 · F12 查看资料 · Shift+F12 查提及 · Ctrl+P 快速查找 · Ctrl+Shift+P 全部操作 · Ctrl+Shift+F 全文搜索。</p></section><section class="panel"><h2>组件来源</h2><a href="vendor/THIRD-PARTY-LICENSES.txt" target="_blank">查看编辑器组件来源与许可证</a></section>`;
 const ai=`
 <section class="panel">
  <h2>AI API Key</h2>
  <p>创作助手与取名器默认使用 DeepSeek。将 DeepSeek API Key 写入数据根内 <code>ai-api-key.txt</code> 的第一行。</p>
  <p class="subtle">当前数据根：<code>${esc(S.dataRoot)}</code></p>
  <div class="toolbar">
   <a href="https://platform.deepseek.com/api_keys" target="_blank" rel="noopener noreferrer">在 DeepSeek 创建 API Key</a>
   <a href="https://api-docs.deepseek.com/zh-cn/" target="_blank" rel="noopener noreferrer">DeepSeek API 文档</a>
  </div>
 </section>
 <section class="panel">
  <h2>服务与连接</h2>
  <p id="aiDefaultService"></p>
  <p id="aiLocalStatus" role="status">正在读取本机配置…</p>
  <button type="button" id="testAiConnection">测试 DeepSeek 连接</button>
  <p class="subtle">连接测试仅请求 DeepSeek 的模型列表。</p>
  <p id="aiConnectionResult" role="status"></p>
 </section>`;
 const body={appearance,writing,ai,sound,data}[tab]||appearance;
 return `<div class="page"><h1>设置</h1><div class="page-tabs" role="tablist" aria-label="设置分类">${tabs}</div><div class="settings-sections">${body}</div></div>`;
}
function bindAiSettings(){
 // 渲染设置只读取本机状态。点测试按钮后才向本机服务发起连接测试请求。
 const config=$('#aiLocalStatus'),service=$('#aiDefaultService'),button=$('#testAiConnection'),result=$('#aiConnectionResult');
 async function refresh(){
  try{
   const status=await api('/api/ai/status');
   const namegen=status.namegen;
   service.textContent=`默认服务：${namegen.provider} · ${namegen.model} · ${namegen.baseUrl}`;
   const assistant=status.enabled?[status.provider,status.model,status.host,status.hasKey?'已检测到密钥':'待配置密钥'].filter(Boolean).join(' · '):'已关闭';
   config.textContent=`创作助手：${assistant}。取名器：${namegen.available?'已检测到密钥':'待配置密钥'}。`;
  }catch(error){config.textContent='读取 AI 配置失败：'+error.message;}
 }
 button.onclick=async()=>{
  button.disabled=true;
  result.textContent='正在测试…';
  try{
   const status=await api('/api/namegen/ai/ping',{});
   result.textContent=status.ok?`连接正常 · ${status.elapsedMs}ms`:'连接失败：'+status.error;
  }catch(error){result.textContent='连接测试失败：'+error.message;}
  finally{button.disabled=false;await refresh();}
 };
 void refresh();
}
async function searchBook(initial=''){if(S.page==='write')return NovelWorkspace.references(initial);await flush();if(!S.book)return toast('先选择工程');const d=modal('正文章节查找',`<form id="searchForm" class="toolbar"><input id="searchTerm" aria-label="查找内容" value="${esc(initial)}" placeholder="输入名字、术语或片段" required><button class="primary">查找</button></form><div id="searchResults"></div>`);async function run(){const result=await api(query('/api/find',{book:S.book,q:$('#searchTerm',d).value}));$('#searchResults',d).innerHTML=`<p class="muted">${result.results.length} 处${result.limited?'（已达显示上限）':''}文本命中；文本命中不等于语义上确认的出场。</p>`+result.results.map((r,i)=>`<button class="result-row" data-result="${i}">第${r.no}章 ${esc(r.title)} · 第${r.line}行<small>${esc(r.excerpt)}</small></button>`).join('');$$('[data-result]',d).forEach(b=>b.onclick=act(async()=>{const row=result.results[+b.dataset.result];d.close();await openDoc(row.no);if(S.doc.revision!==row.revision)return toast('章节已变化，请重新查找');S.editor.dispatch({selection:{anchor:row.from,head:row.to},scrollIntoView:true});S.editor.focus();}));}$('#searchForm',d).onsubmit=act(async e=>{e.preventDefault();await run();});if(initial)await run();}
function commandPalette(){if(S.page==='write')return NovelWorkspace.palette();if(!S.book)return newBook();const d=modal('快速跳转 · 章节与资料',`<input id="jumpTerm" class="full-width" aria-label="快速跳转查找" placeholder="输入章节标题、章号或资料名"><div id="jumpResults"></div>`);function update(){const q=$('#jumpTerm').value.toLowerCase();$('#jumpResults').innerHTML=S.chapters.slice().sort((a,b)=>a.no-b.no).filter(c=>(c.no+c.title).toLowerCase().includes(q)).map(c=>`<button class="result-row" data-jump-ch="${c.no}">第${c.no}章 ${esc(c.title)}</button>`).join('')+S.usable.slice().sort((a,b)=>window.SkimanSort.compare(a.title,b.title)).filter(n=>(n.title+n.aliases.join('')).toLowerCase().includes(q)).map(n=>`<button class="result-row" data-jump-note="${n.id}">${esc(n.kind)} · ${esc(n.title)}</button>`).join('');$$('[data-jump-ch]',d).forEach(b=>b.onclick=act(async()=>{d.close();await openDoc(+b.dataset.jumpCh);}));$$('[data-jump-note]',d).forEach(b=>b.onclick=act(async()=>{d.close();await showDefinition(b.dataset.jumpNote);}));}$('#jumpTerm').oninput=update;update();$('#jumpTerm').focus();}
function runCheck(){if(!S.doc)return toast('先创建或打开章节');const doc=S.doc,text=doc.text;const diagnostics=[];for(const m of text.matchAll(/[\u3400-\u9fff][,.!?;:]/g))diagnostics.push({from:m.index+1,to:m.index+2,severity:'warning',message:'中文后出现半角标点，请确认是否有意使用'});for(const m of text.matchAll(/([\u3400-\u9fff])\1{2,}/g))diagnostics.push({from:m.index,to:m.index+m[0].length,severity:'warning',message:'连续重复三个以上汉字，请确认是否为语气或音效'});S.editor.dispatch(SkimanEditor.setDiagnostics(S.editor.state,diagnostics));$('#problems').className='';$('#problems').innerHTML=diagnostics.length?diagnostics.map((r,i)=>`<button class="problem-row" data-problem="${i}"><span class="warn">提示</span>${esc(r.message)}<small>位置${r.from+1}</small></button>`).join(''):'<div class="empty">未发现问题。</div>';$$('[data-problem]').forEach(b=>b.onclick=()=>{if(S.doc!==doc||S.doc.text!==text)return toast('正文已变化，请重新检查');const r=diagnostics[+b.dataset.problem];S.editor.dispatch({selection:{anchor:r.from,head:r.to},scrollIntoView:true});S.editor.focus();});}
async function contextPack(){
 await flush();
 if(!S.doc)return toast('先打开一章');
 const current=S.doc;
 // 发送正文使用这份预览快照。资料由服务按所选 ID 和当前工程权限重新读取。
 const chapterText=current.text;
 const ids=[...new Set([...S.context,...current.links])].filter(id=>S.usable.some(n=>n.id===id));
 const notes=await Promise.all(ids.map(id=>api(query('/api/note',{id}))));
 const context=notes.map(n=>`【${n.kind}：${n.title}；状态：${writingState(n.status)}；来源：${n.source||n.path}】\n${n.text}`).join('\n\n');
 const text=`作品：${current.book}\n章节：第${current.no}章 ${current.title}\n\n${context}\n\n【正文】\n${chapterText}`;
 const d=modal('资料上下文 · 发送前预览',`
  <p>包含当前章及 ${notes.length} 篇勾选 / 本章关联资料，共 ${text.length} 字符。可复制到其他客户端。</p>
  <textarea id="contextPreview" readonly aria-label="上下文预览">${esc(text)}</textarea>
  <div class="form-row"><label for="aiTask">要 AI 做什么</label><textarea id="aiTask" placeholder="例如：按定稿资料检查本章可能的矛盾，列位置和依据，不改正文。"></textarea></div>
  <div class="toolbar"><button id="downloadPack">导出任务资料</button><button id="copyPack">复制资料</button><button id="contextAiSettings">配置 AI API</button><button id="sendAI">发送给 AI</button></div>
  <div id="aiResult"></div>`);
 const task=$('#aiTask',d),send=$('#sendAI',d),output=$('#aiResult',d);
 $('#downloadPack',d).onclick=()=>download(current.book+'-第'+current.no+'章-资料任务.md',task.value+'\n\n'+text);
 $('#copyPack',d).onclick=act(async()=>{await navigator.clipboard.writeText(task.value+'\n\n'+text);toast('已复制任务资料');});
 $('#contextAiSettings',d).onclick=act(()=>{d.close();return openAiSettings();});
 send.onclick=act(async()=>{
  const prompt=task.value.trim();
  if(!prompt)return toast('先填写任务');
  send.disabled=true;
  try{
   const status=await api('/api/ai/status');
   if(!d.open||!send.isConnected)return;
   if(!status.enabled)return toast('创作助手 AI 已关闭');
   if(!status.hasKey)return toast('请先配置 AI API Key');
   if(!status.host)return toast('请检查创作助手的 API 服务地址');
   if(!confirm(`将预览中的正文和资料发送至 ${status.host}（${status.model}）？可能产生调用费用。`))return;
   const r=await api('/api/ai',{book:current.book,text:chapterText,notes:ids,prompt});
   if(r.error)throw new Error(r.error);
   output.innerHTML=`<h3>AI 建议</h3><pre>${esc(r.text)}</pre><button id="saveAI">另存为资料</button>`;
   $('#saveAI',output).onclick=act(async()=>{
    const n=await api('/api/note/save',{title:`第${current.no}章审阅建议`,kind:'笔记',book:current.book,aliases:[],status:'草稿',source:'AI 建议 / '+(r.model||'已配置模型'),text:r.text});
    d.close();await openNote(n.id);
   });
  }finally{send.disabled=false;}
 });
}
async function importSource(){await flush();const paths=await api('/api/sources');const d=modal('从指定资料库导入副本',`<p class="muted">来源目录只读。导入后可编辑副本，原件不变。</p><input id="sourceFilter" class="full-width" placeholder="筛选路径或文件名"><div class="source-list" id="sourceList"></div>`);function list(){const q=$('#sourceFilter').value;$('#sourceList').innerHTML=paths.filter(p=>p.includes(q)).slice(0,100).map(p=>`<button data-source="${esc(p)}">${esc(p)}</button>`).join('');$$('[data-source]').forEach(b=>b.onclick=act(async()=>{const path=b.dataset.source,source=await api(query('/api/source',{path}));const preview=modal('导入资料：'+source.title,`<form id="importForm"><div class="form-row"><label for="importTitle">副本名称</label><input id="importTitle" required maxlength="60" value="${esc(source.title.slice(0,60))}"></div><div class="form-row"><label for="importBook">所属工程</label><select id="importBook">${bookOptions(S.book,true)}</select></div><div class="form-row"><label for="importKind">资料类型</label><select id="importKind">${kindOptions()}</select></div><pre>${esc(source.text.slice(0,5000))}${source.text.length>5000?'\n（此处只预览前5000字，导入保留全文）':''}</pre><button class="primary">确认导入副本</button></form>`);$('#importForm').onsubmit=act(async e=>{e.preventDefault();const n=await api('/api/source/import',{path,title:$('#importTitle').value,book:$('#importBook').value,kind:$('#importKind').value});preview.close();await openNote(n.id);});}));}$('#sourceFilter').oninput=list;list();}
async function annotate(){if(!S.note||S.noteDirty)return toast('先保存资料再标注');const selection=window.getSelection(),root=$('#noteReading');if(!root||!selection?.rangeCount||selection.isCollapsed)return toast('先在阅读区选择文字');const range=selection.getRangeAt(0);if(!root.contains(range.commonAncestorContainer))return toast('请在当前资料内选文字');let mapped;try{mapped=MidenMarkdown.selection(root);}catch(e){return toast(e.message);}const {start,end,quote}=mapped;const note=S.note;const d=modal('划重点 / 批注',`<blockquote>${esc(quote)}</blockquote><label for="annotationText">想法（留空即划重点）</label><textarea id="annotationText"></textarea><button id="saveAnnotation" class="primary">保存标注</button>`);$('#saveAnnotation').onclick=act(async()=>{S.note=await api('/api/annotate',{id:note.id,revision:note.revision,start,end,quote,comment:$('#annotationText').value});S.noteDraft={...S.note};d.close();render();});}
async function history(){await saveDoc();if(!S.doc)return;const doc=S.doc;const rows=await api(query('/api/history',{book:doc.book,no:doc.no}));const d=modal('本章历史版本',`<p>选择历史内容查看。恢复会作为当前编辑打开，保存前仍保留磁盘版本的快照。</p><div id="historyItems">${rows.map((r,i)=>`<button class="result-row" data-history="${i}">${esc(r.id.slice(0,22))} · ${r.chars} 字</button>`).join('')||'<p>还没有修改前的历史版本。</p>'}</div><div id="historyPreview"></div>`);$$('[data-history]',d).forEach(b=>b.onclick=act(async()=>{const old=await api(query('/api/history',{book:doc.book,no:doc.no,item:rows[+b.dataset.history].id}));$('#historyPreview').innerHTML=`<pre>${esc(old.text)}</pre><button id="restoreHistory">作为当前编辑打开</button>`;$('#restoreHistory').onclick=()=>{if(S.doc!==doc)return toast('当前章节已切换');const editor=S.editor;editor.dispatch({changes:{from:0,to:editor.state.doc.length,insert:old.text}});d.close();};}));}
function bind(){
 function on(id,fn){const el=$('#'+id);if(el)el.onclick=act(fn);}
 if(S.page==='home')MidenProjectManager.bind();
 else on('newBook',newBook);
 on('newChapter',newChapter);on('searchBook',()=>searchBook());on('command',commandPalette);on('check',runCheck);on('context',contextPack);on('save',()=>saveDoc());on('focus',()=>{
  S.focus=!S.focus;
  render();
  if($('#editor')&&!$('#editor').hidden)S.editor?.focus();
 });on('library',()=>navigate('library'));on('history',history);on('createBookNote',()=>newNote(S.book));
 $$('[data-chapter],[data-tab]').forEach(b=>b.onclick=act(()=>openDoc(+(b.dataset.chapter||b.dataset.tab))));
 if($('#bookSelect'))$('#bookSelect').onchange=act(e=>selectBook(e.target.value));
 if($('#chapterTitle'))$('#chapterTitle').oninput=e=>{S.doc.title=e.target.value;S.doc.dirty=true;indicator('章节标题未保存');};
 if($('#chapterStatus'))$('#chapterStatus').onchange=e=>{S.doc.status=e.target.value;S.doc.dirty=true;indicator('章节状态未保存');};
 $$('[data-definition]').forEach(b=>b.onclick=act(()=>showDefinition(b.dataset.definition)));
 $$('[data-references]').forEach(b=>b.onclick=act(()=>searchBook(S.usable.find(n=>n.id===b.dataset.references).title)));
 $$('[data-context]').forEach(c=>c.onchange=()=>c.checked?S.context.add(c.dataset.context):S.context.delete(c.dataset.context));
 $$('[data-link]').forEach(b=>b.onclick=act(async()=>{const id=b.dataset.link;await api('/api/link',{book:S.book,no:S.doc.no,id,remove:S.doc.links.includes(id)});S.doc.links=S.doc.links.includes(id)?S.doc.links.filter(i=>i!==id):[...S.doc.links,id];render();}));
 on('exportDraft',()=>{if(S.doc)download(S.doc.book+'-第'+S.doc.no+'章-'+S.doc.title+'.md',S.doc.text);});
 on('reloadDraft',async()=>{if(!S.doc)return;if(S.doc.dirty&&!confirm('放弃当前未保存编辑并重新载入？请先导出需要保留的文字。'))return;const no=S.doc.no;clearTimeout(S.doc.timer);detachEditor();S.docs.delete(S.book+':'+no);await loadDoc(no);render();});
 on('snippet',()=>{const d=modal('新建场景工作卡',`<label for="sceneTitle">工作卡标题</label><input id="sceneTitle" class="full-width" value="场景工作卡"><textarea id="sceneText">目标：\n阻碍：\n行动：\n变化：</textarea><button id="saveScene" class="primary">保存到工程资料</button>`);$('#saveScene').onclick=act(async()=>{const note=await api('/api/note/save',{title:$('#sceneTitle').value,book:S.book,kind:'情节',aliases:[],status:'草稿',text:$('#sceneText').value});d.close();await openNote(note.id);});});
 on('newNote',()=>newNote(libraryScope()??S.book));on('firstNote',()=>newNote(libraryScope()??S.book));on('importSource',importSource);
 on('saveNote',async()=>{
  await saveNoteByUser();refreshNoteList();
  if($('#selectedNoteTitle'))$('#selectedNoteTitle').textContent=S.noteDraft.title;
 });
 function bindNoteList(){
  $$('#noteList [data-note]').forEach(b=>b.onclick=act(async()=>{
   if(await openNote(b.dataset.note,{reading:S.reading})){
    const target=$('#noteReading')||$('#noteBody');
    target?.focus({preventScroll:true});
   }
  }));
 }
 function refreshNoteList(reset=false){
  const list=$('#noteList'),scroll=$('.library-list');
  if(!list)return;
  const position=reset?0:scroll.getClientRects().length?scroll.scrollTop:libraryView.scroll;
  list.innerHTML=libraryList();bindNoteList();
  scroll.scrollTop=position;libraryView.scroll=position;
 }
 bindNoteList();
 if($('#noteFilter'))$('#noteFilter').oninput=e=>{libraryView.filter=e.target.value;refreshNoteList(true);};
 if($('#noteScope'))$('#noteScope').onchange=e=>{libraryView.scope=e.target.value;refreshNoteList(true);};
 on('backToNoteList',()=>{
  libraryView.pane='list';$('.desktop-library').dataset.libraryPane='list';
  restoreLibraryScroll();
  const active=$('#noteList [aria-current=true]');
  (active||$('#noteFilter'))?.focus({preventScroll:true});
 });
 if($('#noteBody'))$('#noteBody').value=S.noteDraft.text;
 for(const [id,key] of [['noteTitle','title'],['noteKind','kind'],['noteStatus','status'],['noteAliases','aliases'],['noteBody','text']])if($('#'+id))$('#'+id).oninput=e=>{S.noteDraft[key]=key==='aliases'?e.target.value.split(/[,，、\n]/).map(v=>v.trim()).filter(Boolean):e.target.value;S.noteDirty=true;indicator('资料未保存');};
 if($('#noteReading'))MidenMarkdown.render($('#noteReading'),S.note.text,{annotations:S.note.annotations.filter(a=>a.revision===S.note.revision),onLink:async url=>{try{const nodes=S.notes.filter(n=>n.book===S.note.book).map(n=>({path:n.path})),target=await MidenDocument.choose(MidenDocument.resolve(url,S.note.path,nodes));if(!target)return;const path=target.path||target.choices?.[0].path,note=S.notes.find(n=>n.path===path);if(!note)return toast('找不到资料');if(!await openNote(note.id,{reading:true}))return;if(target.hash)$('#noteReading')?.querySelector('[id="'+CSS.escape(target.hash)+'"]')?.scrollIntoView();}catch(e){toast(e.message);}},imageURL:url=>/^https?:\/\//i.test(url)?url:!/^([a-z][\w+.-]*:|[/\\])/i.test(url)?query('/api/note/image',{id:S.note.id,path:decodeURIComponent(url)}):null});
 on('readingMode',async()=>{if(S.noteOpening)await S.noteOpening;await saveNote();S.reading=!S.reading;render();});on('annotate',annotate);if($('#annotate'))$('#annotate').onmousedown=e=>e.preventDefault();
 on('useInBook',async()=>{await saveNote();await api('/api/link',{book:S.book,id:S.note.id});await refreshBook();toast('已用于当前工程，可触发补全并查看定义');});
 on('linkFromLibrary',async()=>{await saveNote();await api('/api/link',{book:S.book,no:S.doc.no,id:S.note.id});const doc=S.doc,chapter=await api(query('/api/chapter',{book:doc.book,no:doc.no}));doc.links=chapter.links;doc.linkedNotes=chapter.linkedNotes;await refreshBook();toast('已关联当前章节，上下文中会包含这篇资料');});
 on('excerptToDraft',async()=>{if(!S.doc)return toast('先在工作区打开目标章节');let text='';if($('#noteBody')){const ta=$('#noteBody');text=ta.value.slice(ta.selectionStart,ta.selectionEnd);}else{const sel=window.getSelection();if(sel?.rangeCount&&$('#noteReading').contains(sel.getRangeAt(0).commonAncestorContainer))text=sel.toString();}if(!text)return toast('先在资料正文中选择要摘录的文字');await navigate('write');const range=S.editor.state.selection.main;S.editor.dispatch({changes:{from:range.from,to:range.to,insert:text}});S.editor.focus();toast('已插入当前章，可撤销');});
 on('extractEntry',()=>{let text='';const ta=$('#noteBody');if(ta)text=ta.value.slice(ta.selectionStart,ta.selectionEnd);else{const sel=window.getSelection();if(sel?.rangeCount&&$('#noteReading').contains(sel.getRangeAt(0).commonAncestorContainer))text=sel.toString();}if(!text)return toast('先在资料正文选中要建立条目的内容');newNote(S.book,{title:text.length<=25?text:'新条目',text,source:S.note.path});});
 on('searchNotes',()=>{
  const book=libraryScope(),scope=book===undefined?MidenLanguage.text('library.all'):book||MidenLanguage.text('library.global');
  const dialog=modal(MidenLanguage.text('library.search'),`<p class="muted">${uiText('note.scope')} · ${esc(scope)}</p>
   <form id="noteSearchForm" class="toolbar"><label>${uiText('search.term')}<input id="noteSearchTerm" required maxlength="100"></label><button>${uiText('search.submit')}</button></form>
   <p id="noteSearchStatus" role="status"></p><div id="noteSearchResults"></div>`);
  const form=$('#noteSearchForm',dialog),input=$('#noteSearchTerm',form);
  const status=$('#noteSearchStatus',dialog),results=$('#noteSearchResults',dialog);
  let generation=0,request=null;
  function cancelSearch(){++generation;request?.abort();request=null;}
  dialog.addEventListener('close',()=>{if(!dialog.open||!form.isConnected)cancelSearch();},{once:true});
  input.oninput=()=>{cancelSearch();status.textContent='';results.replaceChildren();};
  form.onsubmit=async event=>{
   event.preventDefault();cancelSearch();
   const term=input.value.trim();if(!term)return;
   const ticket=generation;request=new AbortController();
   const current=()=>ticket===generation&&dialog.open&&form.isConnected;
   status.textContent=MidenLanguage.text('library.searching');results.replaceChildren();
   try{
    const searchScope=book===undefined?{}:book?{book}:{scope:'global'};
    const rows=await api(query('/api/note-search',{q:term,...searchScope}),undefined,{signal:request.signal});
    if(!current())return;
    status.textContent=MidenLanguage.text(rows.length?'library.results':'search.empty',{count:rows.length})+
      (rows.length===150?' · '+MidenLanguage.text('library.resultLimit'):'');
    results.innerHTML=rows.map(n=>`<button class="result-row" data-found-note="${esc(n.id)}">${esc(n.title)} · ${esc(n.book||MidenLanguage.text('library.global'))}<small>${esc(n.excerpt)}</small></button>`).join('');
    $$('[data-found-note]',results).forEach(button=>button.onclick=act(async()=>{
     dialog.close();await openNote(button.dataset.foundNote,{reading:S.reading});
    }));
   }catch(error){if(current()&&error.name!=='AbortError')status.textContent=error.message;}
  };
  input.focus();
 });
 on('deleteNote',()=>S.note&&IDEActions.remove({kind:'note',id:S.note.id},async()=>{S.note=null;S.noteDraft=null;S.noteDirty=false;libraryView.pane='list';await navigate('library');}));
 on('exportNote',()=>download(S.noteDraft.title+'.md',S.noteDraft.text));
 if(S.page==='settings'){
 $$('[data-settings-tab]').forEach(b=>b.onclick=()=>{S.settingsTab=b.dataset.settingsTab;render();});
 if($('#testAiConnection'))bindAiSettings();
 $$('[data-palette-option]').forEach(b=>b.onclick=()=>{settings.palette=b.dataset.paletteOption;applySettings();toast('已切换配色：'+b.textContent.trim());render();});
 const lang=$('#interfaceLanguage');if(lang)lang.onchange=event=>{settings.language=MidenLanguage.set(event.target.value);applyNavigationLabels();if(windowRole==='home')document.title='弥灯MIDEN · '+MidenLanguage.text('home.title');render();};
 const auto=$('#autosaveSetting');if(auto)auto.onchange=()=>{settings.autosave=auto.checked;NovelWorkspace.setAutosave(auto.checked);try{localStorage.setItem('skiman-settings',JSON.stringify(settings));}catch(_){ }toast(settings.autosave?'已开启自动保存':'已关闭自动保存（Ctrl+S 手动保存）');};
 for(const id of ['uiFont','novelFont','size','line','volume']){const el=$('#'+id);if(el)el.oninput=e=>{settings[id]=['size','line','volume'].includes(id)?+e.target.value:e.target.value;applySettings();};}
 const snd=$('#soundSetting');if(snd)snd.onchange=e=>enableSound(e.target.checked);
 const pageSound=$('#pageSound');if(pageSound)pageSound.onchange=e=>{settings.pageSound=e.target.checked;applySettings();};
 $$('[data-preview-sound]').forEach(button=>button.onclick=()=>{
  if(!settings.volume)return toast('音量为零，请调高音量再试听。');
  SkimanMedia.effect(button.dataset.previewSound,settings.volume,true);
 });
 }
}
$$('nav [data-page]').forEach(b=>{b.disabled=true;b.onclick=act(()=>navigate(b.dataset.page));});
$('.brand').onclick=act(e=>{e.preventDefault();return navigate('home');});
$('#theme').onclick=()=>{settings.theme=settings.theme==='light'?'dark':'light';applySettings();};$('#sound').onclick=()=>enableSound(!settings.sound);
document.addEventListener('click',e=>{$$('.workspace-menu[open]').forEach(menu=>{if(!menu.contains(e.target))menu.open=false;});});
document.addEventListener('keydown',e=>{if(e.isComposing||e.defaultPrevented||$('#dialog').open)return;if(e.key==='Escape')$$('.workspace-menu[open]').forEach(menu=>menu.open=false);const mod=e.ctrlKey||e.metaKey;if(mod&&e.key.toLowerCase()==='s'&&S.page==='write'){e.preventDefault();if(!document.querySelector('dialog[open]'))act(()=>NovelWorkspace.saveByUser())();return;}if(mod&&e.key.toLowerCase()==='p'){e.preventDefault();commandPalette();}if(mod&&e.shiftKey&&e.key.toLowerCase()==='f'){e.preventDefault();act(()=>searchBook())();}if(mod&&e.key.toLowerCase()==='s'&&S.page==='library'){e.preventDefault();act(async()=>{await saveNoteByUser();render();})();}});
window.addEventListener('beforeunload',e=>{if(NovelWorkspace.hasUnsaved()||[...S.docs.values()].some(d=>d.dirty)||S.noteDirty){e.preventDefault();e.returnValue='';}});
window.skimanHasUnsaved=()=>NovelWorkspace.hasUnsaved()||[...S.docs.values()].some(d=>d.dirty||d.saving)||S.noteDirty||Boolean(S.noteSaving);
window.skimanSaveAndClose=async()=>{try{NovelWorkspace.saveSession();await NovelWorkspace.flush(true);await flush();if(!window.skimanHasUnsaved()&&window.pywebview)await window.pywebview.api.close_saved();}catch(error){reportActionError(error);}};
(async()=>{const data=await api('/api/bootstrap');S.token=data.token;S.books=data.books;S.dataRoot=data.dataRoot||'';S.examples=data.examples||[];configureWindow();SkimanMedia.init();S.book=boundScope?.book||data.books[0]?.name||'';try{const saved=JSON.parse(localStorage.getItem('skiman-ws-session')||'null');if(!boundScope&&saved&&saved.book&&data.books.some(b=>b.name===saved.book)){S.book=saved.book;S.restoreWrite=saved.page==='write';}}catch(_){}if(windowRole==='project'){if(boundScope.root)await NovelWorkspace.openRoot(boundScope.root,true);else await selectBook(boundScope.book);
 MidenWorkspaceSession.holdOpen(NovelWorkspace.info()?.root);
 if(NovelWorkspace.current()?.resourceType==='chapter'&&!$('#editor')?.hidden)S.editor?.focus();}else{await refreshBook();await navigate(windowRole==='home'?'home':(location.hash==='#write'||windowParams.get('mobile')==='1'&&S.restoreWrite)?'write':'home');}})().catch(error=>{$('#view').innerHTML=`<div class="page danger-box">无法连接本地工作区：${esc(error.message)}。请使用弥灯MIDEN启动器打开。</div>`;}).finally(()=>{$$('nav [data-page]').forEach(b=>b.disabled=false);});

window.addEventListener('storage',event=>{
 if(event.key===MidenWorkspaceSession.recentKey&&S.page==='home'&&!$('#dialog').open){
  const filter=$('#projectFilter');
  if(!filter?.value&&document.activeElement!==filter&&!$('.project-manager details[open]'))render();
 }
 if(event.key==='miden-books-changed'&&windowRole==='home')MidenProjectManager.refreshBooks();
});
