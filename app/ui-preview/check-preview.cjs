// Isolated browser checks: no real manuscript or external request is used.
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const http=require('node:http');
const {chromium}=require(process.env.PLAYWRIGHT_PATH || 'playwright');
const root=__dirname;
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.png':'image/png','.ogg':'audio/ogg','.woff':'font/woff','.json':'application/json'};
const server=http.createServer(async(req,res)=>{try{const url=new URL(req.url,'http://localhost');const file=path.resolve(root,'.'+decodeURIComponent(url.pathname==='/'?'/index.html':url.pathname));if(!file.startsWith(root+path.sep)){res.writeHead(403);res.end();return;}const data=await fs.readFile(file);res.writeHead(200,{'Content-Type':mime[path.extname(file)]||'application/octet-stream'});res.end(data);}catch(_){res.writeHead(404);res.end();}});
(async()=>{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const url=`http://127.0.0.1:${server.address().port}/`;
 const browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:1040}});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>route.request().url().startsWith(url)?route.continue():route.abort());
  await page.goto(url);await fs.mkdir(path.join(root,'screenshots'),{recursive:true});
  assert.equal(await page.locator('.book-card').count(),3);
  assert.equal(await page.locator('img').evaluateAll(imgs=>imgs.every(i=>i.complete&&i.naturalWidth>0)),true);
  await page.screenshot({path:path.join(root,'screenshots/home-dark.png'),fullPage:true});
  await page.locator('nav [data-page=write]').click();
  await page.locator('#draft').fill('林');await page.locator('#draft').press('End');await page.locator('#draft').press('Control+Space');
  await page.locator('#completion [data-candidate="0"]').waitFor({state:'visible'});await page.locator('#draft').press('Tab');
  assert.equal(await page.locator('#draft').inputValue(),'林砚');
  const imeSafe=await page.locator('#draft').evaluate(el=>{el.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));const key=new KeyboardEvent('keydown',{key:'Tab',bubbles:true,cancelable:true,isComposing:true});el.dispatchEvent(key);const ok=!key.defaultPrevented;el.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true}));return ok;});assert(imeSafe);
  await page.locator('#draft').fill('他说,好好好。');assert((await page.locator('#inspector').innerText()).includes('本章文本命中 0 处'));await page.locator('#runCheck').click();assert.equal(await page.locator('[data-issue]').count(),2);await page.locator('[data-issue="0"]').click();
  assert.equal(await page.locator('#draft').evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd)),',');
  await page.locator('#saveDraft').click();const before=await page.evaluate(()=>JSON.parse(localStorage.getItem('skiman-isolated-preview-v1')).days);await page.locator('#saveDraft').click();const after=await page.evaluate(()=>JSON.parse(localStorage.getItem('skiman-isolated-preview-v1')).days);assert.deepEqual(after,before);
  await page.screenshot({path:path.join(root,'screenshots/write-dark.png'),fullPage:true});
  await page.locator('nav [data-page=library]').click();
  await page.locator('#readingText').evaluate(el=>{const node=el.firstChild;const start=node.textContent.indexOf('韩岱');const range=document.createRange();range.setStart(node,start);range.setEnd(node,start+2);window.getSelection().removeAllRanges();window.getSelection().addRange(range);el.dispatchEvent(new MouseEvent('mouseup',{bubbles:true}));});
  await page.locator('#noteText').fill('此处作为来源明确的测试条目。');await page.locator('#saveNote').click();assert.equal(await page.locator('#readingText mark').innerText(),'韩岱');
  await page.reload();await page.locator('nav [data-page=library]').click();assert.equal(await page.locator('.note-item').count(),1);assert.equal(await page.locator('#readingText mark').innerText(),'韩岱');
  await page.screenshot({path:path.join(root,'screenshots/library-dark.png'),fullPage:true});
  await page.locator('nav [data-page=settings]').click();await page.locator('#uiFont').selectOption('hei');await page.locator('#novelFont').selectOption('song');
  const independent=await page.evaluate(()=>({ui:getComputedStyle(document.body).fontFamily,novel:getComputedStyle(document.querySelector('.font-novel-example')).fontFamily}));assert(independent.ui.includes('SimHei'));assert(independent.novel.includes('SimSun'));
  await page.locator('#themeSelect').selectOption('light');await page.reload();assert.equal(await page.locator('html').getAttribute('data-theme'),'light');
  await page.locator('nav [data-page=settings]').click();assert.equal(await page.locator('#uiFont').inputValue(),'hei');assert.equal(await page.locator('#novelFont').inputValue(),'song');
  await page.screenshot({path:path.join(root,'screenshots/settings-light.png'),fullPage:true});
  // Verify sound resource decodes; this is not a human loudness/comfort assessment.
  const audio=await page.evaluate(()=>new Promise(resolve=>{const a=new Audio('assets/page.ogg');a.onloadedmetadata=()=>resolve(a.duration>0);a.onerror=()=>resolve(false);}));assert(audio);
  let layouts=0;
  for(const width of [1440,1024,736,390,320]){
   await page.setViewportSize({width,height:1000});
   for(const view of ['home','write','library','stats','settings']){
    await page.locator(`nav [data-page=${view}]`).click();
    const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1);
    assert.equal(overflow,false,`${view} overflows at ${width}`);layouts++;
   }
  }
  assert.deepEqual(errors,[]);
  const result={passed:true,checks:['navigation','local completion','IME composing key guard','rule source location','idempotent save statistics','annotation persistence','independent fonts','theme persistence','OGG metadata decode'],responsiveLayouts:layouts,screenshots:['home-dark.png','write-dark.png','library-dark.png','settings-light.png'],limits:['Synthetic IME event test; physical Chinese input still needs user review','No PDF annotation persistence integration','No real AI call','No human audio comfort review']};
  await fs.writeFile(path.join(root,'check-results.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result,null,2));
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>server.close());
