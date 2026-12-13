/* 世界书自定义显示列：国家图表按「显示列」一列一字段，长文本自动换行，编辑弹窗可改。 */
const fs = require('node:fs/promises'), path = require('node:path'), os = require('node:os');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const root = path.resolve(__dirname, '..');

(async () => {
  const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'novel-catalog-cols-'));
  await fs.cp(path.join(root, '作品'), path.join(temporary, '作品'), { recursive: true });
  const proc = spawn((process.env.PYTHON || 'python'), ['-X', 'utf8', path.join(root, 'studio.py'), '--port', '0', '--data-root', temporary], { windowsHide: true });
  let stderr = ''; proc.stderr.on('data', b => stderr += b);
  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error(stderr || 'startup timeout')), 15000);
    proc.stdout.on('data', b => { const m = String(b).match(/http:\/\/127\.0\.0\.1:\d+\//); if (m) { clearTimeout(timer); resolve(m[0]); } });
  });
  const browser = await chromium.launch({ headless: true, executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' });
  const page = await browser.newPage({ viewport: { width: 1700, height: 1050 } });
  const errors = []; page.on('pageerror', e => errors.push(e.message));

  try {
    await page.goto(url);
    await page.locator('[data-book]').first().click();
    await page.waitForTimeout(1400);

    await page.locator('[data-resource="01_设定/世界书·国家.md"]').click();
    await page.waitForTimeout(1200);
    const headers = await page.locator('.catalog-table thead th').allInnerTexts();
    for (const field of ['简称', '原型', '地理位置', '主要种族', '政体', '制度', '思潮', '信仰', '派系']) {
      assert(headers.some(h => h.includes(field)), '缺少列：' + field + '（实际：' + headers.join(',') + '）');
    }
    assert.equal(await page.locator('.catalog-table tbody tr').count(), 13, '国家应有 13 条');

    // 单元格逐字段对应（大衍那条）
    const cells = await page.locator('.catalog-table tbody tr').first().locator('td').allInnerTexts();
    assert(cells[0].includes('大衍') && cells[0].includes('已采用'));
    assert(cells[1].trim() === '衍', '简称列：' + cells[1]);
    assert(cells[2].includes('华夏'), '原型列：' + cells[2]);
    assert(cells[3].includes('云岚洲'), '地理位置列：' + cells[3]);
    assert(cells.some(c => c.includes('皇权官僚帝国')), '政体列缺失');
    assert(cells.some(c => c.includes('宗室勋贵派')), '派系列缺失');

    // 长文本自动换行：单元格使用 catalog-cell 且 white-space 不是 nowrap
    const wrap = await page.locator('.catalog-table td.catalog-cell').first().evaluate(el => {
      const style = getComputedStyle(el);
      return { whiteSpace: style.whiteSpace, wordBreak: style.wordBreak, height: el.getBoundingClientRect().height, scroll: el.scrollWidth > el.clientWidth + 1 };
    });
    assert.notEqual(wrap.whiteSpace, 'nowrap', '单元格不应强制 nowrap');
    assert(wrap.height > 30, '长文本应换行成多行：' + JSON.stringify(wrap));

    // 编辑弹窗里能改这些字段
    await page.locator('[data-edit-entry]').first().click();
    await page.waitForTimeout(300);
    for (const field of ['简称', '原型', '地理位置', '主要种族', '政体', '制度', '思潮', '信仰', '派系']) {
      assert(await page.locator('#entryForm label', { hasText: field }).count() > 0, '编辑弹窗缺少字段：' + field);
    }
    await page.keyboard.press('Escape');

    // 其他三个索引也有各自的列
    for (const [file, field] of [['世界书·文明', '代表国家'], ['世界书·信仰', '教义'], ['世界书·地理', '类型']]) {
      await page.locator(`[data-resource="01_设定/${file}.md"]`).click();
      await page.waitForTimeout(900);
      const hs = await page.locator('.catalog-table thead th').allInnerTexts();
      assert(hs.some(h => h.includes(field)), file + ' 缺少列：' + field);
    }

    assert.deepEqual(errors, []);
    console.log('catalog-columns-browser 通过 6');
  } finally {
    await browser.close();
    proc.kill();
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
