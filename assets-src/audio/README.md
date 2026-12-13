# MIDEN 交互音效

## 录音来源

[Versilian Studios Chamber Orchestra 2 Community Edition](https://versilian-studios.com/vsco-community/) 的[固定版本](https://github.com/sgossner/VSCO-2-CE/tree/440300901dfe9275fd84e0b7763af1f8443ae62e)采用 [CC0 1.0](vsco/LICENSE.txt)。录音来自 Sam Gossner / Versilian Studios 与 Simon Dalzell / Ivy Audio，编辑为 Elan Hickler / Soundemote。

`vsco/` 保存四个竖琴单音、一个马林巴单音与一个大提琴拨弦的开头各一秒。保留原双声道采样，用 FLAC 无损存储。[来源清单](vsco/sources.json)登记原文件路径、截取范围及原件和片段的 SHA-256。[导出清单](exports.json)按音效列出用到的片段、时长及本次 OGG 哈希。

## 编配与导出

修改 [generate_sfx.py](../../scripts/generate_sfx.py) 的 `CUES` 可调整声部进入时间、移调、音量、滤波和收尾。脚本取触弦前 4 ms，混为单声道，削弱低频振动和尖锐高频，按最响的 80 ms 及峰值控制电平。运行包使用 44.1 kHz Ogg Vorbis，无需音源插件。

在仓库根运行。本次离线工具为 NumPy 1.26.4、SciPy 1.13.1 与 SoundFile 0.14，桌面客户端无需安装它们。

- `python scripts/generate_sfx.py --preview-only` 只写 `build/audio/`，可先试听调整。
- `python scripts/generate_sfx.py --preview` 更新 `assets/audio/` 和导出清单，同时生成试听文件。

用 Audacity 打开 `build/audio/MIDEN.wav`，将同目录 `MIDEN.txt` 作为标签导入，可逐段试听手动保存、新建、保存模板、保存失败、切换文档和开启音效。试听带取自解码后的文件，未乘应用音量。实际音量可在「设置 → 声音与语言」中试听。另两个兼容文件不参与连播。

[播放规则与文件用途](../../docs/数字资产与资产包.md)
