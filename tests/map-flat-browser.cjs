/* 独立地图窗口：球体/投影切换、9 种主流投影、投影上画地形/放标记/画区域，保存落盘。 */
const fs = require('node:fs/promises'), path = require('node:path'), os = require('node:os');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const { createWorldMapFixture } = require('./fixtures/world-map.cjs');
const root = path.resolve(__dirname, '..');

(async () => {
  const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'novel-flat-'));
  const proc = spawn((process.env.PYTHON || 'python'), ['-X', 'utf8', path.join(root, 'studio.py'), '--port', '0', '--data-root', temporary], { windowsHide: true });
  let stderr = ''; proc.stderr.on('data', b => stderr += b);
  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error(stderr || 'startup timeout')), 15000);
    proc.stdout.on('data', b => { const m = String(b).match(/http:\/\/127\.0\.0\.1:\d+\//); if (m) { clearTimeout(timer); resolve(m[0]); } });
  });
  const browser = await chromium.launch({ headless: true, executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' });
  const page = await browser.newPage({ viewport: { width: 1600, height: 1050 } });
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  let mapFile = '';

  try {
    const { book: BOOK, path: REL } = await createWorldMapFixture(url);
    await page.goto(url);
    await page.locator(`[data-book="${BOOK}"]`).first().click();
    await page.waitForTimeout(1200);
    mapFile = path.join(temporary, '作品', BOOK, REL);
    const [mapWin] = await Promise.all([
      page.context().waitForEvent('page'),
      page.locator(`[data-resource="${REL}"]`).click(),
    ]);
    mapWin.on('pageerror', e => errors.push(e.message));
    await mapWin.waitForLoadState('domcontentloaded');
    const canvas = mapWin.locator('#mapCanvas');
    await canvas.waitFor({ timeout: 20000 });
    await mapWin.waitForTimeout(1800);
    assert.deepEqual(await mapWin.evaluate(() => [document.querySelector('#mapCanvas').width, document.querySelector('#mapCanvas').height]), [1920, 1360]);

    async function tap(fx, fy) {
      const size = await canvas.evaluate(el => { const r = el.getBoundingClientRect(); return { w: r.width, h: r.height }; });
      await canvas.click({ position: { x: size.w * fx, y: size.h * fy } });
    }

    await mapWin.locator('#mapFlatView').click();
    await mapWin.waitForFunction(() => Number(document.querySelector('#mapCanvas').dataset.renderedCells || 0) > 100);
    assert.equal(await mapWin.locator('#flatProjection option').count() >= 9, true, '应提供 9 种主流投影');
    await canvas.screenshot({ path: path.join(root, 'app/studio/screenshots/map-flat-mode.png') });

    await mapWin.locator('#mapPaint').click();
    await mapWin.locator('#mapTool').selectOption('mountain');
    await tap(0.5, 0.52);
    await mapWin.waitForTimeout(500);
    assert((await canvas.getAttribute('data-selected-cell')) !== '', '投影模式点击应选中地块');

    await mapWin.locator('#mapMark').click();
    await tap(0.55, 0.5);
    await mapWin.locator('#mapMarkerLabel').waitFor();
    await mapWin.locator('#mapMarkerLabel').fill('投影验收点');
    await mapWin.locator('#mapMarkerForm .primary').click();
    await mapWin.waitForFunction(() => Number(document.querySelector('#mapCanvas').dataset.visibleMarkers || 0) > 0);

    // 菜单：点开「文件」应出现下拉；切换菜单只保留一个
    await mapWin.locator('.map-menu summary').first().click();
    await mapWin.waitForTimeout(250);
    assert.equal(await mapWin.locator('.map-menu-list').first().isVisible(), true, '菜单应能展开');
    await mapWin.locator('.map-menu summary').nth(2).click();
    await mapWin.waitForTimeout(200);
    assert.deepEqual(await mapWin.evaluate(() => [...document.querySelectorAll('.map-menu')].map(m => m.open)),
      [false, false, true, false, false, false], '同时只应开一个菜单');
    await mapWin.keyboard.press('Escape');

    // 区域：投影视图按地块框选（不再反算经纬度）
    await mapWin.locator('#flatFeatureKind').selectOption('region');
    await mapWin.locator('#flatFeatureDraw').click();
    for (const [fx, fy] of [[0.45, 0.45], [0.55, 0.45], [0.55, 0.55], [0.45, 0.55]]) { await tap(fx, fy); await mapWin.waitForTimeout(140); }
    assert((await mapWin.locator('#mapCoordinate').innerText()).includes('区域框选'), '状态栏应提示框选');
    await mapWin.locator('#flatFeatureFinish').click();
    await mapWin.waitForTimeout(300);
    await mapWin.locator('#regionCellsLabel').fill('投影验收区域');
    await mapWin.locator('#regionCellsForm .primary').click();
    await mapWin.waitForTimeout(500);

    for (const kind of ['winkel3', 'robinson', 'mollweide', 'miller', 'eckert4', 'kavrayskiy7', 'equirect', 'mercator', 'equal']) {
      await mapWin.locator('#flatProjection').selectOption(kind);
      await mapWin.waitForTimeout(500);
      assert.equal(await mapWin.locator('#flatProjection').inputValue(), kind);
      const cells = Number(await canvas.getAttribute('data-rendered-cells') || 0);
      assert(cells > 100, kind + ' 投影应渲染出地块：' + cells);
    }
    await mapWin.locator('#flatProjection').selectOption('winkel3');
    await mapWin.waitForTimeout(400);
    await canvas.screenshot({ path: path.join(root, 'app/studio/screenshots/map-flat-projections.png') });

    await mapWin.locator('#mapGlobeView').click();
    await mapWin.waitForTimeout(800);
    await mapWin.locator('#mapwinSave').click();
    await mapWin.waitForTimeout(1200);
    await canvas.screenshot({ path: path.join(root, 'app/studio/screenshots/map-globe-mode-verified.png') });

    const disk = JSON.parse(await fs.readFile(mapFile, 'utf8'));
    const region = disk.map.cartography.regions.find(r => r.label === '投影验收区域');
    assert(region, '区域应写入文件');
    assert(region.points.length >= 3, '区域边界至少 3 个点，实际 ' + region.points.length);
    assert(disk.map.markers.some(m => m.label === '投影验收点'), '标记应写入文件');
    assert(disk.map.flatCamera && typeof disk.map.flatCamera.zoom === 'number', '应保存平面视角');
    const mountains = Object.values(disk.map.tiles).filter(v => v === 'mountain').length;
    assert(mountains >= 1, '投影模式画的山地应写入文件');
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ mountains, regions: disk.map.cartography.regions.length, markers: disk.map.markers.length }, null, 2));
    console.log('map-flat-browser 通过 10');
    await mapWin.close();
  } catch (error) {
    await page.screenshot({ path: path.join(root, 'app/studio/screenshots/map-flat-failure.png'), fullPage: true });
    console.error({ errors });
    throw error;
  } finally { await browser.close(); proc.kill(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
