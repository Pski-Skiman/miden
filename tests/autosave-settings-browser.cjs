/* 设置里的自动保存开关：关掉后不自动写盘，手动 Ctrl+S 仍可保存；打开后恢复。 */
const fs = require('node:fs/promises'), path = require('node:path'), os = require('node:os');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const root = path.resolve(__dirname, '..');

(async () => {
  const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'novel-autosave-set-'));
  const proc = spawn((process.env.PYTHON || 'python'), ['-X', 'utf8', path.join(root, 'studio.py'), '--port', '0', '--data-root', temporary], { windowsHide: true });
  let stderr = ''; proc.stderr.on('data', b => stderr += b);
  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error(stderr || 'startup timeout')), 15000);
    proc.stdout.on('data', b => { const m = String(b).match(/http:\/\/127\.0\.0\.1:\d+\//); if (m) { clearTimeout(timer); resolve(m[0]); } });
  });
  const browser = await chromium.launch({ headless: true, executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' });
  const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  const file = path.join(temporary, '作品', '自动保存开关', '01_设定', '开关测试.md');

  async function focusEditor() {
    for (let i = 0; i < 4; i++) {
      await page.locator('.cm-content').click();
      const ok = await page.waitForFunction(() => document.querySelector('.cm-editor')?.classList.contains('cm-focused'), null, { timeout: 2000 }).then(() => true).catch(() => false);
      if (ok) return;
    }
    throw Error('编辑器没拿到焦点');
  }

  try {
    await page.goto(url);
    await page.locator('#newBook').click(); await page.locator('#bookName').fill('自动保存开关'); await page.locator('#newBookForm .primary').click();
    await page.locator('#newResource').waitFor();
    await page.locator('#newResource').click(); await page.locator('#resourceAllTypes').click();
    await page.locator('#resourceKind').selectOption('setting'); await page.locator('#resourceName').fill('开关测试');
    await page.locator('#resourceForm .primary').click(); await page.locator('#resourceForm').waitFor({ state: 'hidden' });
    await page.locator('.cm-content').waitFor();
    await focusEditor();
    await page.keyboard.press('Control+a'); await page.keyboard.type('开启时写入。');
    await page.waitForTimeout(2200);
    assert((await fs.readFile(file, 'utf8')).includes('开启时写入。'));

    // 关掉自动保存
    await page.locator('nav [data-page=settings]').click();
    await page.locator('[data-settings-tab=writing]').click();
    await page.locator('#autosaveSetting').waitFor();
    await page.locator('#autosaveSetting').uncheck();
    await page.locator('nav [data-page=write]').click();
    await page.locator('.cm-content').waitFor();
    await focusEditor();
    await page.keyboard.press('Control+End');
    await page.keyboard.type('关闭后不该自动写入。');
    await page.waitForTimeout(2600);
    const disabledText = await fs.readFile(file, 'utf8');
    assert(!disabledText.includes('关闭后不该自动写入。'), '关闭后不应自动写盘');

    // 手动保存仍然有效
    await page.keyboard.press('Control+s');
    await page.waitForTimeout(900);
    assert((await fs.readFile(file, 'utf8')).includes('关闭后不该自动写入。'), '手动 Ctrl+S 应写入');

    // 再打开
    await page.locator('nav [data-page=settings]').click();
    await page.locator('[data-settings-tab=writing]').click();
    await page.locator('#autosaveSetting').check();
    await page.locator('nav [data-page=write]').click();
    await page.locator('.cm-content').waitFor();
    await focusEditor();
    await page.keyboard.press('Control+End');
    await page.keyboard.type('重新开启后又自动写入。');
    await page.waitForTimeout(2400);
    assert((await fs.readFile(file, 'utf8')).includes('重新开启后又自动写入。'), '重新开启后应自动写入');

    assert.deepEqual(errors, []);
    console.log('autosave-settings 通过 6');
  } catch (error) {
    await page.screenshot({ path: path.join(root, 'app/studio/screenshots/autosave-settings-failure.png'), fullPage: true });
    console.error({ errors });
    throw error;
  } finally { await browser.close(); proc.kill(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
