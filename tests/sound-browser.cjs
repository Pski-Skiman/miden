// 在合成作品与静音 Edge 中记录真实播放事件，不改扬声器音量。
'use strict';
const {chromium}=require(process.env.PLAYWRIGHT_PATH||'playwright');
const assert=require('node:assert/strict');
const path=require('node:path');
const os=require('node:os');
const fs=require('node:fs/promises');
const {spawn}=require('node:child_process');

(async()=>{
  const data=await fs.mkdtemp(path.join(os.tmpdir(),'miden-sound-'));
  const proc=spawn(process.env.PYTHON||'python',['-X','utf8',path.resolve(__dirname,'../studio.py'),
    '--port','0','--data-root',data,'--sources-root',path.join(data,'sources')],{windowsHide:true});
  let browser;
  try{
    const url=await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('服务未启动')),12000);
      proc.stdout.on('data',chunk=>{
        const match=String(chunk).match(/http:\/\/127\.0\.0\.1:\d+\//);
        if(match){clearTimeout(timer);resolve(match[0]);}
      });
    });
    browser=await chromium.launch({channel:'msedge',headless:true});
    const page=await browser.newPage();
    page.setDefaultTimeout(5500);
    await page.addInitScript(()=>{
      window.heard=[];
      const AudioElement=window.Audio;
      window.Audio=class extends AudioElement{
        constructor(...args){
          super(...args);
          this.addEventListener('playing',()=>{
            window.heard.push(this.currentSrc.split('/').pop());
            window.lastCue=this;
          });
        }
      };
    });
    await page.goto(url+'?window=home&testAudio=1');
    await page.click('nav [data-page=settings]');
    await page.click('[data-settings-tab=sound]');
    await page.click('#testSound');
    await page.waitForFunction(()=>window.heard.includes('save.ogg'));
    assert.equal(await page.isChecked('#soundSetting'),false);
    await page.check('#soundSetting');
    await page.check('#pageSound');
    const chapter=await page.evaluate(async()=>{
      await api('/api/book/new',{title:'听雨'});
      const state={book:'听雨',kind:'chapter'};
      const a=await api('/api/w/new',{...state,title:'渡口',params:{no:1}});
      await api('/api/w/new',{...state,title:'来信',params:{no:2}});
      return a.path;
    });
    await page.goto(url+'?window=project&testAudio=1&book='+encodeURIComponent('听雨'));
    await page.waitForSelector('.cm-content');
    await page.evaluate(p=>NovelWorkspace.open(p),chapter);
    await page.locator('.cm-content').fill('春雨落在江面。');
    await page.waitForFunction(()=>!NovelWorkspace.hasUnsaved());
    assert.deepEqual(await page.evaluate(()=>window.heard),[],'自动保存应静默');
    await page.locator('.cm-content').fill('渡口的雨停了。');
    await page.keyboard.press('Control+s');
    await page.waitForFunction(()=>window.heard.includes('save.ogg'));
    await page.click('#save');
    await page.waitForFunction(()=>window.lastCue.ended);
    for(const part of ['来信','渡口'])await page.locator('[data-resource*="'+part+'"]').first().click();
    await page.waitForFunction(()=>window.heard.includes('page.ogg'));
    await page.click('#sound');
    assert.deepEqual(await page.evaluate(()=>window.heard),['save.ogg','page.ogg']);
    assert.equal(await page.evaluate(()=>window.lastCue.paused),true);
    console.log('通过：独立试听、静默自动保存、手动保存、连续切换限频、关闭音效');
  }finally{await browser?.close();proc.kill();}
})().catch(e=>{console.error(e);process.exitCode=1;});
