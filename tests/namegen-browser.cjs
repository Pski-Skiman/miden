/* 取名器页面验收（真实研究数据）：13 文明可选、生成中文名、阶层提示、全局收藏、A 模式中文与出处、导出。 */
const fs = require('node:fs/promises'), path = require('node:path'), os = require('node:os');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const root = path.resolve(__dirname, '..');

(async () => {
  const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'novel-namegen-'));
  await fs.cp(path.join(root, '作品'), path.join(temporary, '作品'), { recursive: true });
  const proc = spawn((process.env.PYTHON || 'python'), ['-X', 'utf8', path.join(root, 'studio.py'), '--port', '0', '--data-root', temporary], { windowsHide: true });
  let stderr = ''; proc.stderr.on('data', b => stderr += b);
  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error(stderr || 'startup timeout')), 15000);
    proc.stdout.on('data', b => { const m = String(b).match(/http:\/\/127\.0\.0\.1:\d+\//); if (m) { clearTimeout(timer); resolve(m[0]); } });
  });
  const browser = await chromium.launch({ headless: true, executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' });
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 }, permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await context.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));

  try {
    await page.goto(url);
    await page.locator('nav [data-page=tools]').click();await page.locator('[data-tools-tab=full]').click();
    await page.locator('#namegenCiv').waitFor({ timeout: 15000 });
    await page.waitForTimeout(800);

    const disabled = await page.locator('#namegenCiv option[disabled]').count();
    const total = await page.locator('#namegenCiv option').count();
    assert.equal(disabled, 0, '资料到库后不应再有禁用的文明');
    assert(total >= 13, '至少 13 个文明选项');

    await page.locator('#namegenCiv').selectOption('roman');
    await page.waitForTimeout(300);
    await page.locator('#namegenCount').selectOption('10');
    await page.locator('#namegenGenerate').click();
    await page.waitForTimeout(500);
    assert.equal(await page.locator('#namegenResults .ng-card').count(), 10);
    const names = await page.locator('#namegenResults .ng-card header b').allInnerTexts();
    assert(names.every(n => /^[\u4e00-\u9fff·]+$/.test(n)), '结果应为中文：' + names.join(','));

    assert(await page.locator('#namegenRole').isDisabled(), '资料未覆盖阶层时应禁用身份筛选');
    assert((await page.locator('#namegenRoleHint').innerText()).includes('未覆盖'));
    assert(await page.locator('#namegenRoleNotes').isVisible(), '应显示本章阶层说明');
    assert.equal(await page.locator('input[name=ngMode]').count(), 2, '只保留历史参考与 AI 两种模式');
    assert(await page.locator('input[name=ngMode][value=ai]').isEnabled(), '检测到 key 后 AI 模式应可选');
    await page.locator('input[name=ngMode][value=ai]').check();
    await page.waitForTimeout(300);
    assert(await page.locator('#namegenAiPanel').isVisible(), 'AI 模式应显示提示词面板');
    const promptText = await page.locator('#namegenPrompt').inputValue();
    assert(promptText.length > 10 && promptText.includes('古罗马'), '默认提示词应包含文明原型：' + promptText.slice(0, 60));
    await page.locator('#namegenPrompt').fill('自定义提示词：生成 5 个古罗马风格的人名');
    assert((await page.locator('#namegenPrompt').inputValue()).includes('自定义提示词'), '提示词应可编辑');
    await page.locator('input[name=ngMode][value=historical]').check();
    await page.waitForTimeout(200);

    await page.locator('#namegenScope').selectOption('global');
    await page.waitForTimeout(400);
    await page.locator('#namegenResults .ng-card footer button[data-act=fav]').first().click();
    await page.waitForTimeout(700);
    assert.equal(await page.locator('#namegenFavorites .ng-fav').count(), 1, '全局收藏应出现在列表');
    const globalFile = path.join(temporary, '.miden', 'namegen', 'global.json');
    const globalState = JSON.parse(await fs.readFile(globalFile, 'utf8'));
    assert.equal(globalState.favorites.length, 1);

    await page.reload();
    await page.locator('nav [data-page=tools]').click();await page.locator('[data-tools-tab=full]').click();
    await page.locator('#namegenCiv').waitFor({ timeout: 15000 });
    await page.waitForTimeout(900);
    assert.equal(await page.locator('#namegenFavorites .ng-fav').count(), 1, '刷新后全局收藏仍在');

    await page.locator('#namegenCiv').selectOption('roman');
    await page.locator('input[name=ngMode][value=historical]').check();
    await page.locator('#namegenGenerate').click();
    await page.waitForTimeout(500);
    assert((await page.locator('#namegenResults .ng-card').count()) >= 1);
    const histName = await page.locator('#namegenResults .ng-card header b').first().innerText();
    assert(/^[\u4e00-\u9fff·]+$/.test(histName), '史实名也应为中文：' + histName);
    const srcTexts = await page.locator('#namegenResults .ng-src').evaluateAll(nodes => nodes.map(n => n.textContent));
    assert(srcTexts.some(text => text.includes('出处')), '史实卡片应有出处：' + srcTexts.join(' | ').slice(0, 120));

    const [download] = await Promise.all([page.waitForEvent('download', { timeout: 8000 }), page.locator('#namegenExport').click()]);
    assert(download.suggestedFilename().endsWith('.txt'));

    await page.screenshot({ path: path.join(root, 'app/studio/screenshots/namegen-page.png'), fullPage: true });
    assert.deepEqual(errors, []);
    // 分类取名：装备 -> 护具
    await page.locator('.ng-cat[data-cat=equipment]').click();
    await page.locator('#namegenSubtype').selectOption('armor');
    await page.locator('#namegenGenerate').click();
    await page.waitForTimeout(400);
    const gear = await page.locator('#namegenResults .ng-chip').allInnerTexts();
    assert(gear.length >= 5, '装备应生成名称');
    assert(gear.every(name => name.trim().length >= 2), '护具名称应非空：' + gear.join(','));

    console.log('namegen-browser 通过 11');
  } catch (error) {
    await page.screenshot({ path: path.join(root, 'app/studio/screenshots/namegen-failure.png'), fullPage: true });
    console.error({ errors });
    throw error;
  } finally { await browser.close(); proc.kill(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
