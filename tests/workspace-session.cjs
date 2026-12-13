'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const storage = new Map();
const localStorage = {
  getItem(key) { return storage.get(key) ?? null; },
  setItem(key, value) { storage.set(key, String(value)); }
};
const context = vm.createContext({localStorage});
for (const file of ['ui-messages.js', 'ui-language.js', 'workspace-session.js']) {
  const source = fs.readFileSync(path.join(__dirname, '..', 'app', 'studio', file), 'utf8');
  vm.runInContext(source, context, {filename: file});
}
const evaluate = source => vm.runInContext(source, context);
const copy = source => JSON.parse(JSON.stringify(evaluate(source)));

assert.equal(evaluate("MidenLanguage.text('home.new')"), '新建作品');
assert.equal(evaluate("MidenLanguage.set('en'); MidenLanguage.text('home.new')"), 'New project');
assert.equal(evaluate("MidenLanguage.text('save.unsaved', {title: '雾港 <2>'})"), 'Unsaved · 雾港 <2>');
assert.equal(evaluate("delete MidenMessages.en['home.new']; MidenLanguage.text('home.new')"), '新建作品');
assert.equal(evaluate("MidenLanguage.set('unsupported')"), 'zh-CN');

const root = 'C:/workspace/作品/雾港';
const active = '04_正文/第002章_灯下.md';
storage.set('miden-session:' + root.toLowerCase(), JSON.stringify({
  version: 2, active, docs: [{path: active, position: {anchor: 6}, draft: null}]
}));
storage.set('skiman-ws-session', JSON.stringify({book: '雾港', page: 'write'}));
assert.deepEqual(copy("MidenWorkspaceSession.recent([{name:'雾港'}], 'C:/workspace')"),
  {scope: {book: '雾港'}, name: '雾港', title: '第002章_灯下'});
assert.equal(evaluate("MidenWorkspaceSession.recent([], 'C:/workspace')"), null);
assert.equal(evaluate("MidenWorkspaceSession.read('c:\\\\workspace\\\\作品\\\\雾港').docs[0].position.anchor"), 6);

evaluate(`MidenWorkspaceSession.write('C:/workspace/作品/雾港', '章.md', [
  {projectRoot:'C:/workspace/作品/雾港', path:'章.md', position:{anchor:11}, dirty:true,
   text:'未保存草稿', revision:'old', metadata:{'状态':'草稿'}},
  {projectRoot:'C:/workspace/作品/另一工程', path:'另一章.md', dirty:true, text:'另一份内容'}
])`);
assert.deepEqual(copy("MidenWorkspaceSession.read('C:/workspace/作品/雾港').docs"), [{
  path: '章.md', position: {anchor: 11}, draft: {text: '未保存草稿', revision: 'old', metadata: {'状态': '草稿'}}
}]);

evaluate("MidenWorkspaceSession.remember({book:'雾港'}, '雾港', {path:'章.md',title:'旧标题'});"
  + "MidenWorkspaceSession.remember({root:'D:/外部工程'}, '外部工程', {path:'正文.md',title:'外部正文'})");
assert.deepEqual(copy("MidenWorkspaceSession.recent([{name:'雾港'}], 'C:/workspace')"),
  {scope: {root: 'D:/外部工程'}, name: '外部工程', title: '外部正文'});

async function checkWorkspaceSave() {
  Object.assign(context, {
    window: {addEventListener() {}},
    document: {addEventListener() {}},
    indicator() {}, clearTimeout,
  });
  const source = fs.readFileSync(path.join(__dirname, '..', 'app', 'studio', 'workspace.js'), 'utf8');
  vm.runInContext(source, context, {filename: 'workspace.js'});
  const pending = [];
  context.api = (url, data) => {
    assert.equal(url, '/api/w/save');
    return new Promise((resolve, reject) => pending.push({data, resolve, reject}));
  };
  const doc = context.doc = {scope: {book: '雾港'}, path: '正文.md', text: '初稿', version: 1,
    title: '正文', metadata: {}, revision: 'old', dirty: true};
  const saving = evaluate('NovelWorkspace.save(doc, true)');
  assert.equal(pending[0].data.text, '初稿');
  doc.text = '保存过程中增加的内容';
  doc.version++;
  pending[0].resolve({revision: 'first'});
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(doc.dirty, true);
  assert.equal(pending[1].data.revision, 'first');
  assert.equal(pending[1].data.text, doc.text);
  pending[1].resolve({revision: 'second', title: doc.title, meta: {}});
  await saving;
  assert.equal(doc.dirty, false);

  doc.dirty = true;
  const conflicted = evaluate('NovelWorkspace.save(doc, true)');
  pending[2].reject(Object.assign(new Error('Version conflict'), {code: 409, errorCode: 'stale_document'}));
  await assert.rejects(conflicted, error => error.code === 409 && error.workspaceDocument === doc);
  assert.equal(doc.dirty, true);
  assert.equal(doc.revision, 'second');
  assert.equal(doc.text, '保存过程中增加的内容');
  const occupied = evaluate('NovelWorkspace.save(doc, true)');
  pending[3].reject(Object.assign(new Error('Target already exists'), {code: 409}));
  await assert.rejects(occupied, error => error.code === 409 && !error.workspaceDocument);
  assert.equal(doc.conflict, false);

  context.S = {book: '雾港', docs: new Map()};
  context.query = (url, params) => url + '?' + new URLSearchParams(params);
  const chapters = [{path: '第001章_雾起.md', name: '第001章_雾起.md', resourceType: 'chapter'},
    {path: '第002章_灯下.md', name: '第002章_灯下.md', resourceType: 'chapter'}];
  context.api = async url => {
    const [route, search] = url.split('?');
    if (route === '/api/w/state') return {root, name: '雾港', nodes: chapters};
    if (route === '/api/chapter') return {links: [], linkedNotes: []};
    assert.equal(route, '/api/w/doc');
    const path = new URLSearchParams(search).get('path');
    return {path, revision: 'disk', text: '磁盘：' + path, meta: {}, resourceType: 'chapter'};
  };
  const first = context.first = await evaluate('NovelWorkspace.loadChapter(1)');
  const second = await evaluate('NovelWorkspace.loadChapter(2)');
  first.text = '第一章的冲突草稿';
  first.dirty = true;
  second.text = '第二章正在编辑';
  second.dirty = true;
  assert.equal(await evaluate('NovelWorkspace.reloadDisk(first)'), true);
  assert.equal(first.text, '磁盘：' + first.path);
  assert.equal(first.dirty, false);
  assert.equal(evaluate('NovelWorkspace.current()'), second);
  assert.equal(second.text, '第二章正在编辑');
  assert.equal(second.dirty, true);
}

async function checkNoteCreationRetry() {
  const source=fs.readFileSync(path.join(__dirname,'..','app','studio','main.js'),'utf8');
  const nodes=new Map();
  function select(selector) {
    if(!nodes.has(selector))nodes.set(selector,{isConnected:true,focus() {}});
    return nodes.get(selector);
  }
  const body=select('#noteTextNew');
  const form=select('#newNoteForm');
  const dialog={open:true,classList:{add() {}},addEventListener() {},close(){this.open=false;}};
  function formData(){
    return new Map([['title','新资料'],['kind','笔记'],['book','雾港'],['text',body.value.replaceAll('\r\n','\n')]]);
  }
  const payloads=[];
  let attempts=0,release;
  const context=vm.createContext({
    S:{book:'雾港'},$ :select,esc:String,uiText:String,kindOptions:()=>'',bookOptions:()=>'',
    FormData:formData,modal:()=>dialog,flush:async()=>{},
    MidenLanguage:{text:key=>key},
    api:(_,data)=>{payloads.push(data);return new Promise(resolve=>{release=resolve;});},
    openNote:async id=>{assert.equal(id,'created');if(++attempts===1)throw new Error('打开失败');},
  });
  vm.runInContext(source.slice(source.indexOf('function newNote('),source.indexOf('function openNote(')),context);
  context.seed='\r\n带入的摘录\r\n下一行';
  vm.runInContext("newNote('雾港',{text:seed,source:'原资料.md'});",context);
  const event={preventDefault() {}};
  const pending=form.onsubmit(event);
  await form.onsubmit(event);
  assert.equal(payloads.length,1);
  assert.equal(payloads[0].text,context.seed);
  assert.equal(payloads[0].source,'原资料.md');
  release({id:'created'});
  await pending;
  assert.equal(dialog.open,true);
  assert.equal(select('#noteCreateSubmit').textContent,'note.open');
  await form.onsubmit(event);
  assert.equal(payloads.length,1);
  assert.equal(dialog.open,false);
}

checkWorkspaceSave().then(checkNoteCreationRetry).then(() => {
  console.log('Workspace sessions, document saves, and note creation retry checks passed.');
}).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
