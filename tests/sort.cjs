/* Win11 风格排序：自然数字 + 中文拼音 + 文件夹在前 */
const assert = require('node:assert/strict');
require('../app/studio/sort.js');
const { compare, sortNames, sortNodes } = globalThis.SkimanSort;

const files = ['第10章.md', '第2章.md', '第1章.md', '阿福.md', '北境.md'];
assert.deepEqual([...files].sort(compare), ['阿福.md', '北境.md', '第1章.md', '第2章.md', '第10章.md']);
assert.deepEqual([...['file10.md', 'file2.md', 'file1.md']].sort(compare), ['file1.md', 'file2.md', 'file10.md']);
assert.deepEqual(sortNames([{ title: '乙卷' }, { title: '甲卷' }, { title: '丙卷' }], 'title').map(x => x.title), ['丙卷', '甲卷', '乙卷']);

const nodes = [
  { name: 'b.txt', directory: false },
  { name: 'A文件夹', directory: true },
  { name: 'a.txt', directory: false },
  { name: 'C文件夹', directory: true },
];
assert.deepEqual(sortNodes(nodes).map(n => n.name), ['A文件夹', 'C文件夹', 'a.txt', 'b.txt']);
console.log('sort 通过 4');
