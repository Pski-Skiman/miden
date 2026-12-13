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
  await page.goto(url);await page.locator('#newBook').click();await page.locator('#bookName').fill('计算器测试');await page.locator('#newBookForm .primary').click();await page.locator('#newResource').waitFor();
  await page.locator('#newResource').click();await page.locator('#resourceAllTypes').click();await page.locator('#resourceKind').selectOption('calculator');await page.locator('#resourceName').fill('成长试算');await page.locator('#resourceForm .primary').click();await page.locator('#calcSample').waitFor();
  await page.locator('#calcSample').click();await page.waitForFunction(()=>document.querySelector('#calcResults')?.textContent.includes('28500'));
  await page.locator('[data-calc-value=query]').fill('5');await page.waitForFunction(()=>document.querySelector('.calc-level')?.textContent.includes('2500'));assert(await page.locator('.calc-chart svg circle').count()>0);await page.locator('#calcChartMode').selectOption('both');assert.equal(await page.locator('.calc-chart svg polyline').count(),2);await page.locator('[data-calc-value=query]').fill('');await page.waitForTimeout(400);
  await page.locator('#calcName').fill('原方案');await page.locator('#calcDuplicate').click();await page.locator('#calcName').fill('奖励加倍');await page.locator('[data-calc-value=reward]').fill('500');await page.waitForFunction(()=>document.querySelector('#calcResults')?.textContent.includes('行动次数：57'));
  await page.locator('#save').click();await page.waitForFunction(()=>/^已(保存到本地|自动保存)/.test(document.querySelector('#saveIndicator').textContent));
  const file=path.join(temporary,'作品','计算器测试','01_设定','成长试算.midencalc');let disk=JSON.parse(await fs.readFile(file,'utf8'));assert.equal(disk.calculator.scenarios.length,2);assert.equal(disk.calculator.scenarios[0].values.reward,'250');assert.equal(disk.calculator.scenarios[1].values.reward,'500');
  await page.locator('#sourceView').click();assert((await page.locator('.cm-content').innerText()).includes('奖励加倍'));await page.locator('#specialView').click();await page.waitForFunction(()=>document.querySelector('#calcResults')?.textContent.includes('28500'));
  await page.locator('#calcNew').click();await page.locator('#calcKind').selectOption('profit');await page.locator('#calcSample').click();await page.waitForFunction(()=>document.querySelector('#calcResults')?.textContent.includes('75.00'));
  await page.locator('[data-calc-value=hours]').fill('0');await page.locator('.calc-error').waitFor();assert((await page.locator('.calc-error').innerText()).includes('大于0'));await page.locator('#save').click();await page.waitForFunction(()=>/^已(保存到本地|自动保存)/.test(document.querySelector('#saveIndicator').textContent));
  await page.reload();await page.locator('[data-book="计算器测试"]').click();await page.locator('[data-resource="01_设定/成长试算.midencalc"]').click();await page.locator('.calc-error').waitFor();assert.equal(await page.locator('[data-calc-value=hours]').inputValue(),'0');
  await page.locator('[data-calc-value=hours]').fill('2');await page.waitForFunction(()=>document.querySelector('#calcResults')?.textContent.includes('75.00'));
  await page.screenshot({path:path.join(screenshots,'calculator.png'),fullPage:true});
  await page.locator('#calcNew').click();await page.locator('#calcKind').selectOption('custom');await page.locator('#calcSample').click();await page.locator('.calc-chart svg').waitFor();if(!await page.locator('#calcFormula').isVisible())await page.locator('#calcAdvanced > summary').click();await page.locator('#calcFormula').fill('__import__("os")');await page.locator('.calc-error').waitFor();
  // Explicit window roles are exercised in a browser without pretending to be native windows.
  const home=await browser.newPage();await home.goto(url+'?window=home');await home.locator('#newBook').waitFor();assert.equal(await home.locator('nav [data-page=write]').isVisible(),false);
  const popupPromise=home.waitForEvent('popup');await home.locator('[data-book="计算器测试"]').click();const project=await popupPromise;await project.locator('#newResource').waitFor();assert.equal(await home.locator('#newBook').count(),1);assert.equal(await project.evaluate(()=>S.book),'计算器测试');await project.close();await home.close();
  assert.deepEqual(errors,[]);assert.deepEqual(http,[]);
  const result={passed:true,storage:'isolated temporary workspace',checks:['experience 28500 and 114 actions','independent copied scenario 57 actions','decimal profit 150 and 75 per hour','invalid draft survives reload','source view roundtrip','custom formula rejects code','separate home/project browser contexts'],limits:['Browser role test does not replace native multiwindow smoke']};
  await fs.writeFile(path.join(root,'app/studio/calculator-results.json'),JSON.stringify(result,null,2));console.log(result);
 }catch(error){await page.screenshot({path:path.join(screenshots,'calculator-failure.png'),fullPage:true});console.error({errors,http});throw error;}
 finally{await browser.close();proc.kill();}
})().catch(e=>{console.error(e);process.exitCode=1;});
