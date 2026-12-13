/* 地图要素：区域框选、河流画线、选中与删除 */
const assert=require('node:assert/strict');
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {spawn}=require('node:child_process');
const {chromium}=require(process.env.PLAYWRIGHT_PATH || 'playwright');
const { createWorldMapFixture } = require('./fixtures/world-map.cjs');
const root=path.resolve(__dirname,'..');
(async()=>{
 const temporary=await fs.mkdtemp(path.join(os.tmpdir(),'map-feature-'));
 const proc=spawn((process.env.PYTHON || 'python'),['-X','utf8',path.join(root,'studio.py'),'--port','0','--data-root',temporary],{windowsHide:true});
 const url=await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('startup timeout')),15000);proc.stdout.on('data',b=>{const m=String(b).match(/http:\/\/127\.0\.0\.1:\d+\//);if(m){clearTimeout(timer);resolve(m[0]);}});});
 const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'});
 const page=await browser.newPage({viewport:{width:1500,height:1000}}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 try{
  const { book, path: rel } = await createWorldMapFixture(url);
  await page.goto(url+'map-window.html?'+new URLSearchParams({book,path:rel,title:'地图'}));
  await page.locator('#mapCanvas').waitFor();await page.waitForTimeout(1400);
  await page.locator('#mapFlatView').click();await page.waitForTimeout(700);
  const canvas=page.locator('#mapCanvas');
  await page.locator('#flatFeatureKind').selectOption('region');
  await page.locator('#flatFeatureDraw').click();
  for(const [x,y] of [[400,300],[460,300],[430,360]]){await canvas.click({position:{x,y}});await page.waitForTimeout(180);}
  await page.locator('#flatFeatureFinish').click();await page.waitForTimeout(350);
  await page.locator('#regionCellsLabel').fill('测试区域');
  await page.locator('#regionCellsForm .primary').click();await page.waitForTimeout(800);
  assert(await page.locator('#mapFeatureSelect').inputValue(),'区域保存后应自动选中');
  const before=await page.locator('#mapFeatureSelect option').count();
  await page.locator('#flatFeatureDelete').click();await page.waitForTimeout(600);
  assert.equal(await page.locator('#mapFeatureSelect option').count(),before-1,'删除选中按钮应移除区域');

  await page.locator('#flatFeatureKind').selectOption('river');
  assert.equal((await page.locator('#flatFeatureDraw span').innerText()),'画线');
  await page.locator('#flatFeatureDraw').click();
  for(const [x,y] of [[500,300],[560,340],[620,330]]){await canvas.click({position:{x,y}});await page.waitForTimeout(180);}
  await page.locator('#flatFeatureFinish').click();await page.waitForTimeout(350);
  await page.locator('#flatFeatureLabel').fill('测试河流');
  await page.locator('#flatFeatureForm .primary').click();await page.waitForTimeout(800);
  const riverId=await page.locator('#mapFeatureSelect').inputValue();
  assert(riverId,'河流保存后应自动选中');
  assert((await page.locator('#mapFeatureSelect option').allTextContents()).some(t=>t.includes('河流')),'要素列表应包含河流');
  await canvas.click({position:{x:560,y:340}});await page.waitForTimeout(400);
  assert.equal(await page.locator('#mapFeatureSelect').inputValue(),riverId,'点击河流应选中');
  await page.locator('#flatFeatureDelete').click();await page.waitForTimeout(600);
  assert(!(await page.locator('#mapFeatureSelect option').allTextContents()).some(t=>t.includes('测试河流')),'河流应可删除');

  await page.locator('#mapGlobeView').click();await page.waitForTimeout(600);
  await page.locator('#mapNewFeature').click({force:true});await page.waitForTimeout(300);
  await page.locator('#featureKind').selectOption('region');
  await page.locator('#featureLabel').fill('球面区域');
  await page.locator('#cartographyForm .primary').click();await page.waitForTimeout(500);
  assert((await page.locator('#mapCoordinate').innerText()).includes('区域框选'),'球面新建区域应进入地块框选');
  assert.deepEqual(errors,[]);
  console.log('map-feature 通过 8');
 } finally {await browser.close();proc.kill();}
})().catch(e=>{console.error(e);process.exitCode=1;});
