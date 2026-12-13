/* 树结构资源验收：新建科技树、加阶段、加节点、加前置、撤销重做、保存落盘。 */
const fs = require('node:fs/promises'), path = require('node:path'), os = require('node:os');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const root = path.resolve(__dirname, '..');

(async () => {
  const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'novel-tree-'));
  const proc = spawn((process.env.PYTHON || 'python'), ['-X', 'utf8', path.join(root, 'studio.py'), '--port', '0', '--data-root', temporary], { windowsHide: true });
  let stderr = ''; proc.stderr.on('data', b => stderr += b);
  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error(stderr || 'startup timeout')), 15000);
    proc.stdout.on('data', b => { const m = String(b).match(/http:\/\/127\.0\.0\.1:\d+\//); if (m) { clearTimeout(timer); resolve(m[0]); } });
  });
  const browser = await chromium.launch({ headless: true, executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' });
  const page = await browser.newPage({ viewport: { width: 1500, height: 1050 } }), errors = [], http = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('response', r => { if (r.status() >= 400) http.push(r.status() + ' ' + r.url()); });
  const file = path.join(temporary, '作品', '树测试', '01_设定', '科技树.midentree');
  const counts = () => page.evaluate(() => ({ nodes: document.querySelectorAll('.tree-node').length, edges: document.querySelectorAll('.tree-edge').length, lanes: document.querySelectorAll('.tree-lane').length }));

  try {
    await page.goto(url);
    await page.locator('#newBook').click(); await page.locator('#bookName').fill('树测试'); await page.locator('#newBookForm .primary').click();
    await page.locator('#newResource').waitFor();
    await page.locator('#newResource').click(); await page.locator('#resourceAllTypes').click();
    await page.locator('#resourceKind').selectOption('tech_tree'); await page.locator('#resourceName').fill('科技树');
    await page.locator('#resourceForm .primary').click(); await page.locator('#resourceForm').waitFor({ state: 'hidden' });
    await page.locator('.tree-editor svg').waitFor();
    const saved = JSON.parse(await fs.readFile(file, 'utf8'));
    assert.equal(saved.format, 'skiman.tree');
    assert.equal(saved.meta.resourceType, 'tech_tree');

    // 阶段列
    await page.locator('#treeAddLane').click();
    await page.locator('#treeLaneName').fill('远古时代');
    await page.locator('#treeLaneForm .primary').click();
    await page.waitForFunction(() => document.querySelectorAll('.tree-lane').length === 1);

    // 两个节点
    for (const [index, name] of [[0, '制陶术'], [1, '写作']]) {
      await page.locator('#treeAddNode').click();
      await page.locator('#treeNodeName').fill(name);
      await page.locator('#treeNodeCol').fill(String(index));
      await page.locator('#treeNodeForm .primary').click();
      await page.waitForFunction(n => [...document.querySelectorAll('.tree-node-name')].some(t => t.textContent === n), name);
    }
    let now = await counts();
    assert.equal(now.nodes, 2);

    // 前置关系：选中第一个节点 → 指向第二个
    await page.locator('.tree-node').first().click();
    await page.locator('#treeLink').click();
    await page.locator('#treeLinkTarget').selectOption({ index: 0 });
    await page.locator('#treeLinkForm .primary').click();
    await page.waitForFunction(() => document.querySelectorAll('.tree-edge').length === 1);
    now = await counts();
    assert.equal(now.edges, 1);

    // 撤销 → 关系消失；重做 → 回来
    await page.locator('#treeUndo').click();
    await page.waitForFunction(() => document.querySelectorAll('.tree-edge').length === 0);
    await page.locator('#treeRedo').click();
    await page.waitForFunction(() => document.querySelectorAll('.tree-edge').length === 1);

    // 保存落盘
    await page.locator('#save').click(); await page.waitForTimeout(500);
    const disk = JSON.parse(await fs.readFile(file, 'utf8'));
    assert.equal(disk.tree.nodes.length, 2);
    assert.equal(disk.tree.edges.length, 1);
    assert.equal(disk.tree.lanes[0].name, '远古时代');
    assert.equal(disk.tree.edges[0].kind, 'requires');

    // 源文件视图可切换
    await page.locator('#sourceView').click();
    await page.locator('.cm-content').waitFor();
    const sourceText = await page.locator('.cm-content').innerText();
    assert(sourceText.includes('"lanes"') && sourceText.includes('"nodes"'), '源文件视图显示树 JSON');

    assert.deepEqual(errors, []);
    assert.deepEqual(http, []);
    await fs.writeFile(path.join(root, 'app/studio/tree-results.json'), JSON.stringify({
      passed: true,
      checks: ['新建科技树写入 .midentree', '加阶段列', '加两个节点', '加前置关系', '撤销/重做关系', '保存后磁盘结构与界面一致', '源文件视图可切换'],
      storage: '隔离临时工作区',
    }, null, 2));
    console.log('tree-browser 通过 7');
  } catch (error) {
    await page.screenshot({ path: path.join(root, 'app/studio/screenshots/tree-failure.png'), fullPage: true });
    console.error({ errors, http });
    throw error;
  } finally { await browser.close(); proc.kill(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
