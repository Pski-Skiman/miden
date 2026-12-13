/* 符号表与查找替换的纯文本逻辑（无浏览器依赖）。
 *
 * 符号分类对齐本机「微软拼音 · 符号大全」与常见输入法的符号面板：
 * 标点、特殊、数学、序号、箭头、希腊、单位、货币、注音、拉丁、制表符。
 * 查找替换只做字面量匹配（不分大小写可选），不做正则，避免误伤正文。
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SkimanTextTools = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const SYMBOLS = [
    { name: '标点', chars: '　、。〃〈〉《》「」『』【】〔〕（）［］｛｝“”‘’—–－…／＼・·：；？！～＄％＃＆＊＠'.split('') },
    { name: '特殊', chars: '※☆★○●◎◇◆□■△▲▽▼§¶†‡♀♂♪♫☀☁☂☎✈✂✕✓✔✗✘⌘⌥⇧⌃'.split('') },
    { name: '数学', chars: '±×÷≠≈≡≤≥∑∏√∞∫∝∴∵∈∉⊂⊃∪∩∠⊥∥⌒≌∽≦≧＋－＝'.split('') },
    { name: '序号', chars: '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳⑴⑵⑶⑷⑸⑹⑺⑻⑼⑽ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ'.split('') },
    { name: '箭头', chars: '←→↑↓↔↕⇐⇒⇑⇓⇔↗↘↙↖⇄⇅↺↻⟵⟶⟷'.split('') },
    { name: '希腊', chars: 'αβγδεζηθικλμνξοπρστυφχψωΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡΣΤΥΦΧΨΩ'.split('') },
    { name: '单位', chars: '℃℉㎜㎝㎞㎡㎥㎏㎎㏎㏑㏒‰‱°′″％'.split('') },
    { name: '货币', chars: '¥￥$€£¢₩₽₹₺₴₦₫฿₴'.split('') },
    { name: '注音', chars: 'ㄅㄆㄇㄈㄉㄊㄋㄌㄍㄎㄏㄐㄑㄒㄓㄔㄕㄖㄗㄘㄙㄧㄨㄩㄚㄛㄜㄝㄞㄟㄠㄡㄢㄣㄤㄥㄦ'.split('') },
    { name: '拉丁', chars: 'àáâãäåæçèéêëìíîïñòóôõöøùúûüýÿßœÀÁÂÃÄÅÆÇÈÉÊËÑÒÓÔÕÖØÙÚÛÜŸ'.split('') },
    { name: '制表符', chars: '├─┼└┘┌┐┬┴┤┴╔╗╚╝═║╠╣╦╩'.split('') },
    { name: '中文数字', chars: '〇一二三四五六七八九十百千万亿壹贰叁肆伍陆柒捌玖拾佰仟萬億'.split('') }
  ];

  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ESC[c]);

  /* 符号面板：分类标签 + 当前分类的字符网格。全部按字符本身渲染，插入的是纯文本。 */
  function symbolPanelHTML(active = 0) {
    const chips = SYMBOLS.map((group, index) => `<button type="button" class="sym-chip${index === active ? ' active' : ''}" data-sym-cat="${index}">${esc(group.name)}</button>`).join('');
    const grid = SYMBOLS.map((group, index) => `<div class="sym-grid" data-sym-grid="${index}" ${index === active ? '' : 'hidden'}>${group.chars.map((ch) => `<button type="button" class="sym-char" data-sym="${esc(ch)}" title="插入 ${esc(ch)}">${esc(ch)}</button>`).join('')}</div>`).join('');
    return `<div class="sym-panel"><div class="sym-chips">${chips}</div>${grid}<p class="sym-hint">点字符即插入到光标处；源文件仍是纯文本。</p></div>`;
  }

  /* 字面量查找；返回 [{from,to}]。空查询返回空数组。 */
  function findMatches(text, query, options) {
    const caseSensitive = Boolean(options && options.caseSensitive);
    if (!query) return [];
    const haystack = caseSensitive ? text : text.toLowerCase();
    const needle = caseSensitive ? query : query.toLowerCase();
    const out = [];
    let at = 0;
    for (;;) {
      const found = haystack.indexOf(needle, at);
      if (found < 0) break;
      out.push({ from: found, to: found + needle.length });
      at = found + Math.max(1, needle.length);
    }
    return out;
  }

  /* 全部替换：从后往前替换，坐标不受影响；返回新全文与次数。 */
  function replaceAll(text, query, replacement, options) {
    const matches = findMatches(text, query, options);
    let result = text;
    for (let i = matches.length - 1; i >= 0; i--) {
      const m = matches[i];
      result = result.slice(0, m.from) + replacement + result.slice(m.to);
    }
    return { text: result, count: matches.length };
  }

  /* 段落缩进：一级 = 两个全角空格（中文排版习惯，也不会被 Markdown 当成代码块）。
     delta>0 增加一级；delta<0 去掉行首最多两个全角空格（或一个制表符／≤4 个半角空格）。 */
  const INDENT_UNIT = '\u3000\u3000';

  function lineSpan(text, from, to) {
    const start = text.lastIndexOf('\n', Math.max(0, from - 1)) + 1;
    let end = text.indexOf('\n', Math.max(to, from));
    if (end < 0) end = text.length;
    return { start: start, end: end };
  }

  function indentParagraphs(text, from, to, delta) {
    if (from > to) { const tmp = from; from = to; to = tmp; }
    const span = lineSpan(text, from, to);
    const block = text.slice(span.start, span.end);
    const lines = block.split('\n');
    let total = 0, firstLineShift = 0, caretLine = -1;
    const caretAt = from - span.start;
    let cursor = 0;
    for (let i = 0; i < lines.length; i++) {
      const length = lines[i].length;
      const inside = caretAt >= cursor && caretAt <= cursor + length;
      if (inside && caretLine < 0) caretLine = i;
      cursor += length + 1;
    }
    const out = lines.map((line, i) => {
      if (!line.trim()) return line;                      // 空行不动
      if (delta > 0) {
        const shift = INDENT_UNIT.length;
        total += shift;
        if (i === caretLine) firstLineShift = shift;
        return INDENT_UNIT + line;
      }
      const match = line.match(/^(\u3000{1,2}|\t| {1,4})/);
      if (!match) return line;
      const shift = -match[0].length;
      total += shift;
      if (i === caretLine) firstLineShift = shift;
      return line.slice(match[0].length);
    });
    if (!total) return null;
    const result = text.slice(0, span.start) + out.join('\n') + text.slice(span.end);
    if (from === to) {
      const anchor = Math.max(span.start, from + firstLineShift);
      return { text: result, from: anchor, to: anchor };
    }
    return { text: result, from: span.start, to: span.end + total };
  }

  /* 正文字数：characters 为字符数（不含空格、换行、制表符，标点计入），
     hanzi 为汉字数。与 studio.py 的 text_counts 使用同一口径。 */
  function counts(text) {
    let characters = 0, hanzi = 0;
    for (const ch of String(text || '')) {
      if (!/\s/u.test(ch)) characters++;
      if (ch >= '\u3400' && ch <= '\u9fff') hanzi++;
    }
    return { characters: characters, hanzi: hanzi };
  }

  /* 页脚与统计页共用的一行说明，例如「3200 字符 · 2756 汉字」。 */
  function countsLabel(text) {
    const value = counts(text);
    return value.characters + ' 字符 · ' + value.hanzi + ' 汉字';
  }

  return { SYMBOLS: SYMBOLS, symbolPanelHTML: symbolPanelHTML, findMatches: findMatches, replaceAll: replaceAll, indentParagraphs: indentParagraphs, INDENT_UNIT: INDENT_UNIT, counts: counts, countsLabel: countsLabel, esc: esc };
});
