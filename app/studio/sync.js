'use strict';
window.MidenSync=(()=>{
 const mobile=new URLSearchParams(location.search).get('mobile')==='1';
 let epoch=null,pollBusy=false,actionBusy=false;
 const run=fn=>act(async(...args)=>{if(actionBusy)return toast('正在处理同步，请稍候');actionBusy=true;document.getElementById('dialog')?.setAttribute('aria-busy','true');try{return await fn(...args);}catch(error){status(error.message);throw error;}finally{actionBusy=false;document.getElementById('dialog')?.setAttribute('aria-busy','false');}});
 const scope=()=>NovelWorkspace.scope()||{book:S.book};
 async function flushAll(){await NovelWorkspace.flush(true);await flush();}
 function status(text){const el=document.getElementById('syncStatus');if(el)el.textContent=text;}
 async function refreshCurrent(name){S.books=(await api('/api/books')).books;if(NovelWorkspace.active()&&S.book===name)await NovelWorkspace.reloadFromSync();else await selectBook(name);}
 async function host(){
  await flushAll();const selected=scope();
  const d=modal('双端同步 · 电脑','<p>手机与电脑连接同一 Wi-Fi 或热点。只在需要时开启；停用或退出电脑端后，手机仍可离线创作。</p><label class="check-label"><input type="checkbox" id="syncAllowNew" checked>本次也接收手机新建的工程</label><div class="toolbar"><button id="syncHostStart" class="primary" disabled>开启本次同步 / 更新配对码</button><button id="syncHostStop">停止同步</button></div><p id="syncStatus" role="status"></p><div id="syncHostDetail"></div><details><summary>备用方式</summary><button id="syncFileFallback">离线文件接续</button></details>');d.classList.add('sync-dialog');
  document.getElementById('syncFileFallback').onclick=()=>{d.close();MidenTools.offlineHandoff();};
  async function render(data){
   status(data.running?'同步入口已开启，空闲30分钟后自动关闭。配对二维码5分钟内有效且仅能使用一次。':'同步入口未开启。');
   const detail=document.getElementById('syncHostDetail');if(!detail)return;
   if(!data.running){detail.innerHTML='';return;}
   detail.innerHTML=`<div class="sync-layout"><div><label>电脑网络地址<select id="syncAddress">${data.addresses.map(ip=>`<option>${esc(ip)}</option>`).join('')}</select></label><img class="sync-qr" id="syncQR" alt="手机扫码配对"><small>手机打开“双端同步”后点“扫码配对”。已有设备不用重复扫码。</small></div><div><h3>本次共享</h3>${data.projects.map(p=>`<p>${esc(p.name)}</p>`).join('')||'<p>接收手机新建的工程</p>'}<p class="muted">配对后手机可下载并双向同步这些工程。传输加密，冲突先预览，不按修改时间强行覆盖。</p><details><summary>手动配对码</summary><textarea id="syncManualCode" readonly></textarea></details><div class="sync-devices"><h3>已配对设备</h3>${data.devices.map(p=>`<div><span>${esc(p.name)}</span><button data-sync-revoke="${esc(p.id)}">撤销配对</button></div>`).join('')||'<p class="muted">暂时没有设备。</p>'}</div></div></div>`;
   const qr=async()=>{const address=document.getElementById('syncAddress').value;document.getElementById('syncQR').src='/api/sync/qr?'+new URLSearchParams({address,t:Date.now()});const value=await api('/api/sync/code',{address});document.getElementById('syncManualCode').value=value.code;};
   document.getElementById('syncAddress').onchange=run(qr);if(data.pairAvailable)await qr();else{document.getElementById('syncQR').hidden=true;document.getElementById('syncManualCode').placeholder='本次配对码已使用或过期，点击上方按钮重新生成';}
   detail.querySelectorAll('[data-sync-revoke]').forEach(button=>button.onclick=run(async()=>{await api('/api/sync/revoke',{peer:button.dataset.syncRevoke});await render(await api('/api/sync/status'));}));
  }
  document.getElementById('syncHostStart').onclick=run(async()=>{status('正在开启本次同步…');await flushAll();const data=await api('/api/sync/start',{scope:selected,allowNew:document.getElementById('syncAllowNew').checked});epoch=data.epoch;await render(data);});
  document.getElementById('syncHostStop').onclick=run(async()=>render(await api('/api/sync/stop',{})));
  await render(await api('/api/sync/status'));document.getElementById('syncHostStart').disabled=false;
 }
 async function phone(){
  await flushAll();const d=modal('双端同步','<p>在电脑 MIDEN 打开“双端同步”，开启后扫描配对码。配对一次，后续直接选择工程并同步。</p><div id="syncConnect"></div><p id="syncStatus" role="status"></p><div id="syncRemote"></div><div id="syncPreviewResult"></div><details><summary>备用方式</summary><button id="syncOfflineFallback">离线文件接续</button></details>');d.classList.add('sync-dialog');
  document.getElementById('syncOfflineFallback').onclick=()=>{d.close();act(()=>MidenMobile.handoff())();};
  let peer='',projectId='',preview=null,choices={};
  async function peers(preferred){const data=await api('/api/sync/status');
   document.getElementById('syncConnect').innerHTML=`<div class="toolbar"><select id="syncPeer" aria-label="选择电脑"><option value="">选择已配对电脑</option>${data.peers.map(p=>`<option value="${esc(p.id)}">${esc(p.name)} · ${esc(p.address)}</option>`).join('')}</select><button id="syncScan" ${window.AndroidHost?.scanPairing?'':'hidden'}>扫码配对</button><button id="syncPairManual">输入配对码</button><button id="syncConnectNow">连接电脑</button><button id="syncForget">忘记电脑</button></div><div id="syncPairForm" hidden><textarea id="syncPairCode" placeholder="粘贴电脑显示的MIDEN配对码"></textarea><button id="syncPairNow" class="primary">确认配对</button></div>`;
   const select=document.getElementById('syncPeer');select.value=preferred||data.peers[0]?.id||'';peer=select.value;
   select.onchange=()=>{peer=select.value;preview=null;document.getElementById('syncRemote').innerHTML='';document.getElementById('syncPreviewResult').innerHTML='';};
   document.getElementById('syncScan').onclick=()=>AndroidHost.scanPairing();
   document.getElementById('syncPairManual').onclick=()=>{document.getElementById('syncPairForm').hidden=false;document.getElementById('syncPairCode').focus();};
   document.getElementById('syncPairNow').onclick=run(async()=>{status('正在核对电脑并配对…');const paired=await api('/api/sync/pair',{code:document.getElementById('syncPairCode').value});await peers(paired.id);await connect();});
   document.getElementById('syncConnectNow').onclick=run(connect);
   document.getElementById('syncForget').onclick=run(async()=>{if(!peer)return;await api('/api/sync/forget',{peer});await peers();document.getElementById('syncRemote').innerHTML='';status('已移除连接记录，本机稿件保持原样。');});
  }
  async function connect(){if(!peer)throw Error('请先扫码配对电脑');status('正在连接电脑…');preview=null;document.getElementById('syncPreviewResult').innerHTML='';
   const result=await api('/api/sync/projects',{peer});document.getElementById('syncRemote').innerHTML=`<label>选择工程<select id="syncProject">${result.projects.map(p=>`<option value="${esc(p.projectId)}">${esc(p.name)}</option>`).join('')}${result.allowNew?`<optgroup label="手机本机工程 · 首次加入电脑">${result.localProjects.filter(p=>!result.projects.some(r=>r.projectId===p.projectId)).map(p=>`<option value="${esc(p.projectId)}">${esc(p.name)}</option>`).join('')}</optgroup>`:''}</select></label><div class="toolbar"><button id="syncPreview" class="primary">比较并预览同步</button><button id="syncRestore">撤回本书上次本机同步</button></div>`;
   const project=document.getElementById('syncProject');if([...result.projects,...(result.allowNew?result.localProjects:[])].some(p=>p.projectId===NovelWorkspace.info()?.projectId))project.value=NovelWorkspace.info().projectId;
   projectId=project.value;project.onchange=()=>{projectId=project.value;preview=null;choices={};document.getElementById('syncPreviewResult').innerHTML='';};
   document.getElementById('syncPreview').onclick=run(compare);
   document.getElementById('syncRestore').onclick=run(async()=>{const book=S.books.find(b=>b.name===S.book);if(!book||NovelWorkspace.info()?.projectId!==projectId)throw Error('请先打开本机对应工程，再撤回同步');await flushAll();await api('/api/sync/restore',{book:book.name});d.close();await refreshCurrent(book.name);toast('已恢复本机同步前版本，之后可再次比较同步');});
   status(result.projects.length?'已连接。电脑没有开启其他工程时，这里只显示本次共享的工程。':result.allowNew?'已连接，可将手机本机工程首次加入电脑。':'电脑尚未共享工程。');if(projectId)await compare();
  }
  async function compare(){if(!projectId)throw Error('请选择需要同步的工程');await flushAll();status('正在比较双方文件与上次共同版本…');document.getElementById('syncPreviewResult').innerHTML='';
   preview=await api('/api/sync/preview',{peer,projectId,choices});const c=preview.counts;
   document.getElementById('syncPreviewResult').innerHTML=`<h3>${esc(preview.name)}${preview.newBook?' · 将加入本机工程列表':''}</h3><div class="sync-summary"><span>电脑更新 ${c.upload}</span><span>手机更新 ${c.download}</span><span>冲突 ${c.conflict}</span></div><p class="muted">含电脑移除 ${c.deleteDesktop}、手机移除 ${c.deletePhone} 个文件。修改与移除均保存同步前版本；不同修改不自动覆盖。</p>${preview.conflicts.map(path=>{const values=preview.comparisons[path]||{};return `<details class="sync-conflict" open><summary>${esc(path)}</summary><div class="sync-diff">${[['base','上次共同版本'],['desktop','电脑'],['phone','手机']].map(([key,label])=>`<div><strong>${label}</strong><pre>${esc(values[key]||'预览节选未载入，完整内容仍在双方原稿中')}</pre></div>`).join('')}</div><select data-sync-choice="${esc(path)}"><option value="">选择处理方式；也可以关闭窗口稍后处理</option><option value="desktop">采用电脑版本（手机旧稿留在本机版本中）</option><option value="phone">采用手机版本（电脑旧稿留在本机版本中）</option></select></details>`;}).join('')}<details><summary>文件变化 ${preview.items.length}</summary>${preview.items.map(r=>`<div class="sync-file">${esc(({upload:'手机 → 电脑',download:'电脑 → 手机',merge:'合并不同属性',resolved:'已选择版本',conflict:'需要处理'})[r.status]||r.status)} · ${esc(r.path)}</div>`).join('')}</details><div class="toolbar"><button id="syncRecompare" ${c.conflict?'':'hidden'}>按选择重新预览</button><button id="syncApply" class="primary" ${c.conflict?'disabled':''}>${preview.newBook?'下载到手机并建立同步':'确认同步'}</button></div>`;
   document.querySelectorAll('[data-sync-choice]').forEach(select=>select.onchange=()=>{if(select.value)choices[select.dataset.syncChoice]=select.value;else delete choices[select.dataset.syncChoice];});
   document.getElementById('syncRecompare').onclick=run(compare);
   document.getElementById('syncApply').onclick=run(async()=>{const button=document.getElementById('syncApply');button.disabled=true;status('正在同步，请保持本窗口和电脑入口开启…');try{await flushAll();const result=await api('/api/sync/commit',{plan:preview.plan});d.close();await refreshCurrent(result.name);toast('双端同步完成，电脑关闭后仍可离线创作');}catch(error){status(error.message);document.getElementById('syncApply').disabled=true;throw error;}});
   status(c.conflict?'双方有不同修改：选择后重新预览，确认前不写入任何一端。':'比较完成。确认后只传输有变化的内容。');
  }
  await peers();if(peer)await connect();
 }
 window.addEventListener('miden-pair-scan',e=>{const input=document.getElementById('syncPairCode');if(!input)return;document.getElementById('syncPairForm').hidden=false;input.value=e.detail;document.getElementById('syncPairNow').click();});
 window.addEventListener('miden-pair-scan-error',e=>{const form=document.getElementById('syncPairForm');if(form)form.hidden=false;status(e.detail);toast(e.detail);});
 async function poll(){if(mobile||!S.token||pollBusy)return;pollBusy=true;try{const data=await api('/api/sync/status');const top=document.getElementById('syncTopButton');top.textContent=data.running?'同步开启中':'同步';top.classList.toggle('selected',data.running);top.title=data.running?'点击查看或停止电脑同步入口':'打开双端同步';if(epoch!=null&&data.epoch!==epoch){epoch=data.epoch;S.books=(await api('/api/books')).books;if(NovelWorkspace.active()){if(NovelWorkspace.hasUnsaved())toast('手机已同步到本地文件；当前未保存稿保留，请先对比后保存');else await NovelWorkspace.reloadFromSync();}else if(S.page==='home')render();if(!NovelWorkspace.hasUnsaved())toast('收到手机同步更新');}else epoch=data.epoch;}catch(error){console.warn('同步状态更新失败',error.message);}finally{pollBusy=false;}}
 const top=document.createElement('button');top.id='syncTopButton';top.textContent='同步';top.onclick=run(()=>mobile?phone():host());document.querySelector('.top-actions').append(top);
 if(!mobile)setInterval(poll,4000);
 return {open:run(()=>mobile?phone():host()),host,phone};
})();
