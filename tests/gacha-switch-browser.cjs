const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const {chromium}=require(process.env.PLAYWRIGHT_PATH || 'playwright');
const G=require('../app/studio/gacha.js'),root=path.resolve(__dirname,'..');
(async()=>{
 const temporary=await fs.mkdtemp(path.join(os.tmpdir(),'miden-gacha-switch-'));
 const proc=spawn(path.join(root,'.venv/Scripts/python.exe'),['-X','utf8',path.join(root,'studio.py'),'--port','0','--data-root',temporary],{windowsHide:true});
 let errorsText='';proc.stderr.on('data',b=>errorsText+=b);
 let browser;
 try{
  const url=await new Promise((resolve,reject)=>{const timeout=setTimeout(()=>reject(Error(errorsText||'startup timeout')),15000);proc.stdout.on('data',b=>{const m=String(b).match(/http:\/\/127\.0\.0\.1:\d+\//);if(m){clearTimeout(timeout);resolve(m[0]);}});});
  browser=await chromium.launch({headless:true,executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'});
  const page=await browser.newPage({viewport:{width:1280,height:960}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
  await page.goto(url);await page.waitForFunction(()=>S.token);
  const inputs=[['甲档',11,10],['乙档',22,5]].map(([title,seed,total])=>{const r=G.createRunner(G.DEFAULT_POOL,{seed});r.draw(total);return {title,snapshot:r.snapshot()};});
  const runs=await page.evaluate(async inputs=>{await api('/api/book/new',{title:'甲工程'});await api('/api/book/new',{title:'乙工程'});return Promise.all(inputs.map(input=>api('/api/w/gacha-runs',{book:'甲工程',...input})));},inputs);
  async function tools(){await page.locator('nav [data-page=tools]').click();await page.locator('[data-tools-tab=gacha]').click();await page.locator('#gachaProjectPick').waitFor();await page.waitForFunction(()=>!document.querySelector('#gachaProjectPick').disabled);}
  await tools();await page.locator('#gachaProjectPick').selectOption('book:甲工程');
  await page.locator('#gachaArchivePick').selectOption(runs[0].id);
  await page.waitForFunction(()=>document.querySelector('#gachaTotal').textContent.includes('已抽 10'));
  await page.locator('#gachaArchivePick').selectOption(runs[1].id);
  await page.waitForFunction(()=>document.querySelector('#gachaTotal').textContent.includes('已抽 5'));
  assert.equal(await page.locator('#gachaSeed').inputValue(),'22');
  await page.locator('#gachaDraw1').click();
  await page.waitForFunction(()=>document.querySelector('#gachaArchiveStatus').textContent.includes('完整记录 6'));
  let states=await page.evaluate(async ids=>Promise.all(ids.map(id=>api(query('/api/w/gacha-runs',{book:'甲工程',id})))),runs.map(r=>r.id));
  assert.deepEqual(states.map(r=>r.snapshot.total),[10,6]);
  const expected=G.createRunner(G.DEFAULT_POOL,{snapshot:inputs[1].snapshot});expected.draw(1);
  assert.deepEqual(states[1].snapshot,expected.snapshot());
  await page.locator('#gachaProjectPick').selectOption('book:乙工程');
  await page.waitForFunction(()=>document.querySelector('#gachaTotal').textContent.includes('已抽 0'));
  await page.locator('#gachaArchiveTitle').fill('乙工程首档');await page.locator('#gachaArchiveSave').click();
  await page.waitForFunction(()=>document.querySelector('#gachaArchiveStatus').textContent.includes('完整记录 0'));
  await page.locator('#gachaDraw10').click();await page.waitForFunction(()=>document.querySelector('#gachaArchiveStatus').textContent.includes('完整记录 10'));
  await page.locator('#gachaProjectPick').selectOption('book:甲工程');
  await page.waitForFunction(()=>document.querySelector('#gachaTotal').textContent.includes('已抽 6'));
  assert.match(await page.locator('#gachaActiveArchive').textContent(),/甲工程.*乙档/);
  await page.reload();await tools();await page.waitForFunction(()=>document.querySelector('#gachaTotal').textContent.includes('已抽 6'));
  // Seed edits must detach the archive and actually use the new RNG state.
  await page.locator('#gachaSeed').fill('123');await page.locator('#gachaDraw1').click();
  await page.waitForFunction(()=>document.querySelector('#gachaTotal').textContent.includes('已抽 1'));
  const seeded=G.createRunner(G.DEFAULT_POOL,{seed:123}).draw(1)[0];
  assert.equal(await page.locator('#gachaResult .gacha-card b').textContent(),seeded.name);
  states=await page.evaluate(async id=>api(query('/api/w/gacha-runs',{book:'甲工程',id})),runs[1].id);assert.equal(states.snapshot.total,6);
  // A response from an old panel must not replace a newly mounted panel.
  let release,arrived,handled;const gate=new Promise(r=>release=r),seen=new Promise(r=>arrived=r),done=new Promise(r=>handled=r);
  await page.route('**/api/w/gacha-runs?**',async route=>{if(new URL(route.request().url()).searchParams.get('id')===runs[0].id){arrived();await gate;await route.continue();handled();}else await route.continue();});
  await page.locator('#gachaArchivePick').selectOption(runs[0].id);await seen;
  await page.locator('nav [data-page=home]').click();await page.locator('#gachaTotal').waitFor({state:'detached'});release();await done;await page.unroute('**/api/w/gacha-runs?**');
  await tools();await page.waitForFunction(()=>document.querySelector('#gachaTotal').textContent.includes('已抽 6'),null,{timeout:4000}).catch(async e=>{console.error(await page.evaluate(()=>({total:document.querySelector('#gachaTotal')?.textContent,status:document.querySelector('#gachaArchiveStatus')?.textContent,project:document.querySelector('#gachaProjectPick')?.value,pick:document.querySelector('#gachaArchivePick')?.value,prefs:Object.fromEntries(Object.entries(localStorage).filter(([k])=>k.includes('gacha')))})));throw e;});
  // Book profiles support stable characters and both independent pools.
  await page.goto(url+'?window=project&book='+encodeURIComponent('甲工程'));await page.waitForFunction(()=>NovelWorkspace.info());
  const characters=await page.evaluate(async()=>[await api('/api/w/new',{book:'甲工程',kind:'character',title:'人物甲'}),await api('/api/w/new',{book:'甲工程',kind:'character',title:'人物乙'})]);
  await page.evaluate(()=>MidenStory.gacha());await page.locator('#bookGachaProfile option').nth(1).waitFor({state:'attached'});
  await page.locator('#bookGachaProfile').selectOption(characters[0].meta.entityId);await page.locator('[data-book-draw="10"]').click();
  await page.waitForFunction(()=>document.querySelector('#bookGachaCounters').textContent.includes('已模拟 10'));
  await page.locator('#bookGachaPool').selectOption('转生');await page.waitForFunction(()=>document.querySelector('#bookGachaCounters').textContent.includes('已模拟 0'));
  await page.locator('[data-book-draw="1"]').click();await page.waitForFunction(()=>document.querySelector('#bookGachaCounters').textContent.includes('已模拟 1'));
  await page.locator('#bookGachaProfile').selectOption(characters[1].meta.entityId);await page.waitForFunction(()=>document.querySelector('#bookGachaCounters').textContent.includes('已模拟 0'));
  await page.locator('#bookGachaProfile').selectOption(characters[0].meta.entityId);await page.waitForFunction(()=>document.querySelector('#bookGachaCounters').textContent.includes('已模拟 1'));
  await page.locator('#bookGachaPool').selectOption('界律');await page.waitForFunction(()=>document.querySelector('#bookGachaCounters').textContent.includes('已模拟 10'));
  assert.deepEqual(errors,[]);
  await page.locator('dialog').evaluate(d=>d.close());await page.evaluate(()=>MidenStory.gacha());await page.waitForFunction(()=>document.querySelector('#bookGachaCounters').textContent.includes('已模拟 10'));
  await fs.mkdir(path.join(root,'app/studio/screenshots'),{recursive:true});await page.screenshot({path:path.join(root,'app/studio/screenshots/gacha-profile-switch.png')});
  console.log('PASS: automatic archive load and RNG continuation; project isolation; remembered archive; seed change; stale panel response; stable character and pool switch; remembered book profile');
 }finally{await browser?.close();proc.kill();await fs.rm(temporary,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
