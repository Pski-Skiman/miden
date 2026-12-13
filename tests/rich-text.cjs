/* 富文本标记层的纯函数测试：不启服务、不开浏览器，只核对文本变换与 token 解析。 */
const assert = require('node:assert/strict');
const rt = require('../app/studio/rich-text.js');

const cases = [];
function check(name, fn) { try { fn(); cases.push([name, true]); } catch (e) { cases.push([name, e]); } }

check('粗体 token 位置与内容范围', () => {
  const t = rt.tokens('**加粗**');
  assert.equal(t.length, 1);
  assert.equal(t[0].kind, 'strong');
  assert.deepEqual(t[0].content, [2, 4]);
  assert.deepEqual(t[0].markers, [[0, 2], [4, 6]]);
});

check('列表项的星号不当作斜体', () => {
  assert.deepEqual(rt.tokens('* 第一项\n* 第二项'), []);
});

check('行内代码里的星号不解析', () => {
  assert.deepEqual(rt.tokens('`a**b**`'), []);
});

check('转义星号不解析', () => {
  assert.deepEqual(rt.tokens('\\*不是斜体\\*'), []);
});

check('颜色 span 解析出颜色值', () => {
  const t = rt.tokens('前<span style="color:#C00000">红字</span>后');
  assert.equal(t.length, 1);
  assert.equal(t[0].kind, 'color');
  assert.equal(t[0].attrs.color, '#C00000');
});

check('跨行颜色 span 仍成对', () => {
  const t = rt.tokens('<span style="color:#2E75B6">第一行\n第二行</span>');
  assert.equal(t.length, 1);
  assert.equal(t[0].kind, 'color');
});

check('未闭合标记保持原文、不产生 token', () => {
  assert.deepEqual(rt.tokens('**没有闭合'), []);
});

check('嵌套：颜色里包含粗体', () => {
  const t = rt.tokens('<span style="color:#C00000">**红粗**</span>');
  assert.equal(t.filter(x => x.kind === 'strong').length, 1);
  assert.equal(t.filter(x => x.kind === 'color').length, 1);
});

check('给选区加粗再取消加粗', () => {
  const a = rt.apply('甲乙丙', 1, 2, 'bold');
  assert.equal(a.text, '甲**乙**丙');
  const b = rt.apply(a.text, a.from, a.to, 'bold');
  assert.equal(b.text, '甲乙丙');
});

check('光标在粗体内按 Ctrl+B 去掉整段加粗', () => {
  const src = '甲**乙**丙';
  const r = rt.apply(src, 4, 4, 'bold');
  assert.equal(r.text, '甲乙丙');
});

check('空选区插入占位并选中、便于直接输入', () => {
  const r = rt.apply('', 0, 0, 'bold');
  assert.equal(r.text, '**加粗文字**');
  assert.equal(r.text.slice(r.from, r.to), '加粗文字');
});

check('颜色：加、换色、取消', () => {
  const a = rt.apply('甲乙丙', 1, 2, 'color', '#C00000');
  assert.equal(a.text, '甲<span style="color:#C00000">乙</span>丙');
  const b = rt.apply(a.text, a.from, a.to, 'color', '#2E75B6');
  assert.equal(b.text, '甲<span style="color:#2E75B6">乙</span>丙');
  const c = rt.apply(b.text, b.from, b.to, 'color', '#2E75B6');
  assert.equal(c.text, '甲乙丙');
});

check('非法颜色值拒绝，不改文本', () => {
  assert.equal(rt.apply('甲乙', 0, 1, 'color', 'red;background:url(x)'), null);
});

check('高亮加与取消', () => {
  const a = rt.apply('甲乙', 0, 2, 'mark');
  assert.equal(a.text, '<mark>甲乙</mark>');
  const b = rt.apply(a.text, a.from, a.to, 'mark');
  assert.equal(b.text, '甲乙');
});

check('清除格式：粗体+颜色+高亮一并剥掉，文字不动', () => {
  const src = '**甲**<span style="color:#C00000">乙</span><mark>丙</mark>';
  const r = rt.apply(src, 0, src.length, 'clear');
  assert.equal(r.text, '甲乙丙');
});

check('选择的偏移在清除后仍然合理', () => {
  const src = '甲**乙**丙';
  const r = rt.apply(src, 3, 4, 'clear');   // 选中“乙”
  assert.equal(r.text, '甲乙丙');
  assert.equal(r.text.slice(r.from, r.to), '乙');
});



check('字体组包含 Word 常用动作与 8 个色板', () => {
  const html = rt.fontGroupHTML();
  for (const k of ['data-rt="bold"', 'data-rt="italic"', 'data-rt="underline"', 'data-rt="strike"', 'data-rt="sup"', 'data-rt="sub"', 'data-rt="mark"', 'data-rt="clear"']) assert(html.includes(k), k);
  assert.equal((html.match(/data-rt-color=/g) || []).length, 8);
});

check('下划线加与取消', () => {
  const a = rt.apply('甲乙', 0, 2, 'underline');
  assert.equal(a.text, '<u>甲乙</u>');
  const b = rt.apply(a.text, a.from, a.to, 'underline');
  assert.equal(b.text, '甲乙');
});

check('删除线用 ~~，可解析成 strike', () => {
  const a = rt.apply('甲乙', 0, 2, 'strike');
  assert.equal(a.text, '~~甲乙~~');
  assert.equal(rt.tokens(a.text)[0].kind, 'strike');
  assert.equal(rt.apply(a.text, a.from, a.to, 'strike').text, '甲乙');
});

check('上标与下标写入标签', () => {
  assert.equal(rt.apply('2', 0, 1, 'sup').text, '<sup>2</sup>');
  assert.equal(rt.apply('2', 0, 1, 'sub').text, '<sub>2</sub>');
});

check('下划线/上标能与粗体嵌套', () => {
  const t = rt.tokens('<u>**甲**</u><sup>乙</sup>');
  assert.equal(t.filter(x => x.kind === 'strong').length, 1);
  assert.equal(t.filter(x => x.kind === 'underline').length, 1);
  assert.equal(t.filter(x => x.kind === 'sup').length, 1);
});

check('只取消选区那截的加粗，前后仍是粗体', () => {
  const src = '前**甲乙丙**后';
  const start = src.indexOf('乙');             // 取中间那个字，前后都要保留格式
  const r = rt.apply(src, start, start + 1, 'bold');
  assert.equal(r.text, '前**甲**乙**丙**后');
  assert.equal(rt.tokens(r.text).filter(t => t.kind === 'strong').length, 2, '切成前后两段粗体');
});

check('只取消选区那截的颜色，前后保留同色', () => {
  const src = '<span style="color:#C00000">甲乙丙</span>';
  const start = src.indexOf('乙');
  const r = rt.apply(src, start, start + 1, 'color', '#C00000');
  assert.equal(r.text, '<span style="color:#C00000">甲</span>乙<span style="color:#C00000">丙</span>');
});

check('选区一部分换色时只给这一截嵌套新颜色', () => {
  const src = '<span style="color:#C00000">甲乙丙</span>';
  const start = src.indexOf('甲乙');
  const r = rt.apply(src, start + 1, start + 2, 'color', '#2E75B6');
  assert.equal(r.text, '<span style="color:#C00000">甲<span style="color:#2E75B6">乙</span>丙</span>');
});

check('选区覆盖整段时才整段取消', () => {
  const src = '前**甲乙丙**后';
  const start = src.indexOf('甲乙'), end = src.indexOf('丙') + 1;
  assert.equal(rt.apply(src, start, end, 'bold').text, '前甲乙丙后');
});

check('选区端点落在标记里时吸附到内容边界', () => {
  const src = '**甲乙**';
  assert.deepEqual(rt.snapSelection(src, 1, 3), { from: 2, to: 3 });
  assert.deepEqual(rt.snapSelection(src, 2, 5), { from: 2, to: 4 });
  assert.deepEqual(rt.snapSelection(src, 0, 6), { from: 0, to: 6 });
});
const failed = cases.filter(([, ok]) => ok !== true);
for (const [name, ok] of cases) console.log((ok === true ? 'PASS ' : 'FAIL ') + name + (ok === true ? '' : ' → ' + ok.message));
console.log(`\n${cases.length - failed.length}/${cases.length} 通过`);
if (failed.length) process.exitCode = 1;
