'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const nodes = new Map();
const matches = [];
const opens = [];
const selections = [];
const project = {root: 'D:/A', nodes: []};
let doc = {path: '01.md', revision: 'revision-1'};
let failOpen = false;
const editor = {scrollDOM: {scrollTop: 0}, dispatch: value => selections.push(value), focus() {}};
function element() {
  const classes = new Set();
  return {isConnected: true, clientWidth: 1200, innerHTML: '', textContent: '', addEventListener() {},
    removeEventListener() {}, after() {}, focus() {}, setAttribute() {}, replaceChildren() {this.innerHTML='';},
    classList: {contains: name => classes.has(name), toggle(name, on) {if(on)classes.add(name);else classes.delete(name);}},
    style: {setProperty() {}}};
}
function select(id, parent) {
  const collection = parent?.nodes || nodes;
  if (!collection.has(id)) collection.set(id, element());
  return collection.get(id);
}

let lastDialog;
const requests = [];
const calls = {
  window: {}, document: {body: {hasAttribute: () => false}, addEventListener() {}, createElement: element},
  AbortController, innerWidth: 1200, requestAnimationFrame: fn => fn(),
  localStorage: {getItem: () => null, setItem() {}},
  $: select,
  $$: (selector, element) => {
    assert.equal(selector, '[data-mention]');
    matches.length = 0;
    for (const match of element.innerHTML.matchAll(/data-mention="(\d+)"/g)) {
      matches.push({dataset: {mention: match[1]}});
    }
    return matches;
  },
  act: fn => fn,
  esc: value => String(value).replaceAll('<', '&lt;').replaceAll('>', '&gt;'),
  query: (route, params) => ({route, params}),
  api: async ({route, params}) => {
    assert.equal(route, '/api/w/search');
    requests.push(params);
    return [{path: '02.md', from: 3, to: 5, excerpt: '她回到雾港', revision: 'revision-2'}];
  },
  modal: (title, html) => lastDialog = {title, html, nodes: new Map(), open: true,
    addEventListener() {}, removeEventListener() {}, close() {this.open = false;}},
  NovelWorkspace: {info: () => project, current: () => doc, scope: () => ({book:'A'}),
    editor: () => editor, saveSession() {},
    async open(target) {
      if (failOpen) throw new Error('File unavailable');
      opens.push(target);
      doc = {...doc, path: target};
      calls.window.MidenTools.mount();
    },
    async openSearchHit(hit, root) { opens.push({hit,root}); }},
  toast: message => {throw new Error(message);},
};
const context = vm.createContext(calls);
for (const file of ['ui-messages.js', 'ui-language.js', 'workbench-tools.js']) {
  const source = fs.readFileSync(path.join(__dirname, '..', 'app', 'studio', file), 'utf8');
  vm.runInContext(source, context, {filename: file});
  if (file === 'ui-language.js') vm.runInContext('const uiText=(key,vars)=>esc(MidenLanguage.text(key,vars));', context);
}
const tools = calls.window.MidenTools;

async function check() {
  await tools.mentions({title: '雾港', aliases: ['旧港', '旧港']});
  assert.deepEqual(requests.map(request => request.q), ['雾港', '旧港']);
  assert(requests.every(request => request.book === 'A' && request.manuscript === 1));
  assert.equal(matches.length, 1);
  assert.match(select('#mentionResults', lastDialog).innerHTML, /1 处提及/);
  await matches[0].onclick();
  assert.equal(opens[0].root, project.root);
  assert.equal(opens[0].hit.revision, 'revision-2');
  assert.equal(lastDialog.open, false);

  tools.mount();
  const workspace=select('.novel-workspace');
  assert.equal(workspace.classList.contains('compact-panes'),false);
  workspace.clientWidth=780;
  tools.layout();
  assert.equal(workspace.classList.contains('compact-panes'),true);
  assert.equal(workspace.classList.contains('hide-tree'),true);
  select('#toggle-tree').onclick();
  assert.equal(workspace.classList.contains('hide-tree'),false);
  select('#toggle-inspector').onclick();
  assert.equal(workspace.classList.contains('hide-tree'),true);
  assert.equal(workspace.classList.contains('hide-inspector'),false);
  tools.rememberSearchPosition(doc.path, {anchor: 5, head: 8, scroll: 53}, doc.revision);
  await select('#navigateBack').onclick();
  assert.deepEqual(JSON.parse(JSON.stringify(selections)), [{selection: {anchor: 5, head: 8}}]);
  assert.equal(editor.scrollDOM.scrollTop, 53);
  assert.equal(select('#navigateBack').disabled, true);

  doc = {path: '02.md', revision: 'revision-2'};
  tools.mount();
  failOpen = true;
  await assert.rejects(select('#navigateBack').onclick(), /File unavailable/);
  assert.equal(select('#navigateBack').disabled, false);
  failOpen = false;
  await select('#navigateBack').onclick();
  assert.equal(opens.at(-1), '01.md');

  let resolveSearch;
  calls.api = () => new Promise(resolve => {resolveSearch = resolve;});
  context.api = calls.api;
  const pending = tools.mentions({title: '雾港'});
  const oldDialog = lastDialog;
  project.root = 'D:/B';
  resolveSearch([{path: '02.md', from: 0, to: 2, excerpt: '雾港', revision: 'revision-2'}]);
  await pending;
  assert.equal(select('#mentionResults', oldDialog).innerHTML, '');
}

async function checkLibraryNavigation(){
  const main=fs.readFileSync(path.join(__dirname,'..','app','studio','main.js'),'utf8');
  const rows=[
    {id:'a',title:'甲资料',kind:'笔记',book:'甲工程',aliases:[],text:'甲',annotations:[]},
    {id:'b',title:'乙资料',kind:'笔记',book:'甲工程',aliases:[],text:'乙',annotations:[]},
  ];
  const S={page:'library',notes:rows,book:'甲工程'};
  const pending=new Map();
  const libraryView={filter:'乙资料',scope:'project',pane:'list'};
  let delayList, savedDraft;
  const context=vm.createContext({
    S,libraryView,windowRole:'legacy',NovelWorkspace:{waitNavigation:async()=>{},prepare:async()=>{}},
    refreshBook:async()=>{},flush:async()=>{},detachEditor(){},indicator(){},render(){},play(){},
    localStorage:{getItem:()=>null,setItem(){}},labels:{write:'写作',library:'资料库'},$:select,$$:()=>[],
    query:(route,params)=>({route,params}),
    api:request=>typeof request==='string'?(delayList?new Promise(resolve=>{delayList.resolve=resolve;}):Promise.resolve(rows)):
      new Promise(resolve=>pending.set(request.params.id,resolve)),
    saveNote:async()=>{savedDraft={...S.noteDraft};S.note=savedDraft;S.noteDirty=false;},
    esc:String,MidenLanguage:{text:key=>key},window:{SkimanSort:{compare:(a,b)=>a.localeCompare(b),sortNames:values=>values}},
  });
  vm.runInContext('let noteIntent=0,pageIntent=0;'+
    main.slice(main.indexOf('function cancelNoteOpen()'),main.indexOf('async function selectBook'))+
    main.slice(main.indexOf('function openNote('),main.indexOf('function noteMarks('))+
    main.slice(main.indexOf('function libraryScope()'),main.indexOf('function stats()')),context);
  const wait=()=>new Promise(resolve=>setImmediate(resolve));
  const older=vm.runInContext("openNote('a')",context);await wait();
  const newer=vm.runInContext("openNote('b',{reading:true})",context);await wait();
  pending.get('b')(rows[1]);assert.equal(await newer,true);
  pending.get('a')(rows[0]);assert.equal(await older,false);
  assert.equal(S.note.id,'b');assert.equal(S.reading,true);
  assert.match(vm.runInContext('libraryList()',context),/乙资料/);
  assert.doesNotMatch(vm.runInContext('libraryList()',context),/甲资料/);
  const late=vm.runInContext("openNote('a')",context);await wait();
  assert.equal(await vm.runInContext("navigate('write')",context),true);
  pending.get('a')(rows[0]);assert.equal(await late,false);
  assert.equal(S.page,'write');assert.equal(S.note.id,'b');
  const reload=vm.runInContext("openNote('b')",context);await wait();
  pending.get('b')({...rows[1],text:'磁盘更新',revision:'new'});
  assert.equal(await reload,true);
  assert.equal(S.noteDraft.text,'磁盘更新');
  delayList={};
  const switching=vm.runInContext("openNote('a')",context);await wait();
  pending.get('a')(rows[0]);await wait();
  assert.equal(typeof delayList.resolve,'function');
  S.noteDraft.text='加载列表期间的新输入';S.noteDirty=true;
  delayList.resolve(rows);
  assert.equal(await switching,true);
  assert.equal(savedDraft.id,'b');
  assert.equal(savedDraft.text,'加载列表期间的新输入');
  assert.equal(S.note.id,'a');
}

async function checkBookPreview(){
  const local=new Map(),previewPending=new Map(),searchPending=new Map(),edits=[];
  const parts=['甲.md','乙.md'].map(path=>Object.assign(element(),{dataset:{libraryPath:path},removeAttribute(){}}));
  const get=id=>{
    if(!local.has(id))local.set(id,Object.assign(element(),{value:'',disabled:true,getClientRects:()=>[]}));
    return local.get(id);
  };
  const panel=get('.book-library');
  Object.assign(panel,{dataset:{},querySelector:get,querySelectorAll:()=>parts});
  get('#bookLibraryKind').value='all';
  const dialog={querySelector:()=>panel,open:true,classList:{add(){}},addEventListener(){},close(){this.open=false;}};
  const context=vm.createContext({
    AbortController,modal:()=>dialog,esc:String,MidenLanguage:{text:key=>key},act:fn=>fn,query:(route,params)=>({route,params}),
    api:({route,params})=>new Promise((resolve,reject)=>(route==='/api/w/doc'?previewPending:searchPending).set(params.path||params.q,{resolve,reject})),
    MidenDocument:{render(target,text){target.innerHTML=text;}},
    library:{scope:{root:'D:/甲'},info:{nodes:parts.map(node=>({path:node.dataset.libraryPath,name:node.dataset.libraryPath,resourceType:'note'}))},
      getDraft:()=>null,onEdit:path=>edits.push(path)},
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname,'..','app','studio','book-library.js'),'utf8'),context);
  vm.runInContext('SkimanBookLibrary.open(library)',context);
  const first=parts[0].onclick();
  previewPending.get('甲.md').resolve({path:'甲.md',title:'甲',text:'甲原文',meta:{},revision:'r1'});
  await first;assert.equal(get('#bookLibraryEdit').disabled,false);
  const second=parts[1].onclick();
  assert.equal(get('#bookLibraryEdit').disabled,true);
  previewPending.get('乙.md').reject(Error('文件已移走'));
  await second;
  assert.match(get('#bookLibraryStatus').textContent,/读取失败/);
  assert.equal(get('#bookLibraryCopy').disabled,true);
  await get('#bookLibraryEdit').onclick();assert.deepEqual(edits,[]);
  const input=get('#bookLibraryQuery');input.value='旧词';
  const search=get('#bookLibrarySearch').onsubmit({preventDefault(){}});
  input.value='乙';input.oninput();
  searchPending.get('旧词').resolve([{path:'甲.md',from:0,excerpt:'旧命中'}]);await search;
  assert.doesNotMatch(get('#bookLibraryList').innerHTML,/旧命中/);
  assert.match(get('#bookLibraryList').innerHTML,/乙/);
}

function checkSidebarViews(){
  const source=fs.readFileSync(path.join(__dirname,'..','app','studio','workspace.js'),'utf8');
  const files=[
    {path:'正文',name:'正文',directory:true},
    {path:'正文/先写.md',name:'先写.md',type:'章节',manuscriptOrder:1},
    {path:'正文/后写.md',name:'后写.md',type:'章节',manuscriptOrder:0},
    {path:'字表.md',name:'字表.md',type:'设定'},
  ];
  const W={info:{root:'D:/甲',nodes:files},collapsed:new Set(),current:files[1]};
  const storage=new Map();
  const context=vm.createContext({
    W,esc:String,uiText:String,window:{SkimanSort:{compare:(a,b)=>a.localeCompare(b)}},SkimanMedia:{icon:()=>''},
    localStorage:{getItem:key=>storage.get(key)||null,setItem:(key,value)=>storage.set(key,value)},
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname,'..','app','studio','workspace-session.js'),'utf8'),context);
  vm.runInContext('let treeScrollTop=0;'+
    source.slice(source.indexOf(' const cleanTitle='),source.indexOf(' function bindTreeScroll()'))+
    source.slice(source.indexOf(' function resourceName('),source.indexOf(' function tabsHTML()')),context);
  vm.runInContext('readTreeState()',context);
  const directory=vm.runInContext('treeHTML()',context);
  assert.match(directory,/data-folder="正文"/);
  assert.match(directory,/字表/);
  assert.doesNotMatch(directory,/data-order-resource/);
  W.directoryView='manuscript';W.inspectorView='references';W.filter='写';
  vm.runInContext('saveSidebarViews()',context);
  const order=vm.runInContext('treeHTML()',context);
  assert.doesNotMatch(order,/字表|data-folder/);
  assert(order.indexOf('后写')<order.indexOf('先写'));
  W.info={root:'D:/乙',nodes:files};vm.runInContext('readTreeState()',context);
  assert.equal(W.directoryView,'files');assert.equal(W.filter,'');
  W.info={root:'D:/甲',nodes:files};vm.runInContext('readTreeState()',context);
  assert.equal(W.directoryView,'manuscript');assert.equal(W.inspectorView,'references');assert.equal(W.filter,'写');
}

check().then(checkLibraryNavigation).then(checkBookPreview).then(checkSidebarViews)
  .then(() => console.log('Reference navigation, library requests, and project sidebar checks passed.'))
  .catch(error => {console.error(error); process.exitCode=1;});
