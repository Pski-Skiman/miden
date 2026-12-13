/* 球体区域框选：菜单可展开、球体上按地块框选并写入区域（不依赖反算经纬度）。 */
const fs = require('node:fs/promises'), path = require('node:path'), os = require('node:os');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const { createWorldMapFixture } = require('./fixtures/world-map.cjs');
const root = path.resolve(__dirname, '..');

(async () => {
  const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'novel-globe-region-'));
  const proc = spawn((process.env.PYTHON || 'python'), ['-X', 'utf8', path.join(root, 'studio.py'), '--port', '0', '--data-root', temporary], { windowsHide: true });
  let stderr = ''; proc.stderr.on('data', b => stderr += b);
  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error(stderr || 'startup timeout')), 15000);
    proc.stdout.on('data', b => { const m = String(b).match(/http:\/\/127\.0\.0\.1:\d+\//); if (m) { clearTimeout(timer); resolve(m[0]); } });
  });
  const browser = await chromium.launch({ headless: true, executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' });
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  try {
    const { book: BOOK, path: REL } = await createWorldMapFixture(url);
    await page.goto(url);
    await page.locator(`[data-book="${BOOK}"]`).first().click();
    await page.waitForTimeout(1200);
    const [mapWin] = await Promise.all([
      page.context().waitForEvent('page'),
      page.locator(`[data-resource="${REL}"]`).click(),
    ]);
    mapWin.on('pageerror', e => errors.push(e.message));
    await mapWin.waitForLoadState('domcontentloaded');
    const canvas = mapWin.locator('#mapCanvas');
    await canvas.waitFor({ timeout: 20000 });
    await mapWin.waitForTimeout(1600);

    // 菜单可展开且互斥
    await mapWin.locator('.map-menu summary').first().click();
    await mapWin.waitForTimeout(200);
    assert.equal(await mapWin.locator('.map-menu-list').first().isVisible(), true, '菜单应能展开');
    await mapWin.keyboard.press('Escape');
    await mapWin.waitForTimeout(150);
    assert.equal(await mapWin.locator('.map-menu-list').first().isVisible(), false, 'Esc 应关闭菜单');

    // 球体上框选区域
    const size = await canvas.evaluate(el => { const r = el.getBoundingClientRect(); return { w: r.width, h: r.height }; });
    await mapWin.locator('#flatFeatureKind').selectOption('region');
    await mapWin.locator('#flatFeatureDraw').click();
    await mapWin.waitForTimeout(250);
    assert((await mapWin.locator('#mapCoordinate').innerText()).includes('区域框选'), '球体也应进入框选模式');
    for (const [fx, fy] of [[380, 300], [520, 300], [380, 430], [520, 430], [450, 360], [450, 470], [600, 360], [300, 360]]) {
      await canvas.click({ position: { x: fx, y: fy } });
      await mapWin.waitForTimeout(280);
    }
    const status = await mapWin.locator('#mapCoordinate').innerText();console.log('status=', status);assert(/已选 [2-9]\d* 格/.test(status), '应累计选中 4 格');
    await mapWin.locator('#flatFeatureFinish').click();
    await mapWin.waitForTimeout(300);
    await mapWin.locator('#regionCellsLabel').fill('球体验收区域');
    await mapWin.locator('#regionCellsForm .primary').click();
    await mapWin.waitForTimeout(500);
    await mapWin.locator('#mapwinSave').click();
    await mapWin.waitForTimeout(1200);

    const mapFile = path.join(temporary, '作品', BOOK, REL);
    const disk = JSON.parse(await fs.readFile(mapFile, 'utf8'));
    const region = disk.map.cartography.regions.find(r => r.label === '球体验收区域');
    assert(region, '球体框选的区域应写入文件');
    assert(region.points.length >= 3, '区域边界点不足：' + region.points.length);
    assert(region.kind === 'region' && region.points.every(p => Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90), '边界点应是合法经纬度');

    // Esc 取消：不应生成区域
    await mapWin.locator('#flatFeatureDraw').click();
    await canvas.click({ position: { x: size.w / 2, y: size.h / 2 } });
    await mapWin.waitForTimeout(200);
    await mapWin.keyboard.press('Escape');
    await mapWin.waitForTimeout(300);
    assert.equal((await mapWin.locator('#mapCoordinate').innerText()).includes('区域框选'), false, 'Esc 应退出框选');

    assert.deepEqual(errors, []);
    console.log('map-region-browser 通过 10');
    await mapWin.close();
  } catch (error) {
    await page.screenshot({ path: path.join(root, 'app/studio/screenshots/map-region-failure.png'), fullPage: true });
    console.error({ errors });
    throw error;
  } finally { await browser.close(); proc.kill(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
