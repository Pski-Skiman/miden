"""MIDEN 路径解析：把「代码根」「用户数据根」「外部资料来源」「数字资产包」分开。

这样同一份源码可以同时用于四种场景，而不必改代码：

1. 开发树（源码 + `_private/` 私有数据）
2. 干净克隆（无 `_private/`，数据写在代码根下并已被 .gitignore 排除）
3. 打包后的 exe（数据写 `%LOCALAPPDATA%\\MIDEN`，程序目录只读）
4. 换一套素材（资产包切换，见 `assets_root`）

所有路径都可以用环境变量覆盖，便于测试与便携部署。
"""
from __future__ import annotations

import json
import os
import sys
from pathlib import Path

APP_NAME = 'MIDEN'

#: 数据根下的固定子目录名。界面与测试都按这些名字找数据。
BOOKS_DIR = '作品'
LIBRARY_DIR = '资料库'
TOOLS_DIR = '工具'
PACKS_DIR = 'asset-packs'
SETTINGS_NAME = 'settings.json'
AI_KEY_FILENAME = 'ai-api-key.txt'


def is_frozen() -> bool:
    """是否运行在 PyInstaller 等打包产物里。"""
    return bool(getattr(sys, 'frozen', False))


def code_root() -> Path:
    """只读的代码与内置资源所在目录。打包后指向解包目录。"""
    if is_frozen():
        return Path(getattr(sys, '_MEIPASS', Path(sys.executable).resolve().parent)).resolve()
    return Path(__file__).resolve().parents[1]


def code_stamp() -> float:
    """最近一次代码修改的时间，用来判断已有的本机服务能否复用。"""
    if is_frozen():
        return Path(sys.executable).stat().st_mtime
    root = code_root()
    files = list((root / 'miden').rglob('*.py'))
    for folder in (root / 'app/studio', root / 'app/studio/namegen'):
        files.extend(path for path in folder.glob('*') if path.suffix in ('.js', '.html', '.css'))
    stamps = []
    for path in files:
        try:
            stamps.append(path.stat().st_mtime)
        except OSError:
            continue
    return max(stamps, default=0)


# 代码根放程序及内置资源，数据根承载用户可写内容。测试可显式覆盖数据根。
def data_root() -> Path:
    """可写的用户数据根：作品、资料库、工具库、日志、设置、资产包。

    优先级：MIDEN_DATA_ROOT > 开发树的 `_private/` > 打包时的 %LOCALAPPDATA%\\MIDEN > 代码根。
    """
    override = os.environ.get('MIDEN_DATA_ROOT', '').strip()
    if override:
        return Path(override).expanduser().resolve()
    root = code_root()
    private = root / '_private'
    if private.is_dir():
        return private
    if is_frozen():
        base = os.environ.get('LOCALAPPDATA') or os.environ.get('APPDATA') or str(Path.home())
        return (Path(base) / APP_NAME).resolve()
    return root


def settings_file(root: Path | None = None) -> Path:
    return (root or data_root()) / SETTINGS_NAME


def load_settings(root: Path | None = None) -> dict:
    """读取 `<数据根>/settings.json`。缺失或损坏时返回空字典，不抛错。"""
    path = settings_file(root)
    try:
        data = json.loads(path.read_text(encoding='utf-8-sig'))
    except (OSError, ValueError):
        return {}
    return data if isinstance(data, dict) else {}


def sources_root(root: Path | None = None) -> Path:
    """导入外部资料时扫描的目录（不是本工程的 `资料库/`）。

    优先级：MIDEN_SOURCES_ROOT > settings.json 的 `sourcesRoot` > `<数据根>/资料库`。
    """
    root = root or data_root()
    override = os.environ.get('MIDEN_SOURCES_ROOT', '').strip()
    if override:
        return Path(override).expanduser().resolve()
    configured = str(load_settings(root).get('sourcesRoot') or '').strip()
    if configured:
        return Path(configured).expanduser().resolve()
    return root / LIBRARY_DIR


def default_assets() -> Path:
    """随程序分发的默认资产包（许可干净，可公开）。"""
    return code_root() / 'assets'


def assets_root(root: Path | None = None) -> Path:
    """当前生效的资产包目录。

    优先级：MIDEN_ASSET_PACK（绝对/相对路径，或资产包名）> settings.json 的 `assetPack`
    > 默认资产包。指定的包不存在时安静回退到默认包，界面不会因为缺素材而起不来。
    """
    root = root or data_root()
    wanted = os.environ.get('MIDEN_ASSET_PACK', '').strip()
    if not wanted:
        wanted = str(load_settings(root).get('assetPack') or '').strip()
    if wanted:
        candidate = Path(wanted).expanduser()
        if not candidate.is_absolute():
            candidate = root / PACKS_DIR / candidate
        if candidate.is_dir():
            return candidate.resolve()
    return default_assets()


def secret_file(name: str, root: Path | None = None) -> Path:
    """从当前数据根查找凭据。默认工作区兼容旧的代码根位置。"""
    default = data_root()
    root = root or default
    candidates = [root / name, root / 'secrets' / name]
    # 只有默认工作区才回查代码根，显式选择的隔离工作区避免读到作者的本机凭据。
    if root == default:
        candidates.append(code_root() / name)
    for path in candidates:
        if path.is_file():
            return path
    return root / name


def ai_key_file(root: Path | None = None) -> Path:
    return secret_file(AI_KEY_FILENAME, root)


def describe(root: Path | None = None) -> dict:
    """给诊断接口与日志用的一行摘要（不含任何凭据内容）。"""
    root = root or data_root()
    return {
        'frozen': is_frozen(),
        'codeRoot': str(code_root()),
        'dataRoot': str(root),
        'sourcesRoot': str(sources_root(root)),
        'assets': str(assets_root(root)),
    }
