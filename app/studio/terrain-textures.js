/* 地形贴图：使用资产包里的地形贴图（assets/terrain）。
 * 只负责按类型取图案；贴图未载入时返回 null，调用方回退纯色。
 */
(function (root) {
  'use strict';
  const images = new Map();
  const patterns = new WeakMap();
  const listeners = new Set();

  function load(file) {
    if (!file) return null;
    if (!images.has(file)) {
      const image = new Image();
      image.decoding = 'async';
      image.src = 'assets/terrain/' + file + '.png';
      image.onload = () => { for (const fn of listeners) fn(); };
      images.set(file, image);
    }
    return images.get(file);
  }

  function pattern(ctx, file, scale = 1) {
    if (!file) return null;
    const image = load(file);
    if (!image.complete || !image.naturalWidth) return null;
    let perContext = patterns.get(ctx);
    if (!perContext) { perContext = new Map(); patterns.set(ctx, perContext); }
    const key = file + '@' + scale;
    if (!perContext.has(key)) {
      const created = ctx.createPattern(image, 'repeat');
      if (created && scale !== 1 && created.setTransform) {
        created.setTransform(new DOMMatrix().scaleSelf(scale, scale));
      }
      perContext.set(key, created);
    }
    return perContext.get(key);
  }

  function ready(file) { const image = load(file); return !!image && image.complete && !!image.naturalWidth; }
  function onReady(fn) { listeners.add(fn); }

  root.SkimanTerrainTextures = { pattern, load, ready, onReady };
})(typeof window !== 'undefined' ? window : globalThis);
