/* 工具页验收：取名器出名字并可收藏；抽奖机抽十连、改概率、统计表更新。 */
const fs = require('node:fs/promises'), path = require('node:path'), os = require('node:os');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const root = path.resolve(__dirname, '..');

(async () => {
  const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'novel-tools-'));
  const proc = spawn((process.env.PYTHON || 'python'), ['-X', 'utf8', path.join(root, 'studio.py'), '--port', '0', '--data-root', temporary], { windowsHide: true });
  let stderr = ''; proc.stderr.on('data', b => stderr += b);
  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error(stderr || 'startup timeout')), 15000);
    proc.stdout.on('data', b => { const m = String(b).match(/http:\/\/127\.0\.0\.1:\d+\//); if (m) { clearTimeout(timer); resolve(m[0]); } });
  });
  const browser = await chromium.launch({ headless: true, executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' });
  const context = await browser.newContext({ viewport: { width: 1500, height: 1000 }, permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await context.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));

  try {
    await page.goto(url);
    await page.locator('nav [data-page=tools]').click();
    const nameTab = page.locator('[data-tools-tab=full]');
    await nameTab.click();
    await page.locator('#namegenCiv').waitFor({ timeout: 15000 });
    assert.equal(await page.locator('.ng-cat').count(), 7, '取名器应有 7 个类别');
    await page.locator('#namegenCount').selectOption('10');
    await page.locator('#namegenCiv').selectOption('han');
    await page.locator('#namegenGenerate').click();
    await page.waitForTimeout(900);
    assert.equal(await page.locator('#namegenResults .ng-card').count(), 10, '人物应生成 10 个');
    await page.locator('.ng-cat[data-cat=skill]').click();
    await page.locator('#namegenSubtype').selectOption('martial');
    await page.locator('#namegenGenerate').click();
    await page.waitForTimeout(400);
    const chips = await page.locator('#namegenResults .ng-chip').allInnerTexts();
    assert(chips.length >= 5 && chips.every(t => t.trim().length >= 2), '招式应生成名称：' + chips.join(','));
    await page.screenshot({ path: path.join(root, 'app/studio/screenshots/tools-names.png'), fullPage: true });

    // 抽奖机
    await page.locator('[data-tools-tab=gacha]').click();
    await page.locator('#gachaEditor .gacha-row').first().waitFor();
    assert.equal(await page.locator('#gachaEditor .gacha-row').count(), 6, '默认 6 个稀有度');
    await page.locator('#gachaDraw10').click();
    await page.waitForTimeout(300);
    assert.equal(await page.locator('#gachaResult .gacha-card').count(), 10, '十连应出 10 张');
    assert((await page.locator('#gachaStats tr').count()) >= 7, '统计表应有表头 + 6 行');
    // 改概率后重置
    await page.locator('#gachaEditor .gacha-row').first().locator('.gacha-rate').fill('10');
    await page.locator('#gachaSeed').fill('2026');
    await page.locator('#gachaReset').click();
    await page.waitForTimeout(300);
    await page.locator('#gachaDraw100').click();
    await page.waitForTimeout(400);
    assert((await page.locator('#gachaTotal').innerText()).includes('已抽 100 次'));
    // 自定义条目
    await page.locator('#gachaEditor .gacha-row').first().locator('.gacha-items').fill('测试甲、测试乙');
    await page.locator('#gachaReset').click();
    await page.waitForTimeout(200);
    await page.locator('#gachaDraw100').click();
    await page.waitForTimeout(500);
    const cards = await page.locator('#gachaResult .gacha-card').allInnerTexts();
    assert(cards.some(t => /测试甲|测试乙/.test(t)), '自定义条目应出现在结果里');
    await page.screenshot({ path: path.join(root, 'app/studio/screenshots/tools-gacha.png'), fullPage: true });

    assert.deepEqual(errors, []);
    console.log('tools-browser 通过 12');
  } catch (error) {
    await page.screenshot({ path: path.join(root, 'app/studio/screenshots/tools-failure.png'), fullPage: true });
    console.error({ errors });
    throw error;
  } finally { await browser.close(); proc.kill(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
