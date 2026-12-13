/* 自动保存 + 撤销：不按 Ctrl+S 也要落盘；撤销后同样自动保存。 */
const fs = require('node:fs/promises'), path = require('node:path'), os = require('node:os');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const root = path.resolve(__dirname, '..');

(async () => {
  const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'novel-autosave-'));
  const proc = spawn((process.env.PYTHON || 'python'), ['-X', 'utf8', path.join(root, 'studio.py'), '--port', '0', '--data-root', temporary], { windowsHide: true });
  let stderr = ''; proc.stderr.on('data', b => stderr += b);
  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error(stderr || 'startup timeout')), 15000);
    proc.stdout.on('data', b => { const m = String(b).match(/http:\/\/127\.0\.0\.1:\d+\//); if (m) { clearTimeout(timer); resolve(m[0]); } });
  });
  const browser = await chromium.launch({ headless: true, executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' });
  const page = await browser.newPage({ viewport: { width: 1500, height: 1000 } });
  const errors = []; page.on('pageerror', e => errors.push(e.message));

  try {
    await page.goto(url);
    await page.locator('#newBook').click(); await page.locator('#bookName').fill('自动保存'); await page.locator('#newBookForm .primary').click();
    await page.locator('#newResource').waitFor();
    await page.locator('#newResource').click(); await page.locator('#resourceAllTypes').click();
    await page.locator('#resourceKind').selectOption('setting'); await page.locator('#resourceName').fill('自动保存测试');
    await page.locator('#resourceForm .primary').click(); await page.locator('#resourceForm').waitFor({ state: 'hidden' });
    await page.locator('.cm-content').waitFor();
    for (let i = 0; i < 3; i++) {
      await page.locator('.cm-content').click();
      const ok = await page.waitForFunction(() => document.querySelector('.cm-editor')?.classList.contains('cm-focused'), null, { timeout: 2000 }).then(() => true).catch(() => false);
      if (ok) break;
    }
    await page.keyboard.press('Control+a');
    await page.keyboard.type('自动保存第一句。');
    await page.waitForTimeout(2200);
    const file = path.join(temporary, '作品', '自动保存', '01_设定', '自动保存测试.md');
    const afterAuto = await fs.readFile(file, 'utf8');
    assert(afterAuto.includes('自动保存第一句。'), '未按 Ctrl+S 也应该落盘');
    const status = await page.locator('#saveIndicator').innerText();
    assert(status.includes('已自动保存'), '状态应显示已自动保存：' + status);

    // 继续输入，撤销应回到上一状态，并再次自动保存
    await page.keyboard.type('第二句。');
    await page.waitForTimeout(2200);
    const saved2 = await fs.readFile(file, 'utf8');
    assert(saved2.includes('第二句。'), '第二句应自动保存');
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(2300);
    const reverted = await fs.readFile(file, 'utf8');
    assert(!reverted.includes('第二句。'), '撤销后磁盘也应回到没有第二句：' + reverted);
    assert(reverted.includes('自动保存第一句。'), '撤销只退一步，第一句保留');

    // 撤销按钮状态与功能
    const undoDisabled = await page.locator('#undoText').isDisabled();
    await page.locator('#undoText').click();
    await page.waitForTimeout(2300);
    const afterBtn = await fs.readFile(file, 'utf8');
    assert(!afterBtn.includes('自动保存第一句。'), '点撤销按钮也能退回插入前状态');

    assert.deepEqual(errors, []);
    await fs.writeFile(path.join(root, 'app/studio/autosave-results.json'), JSON.stringify({
      passed: true,
      checks: ['空闲 1.2 秒自动落盘', '状态显示已自动保存', '连续输入后仍自动保存', 'Ctrl+Z 撤销后自动保存回退', '撤销按钮可用且生效'],
      statusText: status,
    }, null, 2));
    console.log('autosave-browser 通过 5');
  } catch (error) {
    await page.screenshot({ path: path.join(root, 'app/studio/screenshots/autosave-failure.png'), fullPage: true });
    console.error({ errors });
    throw error;
  } finally { await browser.close(); proc.kill(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
