/* 独立地图窗口：标记可关联工程定义（实体），并写入 map.markers[].entityId。 */
const fs = require('node:fs/promises'), path = require('node:path'), os = require('node:os');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const { createWorldMapFixture } = require('./fixtures/world-map.cjs');
const root = path.resolve(__dirname, '..');

(async () => {
  const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'novel-map-entity-'));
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
    await mapWin.waitForTimeout(1500);

    await mapWin.locator('#mapMark').click();
    const size = await canvas.evaluate(el => { const r = el.getBoundingClientRect(); return { w: r.width, h: r.height }; });
    await canvas.click({ position: { x: size.w * 0.5, y: size.h * 0.5 } });
    await mapWin.locator('#mapMarkerForm').waitFor({ timeout: 8000 });

    const options = await mapWin.locator('#mapMarkerEntity option').count();
    assert(options > 1, '关联实体下拉应有工程定义（实际 ' + options + ' 项）');
    const firstName = await mapWin.locator('#mapMarkerEntity option').nth(1).innerText();
    await mapWin.locator('#mapMarkerEntity').selectOption({ index: 1 });
    await mapWin.locator('#mapMarkerLabel').fill('实体关联验收点');
    await mapWin.locator('#mapMarkerForm .primary').click();
    await mapWin.waitForTimeout(400);
    await mapWin.locator('#mapwinSave').click();
    await mapWin.waitForTimeout(1200);

    const mapFile = path.join(temporary, '作品', BOOK, REL);
    const disk = JSON.parse(await fs.readFile(mapFile, 'utf8'));
    const marker = disk.map.markers.find(m => m.label === '实体关联验收点');
    assert(marker, '标记应写入文件');
    console.log('marker=', JSON.stringify(marker));
    assert(marker.entityId, '标记应保存 entityId');
    assert(marker.entityId.length >= 8, 'entityId 应是稳定 ID');

    // 重新打开同一地块，点「查阅定义」应显示词条内容
    await canvas.click({ position: { x: size.w * 0.5, y: size.h * 0.5 } });
    await mapWin.locator('#mapMarkerForm').waitFor({ timeout: 8000 });
    await mapWin.locator('#openMarkerEntity').click();
    await mapWin.waitForTimeout(500);
    const dialog = await mapWin.locator('#mapwinDialog').innerText();
    assert(dialog.includes('关联定义'), '应显示关联定义弹窗：' + dialog.slice(0, 60));
    await mapWin.keyboard.press('Escape');


    assert.deepEqual(errors, []);
    console.log('map-entity-browser 通过 7（关联实体 ' + firstName + '）');
  } catch (error) {
    await page.screenshot({ path: path.join(root, 'app/studio/screenshots/map-entity-failure.png'), fullPage: true });
    console.error({ errors });
    throw error;
  } finally { await browser.close(); proc.kill(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
