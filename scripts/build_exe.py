"""把 MIDEN 打包成可双击运行的 Windows 程序。

前端已预构建、后端是纯标准库，所以打包只是在最外层加一个冻结层：
入口仍是 `desktop_client.py`，打包后同一个可执行文件以 `--server` 参数
拉起自身来跑本机 HTTP 服务，不依赖外部 Python 解释器。

需要先安装 PyInstaller：

    .venv\\Scripts\\python.exe -m pip install pyinstaller

用法：

    python scripts/build_exe.py              # onedir（默认，启动快，整体拷贝分发）
    python scripts/build_exe.py --onefile     # 单文件（启动时解压，较慢）
    python scripts/build_exe.py --no-clean    # 复用上次的 build 缓存

产物：

    dist/MIDEN/MIDEN.exe        （onedir）
    dist/MIDEN.exe              （onefile）
    build/pyinstaller/MIDEN.spec （PyInstaller 生成的配置）

运行产物前请确认目标是「干净环境」：数据会写到 %LOCALAPPDATA%\\MIDEN，
不会污染仓库；界面素材从打包内置的默认资产包读取。
"""
from __future__ import annotations

import argparse
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BUILD_ROOT = ROOT / 'build'
PAYLOAD = BUILD_ROOT / 'payload'
PYINSTALLER_WORK = BUILD_ROOT / 'pyinstaller'

#: 需要一起打包的目录（相对项目根 → 打包内的相对路径）
DATA_DIRS = [
    ('app/studio', 'app/studio'),
    ('app/ui-preview', 'app/ui-preview'),
    ('assets', 'assets'),
    ('模板', '模板'),
    ('资料库示例', '资料库示例'),
]
#: 打包时跳过的目录名（依赖缓存、测试产物）
SKIP_DIRS = {'node_modules', '.npm-cache', '__pycache__', 'screenshots', 'test-runs', 'build', '.gradle'}
#: 无害但不必要的模块，排除以缩小体积
EXCLUDES = [
    'tkinter', 'numpy', 'pandas', 'matplotlib', 'PIL', 'IPython', 'pytest',
    'PyQt5', 'PyQt6', 'PySide2', 'PySide6', 'gtk', 'gi',
]


def stage_payload() -> Path:
    """复制运行时需要的资源到一个干净目录，避免把 node_modules 等带进包。"""
    if PAYLOAD.exists():
        shutil.rmtree(PAYLOAD)
    count = 0
    for source_rel, target_rel in DATA_DIRS:
        source = ROOT / source_rel
        if not source.is_dir():
            raise SystemExit(f'缺少待打包目录：{source}')
        for path in source.rglob('*'):
            if not path.is_file():
                continue
            if any(part in SKIP_DIRS for part in path.relative_to(source).parts):
                continue
            target = PAYLOAD / target_rel / path.relative_to(source)
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(path, target)
            count += 1
    icon = ROOT / 'app' / 'icon.ico'
    if icon.is_file():
        (PAYLOAD / 'app').mkdir(parents=True, exist_ok=True)
        shutil.copyfile(icon, PAYLOAD / 'app' / 'icon.ico')
        count += 1
    print(f'已暂存 {count} 个资源文件 -> {PAYLOAD}')
    return PAYLOAD


def build(onefile: bool = False, clean: bool = True) -> Path:
    try:
        import PyInstaller  # noqa: F401
    except ImportError:
        raise SystemExit('未安装 PyInstaller，请先运行：.venv\\Scripts\\python.exe -m pip install pyinstaller')

    payload = stage_payload()
    # Python 入口由 PyInstaller 分析依赖，前端和内置数据由上面的暂存清单明确装入。
    args = [
        sys.executable, '-m', 'PyInstaller',
        '--noconfirm',
        '--name', 'MIDEN',
        '--windowed',
        '--icon', str(ROOT / 'app' / 'icon.ico'),
        '--distpath', str(ROOT / 'dist'),
        '--workpath', str(PYINSTALLER_WORK),
        '--specpath', str(PYINSTALLER_WORK),
        '--add-data', f'{payload / "app"};app',
        '--add-data', f'{payload / "assets"};assets',
        '--add-data', f'{payload / "模板"};模板',
        '--add-data', f'{payload / "资料库示例"};资料库示例',
    ]
    for name in EXCLUDES:
        args += ['--exclude-module', name]
    if clean:
        args.append('--clean')
    if onefile:
        args.append('--onefile')
    args.append(str(ROOT / 'desktop_client.py'))

    print('运行：', ' '.join(args))
    result = subprocess.run(args, cwd=ROOT)
    if result.returncode != 0:
        raise SystemExit(f'PyInstaller 失败（退出码 {result.returncode}）')

    target = ROOT / 'dist' / 'MIDEN.exe' if onefile else ROOT / 'dist' / 'MIDEN' / 'MIDEN.exe'
    if not target.is_file():
        raise SystemExit(f'未找到预期产物：{target}')
    size = sum(p.stat().st_size for p in target.parent.rglob('*') if p.is_file()) if not onefile else target.stat().st_size
    print(f'\n产物：{target}')
    print(f'体积：{size / 1024 / 1024:.1f} MB')
    if not onefile:
        print(f'分发：整个 {target.parent} 目录一起拷贝；首次运行会在 %LOCALAPPDATA%\\MIDEN 建立数据目录')
    return target


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--onefile', action='store_true', help='打单文件（启动时解压，较慢）')
    parser.add_argument('--no-clean', action='store_true', help='复用 build 缓存，加快重复构建')
    args = parser.parse_args()
    build(onefile=args.onefile, clean=not args.no_clean)
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
