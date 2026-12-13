/* 回归：切换文件后资源管理器左侧滚动位置不跳回顶部 */
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');

(async () => {
  const root = require('node:path').resolve(__dirname, '..').replace(/\\/g, '/');
  const book = nextName(await fs.readdir(path.join(root, '作品')));
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'scroll-test-'));
  await fs.cp(path.join(root, '作品'), path.join(tmp, '作品'), { recursive: true });
  const proc = spawn((process.env.PYTHON || 'python'), ['-X', 'utf8', path.join(root, 'studio.py'), '--port', '0', '--data-root', tmp], { windowsHide: true });
  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('server timeout')), 15000);
    proc.stdout.on('data', chunk => { const m = String(chunk).match(/http:\/\/127\.0\.0\.1:\d+\//); if (m) { clearTimeout(timer); resolve(m[0]); } });
  });
  const browser = await chromium.launch({ headless: true, executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' });
  const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
  await page.goto(url);
  await page.locator(`[data-book="${book}"]`).click();
  await page.waitForTimeout(1500);
  const tree = page.locator('.project-tree');
  await tree.evaluate(el => { el.scrollTop = 120; });
  await page.waitForTimeout(250);
  const before = await tree.evaluate(el => el.scrollTop);
  const clicked = await page.evaluate(() => {
    const box = document.querySelector('.project-tree');
    const rect = box.getBoundingClientRect();
    const candidate = [...box.querySelectorAll('.resource-file')].find(btn => {
      const r = btn.getBoundingClientRect();
      return r.top >= rect.top + 20 && r.bottom <= rect.bottom - 20;
    });
    candidate?.click();
    return candidate?.textContent?.trim() || '';
  });
  await page.waitForTimeout(800);
  const after = await tree.evaluate(el => el.scrollTop);
  assert(clicked, '应点击到一个可见文件');
  assert.equal(after, before, '切换文件后资源树应保持滚动位置');
  console.log('scroll-browser 通过：切换文件不跳顶');
  await browser.close();
  proc.kill();
})().catch(error => { console.error(error); process.exitCode = 1; });

function nextName(names) {
  const found = names.find(name => !name.startsWith('.'));
  if (!found) throw new Error('没有可用作品');
  return found;
}
