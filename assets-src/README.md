# 数字资产母本（assets-src）

这里保存**可编辑母本**。程序包使用从母本导出的 `assets/` PNG。修改素材时编辑母本，再导出对应文件。

## 目录

```
assets-src/
├─ ui/          55 个界面图标与材质母本（16×16，.aseprite）
├─ terrain/     26 个地形贴图母本（16×16，.aseprite）
├─ cover/       17 个封面与装饰小图标母本（32×32，.aseprite）
└─ background/  3 个全景背景母本（128×72、448×112，.aseprite）
```

导出目标与 `assets/` 一一对应：`assets-src/ui/lantern.aseprite` → `assets/ui/lantern.png`；地形另有 `_x4` 最近邻放大版。

## 规格

| 类别 | 画布 | 导出 | 说明 |
| --- | --- | --- | --- |
| 界面图标 | 16×16 | PNG，最近邻 | 1× 原生密度，界面按 16/24/32 显示 |
| 地形贴图 | 16×16 | PNG + `_x4` | 可平铺；`_x4` 为最近邻四倍放大 |
| 书架封面 | 32×32 | PNG，最近邻 | 书架卡片与装饰 |
| 全景背景 | 448×112、128×72 | PNG | 湖上书楼昼夜景和兼容背景 |

- 透明区域保留完整 Alpha；不要用整数倍以外的缩放导出。
- 色调为「纸墨灯」：暖纸 + 墨线承担主体，琥珀为主强调（约 10%），青黛次强调；红/绿/蓝只用于语义。色板定义见 `tools/lib.lua` 的 `PALETTES.paperInk`。
- 图标规则：1px 选择性描边（左上受光侧用中间色）、3–5 级明度、统一左上光向、底部 1 级接地暗面、轮廓圆角化、剪影优先、细节克制。
- 文件名采用小写、下划线分词、按用途命名，不使用游戏专有名词。

## 工作台图标与湖上书楼

[图标与书封](tools/build_studio.lua) 使用 16×16 字模和 32×32 书封图案。色块和墨线高光分层绘制。[昼夜插画](tools/build_lakeside.lua) 采用相同构图，分层保存天空、云、山岸、水面、船与栈桥、灯楼、松树与近岸。界面通过 `library.js` 选用对应主题。未提供新键的旧包继续使用既有图标和全景。

在仓库根运行以下命令会重绘这批母本和 PNG。若直接修改了母本，先在 Aseprite 导出 PNG，随后仅执行最后一行，保留手绘修改。

```powershell
aseprite -b --script assets-src/tools/build_studio.lua
aseprite -b --script assets-src/tools/build_lakeside.lua
python assets-src/tools/index_studio.py
```

图标预览输出到 `build/asset-preview/studio.png`，包含深浅底色和原尺寸。索引脚本只登记本批 34 对母本与 PNG，校验值写入 `assets/provenance.json`。

## 应用图标与指针

- `assets/app/icon-16.png` … `icon-256.png` 与 `assets/app/icon.ico`：应用图标（纸底 + 灯 + 书），16 版单独绘制，其余从 64 版最近邻缩放；`app/icon.ico` 是桌面客户端与打包入口使用的副本。
- `assets/ui/cursor-arrow.png`、`cursor-text.png`、`cursor-pointer.png`（同名 `.cur`）：窗口内专属指针（24×24，墨色 + 暖白描边，深浅背景都可见），hotspot 分别为 2,1 / 11,10 / 10,1。
- 绘制脚本：`assets-src/tools/build_icon_cursor.lua`；ICO 由 16/24/32/48/64/128/256 的独立 PNG 条目手工合成。

## 绘制与复跑

母本由 Aseprite 1.3 的 Lua 脚本逐像素绘制，脚本随母本保存在 `assets-src/tools/`：

- `lib.lua`：调色板、绘图基元、选择性描边、保存与最近邻导出
- `build_ui.lua`、`build_cover.lua`、`build_terrain.lua`、`build_panorama.lua`：四类资产
- 从仓库根运行批处理，例如 `aseprite -b --script assets-src/tools/build_ui.lua`。绘制脚本输出 `.aseprite` 母本与 `assets/` PNG，预览输出到 `build/asset-preview/`。

手工调整时直接用 Aseprite 打开对应母本编辑，再导出覆盖同名 PNG；导出后跑一遍检查：

```powershell
python scripts/generate_default_assets.py --verify
```

## 素材来源与许可

全部图形为本项目自制占位→正式资产，随项目按 PolyForm Noncommercial 1.0.0 分发。第三方素材必须登记来源、版本与许可，不得直接进入默认资产包。

## 交互音效

[实录音源、编配与试听](audio/README.md)使用独立的离线音频流程，运行文件在 `assets/audio/`。
