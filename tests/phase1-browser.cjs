/* 阶段 1：历史差异、整书导出、带选项的全书检索、会话恢复。 */
const fs = require('node:fs/promises'), path = require('node:path'), os = require('node:os');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const root = path.resolve(__dirname, '..');

(async () => {
  const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'novel-phase1-'));
  await fs.cp(path.join(root, '作品'), path.join(temporary, '作品'), { recursive: true });
  const proc = spawn((process.env.PYTHON || 'python'), ['-X', 'utf8', path.join(root, 'studio.py'), '--port', '0', '--data-root', temporary], { windowsHide: true });
  let stderr = ''; proc.stderr.on('data', b => stderr += b);
  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error(stderr || 'startup timeout')), 15000);
    proc.stdout.on('data', b => { const m = String(b).match(/http:\/\/127\.0\.0\.1:\d+\//); if (m) { clearTimeout(timer); resolve(m[0]); } });
  });
  const browser = await chromium.launch({ headless: true, executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' });
  const page = await browser.newPage({ viewport: { width: 1700, height: 1050 }, acceptDownloads: true });
  const errors = []; page.on('pageerror', e => errors.push(e.message));

  try {
    await page.goto(url);
    await page.locator('[data-book]').first().click();
    await page.waitForTimeout(1500);

    // 默认打开第一章：制造一个历史版本
    await page.locator('.cm-content').first().waitFor({ timeout: 15000 });
    await page.locator('.cm-content').first().click();
    await page.keyboard.press('Control+End');
    await page.keyboard.type('（测试追加）');
    await page.keyboard.press('Control+s');
    await page.waitForTimeout(1500);

    // 历史差异
    await page.locator('#workspaceTree .workspace-menu > summary').click();await page.locator('#resourceHistory').click();
    await page.waitForTimeout(1200);
    const versions = page.locator('[data-w-history]');
    assert(await versions.count() > 0, '应有历史版本');
    await versions.first().click();
    await page.waitForTimeout(800);
    assert(await page.locator('#historyDiff .diff-row').count() > 0, '历史差异应有内容');
    assert(/[+-]\d+/.test(await page.locator('#historyStats').innerText()), '应显示增减行统计：' + await page.locator('#historyStats').innerText());
    await page.keyboard.press('Escape');

    // 整书导出 docx
    const exportButton = page.locator('#exportBook');
    assert(await exportButton.count() === 1, '应有导出整书按钮');
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 20000 }),
      (async () => { await exportButton.click(); await page.waitForTimeout(400); await page.locator('#exportFormat').selectOption('docx'); await page.locator('#exportForm .primary').click(); })(),
    ]);
    const saved = path.join(temporary, download.suggestedFilename());
    await download.saveAs(saved);
    const bytes = await fs.readFile(saved);
    assert(bytes.length > 1500, 'docx 太小：' + bytes.length);
    assert.equal(bytes.subarray(0, 2).toString(), 'PK', 'docx 应是 zip 包');
    assert(download.suggestedFilename().endsWith('.docx'));

    // 全书检索：正则 + 分组
    await page.locator('#findBook').click();
    await page.waitForTimeout(500);
    await page.locator('#searchTerm').fill('大衍|赫尔');
    await page.locator('#searchMode').selectOption('regex');
    await page.locator('#searchForm .primary').click();
    await page.waitForTimeout(800);
    const count = await page.locator('[data-result]').count();
    assert(count > 0, '检索应有结果');
    assert((await page.locator('#searchResults').innerText()).includes('处命中'));
    await page.keyboard.press('Escape');

    // 会话恢复：刷新后回到写作页，并恢复当前标签
    const activePath = await page.locator('[data-resource-tab].selected').first().getAttribute('data-resource-tab');
    await page.reload();
    await page.waitForTimeout(1500);
    await page.locator('[data-book]').first().click();
    await page.waitForTimeout(2000);
    const tab = page.locator('[data-resource-tab="' + activePath + '"]');
    assert(await tab.count() === 1, '刷新后应恢复已打开的标签：' + activePath);
    assert(await tab.first().evaluate(el => el.classList.contains('selected')), '恢复的标签应是当前标签');

    assert.deepEqual(errors, []);
    console.log('phase1-browser 通过 6');
  } catch (error) {
    await page.screenshot({ path: path.join(root, 'app/studio/screenshots/phase1-failure.png'), fullPage: true });
    console.error({ errors });
    throw error;
  } finally { await browser.close(); proc.kill(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
