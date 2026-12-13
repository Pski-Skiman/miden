/* 地形贴图：地图地块可绘制、辨识和保存多种地形。 */
const fs = require('node:fs/promises'), path = require('node:path'), os = require('node:os');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const { createWorldMapFixture } = require('./fixtures/world-map.cjs');
const root = path.resolve(__dirname, '..');

const TYPES = [['snow', 340, 300], ['ice', 460, 300], ['desert', 580, 300], ['jungle', 340, 400], ['conifer', 460, 400], ['volcanic', 580, 400]];

(async () => {
  const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'novel-terrain-tex-'));
  const proc = spawn((process.env.PYTHON || 'python'), ['-X', 'utf8', path.join(root, 'studio.py'), '--port', '0', '--data-root', temporary], { windowsHide: true });
  let stderr = ''; proc.stderr.on('data', b => stderr += b);
  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error(stderr || 'startup timeout')), 15000);
    proc.stdout.on('data', b => { const m = String(b).match(/http:\/\/127\.0\.0\.1:\d+\//); if (m) { clearTimeout(timer); resolve(m[0]); } });
  });
  const browser = await chromium.launch({ headless: true, executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' });
  const context = await browser.newContext({ viewport: { width: 1500, height: 1000 } });
  const page = await context.newPage();
  const errors = [], http = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('response', r => { if (r.status() >= 400) http.push(r.status() + ' ' + r.url()); });

  try {
    const { book: BOOK, path: REL } = await createWorldMapFixture(url);
    await page.goto(url);
    await page.locator(`[data-book="${BOOK}"]`).first().click();
    await page.waitForTimeout(1200);
    const mapWin = await page.context().newPage();
    await mapWin.goto(url + 'map-window.html?' + new URLSearchParams({ book: BOOK, path: REL, title: '地理草案' }));
    mapWin.on('pageerror', e => errors.push(e.message));
    mapWin.on('response', r => { if (r.status() >= 400) http.push(r.status() + ' ' + r.url()); });
    await mapWin.waitForLoadState('domcontentloaded');
    const canvas = mapWin.locator('#mapCanvas');
    await canvas.waitFor({ timeout: 20000 });
    await mapWin.waitForTimeout(1800);

    const options = await mapWin.locator('#mapTool option').allInnerTexts();
    for (const label of ['雪原', '冰川 / 浮冰', '沙漠', '热带雨林', '针叶林', '火山 / 下界']) {
      assert(options.some(o => o.includes(label)), '地形下拉应包含：' + label + '（实际：' + options.join(',') + '）');
    }

    // 贴图资源可访问
    for (const name of ['snow', 'ice', 'sand', 'jungle_leaves', 'spruce_leaves', 'ash_rock']) {
      const status = await mapWin.evaluate(async src => (await fetch(src)).status, 'assets/terrain/' + name + '.png');
      assert.equal(status, 200, '贴图应可访问：' + name);
    }

    await mapWin.locator('#mapFlatView').click();
    await mapWin.waitForTimeout(900);
    const size = await canvas.evaluate(el => { const r = el.getBoundingClientRect(); return { w: r.width, h: r.height }; });
    await mapWin.locator('#mapPaint').click();
    for (const [type, px, py] of TYPES) {
      await mapWin.locator('#mapTool').selectOption(type);
      for (const [dx, dy] of [[0, 0], [-5, 0], [5, 0], [0, -5], [0, 5]]) {
        await canvas.click({ position: { x: px + dx, y: py + dy } });
      }
      await mapWin.waitForTimeout(160);
      console.log('painted', type, await mapWin.locator('#mapCoordinate').innerText().catch(() => ''));
    }
    await mapWin.waitForTimeout(600);

    // 贴图区域应有多种颜色（纯色填充只有 1 种）
    const variety = await mapWin.evaluate(({ types }) => {
      const canvas = document.querySelector('#mapCanvas');
      const ratio = canvas.width / canvas.getBoundingClientRect().width;
      return types.map(([type, px, py]) => {
      const ctx = canvas.getContext('2d');
      let best = 0;
      for (const [ox, oy] of [[0, 0], [-12, 0], [12, 0], [0, -12], [0, 12], [-12, -12], [12, 12]]) {
        const data = ctx.getImageData(Math.round((px + ox) * ratio) - 8, Math.round((py + oy) * ratio) - 8, 16, 16).data;
        const colors = new Set();
        for (let i = 0; i < data.length; i += 4) colors.add(data[i] + ',' + data[i + 1] + ',' + data[i + 2]);
        best = Math.max(best, colors.size);
      }
      return { type, colors: best };
    });
    }, { types: TYPES });
    console.log('variety=', JSON.stringify(variety));
    const textured = variety.filter(item => item.colors > 3).length;
    assert(textured >= 5, '至少 5 类应显示贴图（实际 ' + textured + '）');

    await mapWin.locator('#mapwinSave').click();
    await mapWin.waitForTimeout(1200);
    const mapFile = path.join(temporary, '作品', BOOK, REL);
    const disk = JSON.parse(await fs.readFile(mapFile, 'utf8'));
    const values = new Set(Object.values(disk.map.tiles));
    console.log('tiles=', [...values].filter(v => v.startsWith('v2_') || TYPES.some(t => t[0] === v)).join(','));
    for (const [type] of TYPES) assert(values.has(type), '地形类型应保存：' + type);

    await canvas.screenshot({ path: path.join(root, 'app/studio/screenshots/map-terrain-textures.png') });
    assert.deepEqual(errors, []);
    assert.deepEqual(http, []);
    console.log('map-terrain-textures 通过 9', JSON.stringify(variety));
  } catch (error) {
    await page.screenshot({ path: path.join(root, 'app/studio/screenshots/map-terrain-failure.png'), fullPage: true });
    console.error({ errors, http });
    throw error;
  } finally { await browser.close(); proc.kill(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
