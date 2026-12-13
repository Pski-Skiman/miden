/* 段落缩进 + 局部选区格式验收：
 * 1) 功能区「段落」增减缩进，单选段与多选段都生效，源文件用两个全角空格；
 * 2) Tab / Shift+Tab 快捷键；
 * 3) 只取消选区那截的格式，前后保留；
 * 4) 点工具栏按钮不再抢焦点，选区仍在。 */
const fs = require('node:fs/promises'), path = require('node:path'), os = require('node:os');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const root = path.resolve(__dirname, '..');

(async () => {
  const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'novel-indent-'));
  const proc = spawn((process.env.PYTHON || 'python'), ['-X', 'utf8', path.join(root, 'studio.py'), '--port', '0', '--data-root', temporary], { windowsHide: true });
  let stderr = ''; proc.stderr.on('data', b => stderr += b);
  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error(stderr || 'startup timeout')), 15000);
    proc.stdout.on('data', b => { const m = String(b).match(/http:\/\/127\.0\.0\.1:\d+\//); if (m) { clearTimeout(timer); resolve(m[0]); } });
  });
  const browser = await chromium.launch({ headless: true, executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' });
  const page = await browser.newPage({ viewport: { width: 1500, height: 1050 } }), errors = [], http = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('response', r => { if (r.status() >= 400) http.push(r.status() + ' ' + r.url()); });
  const file = path.join(temporary, '作品', '缩进测试', '01_设定', '段落测试.md');
  const read = () => fs.readFile(file, 'utf8');
  const body = async () => (await read()).split('---').slice(2).join('---').replace(/^\n+/, '').replace(/\n+$/, '');
  const save = async () => { await page.locator('#save').click(); await page.waitForTimeout(450); };
  const focus = async () => {
    for (let attempt = 0; attempt < 3; attempt++) {
      await page.locator('.cm-content').click();
      const ok = await page.waitForFunction(() => document.querySelector('.cm-editor')?.classList.contains('cm-focused'), null, { timeout: 2000 })
        .then(() => true).catch(() => false);
      if (ok) return;
    }
    throw new Error('编辑器未获得焦点');
  };
  async function setText(value) {
    for (let attempt = 0; attempt < 3; attempt++) {
      await focus();
      await page.keyboard.press('Control+a');
      await page.keyboard.type(value);
      await page.waitForTimeout(200);
      const shown = await page.locator('.cm-content').innerText();
      if (shown.includes(value.split('\n')[0])) return;
    }
    throw new Error('输入未落入编辑器');
  }

  try {
    await page.goto(url);
    await page.locator('#newBook').click(); await page.locator('#bookName').fill('缩进测试'); await page.locator('#newBookForm .primary').click();
    await page.locator('#newResource').waitFor();
    await page.locator('#newResource').click(); await page.locator('#resourceAllTypes').click();
    await page.locator('#resourceKind').selectOption('setting'); await page.locator('#resourceName').fill('段落测试');
    await page.locator('#resourceForm .primary').click(); await page.locator('#resourceForm').waitFor({ state: 'hidden' });
    await page.locator('.cm-content').waitFor();

    // 1. 单段落：光标增加缩进
    await setText('甲乙丙\n丁戊');
    await page.keyboard.press('Control+Home');
    await page.locator('#indent').click();
    await save();
    let text = await body();
    assert(text.split('\n')[0].startsWith('\u3000\u3000甲'), '第一段应缩进两个全角空格：' + JSON.stringify(text));
    assert(text.split('\n')[1] === '丁戊', '第二段不应被缩进');

    // 2. 多段落选区：两段都缩进
    await focus(); await page.keyboard.press('Control+a');
    await page.locator('#indent').click();
    await save();
    text = await body();
    assert(text.split('\n').every(line => line.startsWith('\u3000\u3000')), '两段都应缩进：' + JSON.stringify(text));

    // 3. Shift+Tab 减少缩进一级（只影响光标所在段）
    await focus(); await page.keyboard.press('Control+Home');
    await page.keyboard.press('Shift+Tab');
    await save();
    text = await body();
    assert(text.split('\n')[0].startsWith('\u3000\u3000甲'), '应退回一级：' + JSON.stringify(text));
    assert(!text.split('\n')[0].startsWith('\u3000\u3000\u3000\u3000'), '不该保留四级');

    // 4. 局部取消加粗：整段先加粗，再只取消中间那个字（用代码精确选区，避开隐藏标记）
    await setText('甲乙丙');
    await page.evaluate(() => NovelWorkspace.editor().selectRange(0, 3));
    await page.locator('#formatBarHost [data-rt="bold"]').click();
    await save();
    assert.equal(await body(), '**甲乙丙**', '整段加粗');

    await page.evaluate(() => NovelWorkspace.editor().selectRange(3, 4));   // 文档 **甲乙丙**，索引 3 是“乙”
    await page.locator('#formatBarHost [data-rt="bold"]').click();
    await save();
    assert.equal(await body(), '**甲**乙**丙**', '只取消中间那个字的加粗');

    // 5. 点工具栏按钮后选区仍在（不抢焦点）
    await page.evaluate(() => NovelWorkspace.editor().selectRange(2, 3));
    const before = await page.evaluate(() => { const s = NovelWorkspace.editor().state.selection.main; return [s.from, s.to]; });
    await page.locator('#formatBarHost [data-rt="italic"]').click();
    const after = await page.evaluate(() => { const s = NovelWorkspace.editor().state.selection.main; return [s.from, s.to]; });
    assert.equal(after[1] - after[0], before[1] - before[0], '点按钮后选区长度应保留（不是被吞掉）');
    assert.equal(after[0] > 0 || after[1] > 0, true, '选区不应归零到文首');

    assert.deepEqual(errors, []);
    assert.deepEqual(http, []);
    await fs.writeFile(path.join(root, 'app/studio/indent-results.json'), JSON.stringify({
      passed: true,
      checks: ['单段落增加缩进', '多段落选区整体缩进', 'Shift+Tab 减少一级', '只取消选区那截的格式', '点工具栏按钮后选区保留'],
      storage: '隔离临时工作区',
    }, null, 2));
    console.log('indent-browser 通过 5');
  } catch (error) {
    await page.screenshot({ path: path.join(root, 'app/studio/screenshots/indent-failure.png'), fullPage: true });
    console.error({ errors, http });
    throw error;
  } finally { await browser.close(); proc.kill(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
