'use strict';
// Book-scoped, read-on-demand references. Closing cancels active queries.
const SkimanBookLibrary=(()=>{
 function open({scope,info,getDraft,onEdit,onLocate}){
  const omitted=new Set(['chapter','scene','synopsis','outline','template']);
  const nodes=info.nodes.filter(n=>!n.directory&&n.path.toLowerCase().endsWith('.md')&&!omitted.has(n.resourceType));
  const title=n=>n.title||n.name.slice(0,-3);
  const reference=n=>n.resourceType==='note'||n.path.startsWith('参考资料/');
  const dialog=modal(MidenLanguage.text('project.library'),`<div class="book-library" data-pane="list">
   <aside><p class="muted book-library-scope">${esc(info.name||scope.book||'当前工程')}</p>
    <form id="bookLibrarySearch"><label class="sr-only" for="bookLibraryQuery">资料关键词</label><input id="bookLibraryQuery" maxlength="200" placeholder="筛选名称或查找正文"><button class="primary">全文查找</button></form>
    <label class="sr-only" for="bookLibraryKind">资料范围</label><select id="bookLibraryKind"><option value="all">当前工程全部资料</option><option value="reference">参考资料</option><option value="setting">设定与人物</option></select>
    <p class="muted" id="bookLibrarySearchStatus" role="status"></p><div id="bookLibraryList"></div>
   </aside><section class="book-library-preview" aria-labelledby="bookLibraryTitle">
    <div class="toolbar"><button id="bookLibraryBack">返回列表</button><h3 id="bookLibraryTitle">选择资料阅读</h3></div>
    <div class="toolbar"><button id="bookLibraryEdit" disabled>在编辑器打开</button><button id="bookLibraryLocate" hidden>定位命中</button><button id="bookLibraryCopy" disabled>复制出处</button><button id="bookLibraryRetry" hidden>重试</button></div>
    <p class="muted" id="bookLibraryStatus" role="status"></p><article id="bookLibraryText" tabindex="0"></article>
    <details><summary>来源与文件位置</summary><p class="file-status" id="bookLibrarySource"></p></details>
   </section></div>`);
  dialog.classList.add('book-library-dialog');
  const panel=dialog.querySelector('.book-library'),q=s=>panel.querySelector(s);
  let closed=false,selected=null,targetPath='',previewRequest=null,searchRequest=null,searchResults=null;

  function markTarget(){
   for(const item of panel.querySelectorAll('[data-library-path]')){
    const current=item.dataset.libraryPath===targetPath;
    item.classList.toggle('current',current);
    if(current)item.setAttribute('aria-current','true');else item.removeAttribute('aria-current');
   }
  }
  function matchingHit(){
   const hit=selected&&searchResults?.get(selected.path)?.first;
   return hit&&hit.revision===selected.revision&&!getDraft(selected.path)?hit:null;
  }
  function syncActions(){
   q('#bookLibraryEdit').disabled=q('#bookLibraryCopy').disabled=!selected;
   q('#bookLibraryLocate').hidden=!onLocate||!matchingHit();
  }
  function list(){
   const kind=q('#bookLibraryKind').value,term=q('#bookLibraryQuery').value.trim().toLowerCase();
   const shown=nodes.filter(n=>(kind==='all'||(kind==='reference'?reference(n):!reference(n)))&&
    (!term||(searchResults?searchResults.has(n.path):[title(n),n.type,n.path].join(' ').toLowerCase().includes(term))));
   const counts=new Map();
   for(const n of shown)counts.set(title(n),(counts.get(title(n))||0)+1);
   q('#bookLibraryList').innerHTML=shown.map(n=>{
    const hit=searchResults?.get(n.path)?.first;
    return `<button data-library-path="${esc(n.path)}"><strong>${esc(title(n))}</strong>${counts.get(title(n))>1?`<small>${esc(n.path)}</small>`:''}${hit?`<span>${esc(hit.excerpt)}</span>`:''}</button>`;
   }).join('')||'<p class="muted">没有匹配的资料。</p>';
   markTarget();
   for(const b of panel.querySelectorAll('[data-library-path]'))b.onclick=()=>preview(b.dataset.libraryPath,true);
   if(searchResults){
    const hits=shown.reduce((count,n)=>count+searchResults.get(n.path).count,0);
    q('#bookLibrarySearchStatus').textContent=`${shown.length} 份资料 · ${hits} 处命中（最多返回 200 处）`;
   }
   syncActions();
  }
  async function preview(path,showPane=false){
   const node=nodes.find(n=>n.path===path);
   if(!node)return false;
   previewRequest?.abort();const request=previewRequest=new AbortController();
   const current=()=>!closed&&panel.isConnected&&!request.signal.aborted&&request===previewRequest;
   targetPath=path;selected=null;syncActions();markTarget();
   if(showPane)panel.dataset.pane='preview';
   q('#bookLibraryTitle').textContent=title(node);
   q('#bookLibraryStatus').textContent='正在读取…';
   q('#bookLibraryText').replaceChildren();
   q('#bookLibrarySource').textContent='';
   q('#bookLibraryRetry').hidden=true;
   try{
    const data=getDraft(path)||await api(query('/api/w/doc',{...scope,path}),undefined,{signal:request.signal});
    if(!current())return false;
    MidenDocument.render(q('#bookLibraryText'),data.text,{path:data.path,scope,onLink:async url=>{
     try{
      if(!current())return;
      const target=MidenDocument.resolve(url,data.path,nodes);
      if(target.choices){dialog.close();await onEdit(data.path);return MidenDocument.navigate(url,data.path);}
      if(await preview(target.path)&&targetPath===target.path&&target.hash)q('#bookLibraryText').querySelector('[id="'+CSS.escape(target.hash)+'"]')?.scrollIntoView({block:'nearest'});
     }catch(error){toast(error.message);}
    }});
    selected=data;q('#bookLibraryTitle').textContent=data.title;
    q('#bookLibrarySource').textContent=path+'\n'+(data.meta['来源']||'工程工作文件');
    const status=reference(node)?'参考资料':'作品资料 · '+writingState(data.meta['状态']);
    q('#bookLibraryStatus').textContent=status+(searchResults?.has(path)&&!matchingHit()?' · 文档已变化，请重新查找后定位。':'');
    syncActions();q('#bookLibraryText').scrollTop=0;
    if(showPane&&q('#bookLibraryBack').getClientRects().length)q('#bookLibraryText').focus({preventScroll:true});
    return true;
   }catch(error){
    if(current()&&error.name!=='AbortError'){
     q('#bookLibraryStatus').textContent='读取失败：'+error.message;
     q('#bookLibraryRetry').hidden=false;
     if(showPane&&q('#bookLibraryBack').getClientRects().length)q('#bookLibraryRetry').focus();
    }
    return false;
   }
  }
  function clearSearch(){
   searchRequest?.abort();searchRequest=null;searchResults=null;
   q('#bookLibrarySearchStatus').textContent='';
  }
  q('#bookLibraryQuery').oninput=()=>{clearSearch();list();};
  q('#bookLibraryKind').onchange=list;
  q('#bookLibrarySearch').onsubmit=async e=>{
   e.preventDefault();clearSearch();list();
   const term=q('#bookLibraryQuery').value.trim();if(!term)return;
   const request=searchRequest=new AbortController();
   const current=()=>!closed&&panel.isConnected&&!request.signal.aborted&&request===searchRequest;
   q('#bookLibrarySearchStatus').textContent='正在检索工程资料…';
   try{
    const matches=await api(query('/api/w/search',{...scope,q:term,library:1}),undefined,{signal:request.signal});
    if(!current())return;
    searchResults=new Map();
    for(const match of matches){
     const existing=searchResults.get(match.path);
     if(existing)existing.count++;
     else searchResults.set(match.path,{first:match,count:1});
    }
    list();
   }catch(error){if(error.name!=='AbortError'&&current())q('#bookLibrarySearchStatus').textContent='检索失败：'+error.message;}
  };
  q('#bookLibraryBack').onclick=()=>{
   panel.dataset.pane='list';
   (q('[aria-current=true]')||q('#bookLibraryQuery')).focus({preventScroll:true});
  };
  q('#bookLibraryRetry').onclick=()=>preview(targetPath,true);
  q('#bookLibraryEdit').onclick=act(async()=>{if(selected){const path=selected.path;dialog.close();await onEdit(path);}});
  q('#bookLibraryLocate').onclick=act(async()=>{const hit=matchingHit();if(hit&&onLocate){dialog.close();await onLocate(hit);}});
  q('#bookLibraryCopy').onclick=act(async()=>{if(selected){await navigator.clipboard.writeText(selected.path+'\n来源：'+(selected.meta['来源']||'工程工作文件'));toast('已复制资料出处');}});
  function cleanup(){
   if(dialog.open&&panel.isConnected)return;
   closed=true;previewRequest?.abort();clearSearch();dialog.removeEventListener('close',cleanup);
   if(dialog.contains(panel)){dialog.classList.remove('book-library-dialog');dialog.replaceChildren();}
  }
  dialog.addEventListener('close',cleanup);
  list();q('#bookLibraryQuery').focus();
 }
 return {open};
})();
