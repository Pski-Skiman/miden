/* 从正式首页到独立编辑窗口、窗口占用、改名和恢复，所有数据限于临时目录。 */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {spawn} = require('node:child_process');
const {chromium} = require(process.env.PLAYWRIGHT_PATH || 'playwright');

(async () => {
  const data = await fs.mkdtemp(path.join(os.tmpdir(),'miden-manager-'));
  const proc = spawn(process.env.PYTHON || 'python', ['-X','utf8',path.resolve(__dirname,'../studio.py'),
    '--port','0','--data-root',data,'--sources-root',path.join(data,'sources')],{windowsHide:true});
  let browser;
  try {
    const url = await new Promise((resolve,reject)=>{
      const timeout = setTimeout(()=>reject(Error('本机服务启动超时')),15000);
      proc.stdout.on('data',chunk=>{
        const match=String(chunk).match(/http:\/\/127\.0\.0\.1:\d+\//);
        if(match){clearTimeout(timeout);resolve(match[0]);}
      });
    });
    browser = await chromium.launch({headless:true,channel:'msedge'});
    const context=await browser.newContext({viewport:{width:1280,height:800}});
    context.setDefaultTimeout(8000);
    const errors=[];
    context.on('page',page=>page.on('pageerror',error=>errors.push(error.message)));
    const home=await context.newPage();
    const old='雾海航行记',next='潮声',sentence='海上的最后一盏灯，在天明前熄灭了。';
    const shot=async(page,name)=>{
      if(process.env.MIDEN_SHOTS)await page.screenshot({animations:'disabled',path:path.join(process.env.MIDEN_SHOTS,name+'.png')});
    };
    await home.goto(url+'?window=home');
    await home.waitForSelector('#newBook');
    await shot(home,'home');
    await home.click('#openHomeProject');
    const missing=path.join(data,'不存在的文件夹');
    await home.fill('#novelFolderPath',missing);
    await home.click('#openFolderForm .primary');
    await home.locator('#openFolderForm [role=status]').filter({hasText:/目录/}).waitFor();
    assert.equal(await home.inputValue('#novelFolderPath'),missing);
    await home.click('#cancelOpen');
    await home.click('#newBook');
    await home.fill('#bookName',old);
    // 模拟作品已建成但首章创建失败。重新提交只创建首章。
    await home.route('**/api/w/new',route=>route.fulfill({status:400,json:{error:'标题无效'}}),{times:1});
    await home.fill('#firstChapter','灯塔');
    await home.click('#newBookForm .primary');
    await home.getByText(/首章未建成/).waitFor();
    assert.equal(await home.inputValue('#firstChapter'),'灯塔');
    const [editor]=await Promise.all([home.waitForEvent('popup'),home.click('#newBookForm .primary')]);
    await editor.waitForSelector('.cm-focused');
    await editor.keyboard.insertText(sentence);
    await editor.keyboard.press('Control+s');
    await editor.waitForFunction(()=>!window.skimanHasUnsaved());
    const chapter=path.join('04_正文','第001章_灯塔.md');
    assert.ok((await fs.readFile(path.join(data,'作品',old,chapter),'utf8')).includes(sentence));
    await editor.click('#toggleFormatting');
    await editor.selectOption('#markdownMode','read');
    await editor.selectOption('#markdownMode','live');
    assert.ok(await editor.isHidden('#formatBarHost'));
    await editor.click('#theme');
    await editor.locator('[data-resource="03_大纲/章纲.md"]').click({button:'right'});
    await editor.getByRole('menuitem',{name:'在右栏对照'}).click();
    await editor.locator('#compareBody').waitFor();
    await editor.waitForFunction(()=>document.querySelector('#compareBody').textContent!=='正在读取…');
    assert.equal(await editor.evaluate(()=>NovelWorkspace.current().text),sentence);
    await shot(editor,'writing');
    await editor.click('#closeCompare');
    await editor.setViewportSize({width:900,height:600});
    // 常用类型可直接新建，完整列表按关键字定位。切换时保留输入。
    await editor.click('#newResource');
    await editor.click('.kind-common [data-kind=character]');
    await editor.fill('#resourceName','海港');
    await shot(editor,'creation');
    await editor.click('#resourceAllTypes');
    const filter=editor.locator('#resourceBrowse input');
    await filter.fill('地名库');
    await filter.press('Enter');
    assert.equal(await editor.inputValue('#resourceName'),'海港');
    assert.match(await editor.innerText('#resourceSelected'),/地名库/);
    await editor.click('#resourceSubmit');
    await editor.waitForFunction(()=>NovelWorkspace.current()?.resourceType==='place_names');
    assert.deepEqual(await editor.locator('#resourceStatus option').allTextContents(),['草稿','定稿']);
    await editor.locator('[data-resource-tab="04_正文/第001章_灯塔.md"]').click();
    await editor.click('#focus');
    assert.ok(await editor.isVisible('#focus'));
    await editor.click('#focus');
    await editor.keyboard.press('Control+Shift+p');
    await editor.locator('#dialog').getByText('全部操作',{exact:true}).waitFor();
    await editor.keyboard.press('Escape');
    await editor.keyboard.press('Control+p');
    await editor.fill('#jumpTerm','不可能的查询');
    await editor.locator('#jumpResults [role=status]').waitFor();
    await editor.fill('#jumpTerm','新建章节');
    await editor.keyboard.press('ArrowDown');
    await editor.keyboard.press('Enter');
    await editor.waitForSelector('#chapterName');
    await editor.keyboard.press('Escape');
    await home.fill('#projectFilter','无匹配');
    await home.click('#clearProjects');
    await home.click('.book-card summary');
    await home.click('[data-rename-book]');
    await home.fill('#renameBookTitle',next);
    await home.click('#renameBookForm .primary');
    await home.getByText(/请先保存并关闭/).waitFor();
    // 单独打开的地图也会使用原工程路径，不能只检查正文窗口。
    const mapDoc=await editor.evaluate(()=>api('/api/w/new',{book:S.book,kind:'local_map',title:'航线'}));
    const map=await context.newPage();
    await map.goto(url+'map-window.html?'+new URLSearchParams({book:old,path:mapDoc.path}));
    await map.waitForSelector('#mapZoomIn');
    await editor.close();
    await home.click('#renameBookForm .primary');
    await home.getByText(/请先保存并关闭/).waitFor();
    await map.close();
    const cacheKey=await home.evaluate(()=>{
      const key='miden-session:'+(S.dataRoot+'/作品/潮声').replaceAll('\\','/').toLowerCase();
      localStorage.setItem(key,JSON.stringify({docs:[{draft:{text:'早期草稿'}}]}));
      return key;
    });
    await home.click('#renameBookForm .primary');
    await home.getByText(/避免混用草稿/).waitFor();
    await home.evaluate(key=>localStorage.removeItem(key),cacheKey);
    await home.click('#renameBookForm .primary');
    await home.waitForSelector('[data-book="潮声"]');
    assert.deepEqual(await fs.readdir(path.join(data,'作品')),[next]);
    assert.ok((await fs.readFile(path.join(data,'作品',next,chapter),'utf8')).includes(sentence));
    assert.ok((await home.innerText('.recent-workspace')).includes(next));
    await home.click('#newBook');
    await home.fill('#bookName',next);
    await home.click('#newBookForm .primary');
    await home.getByText(/已有同名作品/).waitFor();
    await home.click('#cancelBook');
    await home.waitForFunction(()=>document.querySelector('.open-book span')?.textContent.includes('15 个汉字'));
    await shot(home,'books');
    await home.locator('[data-book="潮声"]').press('F2');
    await home.waitForSelector('#renameBookTitle');
    await home.keyboard.press('Escape');
    assert.ok(await home.isVisible('[data-book="潮声"]'));
    const [again]=await Promise.all([home.waitForEvent('popup'),home.click('#continueBook')]);
    await again.waitForSelector('.cm-focused');
    assert.equal(await again.evaluate(()=>NovelWorkspace.current().text),sentence);
    assert.ok(await again.isHidden('#formatBarHost'));
    // 文件名和文件夹分开编辑。省去扩展名，保留相对位置、身份和正文。
    const id=await again.evaluate(()=>NovelWorkspace.current().docId);
    await again.locator('[data-resource-tab="04_正文/第001章_灯塔.md"]').press('F2');
    assert.equal(await again.inputValue('#renameResourcePath'),'灯塔');
    await again.fill('#renameResourcePath','灯影');
    await again.click('#renameResourceForm .primary');
    await again.waitForSelector('[data-resource="04_正文/第001章_灯影.md"]');
    await again.waitForSelector('[data-resource-tab="04_正文/第001章_灯影.md"]');
    assert.equal(await again.evaluate(()=>NovelWorkspace.current().docId),id);
    await again.click('#workspaceTree .workspace-menu summary');
    await again.click('#newFolder');
    await again.selectOption('#folderParent','');
    await again.fill('#folderName','随记');
    await again.click('#folderForm .primary');
    await again.click('[data-folder-select="随记"]',{button:'right'});
    await again.getByRole('menuitem',{name:'重命名 / 移动…'}).click();
    await again.fill('#moveFolderPath','札记');
    await again.click('#moveFolderForm .primary');
    await again.waitForSelector('[data-folder-select="札记"]');
    // 移动普通文件到新目录，再重载验证。目录和文件名都不要求用户输入路径。
    await again.locator('[data-resource="03_大纲/章纲.md"]').press('F2');
    await again.selectOption('#moveParent','札记');
    await again.click('#renameResourceForm .primary');
    await again.waitForSelector('[data-resource-tab="札记/章纲.md"]');
    await again.reload();
    await again.waitForSelector('[data-resource-tab="札记/章纲.md"]');
    assert.ok((await fs.readFile(path.join(data,'作品',next,'04_正文','第001章_灯影.md'),'utf8')).includes(sentence));
    assert.deepEqual(errors,[]);
    console.log('作品创建、失败重试、正文保存、格式栏、快捷查找、占用保护、改名和重开通过',browser.version());
  } finally {
    await browser?.close();
    proc.kill();
  }
})().catch(error=>{console.error(error);process.exitCode=1;});
