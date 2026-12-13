const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {spawn}=require('node:child_process');
const {chromium}=require(process.env.PLAYWRIGHT_PATH || 'playwright');
const root=path.resolve(__dirname,'..');
(async()=>{
 const temp=await fs.mkdtemp(path.join(os.tmpdir(),'miden-complete-'));
 const proc=spawn((process.env.PYTHON || 'python'),['-X','utf8',path.join(root,'studio.py'),'--port','0','--data-root',temp],{windowsHide:true});
 let stderr='';proc.stderr.on('data',b=>stderr+=b);
 const url=await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error(stderr)),15000);proc.stdout.on('data',b=>{const m=String(b).match(/http:\/\/127\.0\.0\.1:\d+\//);if(m){clearTimeout(timer);resolve(m[0]);}});});
 const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'});
 const context=await browser.newContext({viewport:{width:1440,height:960},acceptDownloads:true}),page=await context.newPage();
 const errors=[];page.on('pageerror',e=>errors.push(e.message));let checks=0;
 try{
  const boot=await (await page.request.get(url+'api/bootstrap')).json();
  async function post(route,body){const r=await page.request.post(url+route,{data:body,headers:{'X-Workspace-Token':boot.token}});assert(r.ok(),await r.text());return r.json();}
  await post('api/book/new',{title:'验收A'});await post('api/book/new',{title:'验收B'});
  const a=await post('api/w/new',{book:'验收A',kind:'chapter',title:'第一章',params:{no:101}}),b=await post('api/w/new',{book:'验收A',kind:'chapter',title:'第二章',params:{no:102}});
  await post('api/w/save',{book:'验收A',path:a.path,revision:a.revision,text:Array.from({length:100},(_,i)=>`第${i}段。甲乙丙丁。`).join('\n')});
  await page.goto(url+'?window=project&book='+encodeURIComponent('验收A'));
  await page.locator('.cm-content').waitFor();await page.evaluate(p=>NovelWorkspace.open(p),b.path);
  await page.locator('.cm-content').fill('第二章中文测试。\n要添加批注的段落。');await page.locator('#save').click();await page.waitForFunction(()=>!NovelWorkspace.hasUnsaved());
  await page.evaluate(()=>{const ed=NovelWorkspace.editor();ed.dispatch({selection:{anchor:3}});NovelWorkspace.saveSession();});
  await page.reload();await page.locator('.cm-content').waitFor();
  assert.equal(await page.evaluate(()=>NovelWorkspace.current().path),b.path);assert.equal(await page.locator('[data-resource-tab]').count(),2);assert.equal(await page.evaluate(()=>NovelWorkspace.editor().state.selection.main.head),3);checks++;
  await page.evaluate(p=>NovelWorkspace.open(p),a.path);await page.evaluate(()=>{const ed=NovelWorkspace.editor();ed.dispatch({selection:{anchor:180}});ed.scrollDOM.scrollTop=650;NovelWorkspace.saveSession();});await page.waitForTimeout(300);
  await page.evaluate(p=>NovelWorkspace.open(p),b.path);await page.evaluate(p=>NovelWorkspace.open(p),a.path);await page.waitForTimeout(100);assert.equal(await page.evaluate(()=>NovelWorkspace.editor().state.selection.main.head),180);assert(await page.evaluate(()=>NovelWorkspace.editor().scrollDOM.scrollTop)>300);checks++;
  await page.evaluate(p=>NovelWorkspace.open(p,70),a.path);await page.waitForTimeout(100);assert.equal(await page.evaluate(()=>NovelWorkspace.editor().state.doc.lineAt(NovelWorkspace.editor().state.selection.main.head).number),70);checks++;
  await page.setViewportSize({width:900,height:640});await page.reload();await page.locator('.cm-content').waitFor();
  const editorHeight=await page.locator('#editor').evaluate(el=>el.getBoundingClientRect().height);assert(editorHeight>=300,'正文高度不足：'+editorHeight);checks++;
  await page.screenshot({path:path.join(root,'app/studio/screenshots/miden-writing-900.png')});
  await page.locator('#workspaceTools > summary').click();await page.locator('#toggle-problems').click();assert(await page.locator('.problems').isVisible());await page.reload();await page.locator('.cm-content').waitFor();assert(await page.locator('.problems').isVisible());await page.locator('#workspaceTools > summary').click();await page.locator('#toggle-problems').click();checks++;
  await page.locator('#readingPreview').click();assert((await page.locator('#readingText').innerText()).includes('第0段'));await page.locator('#modalClose').click();checks++;
  await page.evaluate(p=>NovelWorkspace.open(p),b.path);await page.evaluate(()=>NovelWorkspace.editor().dispatch({selection:{anchor:0,head:3}}));await page.locator('#chapterComments').click();await page.locator('#reviewComment').fill('这段需要修改');await page.locator('#addReviewComment').click();await page.locator('.review-item').waitFor();assert((await page.locator('#reviewList').innerText()).includes('这段需要修改'));await page.locator('[data-review-resolve]').click();await page.waitForTimeout(200);assert((await page.locator('#reviewList').innerText()).includes('已解决'));await page.locator('#modalClose').click();checks++;
  await page.locator('#workspaceTools > summary').click();await page.locator('#writingGoal').click();await page.locator('#goalValue').fill('1000');await page.locator('#saveGoal').click();await page.waitForTimeout(200);assert((await page.locator('#goalProgress').innerText()).includes('/ 1000'));checks++;
  await page.locator('#workspaceTools > summary').click();await page.locator('#actionPalette').click();await page.locator('#commandQuery').fill('阅读');assert.equal(await page.locator('[data-command]').count(),1);await page.locator('#modalClose').click();checks++;
  // Dirty recovery uses local draft and retains the original revision when disk changes.
  await page.evaluate(()=>NovelWorkspace.setAutosave(false));await page.locator('.cm-content').fill('未保存草稿必须找回');await page.evaluate(()=>NovelWorkspace.saveSession());
  page.on('dialog',dialog=>dialog.accept());await page.reload();await page.locator('.cm-content').waitFor();assert((await page.locator('.cm-content').innerText()).includes('未保存草稿必须找回'));await page.locator('#save').click();await page.waitForTimeout(400);checks++;
  // External edit, conflict persistence, accurate copy for any workspace document.
  const disk=await post('api/w/new',{book:'验收A',kind:'setting',title:'冲突设定'});await page.evaluate(p=>NovelWorkspace.open(p),disk.path);await page.locator('.cm-content').fill('本地设定编辑');
  await post('api/w/save',{book:'验收A',path:disk.path,revision:disk.revision,text:'外部磁盘设定'});await page.locator('#save').click();await page.locator('#conflictDiff').waitFor();assert((await page.locator('#dialog').innerText()).includes('保存冲突'));const [copy]=await Promise.all([page.waitForEvent('download'),page.locator('#saveConflictCopy').click()]);const copyPath=path.join(temp,'copy.md');await copy.saveAs(copyPath);assert.equal(await fs.readFile(copyPath,'utf8'),'本地设定编辑');await page.locator('#modalClose').click();checks++;
  await page.evaluate(()=>NovelWorkspace.reloadDisk());
  // Filtering/sorting preserves source row identities and the saved row order.
  const sheet=await post('api/w/new',{book:'验收A',kind:'economy',title:'测试表格'});const table=JSON.parse(sheet.text);table.columns=[{key:'name',label:'名称',type:'text'},{key:'value',label:'数值',type:'number'}];table.rows=[{name:'乙',value:2},{name:'甲',value:1},{name:'未知',value:''}];await post('api/w/save',{book:'验收A',path:sheet.path,revision:sheet.revision,text:JSON.stringify(table)});
  await page.evaluate(p=>NovelWorkspace.open(p),sheet.path);await page.locator('#tableSort').selectOption('value');assert.equal(await page.locator('[data-cell="1:0"]').inputValue(),'甲');await page.locator('[data-cell="1:1"]').fill('5');await page.locator('#save').click();await page.waitForFunction(()=>!NovelWorkspace.hasUnsaved());const savedSheet=await (await page.request.get(url+'api/w/doc?'+new URLSearchParams({book:'验收A',path:sheet.path}))).json();assert.deepEqual(JSON.parse(savedSheet.text).rows.map(r=>r.value),[2,5,'']);await page.locator('#tableFilter').fill('未知');assert.equal(await page.locator('[data-cell]').count(),2);checks++;
  // Selection order is retained in the generated manuscript.
  await page.locator('#exportBook').click();await page.locator('#exportFormat').selectOption('txt');const [manuscript]=await Promise.all([page.waitForEvent('download'),page.locator('#exportForm .primary').click()]);const manuscriptPath=path.join(temp,'book.txt');await manuscript.saveAs(manuscriptPath);assert((await fs.readFile(manuscriptPath,'utf8')).includes('未保存草稿必须找回'));checks++;
  // Complete backup and restore from the public API/UI, including review comments.
  await page.locator('#workspaceTools > summary').click();await page.locator('#actionPalette').click();await page.locator('#commandQuery').fill('完整工程备份');const [backup]=await Promise.all([page.waitForEvent('download'),page.locator('[data-command]').click()]);const backupPath=path.join(temp,'backup.zip');await backup.saveAs(backupPath);
  await page.locator('#workspaceTools > summary').click();await page.locator('#actionPalette').click();await page.locator('#commandQuery').fill('恢复工程备份');await page.locator('[data-command]').click();await page.locator('#backupFile').setInputFiles(backupPath);await page.locator('#restoreBookName').fill('恢复验收');await page.locator('#restoreBackupNow').click();await page.waitForFunction(()=>!document.querySelector('#dialog').open);const restored=await (await page.request.get(url+'api/w/review?book='+encodeURIComponent('恢复验收'))).json();assert(restored.comments.some(c=>c.comment==='这段需要修改'));checks++;
  // root-scoped editor uses the same recovery/export/annotation workflow.
  const external=path.join(temp,'external');await fs.mkdir(external);const ext=await post('api/w/new',{root:external,kind:'chapter',title:'文件夹章节',params:{no:1}});await post('api/w/save',{root:external,path:ext.path,revision:ext.revision,text:'文件夹工程原文'});
  await page.goto(url+'?window=project&root='+encodeURIComponent(external));await page.locator('.cm-content').waitFor();await page.evaluate(()=>{NovelWorkspace.editor().dispatch({selection:{anchor:4}});NovelWorkspace.saveSession();});await page.reload();await page.locator('.cm-content').waitFor();assert.equal(await page.evaluate(()=>NovelWorkspace.editor().state.selection.main.head),4);await page.locator('#exportBook').click();await page.locator('#exportFormat').selectOption('txt');const [externalExport]=await Promise.all([page.waitForEvent('download'),page.locator('#exportForm .primary').click()]);const extPath=path.join(temp,'external.txt');await externalExport.saveAs(extPath);assert((await fs.readFile(extPath,'utf8')).includes('文件夹工程原文'));checks++;
  const mapDoc=await post('api/w/new',{root:external,kind:'local_map',title:'保存竞态'}),mapPage=await context.newPage();mapPage.on('pageerror',e=>errors.push(e.message));await mapPage.goto(url+'map-window.html?'+new URLSearchParams({root:external,path:mapDoc.path}));await mapPage.locator('#mapZoomIn').waitFor();
  let release,started;const firstStarted=new Promise(r=>started=r);let saves=0;
  await mapPage.route('**/api/w/save',async route=>{const response=await route.fetch();if(++saves===1){started();await new Promise(r=>release=r);}await route.fulfill({response});});
  await mapPage.locator('#mapZoomIn').click();await mapPage.locator('#mapwinSave').click();await firstStarted;await mapPage.locator('#mapZoomIn').click();release();await mapPage.waitForFunction(()=>!window.skimanHasUnsaved());
  const mapDisk=await (await page.request.get(url+'api/w/doc?'+new URLSearchParams({root:external,path:mapDoc.path}))).json();assert(saves>=2);assert(Math.abs(JSON.parse(mapDisk.text).zoom-((JSON.parse(mapDoc.text).zoom||1)+.4))<.001);await mapPage.close();checks++;
  const bookB=await post('api/w/new',{book:'验收B',kind:'chapter',title:'独立位置',params:{no:1}});await page.goto(url+'?window=project&book='+encodeURIComponent('验收B'));await page.locator('.cm-content').waitFor();assert.equal(await page.evaluate(()=>NovelWorkspace.current().path),bookB.path);await page.goto(url+'?window=project&root='+encodeURIComponent(external));await page.locator('.cm-content').waitFor();assert.equal(await page.evaluate(()=>NovelWorkspace.current().path),ext.path);checks++;
  await page.locator('#theme').click();await page.screenshot({path:path.join(root,'app/studio/screenshots/miden-light-900.png')});assert.equal(await page.locator('html').getAttribute('data-theme'),'light');checks++;
  assert.deepEqual(errors,[]);console.log(JSON.stringify({passed:checks,editorHeight,temp}));
 }catch(error){await page.screenshot({path:path.join(root,'app/studio/screenshots/improvements-failure.png')});throw error;}
 finally{await browser.close();proc.kill();}
})().catch(e=>{console.error(e);process.exitCode=1;});
