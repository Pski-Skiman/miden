/* 模板页进「树模板」：页面内联编辑、不新开窗口、不污染 模板/.miden，主菜单仍可用。 */
const fs = require('node:fs/promises'), path = require('node:path'), os = require('node:os');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const root = path.resolve(__dirname, '..');

(async () => {
  const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'novel-tpltree-'));
  await fs.mkdir(path.join(temporary, '模板'), { recursive: true });
  for (const name of await fs.readdir(path.join(root, '模板'))) {
    const source = path.join(root, '模板', name);
    if ((await fs.stat(source)).isFile()) await fs.copyFile(source, path.join(temporary, '模板', name));
  }
  const proc = spawn((process.env.PYTHON || 'python'), ['-X', 'utf8', path.join(root, 'studio.py'), '--port', '0', '--data-root', temporary], { windowsHide: true });
  let stderr = ''; proc.stderr.on('data', b => stderr += b);
  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error(stderr || 'startup timeout')), 15000);
    proc.stdout.on('data', b => { const m = String(b).match(/http:\/\/127\.0\.0\.1:\d+\//); if (m) { clearTimeout(timer); resolve(m[0]); } });
  });
  const browser = await chromium.launch({ headless: true, executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' });
  const page = await browser.newPage({ viewport: { width: 1500, height: 1050 } });
  const errors = [], popups = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('popup', p => popups.push(p.url()));
  const templateFile = path.join(temporary, '模板', '市政树模板.midentree');

  try {
    await page.goto(url);
    await page.locator('#newBook').click(); await page.locator('#bookName').fill('模板弹框'); await page.locator('#newBookForm .primary').click();
    await page.waitForTimeout(800);
    await page.locator('nav [data-page=templates]').click();
    await page.locator('#templateGlobal').waitFor();
    await page.waitForFunction(() => document.querySelectorAll('#templateGlobal .template-row').length >= 30);

    const row = page.locator('.template-row').filter({ hasText: '市政树模板' }).first();
    await row.locator('[data-template-tree]').click();
    await page.locator('#templateTreeHost .tree-node').first().waitFor();
    assert.equal(await page.locator('#templateTreePanel').isVisible(), true, '应在页面内打开编辑面板');
    const before = JSON.parse(await fs.readFile(templateFile, 'utf8')).tree.nodes.length;
    assert(before > 40);

    // 加一个节点并保存，验证写回模板库
    await page.locator('#treeAddNode').click();
    await page.locator('#treeNodeName').fill('界面验收节点');
    await page.locator('#treeNodeForm .primary').click();
    await page.waitForFunction(() => [...document.querySelectorAll('#templateTreeHost .tree-node-name')].some(el => el.textContent === '界面验收节点'));
    await page.locator('#saveTreeTemplate').click();
    await page.waitForFunction(() => document.querySelector('#treeTemplateStatus')?.textContent.includes('已保存'));
    const after = JSON.parse(await fs.readFile(templateFile, 'utf8')).tree.nodes.length;
    assert.equal(after, before + 1, '保存后模板文件应多一个节点');

    // 关闭面板，主菜单应能正常切页
    await page.locator('#closeTreeTemplate').click();
    await page.waitForFunction(() => document.querySelector('#templateTreePanel')?.hidden === true);
    await page.locator('nav [data-page=home]').click();
    await page.waitForTimeout(900);
    const homeText = await page.locator('#view h1, #view .page h1').first().innerText();
    assert(homeText.includes('小说') || homeText.includes('选择'), '主菜单应换到首页：' + homeText);
    await page.locator('nav [data-page=templates]').click();
    await page.locator('#templateGlobal').waitFor();

    assert.deepEqual(popups, [], '不应开新窗口');
    assert.deepEqual(errors, []);
    assert.equal(await fs.stat(path.join(temporary, '模板', '.miden')).then(() => true).catch(() => false), false, '不应在模板目录生成 .miden');
    console.log('template-tree-browser 通过 6');
  } catch (error) {
    await page.screenshot({ path: path.join(root, 'app/studio/screenshots/template-tree-failure.png'), fullPage: true });
    console.error({ errors, popups });
    throw error;
  } finally { await browser.close(); proc.kill(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
