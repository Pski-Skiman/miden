/* 功能区验收：字体（加粗/斜体/下划线/删除线/上下标/颜色/高亮/清除）、符号表、查找替换；
 * 源文件仍是 Markdown/纯文本；正文不显示字体组、不渲染标记。
 * 输入走「点击编辑器 → Ctrl+A → 打字」而不是 fill：fill 在 CodeMirror 上偶发不落入文档。 */
const assert = require('node:assert/strict');
const fs = require('node:fs/promises'), path = require('node:path'), os = require('node:os');
const { spawn } = require('node:child_process');
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const root = path.resolve(__dirname, '..');

(async () => {
  const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'novel-ribbon-'));
  const proc = spawn((process.env.PYTHON || 'python'), ['-X', 'utf8', path.join(root, 'studio.py'), '--port', '0', '--data-root', temporary], { windowsHide: true });
  let stderr = ''; proc.stderr.on('data', b => stderr += b);
  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error(stderr || 'startup timeout')), 15000);
    proc.stdout.on('data', b => { const m = String(b).match(/http:\/\/127\.0\.0\.1:\d+\//); if (m) { clearTimeout(timer); resolve(m[0]); } });
  });
  const browser = await chromium.launch({ headless: true, executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' });
  const page = await browser.newPage({ viewport: { width: 1600, height: 1050 } }), errors = [], http = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('response', r => { if (r.status() >= 400) http.push(r.status() + ' ' + r.url()); });
  const screenshots = path.join(root, 'app/studio/screenshots'); await fs.mkdir(screenshots, { recursive: true });

  const readDoc = async (rel) => fs.readFile(path.join(temporary, '作品', '功能区测试', rel), 'utf8');
  const save = async () => { await page.locator('#save').click(); await page.waitForTimeout(500); };
  const editorText = () => page.locator('.cm-content').innerText();
  async function focusEditor() {
    await page.locator('.cm-content').click();
    await page.waitForFunction(() => document.querySelector('.cm-editor')?.classList.contains('cm-focused'), null, { timeout: 6000 });
  }
  async function setText(value) {
    await focusEditor();
    await page.keyboard.press('Control+a');
    await page.keyboard.type(value);
    await page.waitForFunction((head) => document.querySelector('.cm-content').innerText.includes(head), value.slice(0, 2), { timeout: 6000 });
  }
  async function appendLine(value) {
    await focusEditor();
    await page.keyboard.press('Control+End');
    await page.keyboard.press('Enter');
    if (value) await page.keyboard.type(value);
  }

  try {
    await page.goto(url);
    await page.locator('#newBook').click(); await page.locator('#bookName').fill('功能区测试'); await page.locator('#newBookForm .primary').click();
    await page.locator('#newResource').waitFor();

    async function create(kind, title) {
      await page.locator('#newResource').click();
      if (!await page.locator('#resourceKind option[value="' + kind + '"]').count()) await page.locator('#resourceAllTypes').click();
      await page.locator('#resourceKind').selectOption(kind); await page.locator('#resourceName').fill(title);
      await page.locator('#resourceForm .primary').click(); await page.locator('#resourceForm').waitFor({ state: 'hidden' });
      await page.waitForFunction(k => document.querySelector('.editor-center')?.dataset.resourceType === k, kind);
      await page.locator('.cm-content').waitFor();
    }

    // 1. 设定文档：功能区三组齐全
    await create('setting', '设定测试');
    const ribbon = page.locator('#formatBarHost');
    assert.equal(await ribbon.isVisible(), true, '设定文档应显示功能区');
    for (const label of ['字体', '符号', '编辑']) assert((await ribbon.innerText()).includes(label), label);
    for (const action of ['bold', 'italic', 'underline', 'strike', 'sup', 'sub', 'mark', 'clear']) {
      assert.equal(await page.locator(`#formatBarHost [data-rt="${action}"]`).count(), 1, action);
    }
    assert.equal(await page.locator('#formatBarHost [data-rt-color]').count(), 8);

    // 2. 加粗：选中两字 → 点加粗 → 渲染生效、磁盘写入 **…**
    await setText('甲乙丙');
    await page.keyboard.press('Home');
    await page.keyboard.press('Shift+ArrowRight'); await page.keyboard.press('Shift+ArrowRight');
    await page.locator('#formatBarHost [data-rt="bold"]').click();
    await save();
    assert((await readDoc('01_设定/设定测试.md')).includes('**甲乙**丙'), '磁盘应为 Markdown 加粗');
    await page.locator('.cm-content').press('Control+End');
    await page.waitForFunction(() => document.querySelectorAll('.cm-content .rt-strong').length === 1);
    assert.equal((await editorText()).includes('**'), false, '光标离开后不显示星号');

    // 3. 下划线 + 删除线写入源文件
    await appendLine('丁');
    await page.keyboard.press('Shift+ArrowLeft');
    await page.locator('#formatBarHost [data-rt="underline"]').click();
    await save();
    assert((await readDoc('01_设定/设定测试.md')).includes('<u>丁</u>'), '下划线应写 <u>');
    await page.keyboard.press('Shift+ArrowLeft');
    await page.locator('#formatBarHost [data-rt="strike"]').click();
    await save();
    assert((await readDoc('01_设定/设定测试.md')).includes('~~'), '删除线应写 ~~');

    // 4. 符号表：分类切换 + 插入标点
    await appendLine('');
    await page.locator('#symbolToggle').click();
    assert.equal((await page.locator('#symbolBody [data-sym-cat]').count()) >= 8, true);
    await page.locator('#symbolBody [data-sym="「"]').click();
    await page.locator('#symbolBody [data-sym="」"]').click();
    await save();
    assert((await readDoc('01_设定/设定测试.md')).includes('「」'), '符号表插入应写进源文件');

    // 5. 查找与替换
    await page.locator('#findOpen').click();
    await page.locator('#findQuery').fill('甲乙');
    await page.waitForFunction(() => /^1\/\d+$/.test(document.querySelector('#findCount').textContent), null, { timeout: 8000 });
    await page.locator('#findReplace').fill('戊己');
    await page.locator('#replaceAll').click();
    await page.waitForFunction(() => document.querySelector('#findCount').textContent === '0/0', null, { timeout: 8000 });
    await save();
    const replaced = await readDoc('01_设定/设定测试.md');
    assert(replaced.includes('戊己'), '全部替换应写入新文字');
    assert(!replaced.includes('甲乙'), '原文字应被替换掉');

    // 6. 清除格式
    await page.locator('.cm-content').click();
    await page.keyboard.press('Control+a');
    await page.locator('#formatBarHost [data-rt="clear"]').click();
    await save();
    const cleared = await readDoc('01_设定/设定测试.md');
    assert(!cleared.includes('**') && !cleared.includes('<u>') && !cleared.includes('~~'), '清除格式应去掉标记');
    assert(cleared.includes('戊己'), '清除格式不应删掉文字');
    await page.screenshot({ path: path.join(screenshots, 'ribbon-setting.png') });

    // 7. 正文窗口同样有完整功能区；加粗仍只是 Markdown 源文
    await create('chapter', '第一章');
    await setText('正文样例');
    assert.equal(await page.locator('#formatBarHost').isVisible(), true, '正文也显示功能区');
    assert.equal(await page.locator('#formatBarHost [data-rt]').count(), 8, '正文也显示字体组');
    assert((await page.locator('#formatBarHost').innerText()).includes('符号'));
    assert((await page.locator('#formatBarHost').innerText()).includes('查找'));
    await page.keyboard.press('Home');
    await page.keyboard.press('Shift+ArrowRight'); await page.keyboard.press('Shift+ArrowRight');
    await page.locator('#formatBarHost [data-rt="bold"]').click();
    await save();
    assert((await readDoc('04_正文/第001章_第一章.md')).includes('**正文**样例'), '正文加粗仍是 Markdown 源文');
    await page.locator('.cm-content').press('Control+End');
    await page.waitForFunction(() => document.querySelectorAll('.cm-content .rt-strong').length === 1);
    await page.screenshot({ path: path.join(screenshots, 'ribbon-chapter.png') });

    assert.deepEqual(errors, []); assert.deepEqual(http, []);
    const result = {
      passed: true,
      checks: ['功能区含字体/符号/编辑三组', '加粗写入 **…** 并渲染', '下划线与删除线写入源文件', '符号表分类与插入「」', '查找计数正确、全部替换生效', '清除格式只去标记', '正文窗口同样有完整功能区，加粗仍写 Markdown'],
      storage: '隔离临时工作区'
    };
    await fs.writeFile(path.join(root, 'app/studio/ribbon-results.json'), JSON.stringify(result, null, 2));
    console.log('ribbon-browser 通过', result.checks.length);
  } catch (error) {
    await page.screenshot({ path: path.join(screenshots, 'ribbon-failure.png'), fullPage: true });
    console.error({ errors, http });
    throw error;
  } finally { await browser.close(); proc.kill(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
