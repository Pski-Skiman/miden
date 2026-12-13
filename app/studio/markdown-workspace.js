'use strict';
window.MidenDocument=(()=>{
 const ws=()=>NovelWorkspace;
 // 以当前文档目录解析 Markdown 链接，匹配候选文件后交给工作区打开。
 function resolve(url,path,nodes){
  const [file,hash='']=decodeURIComponent(url).split('#');
  if(/^[a-z][\w+.-]*:|^[/\\]/i.test(file))throw Error('不支持的链接协议或绝对路径');
  if(!file)return {path,hash};
  const parts=path.split('/').slice(0,-1);for(const bit of file.replaceAll('\\','/').split('/')){if(bit==='..'){if(!parts.length)throw Error('链接超出当前工程');parts.pop();}else if(bit&&bit!=='.')parts.push(bit);}
  const relative=parts.join('/'),all=nodes.filter(n=>!n.directory);
  const exact=all.find(n=>n.path===relative||n.path===relative+'.md');if(exact)return {path:exact.path,hash};
  if(file.includes('/'))throw Error('找不到文件：'+file);
  const choices=all.filter(n=>n.path.split('/').at(-1).replace(/\.md$/i,'')===file.replace(/\.md$/i,''));
  if(!choices.length)throw Error('找不到文件：'+file);return {choices,hash};
 }
 async function choose(result){if(!result.choices)return result;const d=modal('选择链接文件',result.choices.map((n,i)=>`<button class="result-row" data-md-choice="${i}">${esc(n.path)}</button>`).join(''));return new Promise(resolve=>{d.addEventListener('close',()=>resolve(null),{once:true});d.querySelectorAll('[data-md-choice]').forEach(b=>b.onclick=()=>{resolve({path:result.choices[+b.dataset.mdChoice].path,hash:result.hash});d.close();});});}
 async function navigate(url,path=ws().current()?.path){try{
  const scope=JSON.stringify(ws().scope()),target=await choose(resolve(url,path,ws().info().nodes));if(!target||scope!==JSON.stringify(ws().scope()))return;
  await ws().open(target.path);if(target.hash){const doc=ws().current(),h=MidenMarkdown.headings(doc.text).find(h=>h.id===target.hash||h.label===target.hash);if(!h)throw Error('找不到标题：'+target.hash);const ed=ws().editor();ed.dispatch({selection:{anchor:h.from},scrollIntoView:true});ed.focus();const read=document.querySelector('#markdownReading');if(read&&!read.hidden)read.querySelector('[id="'+CSS.escape(h.id)+'"]')?.scrollIntoView({block:'start'});}
 }catch(e){toast(e.message);}}
 function imageURL(url,path,scope){if(/^https?:\/\//i.test(url))return url;try{const target=resolve(url,path,[{path:normalizeImage(url,path)}]);return query('/api/w/image',{...scope,path:target.path});}catch(_){return null;}}
 function normalizeImage(url,path){const parts=path.split('/').slice(0,-1);for(const bit of decodeURIComponent(url).split('/')){if(bit==='..'){if(!parts.length)throw Error('越界');parts.pop();}else if(bit&&bit!=='.')parts.push(bit);}return parts.join('/');}
 function render(root,text,{path,scope,onLink,onTask}={}){return MidenMarkdown.render(root,text,{onLink:onLink||((url)=>navigate(url,path)),onTask,onPreview:async url=>{const target=resolve(url,path,ws().info().nodes);if(target.choices)return '存在同名文件，点击选择来源';const doc=await api(query('/api/w/doc',{...scope,path:target.path}));return target.path+'\n'+doc.text.slice(0,600);},imageURL:url=>imageURL(url,path,scope)});}
 function mount(){
  // 源码、实时预览和阅读共用同一份 Markdown 缓冲，切换时只改变编辑与渲染方式。
  const ed=ws().editor(),doc=ws().current(),bar=document.querySelector('.resource-viewbar');if(!ed||!doc||!bar)return;
  const key='miden-document-mode:'+doc.projectRoot;
  let mode=localStorage.getItem(key)||'live';
  /* 展示方式是工程级偏好：切章不回到默认；重复挂载时先清掉上一份控件，避免出现两套下拉。 */
  document.querySelectorAll('#markdownReading').forEach(el=>el.remove());
  document.querySelectorAll('#markdownMode,#markdownInsert,#toggleFormatting,[data-markdown-backlinks]').forEach(el=>el.remove());
  const select=document.createElement('select');select.id='markdownMode';select.setAttribute('aria-label','文档模式');select.innerHTML='<option value="source">Markdown 原文</option><option value="live">编辑</option><option value="read">阅读</option>';bar.append(select);
  const tools=document.createElement('select');tools.id='markdownInsert';tools.setAttribute('aria-label','插入Markdown');tools.innerHTML='<option value="">插入…</option>'+['标题','列表','引用','链接','图片','表格','图表','任务','表格加行','表格加列'].map(x=>`<option>${x}</option>`).join('');bar.append(tools);
  const read=document.createElement('article');read.id='markdownReading';read.tabIndex=0;read.hidden=true;const editorHost=document.querySelector('#editor');if(editorHost)editorHost.after(read);
  // 格式栏偏好独立于阅读模式，阅读时暂时隐藏。
  const ribbon=document.querySelector('#formatBarHost');
  const toggle=document.createElement('button');
  toggle.id='toggleFormatting';
  toggle.setAttribute('aria-controls','formatBarHost');
  const preference='miden-format-collapsed';
  let collapsed=localStorage.getItem(preference)==='1';
  function updateFormatting(){
    toggle.hidden=mode==='read';
    toggle.textContent=collapsed?'展开格式栏':'收起格式栏';
    toggle.setAttribute('aria-expanded',String(!collapsed));
    if(ribbon)ribbon.hidden=mode==='read'||collapsed;
  }
  toggle.onclick=()=>{
    collapsed=!collapsed;
    updateFormatting();
    try{localStorage.setItem(preference,collapsed?'1':'0');}catch(_){toast('格式栏设置未能保留');}
    ed.focus();
  };
  bar.append(toggle);
  let applied=null;
  function show(){select.value=mode;if(applied!==mode){ed.setMarkdownMode?.(mode==='source'?'source':'live');applied=mode;}const editorEl=document.querySelector('#editor');if(editorEl)editorEl.hidden=mode==='read';read.hidden=mode!=='read';updateFormatting();tools.hidden=mode==='read';if(mode==='read'){
    render(read,doc.text,{path:doc.path,scope:doc.scope,onTask:(at,checked)=>{ed.dispatch({changes:{from:at,to:at+1,insert:checked?'x':' '},userEvent:'input.task'});show();}});
    const details=document.createElement('details');details.className='md-toc';const summary=document.createElement('summary');summary.textContent='文档目录';details.append(summary);for(const h of MidenMarkdown.headings(doc.text)){const b=document.createElement('button');b.textContent=h.label;b.style.marginLeft=(h.depth-1)*10+'px';b.onclick=()=>read.querySelector('[id="'+CSS.escape(h.id)+'"]')?.scrollIntoView({block:'start'});details.append(b);}read.prepend(details);read.scrollTop=doc.position?.readScroll||0;read.onscroll=()=>{doc.position={...doc.position,readScroll:read.scrollTop};};
  }else requestAnimationFrame(()=>{try{ed.requestMeasure?.();}catch(_){}});}
  select.onchange=()=>{mode=select.value;localStorage.setItem(key,mode);show();};
  tools.onchange=()=>{const action=tools.value;tools.value='';if(!action)return;const snippets={'标题':'\n## 标题\n','列表':'\n- 条目\n','引用':'\n> 引用\n','链接':'[显示文字](文件.md#标题)','图片':'![说明](附件/图片.png)','表格':'\n| 列一 | 列二 |\n| --- | --- |\n|  |  |\n','图表':'\n```mermaid\nflowchart LR\n  A[开始] --> B[结果]\n```\n','任务':'\n- [ ] 待办\n'};
   if(snippets[action]){ed.insertText(snippets[action]);return;}
   const pos=ed.state.selection.main.head,tree=MidenMarkdown.parse(doc.text),table=tree.children.find(n=>n.type==='table'&&n.position.start.offset<=pos&&n.position.end.offset>=pos);if(!table)return toast('先把光标放在Markdown表格中');
   if(action==='表格加行'){const at=table.position.end.offset;ed.dispatch({changes:{from:at,insert:'\n|'+table.children[0].children.map(()=>'  |').join('')},userEvent:'input.table'});}else{const start=ed.state.doc.lineAt(table.position.start.offset).number,end=ed.state.doc.lineAt(table.position.end.offset).number;ed.dispatch({changes:Array.from({length:end-start+1},(_,i)=>{const l=ed.state.doc.line(start+i);return {from:l.to,insert:(l.text.trimEnd().endsWith('|')?'':' |')+(i===1?' --- |':'  |')};}),userEvent:'input.table'});}
  };
  ed.dom.addEventListener('click',e=>{if(!e.ctrlKey&&!e.metaKey)return;const at=ed.posAtCoords({x:e.clientX,y:e.clientY});if(at==null)return;const line=ed.state.doc.lineAt(at);const m=[...line.text.matchAll(/\[\[([^\]]+)\]\]|\[[^\]]*\]\(([^)]+)\)/g)].find(m=>line.from+m.index<=at&&line.from+m.index+m[0].length>=at);if(m)navigate((m[1]||m[2]).split('|')[0],doc.path);});
  const back=document.createElement('button');back.textContent='引用本文的文件';back.dataset.markdownBacklinks='1';bar.append(back);back.onclick=async()=>{const scope=JSON.stringify(ws().scope()),current=doc.path,rows=[];back.disabled=true;try{await ws().flush();for(const n of ws().info().nodes.filter(n=>!n.directory&&n.path.endsWith('.md')&&n.path!==current)){const d=await api(query('/api/w/doc',{...doc.scope,path:n.path}));if(scope!==JSON.stringify(ws().scope()))return;for(const link of MidenMarkdown.links(d.text)){try{const target=resolve(link,n.path,ws().info().nodes);if(target.path===current)rows.push(n.path);}catch(_){}}}const d=modal('显式反向链接',rows.length? [...new Set(rows)].map((p,i)=>`<button data-md-back="${i}">${esc(p)}</button>`).join(''):'暂无指向此文件的明确链接');d.querySelectorAll('[data-md-back]').forEach(b=>b.onclick=()=>{d.close();ws().open([...new Set(rows)][+b.dataset.mdBack]);});}catch(e){toast(e.message);}finally{back.disabled=false;}};
  show();
 }
 return {render,mount,navigate,resolve,choose,imageURL};
})();
