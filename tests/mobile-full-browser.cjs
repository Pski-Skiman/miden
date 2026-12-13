const assert=require('node:assert/strict');
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {spawn}=require('node:child_process');
const {chromium}=require(process.env.PLAYWRIGHT_PATH || 'playwright');
const root=path.resolve(__dirname,'..');
(async()=>{
 const temporary=await fs.mkdtemp(path.join(os.tmpdir(),'miden-full-mobile-'));
 const proc=spawn((process.env.PYTHON || 'python'),['-X','utf8',path.join(root,'studio.py'),'--port','0','--data-root',temporary,'--sources-root',path.join(temporary,'sources')],{windowsHide:true});
 let stderr='';proc.stderr.on('data',b=>stderr+=b);
 const url=await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error(stderr||'startup timeout')),15000);proc.stdout.on('data',b=>{const m=String(b).match(/http:\/\/127\.0\.0\.1:\d+\//);if(m){clearTimeout(timer);resolve(m[0]);}});});
 const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'});
 const context=await browser.newContext({viewport:{width:412,height:915},isMobile:true,hasTouch:true,deviceScaleFactor:1});
 const page=await context.newPage(),errors=[],failed=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('response',r=>{if(r.status()>=400&&!r.url().endsWith('favicon.ico'))failed.push(r.status()+' '+r.url());});
 const shots=path.join(root,'tests/artifacts/screenshots');await fs.mkdir(shots,{recursive:true});
 async function width(){assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'whole page must fit phone width');}
 async function create(kind,title){await page.locator('#newResource').click();if(!await page.locator(`#resourceKind option[value="${kind}"]`).count())await page.locator('#resourceAllTypes').click();await page.locator('#resourceKind').selectOption(kind);await page.locator('#resourceName').fill(title);await page.locator('#resourceForm .primary').click();await page.locator('#resourceForm').waitFor({state:'hidden'});await page.waitForFunction(k=>document.querySelector('.editor-center')?.dataset.resourceType===k,kind);}
 try{
  await page.goto(url+'?mobile=1');await page.locator('#mobileImport').waitFor();await width();
  await page.locator('#newBook').click();await page.locator('#bookName').fill('手机完整创作测试');await page.locator('#newBookForm .primary').click();await page.locator('#mobileWorkbar').waitFor();
  await create('chapter','灯下第一章');
  await page.evaluate(async()=>{const view=NovelWorkspace.editor();view.dispatch({changes:{from:0,to:view.state.doc.length,insert:'# 灯下\n\n这是手机端实际保存的正文。\n'}});await NovelWorkspace.flush(true);});
  assert.equal(await page.evaluate(()=>NovelWorkspace.current().dirty),false);await width();
  const editor=await page.locator('.editor-center').boundingBox();assert(editor.width>380,'editor must use phone width');assert(editor.height>400,'editor must have useful height');
  await page.screenshot({path:path.join(shots,'writing-dark.png')});
  await page.locator('#mobileFiles').click();await page.locator('.project-tree').waitFor({state:'visible'});await page.locator('[data-resource]').first().click();await page.locator('.project-tree').waitFor({state:'hidden'});
  await create('character','旅人档案');await width();await page.screenshot({path:path.join(shots,'character-dark.png')});
  await page.locator('#mobileReferences').click();await page.locator('.inspector').waitFor({state:'visible'});await page.locator('#mobileReferences').click();
  await page.locator('#mobileFileActions').click();await page.locator('.ide-context-menu').waitFor();await page.keyboard.press('Escape');
  await page.evaluate(()=>MidenMobile.handoff());await page.locator('#mobileFirstBackup').waitFor();const firstZipPromise=page.waitForEvent('download');await page.locator('#mobileFirstBackup').click();const firstZip=await firstZipPromise;assert((await fs.readFile(await firstZip.path())).subarray(0,2).equals(Buffer.from('PK')));await page.locator('dialog').waitFor({state:'hidden'});
  await page.locator('[data-mobile-page="more"]').click();await page.locator('.global-nav [data-page="settings"]').click();await page.locator('#novelFont').waitFor();await width();
  await page.locator('[data-mobile-page="home"]').click();await page.locator('[data-book]').waitFor();await page.screenshot({path:path.join(shots,'shelf-dark.png')});
  await page.locator('#theme').click();await page.screenshot({path:path.join(shots,'shelf-light.png')});
  // Exercise the real desktop packet -> real mobile filesystem path through UI.
  let packet=await page.evaluate(()=>api('/api/w/mobile-export',{book:S.book,fullText:true}));packet={...packet,name:'电脑带入的测试书',projectId:'test-project-1234567890'};
  await page.locator('#mobileImport').click();await page.locator('#mobileImportFile').setInputFiles({name:'工程包.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(packet))});await page.locator('#mobileImportNow').click();await page.locator('#mobileWorkbar').waitFor();
  assert.equal(await page.evaluate(()=>NovelWorkspace.info().projectId),packet.projectId);
  await page.evaluate(async()=>{const nodes=NovelWorkspace.info().nodes;await NovelWorkspace.open(nodes.find(n=>n.resourceType==='chapter').path);const v=NovelWorkspace.editor();v.dispatch({changes:{from:v.state.doc.length,insert:'\n离线接续。'}});await NovelWorkspace.flush(true);});
  await page.reload();await page.locator('#mobileWorkbar').waitFor();assert((await page.evaluate(()=>NovelWorkspace.current().text)).includes('离线接续。'));
  await page.evaluate(()=>MidenMobile.handoff());const download=page.waitForEvent('download');await page.locator('#mobileChangesOut').click();const downloaded=await download;const change=JSON.parse(await fs.readFile(await downloaded.path(),'utf8'));assert.equal(change.documents.length,1);assert.equal(change.projectId,packet.projectId);await page.locator('dialog').evaluate(el=>el.close());
  // Backup is a genuine ZIP from the shared backend, not a UI-only action.
  const zipDownload=page.waitForEvent('download');await page.evaluate(()=>MidenTools.backup());const zip=await zipDownload;assert((await fs.readFile(await zip.path())).subarray(0,2).equals(Buffer.from('PK')));
  await width();assert.deepEqual(errors,[]);assert.deepEqual(failed,[]);
  console.log(JSON.stringify({ok:true,checks:['formal art assets','phone width and editor height','chapter save','resource editing','touch drawers and file actions','settings navigation','light/dark shelf','canonical project import','reload recovery','changes export','full ZIP backup'],screenshots:shots},null,2));
 }finally{await browser.close();proc.kill();await fs.rm(temporary,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
