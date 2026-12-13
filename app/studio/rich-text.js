/* 创作工程的富文本标记层（纯文本逻辑，无浏览器依赖）。
 *
 * 设计要点（对应 Word 的做法：内容与格式分离，渲染层负责所见即所得）：
 * - 事实源仍是 .md 文件，格式以标准标记存在文本里，外部 Typora/Obsidian/VS Code 也能渲染；
 * - 粗体 **…**、斜体 *…*、删除线 ~~…~~；下划线/上标/下标/颜色/高亮用行内 HTML；
 * - tokens() 同时服务于“编辑器隐藏标记并套样式”和“工具栏切换/清除格式”，两处判断必须一致。
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SkimanRichText = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const PALETTE = [
    ['深红', '#C00000'], ['橙', '#ED7D31'], ['金', '#BF9000'], ['绿', '#548235'],
    ['蓝', '#2E75B6'], ['紫', '#7030A0'], ['灰', '#595959'], ['黑', '#000000']
  ];
  const COLOR_RE = /^#[0-9a-fA-F]{3}(?:[0-9a-fA-F]{3})?$/;

  // 每种格式：Markdown/HTML 的开闭写法、对应 token 类型、空选区占位字。
  const FORMATS = {
    bold: { open: '**', close: '**', kind: 'strong', word: '加粗文字' },
    italic: { open: '*', close: '*', kind: 'em', word: '斜体文字' },
    strike: { open: '~~', close: '~~', kind: 'strike', word: '删除线' },
    underline: { open: '<u>', close: '</u>', kind: 'underline', word: '下划线文字' },
    sup: { open: '<sup>', close: '</sup>', kind: 'sup', word: '上标' },
    sub: { open: '<sub>', close: '</sub>', kind: 'sub', word: '下标' },
    mark: { open: '<mark>', close: '</mark>', kind: 'mark', word: '高亮文字' }
  };

  // 顺序即优先级：转义 → 行内代码 → 双字符标记 → 带属性标签 → 单字符标记。
  const MASTER = new RegExp([
    '(?<esc>\\\\[*_~])',
    '(?<code>`[^`\\n]*`)',
    '(?<bold>\\*\\*)',
    '(?<strike>~~)',
    '(?<spanOpen><span\\s+style="color:\\s*(?<color>#[0-9a-fA-F]{3,8})\\s*"[^>]*>)',
    '(?<spanClose><\\/span>)',
    '(?<uOpen><u>)', '(?<uClose><\\/u>)',
    '(?<supOpen><sup>)', '(?<supClose><\\/sup>)',
    '(?<subOpen><sub>)', '(?<subClose><\\/sub>)',
    '(?<markOpen><mark>)', '(?<markClose><\\/mark>)',
    '(?<em>\\*)'
  ].join('|'), 'g');
  const CLOSE_LEN = { strong: 2, em: 1, strike: 2, underline: 4, sup: 6, sub: 6, color: 7, mark: 7 };

  const isSpace = (ch) => !ch || /\s/.test(ch);

  /* 扫描全文，返回成对的格式标记（支持跨行）。未闭合/交叉配对一律保持原文，绝不吞字。 */
  function tokens(text) {
    const list = [];
    const stack = [];
    let m;
    MASTER.lastIndex = 0;
    while ((m = MASTER.exec(text))) {
      const at = m.index, g = m.groups;
      if (g.esc || g.code) continue;
      if (g.bold) { toggle('strong', at, 2); continue; }
      if (g.strike) { toggle('strike', at, 2); continue; }
      if (g.em) { toggle('em', at, 1); continue; }
      if (g.spanOpen) { push('color', at, g.spanOpen.length, g.color); continue; }
      if (g.spanClose) { close('color', at); continue; }
      if (g.uOpen) { push('underline', at, 3); continue; }
      if (g.uClose) { close('underline', at); continue; }
      if (g.supOpen) { push('sup', at, 5); continue; }
      if (g.supClose) { close('sup', at); continue; }
      if (g.subOpen) { push('sub', at, 5); continue; }
      if (g.subClose) { close('sub', at); continue; }
      if (g.markOpen) { push('mark', at, 6); continue; }
      if (g.markClose) { close('mark', at); continue; }
    }
    return list.sort((a, b) => a.from - b.from || a.to - b.to);

    function push(kind, at, len, color) { stack.push({ kind: kind, from: at, openEnd: at + len, color: color }); }

    function toggle(kind, at, len) {
      const top = stack[stack.length - 1];
      if (top && top.kind === kind) { close(kind, at); return; }
      if (isSpace(text[at + len])) return;                 // 开标记后不能是空白（排除 * 列表项）
      push(kind, at, len);
    }

    function close(kind, at) {
      for (let i = stack.length - 1; i >= 0; i--) {
        if (stack[i].kind !== kind) continue;
        const open = stack[i];
        if (isSpace(text[at - 1])) { stack.length = i; return; }
        const end = at + CLOSE_LEN[kind];
        if (end > open.openEnd) {
          list.push({
            kind: kind, from: open.from, to: end, content: [open.openEnd, at],
            attrs: open.color ? { color: open.color } : null,
            markers: [[open.from, open.openEnd], [at, end]]
          });
        }
        stack.length = i;
        return;
      }
    }
  }

  function shift(pos, cuts, side) {
    let delta = 0;
    for (const [s, e] of cuts) {
      if (e <= pos) delta += e - s;
      else if (s < pos) return side === 'end' ? pos - delta : s - delta;
    }
    return pos - delta;
  }

  function strip(text, cuts) {
    let out = text;
    for (const [s, e] of [...cuts].sort((a, b) => b[0] - a[0])) out = out.slice(0, s) + out.slice(e);
    return out;
  }

  function containing(all, kind, from, to) {
    if (from !== to) return all.find(t => t.kind === kind && t.content[0] <= from && to <= t.content[1]) || null;
    return all.filter(t => t.kind === kind && t.from <= from && from <= t.to).pop() || null;
  }

  /* 选区落在格式内部时，只把选区那一截从格式里切出来（Word 的“局部取消格式”），
     保留前后的格式，而不是把整段都去掉。 */
  function splitAround(text, token, from, to, open, close) {
    const start = token.content[0], end = token.content[1];
    const before = text.slice(start, from), middle = text.slice(from, to), after = text.slice(to, end);
    const head = before ? open + before + close : '';
    const tail = after ? open + after + close : '';
    return {
      text: text.slice(0, token.from) + head + middle + tail + text.slice(token.to),
      from: token.from + head.length,
      to: token.from + head.length + middle.length,
    };
  }

  function wrapWith(text, from, to, open, close, word) {
    if (from === to) return { text: text.slice(0, from) + open + word + close + text.slice(to), from: from + open.length, to: from + open.length + word.length };
    return { text: text.slice(0, from) + open + text.slice(from, to) + close + text.slice(to), from: from + open.length, to: to + open.length };
  }

  /* 执行一次格式动作：bold | italic | strike | underline | sup | sub | mark | color | clear */
  function apply(text, from, to, action, arg) {
    if (from > to) { const t = from; from = to; to = t; }
    const all = tokens(text);

    if (action === 'color') {
      const hit = containing(all, 'color', from, to);
      if (hit) {
        const same = hit.attrs && hit.attrs.color.toLowerCase() === String(arg || '').toLowerCase();
        const coversAll = from <= hit.content[0] && hit.content[1] <= to;
        const open = same ? '<span style="color:' + (hit.attrs ? hit.attrs.color : arg) + '">' : '<span style="color:' + arg + '">';
        if (!COLOR_RE.test(arg || '')) return null;
        if (coversAll) {
          if (same) {
            const cuts = hit.markers;
            return { text: strip(text, cuts), from: shift(from, cuts, 'start'), to: shift(to, cuts, 'end') };
          }
          const inner = text.slice(hit.content[0], hit.content[1]);
          return { text: text.slice(0, hit.from) + open + inner + '</span>' + text.slice(hit.to),
                   from: hit.from + open.length, to: hit.from + open.length + inner.length };
        }
        // 选区只是一部分：取消同色时只去掉这一截；换色时给这一截嵌套穿上新颜色
        if (same) return splitAround(text, hit, from, to, open, '</span>');
        return wrapWith(text, from, to, open, '</span>', '彩色文字');
      }
      if (!COLOR_RE.test(arg || '')) return null;
      return wrapWith(text, from, to, '<span style="color:' + arg + '">', '</span>', '彩色文字');
    }

    const spec = FORMATS[action];
    if (spec) {
      const hit = containing(all, spec.kind, from, to);
      if (hit) {
        const coversAll = from <= hit.content[0] && hit.content[1] <= to;
        if (coversAll) {
          const cuts = hit.markers;
          return { text: strip(text, cuts), from: shift(from, cuts, 'start'), to: shift(to, cuts, 'end') };
        }
        if (from === to) {                   // 光标停在格式里：整段切换（与 Word 一致）
          const cuts = hit.markers;
          return { text: strip(text, cuts), from: shift(from, cuts, 'start'), to: shift(to, cuts, 'end') };
        }
        return splitAround(text, hit, from, to, spec.open, spec.close);
      }
      return wrapWith(text, from, to, spec.open, spec.close, spec.word);
    }

    if (action === 'clear') {
      const cuts = [];
      for (const t of all) if (!(t.to <= from || t.from >= to)) cuts.push(...t.markers);
      if (!cuts.length) return null;
      return { text: strip(text, cuts), from: shift(from, cuts, 'start'), to: shift(to, cuts, 'end') };
    }

    return null;
  }

  /* 字体组（Word「字体」区）：加粗、斜体、下划线、删除线、上/下标、字色、突出显示、清除。 */
  /* 选区端点落在标记内部时，挪到内容边界；否则用户会“选中星号”却看不出来。 */
  function snapSelection(text, from, to) {
    if (from > to) { const swap = from; from = to; to = swap; }
    const list = tokens(text);
    let start = from, end = to;
    for (const token of list) {
      for (const [open, close] of token.markers) {
        if (start > open && start < close) start = close;
        if (end > open && end < close) end = open;
      }
    }
    if (start > end) { const swap = start; start = end; end = swap; }
    return { from: start, to: end };
  }

  function fontGroupHTML() {
    const swatches = PALETTE.map(([name, hex]) => `<button type="button" class="rt-swatch" data-rt-color="${hex}" title="字体颜色：${name}" style="background:${hex}" aria-label="字体颜色 ${name}"></button>`).join('');
    return `<div class="ribbon-row">
      <button type="button" data-rt="bold" title="加粗（Ctrl+B）"><b>B</b></button>
      <button type="button" data-rt="italic" title="斜体（Ctrl+I）"><i>I</i></button>
      <button type="button" data-rt="underline" title="下划线"><u>U</u></button>
      <button type="button" data-rt="strike" title="删除线"><s>S</s></button>
      <button type="button" data-rt="sup" title="上标">x²</button>
      <button type="button" data-rt="sub" title="下标">x₂</button>
      <details class="rt-color-menu"><summary title="字体颜色">颜色</summary><div class="rt-swatches">${swatches}</div></details>
      <button type="button" data-rt="mark" title="突出显示">高亮</button>
      <button type="button" data-rt="clear" title="清除格式">清除</button>
    </div>`;
  }

  return { PALETTE: PALETTE, FORMATS: FORMATS, tokens: tokens, apply: apply, snapSelection: snapSelection, fontGroupHTML: fontGroupHTML, COLOR_RE: COLOR_RE };
});
