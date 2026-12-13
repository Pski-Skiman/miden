"""登记工作台的图标、书封与场景。仅更新本批素材，不改自定义包或其他来源条目。"""
from hashlib import sha256
import json
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[2]
PACK = ROOT / 'assets'
TOOLS = ROOT / 'assets-src' / 'tools'


def update():
    index = PACK / 'library.js'
    prefix = 'window.SkimanLibrary='
    library = json.loads(index.read_text('utf-8').strip().removeprefix(prefix).removesuffix(';'))
    manifest = PACK / 'provenance.json'
    rows = {r['file']: r for r in json.loads(manifest.read_text('utf-8'))}
    # 从绘制脚本提取名称，缺母本或导出件即停止，避免登记不存在的素材。
    script = (TOOLS / 'build_studio.lua').read_text('utf-8')
    groups = {'ui': re.findall(r'^icon\("(\w+)"', script, re.M),
              'cover': re.findall(r'^volume\("(\w+)"', script, re.M),
              'background': ['lakeside_day', 'lakeside_night']}
    for group, names in groups.items():
        for name in names:
            rel = f'{group}/{name}.png'
            source = f'assets-src/{group}/{name}.aseprite'
            png = (PACK / rel).read_bytes()
            rows[rel] = dict(file=rel, bytes=len(png), sha256=sha256(png).hexdigest(),
                             source=source, sourceSha256=sha256((ROOT / source).read_bytes()).hexdigest(),
                             license='PolyForm-Noncommercial-1.0.0', conversion='Aseprite Lua, RGBA PNG')
            library['icons'][name] = 'assets/' + rel
    index.write_text(prefix + json.dumps(library, ensure_ascii=False) + ';\n', encoding='utf-8', newline='\n')
    manifest.write_text(json.dumps(list(rows.values()), ensure_ascii=False, indent=1) + '\n',
                        encoding='utf-8', newline='\n')


if __name__ == '__main__':
    update()
