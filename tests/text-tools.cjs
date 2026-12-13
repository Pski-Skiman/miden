/* 符号表与查找替换的纯函数测试（不启服务、不开浏览器）。 */
const assert = require('node:assert/strict');
const tt = require('../app/studio/text-tools.js');

const cases = [];
const check = (name, fn) => { try { fn(); cases.push([name, true]); } catch (e) { cases.push([name, e]); } };

check('符号分类覆盖输入法常用面板', () => {
  const names = tt.SYMBOLS.map((g) => g.name);
  for (const need of ['标点', '特殊', '数学', '序号', '箭头', '希腊', '单位', '货币']) assert(names.includes(need), need);
  assert(tt.SYMBOLS.every((g) => g.chars.length >= 8));
});

check('标点里含中文书名号、破折号、省略号', () => {
  const punct = tt.SYMBOLS.find((g) => g.name === '标点').chars;
  for (const ch of ['「', '『', '《', '—', '…', '·', '【']) assert(punct.includes(ch), ch);
});

check('序号与箭头包含常用档位', () => {
  const seq = tt.SYMBOLS.find((g) => g.name === '序号').chars;
  assert(seq.includes('①') && seq.includes('⑳') && seq.includes('Ⅰ'));
  const arrow = tt.SYMBOLS.find((g) => g.name === '箭头').chars;
  assert(arrow.includes('→') && arrow.includes('↔'));
});

check('面板渲染出分类标签与字符按钮', () => {
  const html = tt.symbolPanelHTML(0);
  assert(html.includes('data-sym-cat="0"'));
  assert((html.match(/data-sym="/g) || []).length > 100);
  assert(html.includes('sym-hint'));
});

check('字符里的引号被转义，不会破坏属性', () => {
  const html = tt.symbolPanelHTML();
  assert(!html.includes('data-sym="""'));
});

check('字面量查找：多次出现、含重叠起点', () => {
  const m = tt.findMatches('甲乙甲乙甲乙', '甲乙');
  assert.equal(m.length, 3);
  assert.deepEqual(m[0], { from: 0, to: 2 });
  assert.deepEqual(m[2], { from: 4, to: 6 });
});

check('空查询返回空结果', () => {
  assert.deepEqual(tt.findMatches('甲乙', ''), []);
});

check('大小写敏感与不敏感', () => {
  assert.equal(tt.findMatches('Abc abc', 'abc').length, 2);
  assert.equal(tt.findMatches('Abc abc', 'abc', { caseSensitive: true }).length, 1);
});

check('全部替换：计数正确、长串短串不互相污染', () => {
  const r = tt.replaceAll('甲乙丙甲乙', '甲乙', 'X');
  assert.equal(r.text, 'X丙X');
  assert.equal(r.count, 2);
});

check('全部替换：替换串包含查找串也不会二次替换', () => {
  const r = tt.replaceAll('aaa', 'a', 'aa');
  assert.equal(r.text, 'aaaaaa');
  assert.equal(r.count, 3);
});

check('全部替换：无匹配时原样返回', () => {
  const r = tt.replaceAll('甲乙', '丙', '丁');
  assert.equal(r.text, '甲乙');
  assert.equal(r.count, 0);
});

check('单段落增加缩进：加两个全角空格', () => {
  const r = tt.indentParagraphs('甲乙丙\n丁', 1, 1, 1);
  assert.equal(r.text, '\u3000\u3000甲乙丙\n丁');
  assert.equal(r.from, 3);
});

check('多段落选区整体缩进，未选中的行不动', () => {
  const src = '第一段\n第二段\n第三段';
  const r = tt.indentParagraphs(src, 0, src.indexOf('第二段') + 3, 1);
  assert.equal(r.text, '\u3000\u3000第一段\n\u3000\u3000第二段\n第三段');
});

check('减少缩进去掉两个全角空格或制表符', () => {
  assert.equal(tt.indentParagraphs('\u3000\u3000甲乙', 0, 0, -1).text, '甲乙');
  assert.equal(tt.indentParagraphs('\t甲乙', 0, 0, -1).text, '甲乙');
  assert.equal(tt.indentParagraphs('\u3000甲乙', 0, 0, -1).text, '甲乙');
  assert.equal(tt.indentParagraphs('甲乙', 0, 0, -1), null);
});

check('缩进不碰空行，多级缩进可叠加', () => {
  const once = tt.indentParagraphs('甲\n\n乙', 0, 0, 1);
  assert.equal(once.text, '\u3000\u3000甲\n\n乙');
  const twice = tt.indentParagraphs(once.text, 2, 2, 1);
  assert.equal(twice.text, '\u3000\u3000\u3000\u3000甲\n\n乙');
});

const failed = cases.filter(([, ok]) => ok !== true);
for (const [name, ok] of cases) console.log((ok === true ? 'PASS ' : 'FAIL ') + name + (ok === true ? '' : ' → ' + ok.message));
console.log(`\n${cases.length - failed.length}/${cases.length} 通过`);
if (failed.length) process.exitCode = 1;
