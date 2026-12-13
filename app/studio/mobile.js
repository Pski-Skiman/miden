'use strict';
// Adapts existing controls and business functions. Never stores a parallel library.
window.MidenMobile=(()=>{
 const enabled=new URLSearchParams(location.search).get('mobile')==='1';
 if(!enabled)return null;
 document.body.dataset.mobile='true';
 const body=document.body;
 const closePanels=()=>{body.classList.remove('mobile-menu','mobile-tree','mobile-reference');updatePanels();};
 const shade=document.createElement('button');shade.className='mobile-shade';shade.hidden=true;shade.ariaLabel='关闭侧栏';shade.onclick=closePanels;body.append(shade);
 function updatePanels(){const bar=document.getElementById('mobileWorkbar');if(bar)body.style.setProperty('--mobile-drawer-top',Math.round(bar.getBoundingClientRect().bottom)+'px');shade.hidden=!['mobile-menu','mobile-tree','mobile-reference'].some(c=>body.classList.contains(c));for(const [id,cls]of [['mobileFiles','mobile-tree'],['mobileReferences','mobile-reference']])document.getElementById(id)?.setAttribute('aria-expanded',body.classList.contains(cls));}
 function panel(cls){const was=body.classList.contains(cls);closePanels();body.classList.toggle(cls,!was);updatePanels();}
 const nav=document.createElement('nav');nav.className='mobile-nav';nav.ariaLabel='手机主导航';
 const pages=[['home','compass','工程'],['write','quill','创作'],['library','book','资料'],['tools','writable_book','工具'],['more','clock','更多']];
 nav.innerHTML=pages.map(([page,icon,label])=>`<button data-mobile-page="${page}"><img src="assets/cover/${icon}.png" alt=""><span>${label}</span></button>`).join('');body.append(nav);
 nav.onclick=act(async e=>{const button=e.target.closest('[data-mobile-page]');if(!button)return;const page=button.dataset.mobilePage;if(page==='more')return panel('mobile-menu');closePanels();await navigate(page);});
 document.querySelector('.global-nav').addEventListener('click',e=>{if(e.target.closest('[data-page],.brand'))closePanels();});
 function download(value,name,mime='application/json'){const url=URL.createObjectURL(new Blob([typeof value==='string'?value:JSON.stringify(value)],{type:mime}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);}
 async function importProject(){const d=modal('带入电脑工程','<p>在电脑的创作工作区打开“手机接续”，带出工程包后在这里选择。导入会保留工程、文档身份与原始文字；不会覆盖本机已有工程。</p><input id="mobileImportFile" type="file" accept=".json,application/json"><button id="mobileImportNow" class="primary">导入工程</button><p id="mobileImportStatus" role="status"></p>');
  document.getElementById('mobileImportNow').onclick=act(async()=>{const file=document.getElementById('mobileImportFile').files[0];if(!file||file.size>16000000)throw Error('请选择16MB以内的MIDEN工程包');const packet=JSON.parse(await file.text());const result=await api('/api/mobile/import',{packet});d.close();S.books=(await api('/api/books')).books;await selectBook(result.name);toast(`已带入 ${result.documents} 份文档，可离线创作`);});}
 async function handoff(){await NovelWorkspace.flush(true);const result=await api('/api/mobile/changes',NovelWorkspace.scope());const packet=result.packet;
  if(!packet){const d=modal('带出这部作品',`<p>${esc(result.message)}</p><button id="mobileFirstBackup" class="primary">导出完整工程备份</button>`);document.getElementById('mobileFirstBackup').onclick=act(async()=>{await MidenTools.backup();d.close();});return;}
  const d=modal('带回电脑',`<p>本次有 ${packet.documents.length} 份文字修改或新章节。回到电脑后，在原工程的“手机接续”中选择修改包，预览后接回。</p><p class="muted">${esc(result.message)}</p>${result.unsupported.length?`<p class="mobile-transfer-warning">以下改动需要另存工程备份，接续包不会包含：${result.unsupported.map(esc).join('、')}</p>`:''}<button id="mobileChangesOut" class="primary">导出接续修改包</button><button id="mobileFullBackup">完整工程备份</button>`);
  document.getElementById('mobileChangesOut').onclick=()=>download(packet,packet.name+'-MIDEN手机修改.json');
  document.getElementById('mobileFullBackup').onclick=()=>{d.close();MidenTools.backup();};
 }
 function chapters(){
  const items=NovelWorkspace.info()?.nodes.filter(node=>node.resourceType==='chapter'&&!node.directory)||[];
  const current=NovelWorkspace.current()?.path;
  const dialog=modal('切换章节',`<div class="mobile-chapters">${items.map((node,index)=>`<button type="button" data-mobile-chapter="${index}" ${node.path===current?'aria-current="true"':''}>${esc(node.title||node.path)}</button>`).join('')||'<p>这部作品还没有章节。</p>'}</div><button id="mobileAllFiles" type="button">全部文件与新建</button>`);
  const list=dialog.querySelector('.mobile-chapters');
  list.onclick=act(async e=>{
   const button=e.target.closest('[data-mobile-chapter]');
   if(!button)return;
   button.disabled=true;
   try{await NovelWorkspace.open(items[Number(button.dataset.mobileChapter)].path);dialog.close();}
   finally{button.disabled=false;}
  });
  dialog.querySelector('#mobileAllFiles').onclick=()=>{dialog.close();panel('mobile-tree');};
  list.querySelector('[aria-current]')?.scrollIntoView({block:'nearest'});
 }
 let frame=0;
 function adapt(){frame=0;for(const button of nav.querySelectorAll('button')){const page=button.dataset.mobilePage;button.classList.toggle('active',page===S.page||page==='more'&&['settings','templates','stats'].includes(S.page));}
  const resume=document.getElementById('continueBook');
  if(resume&&!resume.classList.contains('mobile-resume')){
   resume.classList.add('mobile-resume','primary');
   resume.textContent='继续创作 · '+S.book;
   resume.parentElement.prepend(resume);
  }
  const home=document.getElementById('newBook');if(home&&!document.getElementById('mobileImport')){const button=document.createElement('button');button.id='mobileImport';button.textContent='从旧工程包导入';button.onclick=act(importProject);const sync=document.createElement('button');sync.id='mobileSyncHome';sync.textContent='连接电脑';sync.onclick=act(()=>MidenSync.open());home.after(sync);sync.after(button);if(window.AndroidHost?.hasLegacy()){const legacy=document.createElement('button');legacy.textContent='备份旧版草稿';legacy.onclick=()=>{const raw=AndroidHost.legacyBackup();if(!raw)return toast('旧稿读取失败，请勿清除应用数据');download(raw,'MIDEN旧版草稿备份.json');};button.after(legacy);}}
  const workspace=document.querySelector('.novel-workspace');if(workspace&&!document.getElementById('mobileWorkbar')){const bar=document.createElement('div');bar.id='mobileWorkbar';bar.className='mobile-workbar';bar.innerHTML='<button id="mobileFiles" type="button">章节</button><button id="mobileSave" type="button">保存</button><button id="mobileWritingMore" type="button" aria-haspopup="dialog">更多</button>';
   workspace.querySelector('.workspace-head').after(bar);
   bar.querySelector('#mobileFiles').onclick=chapters;
   bar.querySelector('#mobileSave').onclick=act(async e=>{
    const button=e.currentTarget,doc=NovelWorkspace.current();
    if(!doc)return toast('请先打开一章');
    button.disabled=true;
    try{await NovelWorkspace.save(doc,true);toast('已保存到本机');}
    finally{button.disabled=false;}
   });
   bar.querySelector('#mobileWritingMore').onclick=()=>{
    closePanels();
    const doc=NovelWorkspace.current();
    const tools=[['本书资料',()=>panel('mobile-reference')],['同步',()=>MidenSync.open()],['全部命令',()=>MidenTools.commands()]];
    for(const id of ['documentInfo','searchBook','check','context']){
     const action=workspace.querySelector('#'+id);
     if(action)tools.push([action.textContent,()=>action.click()]);
    }
    if(doc)tools.push(['文件历史',()=>NovelWorkspace.historyView()],['重命名 / 移动',()=>NovelWorkspace.rename()],['导出当前文件',()=>document.getElementById('exportResource')?.click()],['导出整书',()=>document.getElementById('exportBook')?.click()],['删除到回收站',()=>NovelWorkspace.removeResource(doc.path)]);
    const dialog=modal('创作工具',`<div class="mobile-chapters">${tools.map(([label])=>`<button type="button">${esc(label)}</button>`).join('')}</div>`);
    dialog.querySelectorAll('.mobile-chapters button').forEach((button,index)=>{
     button.onclick=act(()=>{dialog.close();return tools[index][1]();});
    });
   };
  }
  const handoffButton=document.getElementById('mobileHandoff');if(handoffButton){handoffButton.textContent='双端同步';handoffButton.onclick=act(()=>MidenSync.open());}updatePanels();
 }
 new MutationObserver(()=>{if(!frame)frame=requestAnimationFrame(adapt);}).observe(document.getElementById('view'),{childList:true,subtree:true});
 document.addEventListener('click',e=>{if(e.target.closest('[data-resource]'))closePanels();});
 let maxHeight=innerHeight;
 window.visualViewport?.addEventListener('resize',()=>{maxHeight=Math.max(maxHeight,innerHeight);body.classList.toggle('keyboard-open',visualViewport.height<maxHeight*.72);});
 window.addEventListener('miden-export-result',e=>toast(e.detail.message));
 // Android WebView doesn't save blob: downloads. Bridge binary chunks to SAF,
 // without giving JS access to arbitrary filesystem paths.
 if(window.AndroidHost){const click=HTMLAnchorElement.prototype.click;HTMLAnchorElement.prototype.click=function(){if(!this.download)return click.call(this);const href=this.href,name=this.download;act(async()=>{let begun=false;try{const response=await fetch(href);if(!response.ok)throw Error('无法读取导出文件');const blob=await response.blob();begun=AndroidHost.beginExport(name,blob.type);if(!begun)throw Error('请先完成上一个导出');for(let start=0;start<blob.size;start+=49152){const bytes=new Uint8Array(await blob.slice(start,start+49152).arrayBuffer());if(!AndroidHost.appendExport(btoa(String.fromCharCode(...bytes))))throw Error('导出暂存失败，原稿仍保留');}AndroidHost.completeExport(name,blob.type||'application/octet-stream');}catch(error){if(begun)AndroidHost.cancelExport();throw error;}})();};}
 async function back(){const dialog=[...document.querySelectorAll('dialog[open]')].at(-1);if(dialog){dialog.close();return;}if(!shade.hidden)return closePanels();if(S.page!=='home'){await navigate('home');return;}pause();if(window.AndroidHost)AndroidHost.background();else toast('作品保存在本机');}
 function pause(){NovelWorkspace.saveSession();}
 adapt();return {back,pause,importProject,handoff};
})();
