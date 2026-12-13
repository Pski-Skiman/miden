/* 模板页：树状分类、筛选、迁移、新建、删除 */
const assert=require('node:assert/strict');
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {spawn}=require('node:child_process');
const {chromium}=require(process.env.PLAYWRIGHT_PATH || 'playwright');
const root=path.resolve(__dirname,'..');
(async()=>{
 const temporary=await fs.mkdtemp(path.join(os.tmpdir(),'template-crud-'));
 await fs.cp(path.join(root,'作品'),path.join(temporary,'作品'),{recursive:true});
 await fs.cp(path.join(root,'模板'),path.join(temporary,'模板'),{recursive:true});
 const proc=spawn((process.env.PYTHON || 'python'),['-X','utf8',path.join(root,'studio.py'),'--port','0','--data-root',temporary],{windowsHide:true});
 const url=await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('startup timeout')),15000);proc.stdout.on('data',b=>{const m=String(b).match(/http:\/\/127\.0\.0\.1:\d+\//);if(m){clearTimeout(timer);resolve(m[0]);}});});
 const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'});
 const page=await browser.newPage({viewport:{width:1500,height:1100}}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 try{
  await page.goto(url);await page.waitForTimeout(600);
  await page.locator('nav [data-page=templates]').click();await page.locator('#templateFilter').waitFor();
  await page.waitForTimeout(1200);
  assert((await page.locator('.template-row').count())>=20,'应载入全局模板');
  await page.locator('#templateFilter').fill('人物');
  await page.waitForTimeout(800);
  assert((await page.locator('.template-row').count())>=2,'筛选人物模板');
  await page.locator('#templateFilter').fill('');
  await page.waitForTimeout(800);
  const first=page.locator('#templateGlobal [data-template-move]').first();
  const name=(await first.getAttribute('data-template-move')).split('/').pop();
  await first.click();await page.locator('#moveTemplateScope').selectOption('book');await page.locator('#moveTemplateForm .primary').click();
  await page.waitForTimeout(1100);
  assert((await page.locator('#templateLocal .template-row').count())>=1,'迁移后本书应出现模板');
  page.once('dialog',d=>d.accept());
  await page.locator('#templateLocal [data-template-delete]').first().click();
  await page.waitForTimeout(1000);
  assert.equal(await page.locator('#templateLocal .template-row', {hasText:name}).count(),0,'删除后应消失');
  await page.locator('#newTemplate').click();
  await page.locator('#templateName').fill('CRUD 测试模板');
  await page.locator('#templateCategory').fill('基础');
  await page.locator('#templateBody').fill('# CRUD 测试模板\n\n## 小节');
  await page.locator('#newTemplateForm .primary').click();
  await page.waitForTimeout(1100);
  assert.equal(await page.locator('.template-row', {hasText:'CRUD 测试模板'}).count(),1,'新建后应出现在树中');
  await page.locator('#templateCollapse').click();
  await page.locator('#templateExpand').click();
  assert.deepEqual(errors,[]);
  console.log('template-crud 通过 6');
 } finally {await browser.close();proc.kill();}
})().catch(e=>{console.error(e);process.exitCode=1;});
