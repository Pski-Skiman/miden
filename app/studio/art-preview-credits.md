# MIDEN 界面样板来源

母文件：`art-preview.html`、`art-preview.css`、`art-preview.js`。样板与真实工程数据完全分开，文中人物、章节与正文均为工具示例。

- 图标与材质取自默认资产包（`assets/ui`、`assets/cover`、`assets/background`），由 `scripts/generate_default_assets.py` 用代码生成的占位资产，尺寸为 16×16 或 32×32 像素；正式美术见 `assets-src/` 母本管线。
- 文件夹图标由 `art-preview.js` 中的 16 格代码绘制。
- 房间由 CSS 构成；只借鉴其他作品的氛围与信息层次，不复制其素材。
- 16 / 24 / 32 比较使用原图在浏览器中显示。浏览器截图只核对布局，不替代 Windows 实机缩放验收。
- 缩放思路参考 [Aseprite Sprite size](https://www.aseprite.org/docs/sprite-size/) 与 [Screen/UI scaling](https://github.com/aseprite/docs/blob/main/preferences.md)。

色板：紫晶石板使用 `#242530 / #2c2d39 / #c5a5dc`；暖木书房使用 `#282620 / #353129 / #dab67f`；浅色纸面使用 `#faf7f0 / #37353c / #72558c`。正文无材质图叠加。
