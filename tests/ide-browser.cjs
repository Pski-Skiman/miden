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
 // 合成测试的截图和结果随临时工程存放，不覆盖开发者留存的验收样本。
 const screenshots=path.join(temporary,'screenshots');await fs.mkdir(screenshots,{recursive:true});

 try{
  await page.goto(url);await page.locator('#newBook').click();await page.locator('#bookName').fill('菜单测试');await page.locator('#newBookForm .primary').click();await page.locator('#newResource').waitFor();
  async function create(title,parent='__default__'){await page.locator('#newResource').click();await page.locator('#resourceAllTypes').click();await page.locator('#resourceKind').selectOption('markdown');await page.locator('#resourceOptions summary').click();await page.locator('#resourceParent').selectOption(parent);await page.locator('#resourceName').fill(title);await page.locator('#resourceForm .primary').click();await page.locator('#resourceForm').waitFor({state:'hidden'});await page.waitForFunction(t=>document.querySelector('.resource-address')?.textContent.includes(t),title);}
  await create('保留');await create('删除目标');
  await page.locator('[data-resource="保留.md"]').click();await page.locator('[data-resource="删除目标.md"]').click({button:'right'});await page.getByRole('menuitem',{name:'删除文件…',exact:true}).click();await page.locator('#confirmRecycle').waitFor();assert((await page.locator('#dialog').innerText()).includes('删除目标'));await page.locator('#confirmRecycle').click();await page.locator('#dialog').waitFor({state:'hidden'});
  await page.locator('[data-resource="删除目标.md"]').waitFor({state:'hidden'});assert.equal(await page.locator('[data-resource="保留.md"]').count(),1);assert.equal(await page.locator('[data-resource-tab="删除目标.md"]').count(),0);
  await page.locator('#workspaceTree .workspace-menu > summary').click();await page.locator('#workspaceRecycle').click();await page.locator('[data-restore-recycle]').click();await page.locator('[data-resource="删除目标.md"]').waitFor();
  await page.locator('#workspaceTree .workspace-menu > summary').click();await page.locator('#newFolder').click();await page.locator('#folderName').fill('子目录');await page.locator('#folderForm .primary').click();await page.locator('[data-folder-select="子目录"]').waitFor();await create('内部文件','子目录');
  await page.locator('[data-folder-select="子目录"]').click({button:'right'});await page.getByRole('menuitem',{name:'重命名 / 移动…',exact:true}).click();await page.locator('#moveFolderPath').fill('改名目录');await page.locator('#moveFolderForm .primary').click();await page.locator('[data-resource="改名目录/内部文件.md"]').waitFor();assert.equal(await page.locator('[data-resource-tab="改名目录/内部文件.md"]').count(),1);
  await page.locator('[data-folder-select="改名目录"]').click({button:'right'});await page.getByRole('menuitem',{name:'删除文件夹…',exact:true}).click();await page.locator('#confirmRecycle').click();await page.locator('#dialog').waitFor({state:'hidden'});await page.locator('[data-folder-select="改名目录"]').waitFor({state:'hidden'});
  await page.locator('#workspaceTree .workspace-menu > summary').click();await page.locator('#workspaceRecycle').click();await page.locator('[data-restore-recycle]').click();await page.locator('[data-resource="改名目录/内部文件.md"]').waitFor();
  await page.locator('[data-resource="保留.md"]').click();await page.locator('[data-resource="删除目标.md"]').click();await page.locator('[data-resource-tab="保留.md"]').click({button:'right'});await page.getByRole('menuitem',{name:'关闭其他标签',exact:true}).click();assert.equal(await page.locator('[data-resource-tab]').count(),1);assert.equal(await page.locator('[data-resource="删除目标.md"]').count(),1);
  await page.locator('[data-resource="保留.md"]').focus();await page.keyboard.press('Shift+F10');await page.getByRole('menu').waitFor();await page.keyboard.press('Escape');assert.equal(await page.getByRole('menu').count(),0);
  await page.locator('nav [data-page=home]').click();await page.locator('[data-book="菜单测试"]').click({button:'right'});await page.getByRole('menuitem',{name:'移入回收站…',exact:true}).click();await page.locator('#confirmRecycle').click();await page.locator('#dialog').waitFor({state:'hidden'});await page.locator('[data-book="菜单测试"]').waitFor({state:'hidden'});
  await page.locator('#homeRecycle').click();await page.locator('[data-restore-recycle]').click();await page.locator('[data-book="菜单测试"]').waitFor();await page.screenshot({path:path.join(screenshots,'project-manager.png'),fullPage:true});
  await page.locator('[data-book="菜单测试"]').click();await page.locator('[data-resource="保留.md"]').click({button:'right'});await page.screenshot({path:path.join(screenshots,'context-menu.png'),fullPage:true});await page.keyboard.press('Escape');
  await page.locator('[data-resource="删除目标.md"]').click({button:'right'});await page.getByRole('menuitem',{name:'删除文件…',exact:true}).click();await page.locator('#confirmRecycle').click();await page.locator('#dialog').waitFor({state:'hidden'});
  assert.equal(await page.locator('[data-resource="删除目标.md"]').count(),0);
  await page.locator('#workspaceTree .workspace-menu > summary').click();await page.locator('#workspaceRecycle').click();await page.locator('[data-purge-recycle]').click();assert.equal(await page.locator('#confirmPurge').isDisabled(),true);await page.locator('#purgeWords').fill('永久删除');await page.locator('#confirmPurge').click();await page.waitForFunction(()=>document.querySelector('#dialog')?.textContent.includes('没有待恢复内容'));assert.equal(await page.locator('[data-resource="保留.md"]').count(),1);
  assert.deepEqual(errors,[]);assert.deepEqual(http,[]);
  const result={passed:true,checks:['right-click deletes addressed file rather than current editor','file/folder/book recoverable deletion and restore','folder rename preserves open tab','close other tabs keeps disk files','keyboard context menu','typed confirmation purges only selected recycled item'],storage:'isolated temporary workspace'};await fs.writeFile(path.join(temporary,'ide-results.json'),JSON.stringify(result,null,2));console.log(result);
 }catch(error){await page.screenshot({path:path.join(screenshots,'ide-failure.png'),fullPage:true});console.error({errors,http});throw error;}
 finally{await browser.close();proc.kill();}
})().catch(e=>{console.error(e);process.exitCode=1;});
