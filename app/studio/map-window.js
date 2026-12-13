/* 独立地图窗口：只放地图编辑器，保存直接写回工程文件。 */
'use strict';
(() => {
  const $ = s => document.querySelector(s);
  const params = new URLSearchParams(location.search);
  const book = params.get('book') || '';
  const root = params.get('root') || '';
  const path = params.get('path') || '';
  const state = { token: '', revision: '', text: '', dirty: false, timer: null, version:0, saving:null, blocked:false, draftKey:null };

  /* 地图模块依赖的全局小工具（主窗口里由 main.js 提供） */
  window.$ = selector => document.querySelector(selector);
  window.$$ = selector => [...document.querySelectorAll(selector)];
  window.esc = value => String(value == null ? '' : value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  window.toast = message => {
    let el = document.getElementById('mapwinToast');
    if (!el) { el = document.createElement('div'); el.id = 'mapwinToast'; el.className = 'toast on'; document.body.append(el); }
    el.textContent = message; el.classList.add('on');
    clearTimeout(window.toast.timer); window.toast.timer = setTimeout(() => el.classList.remove('on'), 3200);
  };
  window.modal = (title, body) => {
    const dialog = document.getElementById('mapwinDialog') || (() => {
      const d = document.createElement('dialog'); d.id = 'mapwinDialog'; document.body.append(d); return d;
    })();
    dialog.innerHTML = `<header><h2>${esc(title)}</h2><button type="button" id="mapwinDialogClose">关闭</button></header><div>${body}</div>`;
    dialog.querySelector('#mapwinDialogClose').onclick = () => dialog.close();
    dialog.showModal();
    return dialog;
  };
  window.act = fn => (...args) => { try { return Promise.resolve(fn(...args)).catch(error => toast(error.message)); } catch (error) { toast(error.message); } };

  function status(text) { const el = $('#mapwinStatus'); if (el) el.textContent = text; }
  function stamp() { const d = new Date(); return [d.getHours(), d.getMinutes(), d.getSeconds()].map(n => String(n).padStart(2, '0')).join(':'); }

  function keepDraft(){if(!state.draftKey)return;try{if(state.dirty)localStorage.setItem(state.draftKey,JSON.stringify({text:state.text,revision:state.revision}));else localStorage.removeItem(state.draftKey);}catch(_){status('恢复缓存不可用，请导出地图源文件');}}
  function exportDraft(){const u=URL.createObjectURL(new Blob([state.text],{type:'application/json'})),a=document.createElement('a');a.href=u;a.download=path.split('/').pop()+'-未保存副本.json';a.click();setTimeout(()=>URL.revokeObjectURL(u),1500);}
  function conflict(message){const d=modal('地图保存冲突',`<p>${esc(message)}</p><p>编辑已保留，磁盘版本未被覆盖。可导出源文件副本，或重载磁盘版。</p><button id="mapConflictExport">导出编辑副本</button><button id="mapConflictReload">重载磁盘版</button>`);$('#mapConflictExport').onclick=exportDraft;$('#mapConflictReload').onclick=()=>{if(!confirm('请先导出编辑副本。继续重载磁盘版？'))return;state.dirty=false;keepDraft();location.reload();};}
  async function save(manual=false){
    // 独立地图窗口维护自己的编辑缓冲，仍通过工作区保存接口比较版本和写入地图。
    clearTimeout(state.timer);if(!state.dirty)return;
    if(state.blocked&&!manual)throw Error('保存待处理，请手动重试或导出副本');
    if(state.saving){await state.saving;if(state.dirty)return save(manual);return;}
    state.blocked=false;const version=state.version,text=state.text;status('正在保存…');
    state.saving=(async()=>{
      const response=await fetch('/api/w/save',{method:'POST',headers:{'Content-Type':'application/json','X-Workspace-Token':state.token},body:JSON.stringify({...(book?{book}:{root}),path,text,revision:state.revision})});
      const data=await response.json();
      if(!response.ok){
        if(data.errorCode==='stale_document')conflict(data.error||'磁盘文件已变化');
        throw Error(data.error||'保存失败');
      }
      state.revision=data.revision;
      state.dirty=state.version!==version;
      keepDraft();
      status(state.dirty?'仍有新修改':(manual?'已保存 · ':'已自动保存 · ')+stamp());
    })().catch(error=>{state.blocked=true;keepDraft();status('保存失败 · 编辑已保留：'+error.message);throw error;}).finally(()=>{state.saving=null;});
    await state.saving;if(state.dirty)return save(manual);
  }
  window.skimanHasUnsaved=()=>state.dirty||Boolean(state.saving);
  window.skimanSaveAndClose=async()=>{try{await save(true);if(!window.skimanHasUnsaved()){if(window.pywebview)await window.pywebview.api.close_saved();else window.close();}}catch(error){toast('未关闭：'+error.message);}};
  $('#mapwinClose').onclick=window.skimanSaveAndClose;
  window.addEventListener('pagehide',keepDraft);
  async function readJson(url){
    const response=await fetch(url);
    const data=await response.json();
    if(!response.ok)throw Error(data.error||'无法读取数据');
    return data;
  }
  async function main() {
    if ((!book && !root) || !path) { status('缺少 book/root 或 path 参数'); return; }
    const boot=await readJson('/api/bootstrap');
    state.token = boot.token;
    const scope = book ? { book } : { root };
    const doc=await readJson('/api/w/doc?'+new URLSearchParams({...scope,path}));
    state.revision = doc.revision; state.text = doc.text;
    document.title = `地图 · ${doc.title} · MIDEN`;
    $('#mapwinTitle').textContent = doc.title;
    let data = JSON.parse(doc.text);
    const info=await readJson('/api/w/state?'+new URLSearchParams(scope)).catch(()=>({symbols:[],nodes:[]}));
    MidenWorkspaceSession.holdOpen(info.root);
    status('就绪');
    state.draftKey='miden-map-draft:'+(info.root||root||book)+':'+path;try{const draft=JSON.parse(localStorage.getItem(state.draftKey)||'null');if(draft){data=JSON.parse(draft.text);state.text=draft.text;state.revision=draft.revision;state.dirty=true;state.blocked=true;status('已找回未保存编辑，请核对后手动保存');}}catch(_){status('恢复草稿不可读，已载入磁盘版');}
    info.symbols = (info.symbols || []).map(s => ({ ...s, id: s.id || s.entryId, title: s.title || s.name }));
    async function previewDefinition(id) {
      const symbol = (info.symbols || []).find(item => item.id === id);
      if (!symbol) return toast('没有找到关联定义');
      let body = '';
      try {
        const source = await fetch('/api/w/doc?' + new URLSearchParams({ ...scope, path: symbol.doc })).then(r => r.json());
        const blocks = [...source.text.matchAll(/^#{2,3}\s*条目[:：]\s*(.+?)\s*$/gm)];
        const index = blocks.findIndex(block => block[1].trim() === symbol.name);
        if (index >= 0) {
          const start = blocks[index].index;
          const end = blocks[index + 1]?.index ?? source.text.length;
          body = source.text.slice(start, end).trim();
        } else {
          body = source.text.slice(0, 1200);
        }
      } catch (error) { body = ''; }
      modal('关联定义 · ' + symbol.name, `<p class="muted">${esc(symbol.type || '')} · ${esc(symbol.status || '')}</p><pre>${esc(body || symbol.description || '（无正文）')}</pre>`);
    }
    async function openLinkedMap(target) {
      if (!target) return;
      const title=target.split('/').pop();
      if(window.pywebview)await window.pywebview.api.open_map({...scope,path:target,title});
      else SkimanResourceViews.openMapWindow(scope,target,title,info.root);
    }
    SkimanResourceViews.mountMap({
      root: $('#mapwinRoot'),
      data,
      symbols: (info.symbols || []).map(s => ({ ...s, id: s.id || s.entryId, title: s.title || s.name })),
      nodes: info.nodes || [],
      onDefinition: previewDefinition,
      onOpen: openLinkedMap,
      onChange: next => {
        state.text = JSON.stringify(next, null, 2);
        state.dirty = true;
        state.version++;keepDraft();if(state.blocked){status('编辑已保留，请手动保存或处理冲突');return;}
        status('未保存 · 将自动保存…');
        clearTimeout(state.timer);
        state.timer = setTimeout(() => save(false).catch(()=>{}), 1200);
      },
    });
    $('#mapwinSave').disabled=$('#mapwinExport').disabled=false;
    $('#mapwinSave').onclick=act(()=>save(true));
    $('#mapwinExport').onclick=()=>document.querySelector('#exportMapPNG')?.click();
    document.addEventListener('keydown', e => {
      if(e.isComposing)return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save(true).catch(error=>toast(error.message)); }
    });
    window.addEventListener('beforeunload', event => {
      if (!state.dirty) return;
      event.preventDefault(); event.returnValue = '';
    });
  }

  main().catch(error => { status('载入失败：' + error.message); });
})();
