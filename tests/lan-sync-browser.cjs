const assert=require('node:assert/strict');
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {spawn}=require('node:child_process');
const {chromium}=require(process.env.PLAYWRIGHT_PATH || 'playwright');
const root=path.resolve(__dirname,'..');
const python=process.env.MIDEN_TEST_PYTHON||path.join(root,'.venv','Scripts','python.exe');
(async()=>{
 const temporary=await fs.mkdtemp(path.join(os.tmpdir(),'miden-lan-browser-')),processes=[];
 async function server(name){const data=path.join(temporary,name);await fs.mkdir(data);const proc=spawn(python,['-X','utf8',path.join(root,'studio.py'),'--port','0','--data-root',data,'--sources-root',path.join(data,'sources')],{windowsHide:true});processes.push(proc);let stderr='';proc.stderr.on('data',b=>stderr+=b);return new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error(stderr||'server timeout')),15000);proc.stdout.on('data',b=>{const m=String(b).match(/http:\/\/127\.0\.0\.1:\d+\//);if(m){clearTimeout(timer);resolve(m[0]);}});});}
 const pcURL=await server('pc'),phoneURL=await server('phone');
 const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'});
 const desktop=await browser.newPage({viewport:{width:1440,height:1000}}),phone=await browser.newPage({viewport:{width:412,height:915},isMobile:true,hasTouch:true});
 const errors=[];for(const page of [desktop,phone])page.on('pageerror',e=>errors.push(e.message));
 const shots=path.join(root,'tests/artifacts/screenshots');
 try{
  await desktop.goto(pcURL);await desktop.locator('#newBook').click();await desktop.locator('#bookName').fill('同步界面测试');await desktop.locator('#newBookForm .primary').click();await desktop.locator('#newResource').waitFor();
  const doc=await desktop.evaluate(async()=>{const d=await api('/api/w/new',{book:S.book,kind:'chapter',title:'局域网首章',params:{no:1,initialText:'电脑的第一段。'}});await NovelWorkspace.refreshAfterChange();await NovelWorkspace.open(d.path);return d;});
  await desktop.locator('#syncTopButton').click();await desktop.locator('#syncHostStart').click();await desktop.locator('#syncQR').waitFor();
  await desktop.waitForFunction(()=>document.querySelector('#syncQR')?.naturalWidth>0);
  await fs.mkdir(shots,{recursive:true});await desktop.screenshot({path:path.join(shots,'sync-desktop.png')});
  // Use loopback for two isolated devices on this test machine. The same TLS pin
  // and pairing endpoint used by the Android scan callback remain in use.
  const code=await desktop.evaluate(()=>api('/api/sync/code?address=127.0.0.1').then(r=>r.code));
  await phone.goto(phoneURL+'?mobile=1');await phone.locator('#mobileSyncHome').waitFor();await phone.locator('#mobileSyncHome').click();await phone.locator('#syncPairManual').waitFor();
  await phone.evaluate(()=>window.dispatchEvent(new CustomEvent('miden-pair-scan-error',{detail:'测试：无法打开扫码'})));
  assert(await phone.locator('#syncPairForm').isVisible());assert.match(await phone.locator('#syncStatus').textContent(),/无法打开扫码/);
  await phone.evaluate(code=>window.dispatchEvent(new CustomEvent('miden-pair-scan',{detail:code})),code);
  await phone.locator('#syncProject').waitFor();await phone.locator('#syncApply').waitFor();await phone.screenshot({path:path.join(shots,'sync-phone-preview.png')});await phone.locator('#syncApply').click();await phone.locator('#mobileWorkbar').waitFor();await phone.locator('#dialog[aria-busy="false"]').waitFor({state:'attached'});
  await phone.evaluate(async p=>{await NovelWorkspace.open(p);const v=NovelWorkspace.editor();v.dispatch({changes:{from:0,to:v.state.doc.length,insert:'手机经加密局域网接续。'}});await NovelWorkspace.flush(true);},doc.path);
  await phone.locator('#mobileReturn').click();await phone.locator('#syncProject').waitFor();await phone.locator('#syncApply').waitFor();await phone.locator('#syncApply').click();await phone.locator('#mobileWorkbar').waitFor();await phone.locator('#dialog[aria-busy="false"]').waitFor({state:'attached'});
  await desktop.waitForFunction(()=>NovelWorkspace.current()?.text==='手机经加密局域网接续。'&&NovelWorkspace.editor(),null,{timeout:20000});
  // Both edits must become an explicit conflict, with a user-selected resolution.
  await desktop.locator('dialog').evaluate(el=>el.close());
  await desktop.evaluate(async()=>{const v=NovelWorkspace.editor();v.dispatch({changes:{from:0,to:v.state.doc.length,insert:'电脑冲突稿'}});await NovelWorkspace.flush(true);});
  await phone.evaluate(async()=>{const v=NovelWorkspace.editor();v.dispatch({changes:{from:0,to:v.state.doc.length,insert:'手机冲突稿'}});await NovelWorkspace.flush(true);});
  await phone.locator('#mobileReturn').click();await phone.locator('[data-sync-choice]').waitFor();assert(await phone.locator('#syncApply').isDisabled());
  await phone.screenshot({path:path.join(shots,'sync-phone-conflict.png')});
  await phone.locator('[data-sync-choice]').first().selectOption('phone');await phone.locator('#syncRecompare').click();await phone.waitForFunction(()=>!document.getElementById('syncApply')?.disabled);await phone.locator('#syncApply').click();await phone.locator('#mobileWorkbar').waitFor();await phone.locator('#dialog[aria-busy="false"]').waitFor({state:'attached'});
  await desktop.waitForFunction(()=>NovelWorkspace.current()?.text==='手机冲突稿'&&NovelWorkspace.editor(),null,{timeout:20000});
  await desktop.evaluate(()=>{NovelWorkspace.setAutosave(false);const v=NovelWorkspace.editor();v.dispatch({changes:{from:0,to:v.state.doc.length,insert:'电脑尚未保存的稿件，不能被刷新丢失。'}});});
  await phone.evaluate(async()=>{const v=NovelWorkspace.editor();v.dispatch({changes:{from:0,to:v.state.doc.length,insert:'手机新的已保存稿'}});await NovelWorkspace.flush(true);});
  await phone.locator('#mobileReturn').click();await phone.locator('#syncApply').waitFor();await phone.locator('#syncApply').click();await phone.locator('#dialog[aria-busy="false"]').waitFor({state:'attached'});
  await desktop.waitForFunction(()=>document.getElementById('toast').textContent.includes('未保存稿'),null,{timeout:20000});
  assert.equal(await desktop.evaluate(()=>NovelWorkspace.current().text),'电脑尚未保存的稿件，不能被刷新丢失。');
  assert(await desktop.evaluate(()=>NovelWorkspace.hasUnsaved()));
  // Stop is an actual listener shutdown, not just a label change.
  await desktop.evaluate(()=>api('/api/sync/stop',{}));
  await phone.locator('#mobileReturn').click();await phone.waitForFunction(()=>document.getElementById('syncStatus')?.textContent.includes('未能连接电脑'));
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({ok:true,checks:['desktop on-demand listener and QR','scan callback pairing and remembered peer','first canonical book download','TLS bidirectional edit','desktop clean editor refresh','desktop unsaved draft preservation','conflict preview and explicit resolution','listener stop and offline message'],limit:'two isolated local processes; physical Wi-Fi/camera/Android not measured',screenshots:shots},null,2));
 }catch(error){console.error('UI status',await desktop.locator('#syncStatus').textContent().catch(()=>''),await desktop.locator('#toast').textContent().catch(()=>''),await phone.locator('#syncStatus').textContent().catch(()=>''),errors);await desktop.screenshot({path:path.join(shots,'sync-failure.png')});throw error;}finally{await browser.close();for(const proc of processes)proc.kill();await fs.rm(temporary,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
