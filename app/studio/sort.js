/* Win11 风格排序：文件夹在前，名称按自然数字顺序 + 中文拼音（Intl.Collator zh-Hans-CN）。 */
(function (root) {
  'use strict';
  const collator = new Intl.Collator('zh-Hans-CN', { numeric: true, sensitivity: 'base' });
  const strip = value => String(value == null ? '' : value).replace(/\.(md|markdown|midengraph|midenmap|midentable|midencalc|midentree|json|txt)$/i, '');
  function compare(a, b) { return collator.compare(strip(a), strip(b)); }
  function sortNames(list, key) {
    return [...list].sort((a, b) => compare(key ? a?.[key] : a, key ? b?.[key] : b));
  }
  function sortNodes(nodes, nameKey = 'name') {
    return [...nodes].sort((a, b) => (Number(!!b.directory) - Number(!!a.directory)) || compare(a?.[nameKey], b?.[nameKey]));
  }
  root.SkimanSort = { compare, sortNames, sortNodes };
})(typeof window !== 'undefined' ? window : globalThis);
