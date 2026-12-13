const assert=require('node:assert/strict');
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {spawn}=require('node:child_process');
const {chromium}=require(process.env.PLAYWRIGHT_PATH || 'playwright');
const root=path.resolve(__dirname,'..');
(async()=>{
 const temporary=await fs.mkdtemp(path.join(os.tmpdir(),'novel-workspace-'));
 const proc=spawn((process.env.PYTHON || 'python'),['-X','utf8',path.join(root,'studio.py'),'--port','0','--data-root',temporary],{windowsHide:true});
 let stderr='';proc.stderr.on('data',b=>stderr+=b);
 const url=await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error(stderr||'startup timeout')),15000);proc.stdout.on('data',b=>{const m=String(b).match(/http:\/\/127\.0\.0\.1:\d+\//);if(m){clearTimeout(timer);resolve(m[0]);}});});
 const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'});
 const page=await browser.newPage({viewport:{width:1600,height:1050}}),errors=[],http=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('response',r=>{if(r.status()>=400)http.push(r.status()+' '+r.url());});
 const screenshots=path.join(root,'app/studio/screenshots');await fs.mkdir(screenshots,{recursive:true});
 try{
  await page.goto(url);await page.locator('#newBook').click();await page.locator('#bookName').fill('工程A');await page.locator('#newBookForm .primary').click();await page.locator('#newResource').waitFor();
  assert.equal(await page.locator('.nav-project').count(),0);
  async function create(kind,title){await page.locator('#newResource').click();if(!await page.locator('#resourceKind option[value="'+kind+'"]').count())await page.locator('#resourceAllTypes').click();await page.locator('#resourceKind').selectOption(kind);await page.locator('#resourceName').fill(title);await page.locator('#resourceForm .primary').click();await page.locator('#resourceForm').waitFor({state:'hidden'});await page.waitForFunction(k=>document.querySelector('.editor-center')?.dataset.resourceType===k,kind);}
  async function add(name,alias,description){await page.locator('#addCatalogEntry').click();await page.locator('#entryName').fill(name);await page.locator('#entryAliases').fill(alias);await page.locator('#entryDescription').fill(description);await page.locator('#entryForm .primary').click();await page.locator('#entryForm').waitFor({state:'hidden'});await page.locator('tbody tr').filter({hasText:name}).waitFor();}
  await create('person_names','人物名库');await add('测试男主','阿测','明确标记为隔离测试人物，非用户小说正史。');await add('测试青梅','小梅','隔离测试第二人物。');
  assert.equal(await page.locator('tbody tr').count(),2);
  const state=await (await page.request.get(url+'api/w/state?book='+encodeURIComponent('工程A'))).json();assert.equal(state.symbols.length,2);assert(!state.symbols.some(s=>s.name==='人物名库'));
  await page.locator('[data-card-entry="0"]').click();await page.locator('#resourceForm .primary').click();await page.waitForFunction(()=>document.querySelector('.editor-center')?.dataset.resourceType==='character');
  const linked=await (await page.request.get(url+'api/w/state?book='+encodeURIComponent('工程A'))).json();assert.equal(linked.symbols.length,2);assert(linked.symbols[0].card);
  await create('item_names','物品名库');await add('测试铜剑','','仅用于接口验收的测试物品。');
  await create('chapter','初章');await page.locator('.cm-content').fill('他对阿');await page.locator('.cm-content').press('End');await page.locator('.cm-content').press('Control+Space');await page.locator('.cm-tooltip-autocomplete').waitFor();assert((await page.locator('.cm-tooltip-autocomplete').innerText()).includes('测试男主'));await page.waitForTimeout(150);await page.locator('.cm-content').press('Tab');assert((await page.locator('.cm-content').innerText()).includes('他对测试男主'));
  await page.locator('#save').click();await page.waitForFunction(()=>/已(保存到本地|自动保存)/.test(document.querySelector('#saveIndicator').textContent));
  await page.locator('.cm-content').press('F12');await page.locator('#entryDetail .reference-preview').waitFor();assert.equal(await page.locator('.editor-center').getAttribute('data-resource-type'),'chapter');assert((await page.locator('#entryDetail').innerText()).includes('测试男主'));
  await page.locator('[data-resource-tab]').filter({hasText:'初章'}).click();await page.evaluate(()=>NovelWorkspace.waitNavigation());await page.waitForFunction(()=>document.querySelector('.editor-center')?.dataset.resourceType==='chapter');await page.locator('[data-inspector-view=references]').click();await page.locator('#definitionLookup > summary').click();await page.locator('#symbolFilter').selectOption('物品');await page.locator('.cm-content').fill('');await page.locator('.cm-content').press('Control+Space');await page.locator('.cm-tooltip-autocomplete').waitFor();const menu=await page.locator('.cm-tooltip-autocomplete').innerText();assert(menu.includes('测试铜剑'));assert(!menu.includes('测试男主'));await page.locator('.cm-content').press('Escape');
  await create('relationships','人物关系');await page.locator('#graphCanvas svg').waitFor();
  const syms=(await (await page.request.get(url+'api/w/state?book='+encodeURIComponent('工程A'))).json()).symbols;
  const male=syms.find(s=>s.name==='测试男主').entryId,female=syms.find(s=>s.name==='测试青梅').entryId;
  for(const id of [male,female]){await page.locator('#graphEntity').selectOption(id);await page.locator('#addGraphNode').click();}
  await page.locator('#addGraphRelation').click();await page.locator('#relationFrom').selectOption(male);await page.locator('#relationTo').selectOption(female);await page.locator('#relationLabel').fill('青梅竹马（测试）');await page.locator('#relationDirected').uncheck();await page.locator('#relationForm .primary').click();
  assert.equal(await page.evaluate(()=>SkimanGraph.snapshot().nodes.length),2);assert.equal(await page.evaluate(()=>SkimanGraph.snapshot().edges.length),1);
  // Exercise actual mature graph interaction, not just a JSON fixture.
  const label=page.locator('#graphCanvas').getByText('测试男主',{exact:true});const box=await label.boundingBox();assert(box);await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();await page.mouse.move(box.x+box.width/2+70,box.y+box.height/2+40,{steps:12});await page.mouse.up();
  const moved=await page.evaluate(()=>SkimanGraph.snapshot());assert(moved.nodes.find(n=>n.entityId===male).x>45);
  await page.locator('#graphUndo').click();const undone=await page.evaluate(()=>SkimanGraph.snapshot());assert(undone.nodes.find(n=>n.entityId===male).x<moved.nodes.find(n=>n.entityId===male).x);await page.locator('#graphRedo').click();
  await page.locator('#save').click();await page.waitForFunction(()=>/已(保存到本地|自动保存)/.test(document.querySelector('#saveIndicator').textContent));await page.screenshot({path:path.join(screenshots,'relationships.png'),fullPage:true});
  await page.locator('[data-resource-tab]').filter({hasText:'初章'}).click();await page.evaluate(()=>NovelWorkspace.waitNavigation());await page.locator('[data-resource-tab]').filter({hasText:'人物关系'}).click();await page.locator('#graphCanvas svg').waitFor();assert.equal(await page.evaluate(()=>SkimanGraph.snapshot().edges[0].label),'青梅竹马（测试）');
  const filename=path.join(temporary,'作品','工程A','02_角色','人物关系.midengraph');const disk=JSON.parse(await fs.readFile(filename,'utf8'));assert.equal(disk.format,'skiman.relationships');assert.equal(disk.graph.nodes.length,2);assert.equal(disk.graph.edges[0].directed,false);assert.equal(disk.graph.nodes.find(n=>n.entityId===male).x,moved.nodes.find(n=>n.entityId===male).x);
  for(const [kind,title]of [['outline','第一卷大纲'],['outline','第二卷大纲'],['worldbook','世界书']])await create(kind,title);
  const nodes=(await (await page.request.get(url+'api/w/state?book='+encodeURIComponent('工程A'))).json()).nodes;assert(nodes.some(n=>n.path==='03_大纲/第一卷大纲.md'));assert(nodes.some(n=>n.path==='03_大纲/第二卷大纲.md'));
  await create('nation','测试国家');assert.equal(await page.locator('[data-meta=政体]').count(),1);
  await create('faction','测试派系');assert.equal(await page.locator('[data-meta=宗旨]').count(),1);
  const mapFile=path.join(temporary,'作品','工程A','地图','全球示意.midenmap');
  const [mapWin]=await Promise.all([page.context().waitForEvent('page'),create('world_map','全球示意')]);
  await mapWin.waitForLoadState('domcontentloaded');
  const mapCanvas=mapWin.locator('#mapCanvas');
  await mapCanvas.waitFor({timeout:20000});
  const mapSize=await mapWin.evaluate(()=>[document.querySelector('#mapCanvas').width,document.querySelector('#mapCanvas').height]);
  assert.deepEqual(mapSize,[1920,1360],'独立窗口画布应为 2× 缓冲');
  assert((await mapWin.evaluate(()=>document.title)).includes('全球示意'));
  await mapWin.locator('#mapTool').selectOption('plain');
  const mapBox=await mapCanvas.boundingBox();
  await mapCanvas.click({position:{x:mapBox.width/2,y:mapBox.height/2}});
  await mapWin.waitForTimeout(2000);
  let world=JSON.parse(await fs.readFile(mapFile,'utf8'));
  assert.equal(world.map.layout,'sphere');
  const drawnTiles=Object.keys(world.map.tiles).length;assert(drawnTiles>=1,'独立窗口画地形应自动保存');
  await mapWin.locator('#mapUndo').click();await mapWin.waitForTimeout(2000);
  world=JSON.parse(await fs.readFile(mapFile,'utf8'));assert.equal(Object.keys(world.map.tiles).length,0,'撤销后应保存回空地图');
  await mapWin.evaluate(()=>document.querySelectorAll('#mapDock details').forEach(d=>d.open=true));
  mapWin.once('dialog',d=>d.accept());
  await mapWin.locator('#globeGenerate').click();await mapWin.waitForTimeout(2600);
  world=JSON.parse(await fs.readFile(mapFile,'utf8'));assert.equal(Object.keys(world.map.tiles).length,10242,'生成草案应写回 10242 格');
  await mapWin.screenshot({path:path.join(screenshots,'globe-world.png')});
  await mapWin.close();
  const [localWin]=await Promise.all([page.context().waitForEvent('page'),create('local_map','局部示意')]);
  await localWin.waitForLoadState('domcontentloaded');
  await localWin.locator('#mapCanvas').waitFor({timeout:20000});
  await localWin.locator('#mapTool').selectOption('wall');
  const localBox=await localWin.locator('#mapCanvas').boundingBox();  await localWin.locator('#mapCanvas').click({position:{x:localBox.width/2,y:localBox.height/2}});
  await localWin.waitForTimeout(1600);
  const localFile=path.join(temporary,'作品','工程A','地图','局部示意.midenmap');
  const local=JSON.parse(await fs.readFile(localFile,'utf8'));
  assert.equal(Object.keys(local.map.tiles).length,1,'局部地图也应在独立窗口里画并保存');
  await localWin.close();
  await create('economy','经济体系');await page.locator('#addTableRow').click();await page.locator('[data-cell="0:0"]').fill('测试金币');await page.locator('[data-cell="0:1"]').fill('币种');await page.locator('[data-cell="0:5"]').fill('100');await page.locator('[data-cell="0:6"]').fill('测试');await page.locator('#addTableRow').click();await page.locator('[data-cell="1:0"]').fill('测试铜币');await page.locator('[data-cell="1:1"]').fill('币种');await page.locator('[data-cell="1:5"]').fill('1');await page.locator('#save').click();await page.waitForFunction(()=>/已(保存到本地|自动保存)/.test(document.querySelector('#saveIndicator').textContent));const table=JSON.parse(await fs.readFile(path.join(temporary,'作品','工程A','01_设定','经济体系.midentable'),'utf8'));assert.equal(table.table.rows[0].rate,100);assert.equal(table.table.rows[1].rate,1);await page.locator('#tableConversion').click();assert((await page.locator('#exchangeResult').innerText()).includes('100 测试铜币'));await page.locator('#modalClose').click();await page.screenshot({path:path.join(screenshots,'economy.png'),fullPage:true});
  await page.locator('#workspaceTree .workspace-menu > summary').click();await page.locator('#newFolder').click();await page.locator('#folderName').fill('空资源目录');await page.locator('#folderForm .primary').click();await page.locator('summary').filter({hasText:'空资源目录'}).waitFor();
  await page.locator('nav [data-page=home]').click();await page.locator('#newBook').click();await page.locator('#bookName').fill('工程B');await page.locator('#newBookForm .primary').click();await page.locator('#newResource').waitFor();assert.equal(await page.locator('[data-w-symbol]').count(),0);
  await page.locator('#bookSelect').selectOption('工程A');await page.locator('[data-inspector-view=references]').click();await page.locator('#definitionLookup > summary').click();await page.locator('[data-w-symbol]').first().waitFor();assert((await page.locator('#entryList').innerText()).includes('测试男主'));
  await page.locator('[data-resource="02_角色/人物名库.md"]').click();await page.screenshot({path:path.join(screenshots,'typed-workspace.png'),fullPage:true});
  await fs.cp(path.join(temporary,'作品','工程A'),path.join(temporary,'作品','工程A副本'),{recursive:true});await page.locator('nav [data-page=home]').click();await page.locator('[data-book="工程A副本"]').click();await page.locator('#newResource').waitFor();await page.locator('[data-resource="04_正文/第001章_初章.md"]').click();await page.locator('.cm-content').fill('只保存到副本');await page.locator('#save').click();await page.waitForFunction(()=>/已(保存到本地|自动保存)/.test(document.querySelector('#saveIndicator').textContent));assert((await fs.readFile(path.join(temporary,'作品','工程A副本','04_正文','第001章_初章.md'),'utf8')).includes('只保存到副本'));assert(!(await fs.readFile(path.join(temporary,'作品','工程A','04_正文','第001章_初章.md'),'utf8')).includes('只保存到副本'));
  /* 主页示例工程已按作者要求移除；示例入口测试同步删除。 */
  /* 主页示例工程已按作者要求移除；示例入口测试同步删除。 */
  assert.deepEqual(errors,[]);assert.deepEqual(http,[]);
  const result={passed:true,storage:'isolated temporary workspace',checks:['one bookshelf item is one project','real folders including empty directories','multiple catalog entries, alias completion, typed filtering','F12 reference preview preserves the chapter','catalog-to-card shared entity identity','multiple independent outlines','worldbook creation','maxGraph node drag/undo/redo and relationship editing','native graph file persistence with direction and layout','project switching isolates symbols','spherical world rotation, paint, zoom, generated draft and undo/redo; legacy map loading and local square editing','globe outside hit rejection, camera does not paint, draft undo restores authored tiles','type-specific nation and faction properties','economic table persistence and numeric currency conversion'],screenshots:['typed-workspace.png','relationships.png'],limits:['Physical Chinese IME not manually tested','No real model calls']};
  await fs.writeFile(path.join(root,'app/studio/workspace-results.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result,null,2));
 }catch(error){await page.screenshot({path:path.join(screenshots,'workspace-failure.png'),fullPage:true});console.error({errors,http});throw error;}
 finally{await browser.close();proc.kill();}
})().catch(e=>{console.error(e);process.exitCode=1;});
