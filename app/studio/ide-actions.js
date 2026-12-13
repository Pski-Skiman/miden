'use strict';
const IDEActions=(()=>{
 let menu=null,anchor=null;
 function closeMenu(){menu?.remove();menu=null;if(anchor?.isConnected)anchor.focus();anchor=null;}
 function showMenu(event,items){
  event.preventDefault();event.stopPropagation();closeMenu();anchor=event.target.closest('button,summary,[tabindex]');
  menu=document.createElement('div');menu.className='ide-context-menu';menu.setAttribute('role','menu');menu.innerHTML=items.map((item,i)=>item?`<button role="menuitem" data-menu-action="${i}" ${item.disabled?'disabled':''}>${esc(item.label)}</button>`:'<hr>').join('');document.body.append(menu);
  const rect=event.target.getBoundingClientRect(),x=event.clientX||rect.left,y=event.clientY||rect.bottom;
  menu.style.left=Math.max(4,Math.min(x,innerWidth-menu.offsetWidth-8))+'px';menu.style.top=Math.max(4,Math.min(y,innerHeight-menu.offsetHeight-8))+'px';
  menu.querySelectorAll('[data-menu-action]').forEach(button=>button.onclick=act(()=>{const item=items[+button.dataset.menuAction];closeMenu();return item.run();}));
  menu.onkeydown=e=>{const buttons=[...menu.querySelectorAll('button:not(:disabled)')],i=buttons.indexOf(document.activeElement);if(e.key==='Escape'){e.preventDefault();closeMenu();}else if(['ArrowDown','ArrowUp','Home','End'].includes(e.key)){e.preventDefault();buttons[e.key==='Home'?0:e.key==='End'?buttons.length-1:(i+(e.key==='ArrowDown'?1:-1)+buttons.length)%buttons.length]?.focus();}else if(e.key==='Tab')closeMenu();};menu.querySelector('button:not(:disabled)')?.focus();
 }
 document.addEventListener('pointerdown',e=>{if(menu&&!menu.contains(e.target))closeMenu();},true);
 window.addEventListener('blur',closeMenu);window.addEventListener('resize',closeMenu);
 async function remove(request,after){
  await flush();let preview=await api('/api/recycle/preview',request);
  const d=modal('删除'+(request.kind==='book'?'作品':preview.directory?'文件夹':'文件'),`<p>将以下内容移到回收目录，可从“回收站”恢复。</p><p><strong>${esc(preview.label)}</strong></p><p class="file-status">${esc(preview.original)}</p><p>包含 ${preview.files} 个文件，${preview.bytes} 字节。相关链接和引用可能失效。</p>${request.kind==='book'?'<p>会先保存并关闭该作品的窗口。批注与关联记录保留，并备份数据库。</p>':''}<ul>${preview.examples.map(x=>`<li>${esc(x)}</li>`).join('')}</ul><button id="confirmRecycle" class="primary">确认移到回收站</button>`);
  const confirm=$('#confirmRecycle');
  const feedback=document.createElement('p');
  feedback.setAttribute('role','status');
  confirm.before(feedback);
  const setBusy=guardSubmission(d,d,confirm);
  confirm.onclick=async()=>{
   if(confirm.disabled)return;
   setBusy(true);
   let result;
   try{
    if(request.kind==='book'&&windowParams.get('native')==='1'){
     await desktopCall('close_project',{book:request.book});
     // 关闭时可能保存新内容，只能按更新后的预览再次确认。
     const latest=await api('/api/recycle/preview',request);
     if(latest.token!==preview.token){
      d.close();toast('作品刚刚保存了新内容，请重新确认。');
      return act(()=>remove(request,after))();
     }
    }
    result=await api('/api/recycle/remove',{...request,token:preview.token});
    // 目录和菜单会同时重建。刷新完成后再归还焦点，防止下一次操作落到旧菜单。
    await after?.();
    d.close();toast('已移到回收站，可恢复：'+result.label);
   }catch(error){
    if(result){d.close();toast('已移到回收站，目录未刷新。请重新打开查看。');}
    else feedback.textContent=error.message;
   }finally{if(confirm.isConnected)setBusy(false);}
  };
 }
 async function removeBook(book){return remove({kind:'book',book},async()=>{NovelWorkspace.forgetBook(book);if(S.book===book){S.book='';S.doc=null;}S.books=(await api('/api/books')).books;await navigate('home');});}
 async function recycleBin(){const rows=await api('/api/recycle/list',{});modal('回收站',`<p>恢复到原位置；遇同名文件拒绝覆盖。彻底删除会同时移除该项回收内容和恢复用数据库快照，无法恢复；不会删除其他回收项。</p>${rows.map((r,i)=>`<div class="result-row"><strong>${esc(r.label)}</strong><small>${esc(r.original)}<br>回收位置：${esc(r.payload)}</small><button data-restore-recycle="${i}">恢复</button><button data-purge-recycle="${i}">彻底删除…</button></div>`).join('')||'<p>没有待恢复内容。</p>'}`);$$('[data-restore-recycle]').forEach(el=>el.onclick=act(async()=>{await api('/api/recycle/restore',{id:rows[+el.dataset.restoreRecycle].id});$('#dialog').close();S.books=(await api('/api/books')).books;if(NovelWorkspace.active())await NovelWorkspace.refreshAfterChange();else await navigate(S.page);toast('已恢复到原位置');}));$$('[data-purge-recycle]').forEach(el=>el.onclick=act(async()=>{const item=rows[+el.dataset.purgeRecycle],preview=await api('/api/recycle/purge-preview',{id:item.id});modal('彻底删除回收项',`<p>${esc(item.label)} · ${preview.files} 个文件 · ${(preview.bytes/1048576).toFixed(2)} MiB</p><p>将永久删除该项回收内容及其数据库快照，无法恢复。请输入「永久删除」确认。</p><input id="purgeWords" autocomplete="off"><button id="confirmPurge" disabled>永久删除此项</button>`);$('#purgeWords').oninput=()=>{$('#confirmPurge').disabled=$('#purgeWords').value!=='永久删除';};$('#confirmPurge').onclick=act(async()=>{await api('/api/recycle/purge',{id:item.id,token:preview.token,confirmation:$('#purgeWords').value});$('#dialog').close();toast('已彻底删除该回收项');await recycleBin();});}));}
 async function copyPath(value){await navigator.clipboard.writeText(value);toast('路径已复制');}
 function context(event){
  const el=event.target,book=el.closest('.book-card')?.querySelector('[data-book]');
  if(book)return showMenu(event,[{label:'打开作品',run:()=>selectBook(book.dataset.book)},{label:'作品改名',run:()=>MidenProjectManager.renameBook(book.dataset.book)},{label:'复制文件夹路径',run:()=>MidenProjectManager.copyFolder(book.dataset.book)},null,{label:'移入回收站…',run:()=>removeBook(book.dataset.book)}]);
  const tab=el.closest('[data-resource-tab]');if(tab)return showMenu(event,[{label:'保存',run:()=>NovelWorkspace.flush()},{label:'关闭标签',run:()=>NovelWorkspace.closeTabs('one',tab.dataset.resourceTab)},{label:'关闭其他标签',run:()=>NovelWorkspace.closeTabs('others',tab.dataset.resourceTab)},{label:'关闭全部标签',run:()=>NovelWorkspace.closeTabs('all',tab.dataset.resourceTab)}]);
  const file=el.closest('[data-resource],[data-order-resource]'),folder=el.closest('[data-folder-select]');
  if(file||folder){const path=file?.dataset.resource||file?.dataset.orderResource||folder.dataset.folderSelect;const items=[];
   if(file)items.push({label:'打开',run:()=>NovelWorkspace.open(path)},{label:'重命名 / 移动…',run:async()=>{await NovelWorkspace.open(path);await NovelWorkspace.rename();}},{label:'文件历史',run:async()=>{await NovelWorkspace.open(path);await NovelWorkspace.historyView();}});
   else items.push({label:'重命名 / 移动…',run:()=>NovelWorkspace.moveFolder(path)},{label:'展开 / 折叠',run:()=>{folder.parentElement.open=!folder.parentElement.open;}});
   if(file&&/\.(md|txt)$/i.test(path)&&path!==NovelWorkspace.current()?.path&&['chapter','scene'].includes(NovelWorkspace.current()?.resourceType)){
    items.splice(1,0,{label:'在右栏对照',run:()=>NovelWorkspace.compareWith(path)});
   }
   const parent=file?(path.includes('/')?path.slice(0,path.lastIndexOf('/')):''):path;
   items.push({label:'在此新建内容…',run:()=>NovelWorkspace.createAt(parent,false)},{label:'新建子文件夹…',run:()=>NovelWorkspace.createAt(parent,true)},{label:'复制相对路径',run:()=>copyPath(path)},null,{label:file?'删除文件…':'删除文件夹…',run:()=>NovelWorkspace.removeResource(path)});return showMenu(event,items);
  }
  if(el.closest('#resourceTree,#workspaceTree .sidebar-header'))return showMenu(event,[{label:'新建资源…',run:()=>NovelWorkspace.createAt('',false)},{label:'新建文件夹…',run:()=>NovelWorkspace.createAt('',true)},{label:'刷新文件树',run:()=>NovelWorkspace.refreshAfterChange()},{label:'回收站',run:recycleBin}]);
 }
 document.addEventListener('contextmenu',context,true);
 document.addEventListener('keydown',e=>{
  // F2 只作用于当前聚焦的项目，不能让编辑器中的快捷键改动后台文件。
  if(e.key==='F2'&&!e.isComposing&&!e.defaultPrevented&&!e.target.closest('input,textarea,[contenteditable],dialog')){
   const row=e.target.closest('[data-book],[data-resource],[data-order-resource],[data-folder-select],[data-resource-tab]');
   if(!row)return;
   e.preventDefault();
   const {book,folderSelect,resource,orderResource,resourceTab}=row.dataset;
   act(async()=>{
    if(book)return MidenProjectManager.renameBook(book);
    if(folderSelect)return NovelWorkspace.moveFolder(folderSelect);
    const path=resource||orderResource||resourceTab;
    if(NovelWorkspace.current()?.path!==path)await NovelWorkspace.open(path);
    if(NovelWorkspace.current()?.path===path)await NovelWorkspace.rename();
   })();
   return;
  }
  if((e.shiftKey&&e.key==='F10')||e.key==='ContextMenu'){context(e);return;}
  if(e.key==='Delete'&&!e.target.closest('input,textarea,[contenteditable],dialog')){const el=e.target.closest('[data-resource],[data-order-resource],[data-folder-select]');if(el){e.preventDefault();act(()=>NovelWorkspace.removeResource(el.dataset.resource||el.dataset.orderResource||el.dataset.folderSelect))();}}
 });
 return {showMenu,remove,removeBook,recycleBin};
})();
