"""本机 HTTP 处理的公共部分：响应、音频分段、来源校验与静态资源回退。

`do_GET` / `do_POST` 的路由分派仍在 `studio.py`。本模块只放与业务无关的部分，
让后续按域拆分路由时共用同一套响应、校验与静态文件规则。
"""
import json
import re
import secrets
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler

# 旧资产包沿用 mc/ 布局与旧素材名；只用于兼容读取，不进入新命名。
LEGACY_FOLDERS = {'ui': 'mc', 'terrain': 'mc/terrain', 'background': 'mc', 'audio': 'mc', 'cover': ''}
LEGACY_NAMES = {
    'ui': {'plum': 'amethyst', 'blossom': 'cherry', 'rule': 'crystal', 'gem': 'diamond',
           'record': 'disc', 'chart': 'experience', 'quill': 'feather', 'player': 'jukebox',
           'link': 'portal', 'sprout': 'sapling'},
    'terrain': {'basalt': 'blackstone', 'coarse_soil': 'coarse_dirt', 'pine_floor': 'conifer_floor',
                'ember_moss': 'crimson_nylium', 'deep_rock': 'deepslate', 'trail_top': 'dirt_path_top',
                'turf_top': 'grass_block_top', 'hill_grass': 'hills_grass', 'moss_ground': 'moss_block',
                'ash_rock': 'netherrack', 'meadow_grass': 'plain_grass', 'ashen_sand': 'soul_sand',
                'water': 'water_still'},
    'cover': {'plum_block': 'amethyst_block', 'blossom_planks': 'cherry_planks', 'jade': 'emerald',
              'ink_bottle': 'experience_bottle', 'quill': 'feather'},
}

# 允许由 /（即 app/studio）直接提供的前端文件。新增静态文件要同时加进这里与 index.html，
# 否则请求会 404，见 docs/开发.md「常见改动路径」。
STATIC_NAMES = frozenset({
    'project.html',
    'index.html',
    'mobile.css',
    'mobile.js',
    'sync.css',
    'sync.js',
    'main.js',
    'project-manager.js',
    'workspace.js',
    'resource-views.js',
    'map-symbols.js',
    'rich-text.js',
    'text-tools.js',
    'tree-view.js',
    'name-maker.js',
    'gacha.js',
    'tools-page.js',
    'namegen/namegen-categories.js',
    'namegen/namegen-engine.js',
    'namegen/namegen-page.js',
    'globe-cartography.js',
    'globe-view.js',
    'calculator-view.js',
    'terrain-textures.js',
    'sort.js',
    'workbench-tools.js',
    'story-workbench.js',
    'art-preview.html',
    'art-preview.css',
    'art-preview.js',
    'art-preview-credits.md',
    'ide-actions.js',
    'media.js',
    'book-library.js',
    'markdown-workspace.js',
    'vendor/markdown.js',
    'vendor/mermaid.js',
    'vendor/MARKDOWN-LICENSES.txt',
    'miden-theme.css',
    'style.css',
    'map-window.html',
    'map-window.js',
    'vendor/d3-array.min.js',
    'vendor/d3-geo.min.js',
    'vendor/d3-geo-projection.min.js',
    'vendor/editor.js',
    'vendor/graph.js',
    'vendor/graph.css',
    'vendor/GRAPH-LICENSE.txt',
    'vendor/THIRD-PARTY-LICENSES.txt',
    'ui-messages.js',
    'ui-language.js',
    'workspace-session.js',
    'workbench-home.css'
})

# 静态资源允许的扩展名；.cur 用于自定义光标。
STATIC_SUFFIXES = frozenset({'.html', '.js', '.css', '.png', '.ogg', '.woff', '.txt', '.md', '.cur'})


def legacy_asset(rel):
    """新路径找不到时按旧资产包布局与旧素材名给出回退候选。"""
    folder, _, name = rel.rpartition('/')
    legacy_folder = LEGACY_FOLDERS.get(folder)
    if legacy_folder is None:
        return ['mc/' + rel] if not rel.startswith('mc/') else [rel]
    base, dot, ext = name.partition('.')
    old = LEGACY_NAMES.get(folder, {}).get(base, base)
    prefix = legacy_folder + '/' if legacy_folder else ''
    return [prefix + old + dot + ext, prefix + name]


class HandlerBase(BaseHTTPRequestHandler):
    """响应、音频分段与来源校验的公共基类。

    `store` 由 handler 工厂以类属性注入；测试替身可以是 None。
    """

    store = None

    def log_message(self, *args):
        pass

    def send(self, code, data, content_type='application/json; charset=utf-8', headers=None):
        if isinstance(data, (dict, list)):
            data = json.dumps(data, ensure_ascii=False)
        if isinstance(data, str):
            data = data.encode('utf-8')
        self.send_response(code)
        self.send_header('Content-Type', content_type)
        self.send_header('Content-Length', str(len(data)))
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        for name, value in (headers or {}).items():
            self.send_header(name, value)
        self.end_headers()
        self.wfile.write(data)

    def send_audio(self, path):
        # Media engines need byte ranges to discover OGG duration and seek.
        size = path.stat().st_size
        headers = {'Accept-Ranges': 'bytes'}
        requested = self.headers.get('Range')
        start, end, status = 0, size-1, 200
        if requested:
            match = re.fullmatch(r'bytes=(\d*)-(\d*)', requested)
            if not match or not any(match.groups()):
                return self.send(416, b'', 'audio/ogg', {**headers, 'Content-Range': f'bytes */{size}'})
            first, last = match.groups()
            if first:
                start, end = int(first), min(int(last), size-1) if last else size-1
            else:
                start, end = max(0, size-int(last)), size-1
            if start >= size or start > end:
                return self.send(416, b'', 'audio/ogg', {**headers, 'Content-Range': f'bytes */{size}'})
            status = 206
            headers['Content-Range'] = f'bytes {start}-{end}/{size}'
        remaining = end-start+1
        self.send_response(status)
        for name, value in {'Content-Type':'audio/ogg', 'Content-Length':str(remaining),
                            'Cache-Control':'no-store', 'X-Content-Type-Options':'nosniff', **headers}.items():
            self.send_header(name, value)
        self.end_headers()
        try:
            with path.open('rb') as audio:
                audio.seek(start)
                while remaining:
                    chunk = audio.read(min(65536, remaining))
                    if not chunk:
                        break
                    self.wfile.write(chunk)
                    remaining -= len(chunk)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            pass  # Closing a window or changing tracks cancels the old media request.

    def validate_host(self):
        # 服务只接受自己的本机地址，浏览器若提供 Origin，它也必须对应当前服务端口。
        allowed = {f'127.0.0.1:{self.server.server_port}', f'localhost:{self.server.server_port}'}
        if self.headers.get('Host') not in allowed:
            raise PermissionError('未知请求来源')
        origin = self.headers.get('Origin')
        if origin and origin not in {f'http://{h}' for h in allowed}:
            raise PermissionError('不接受外部网页请求')
        # Android loopback is shared with other apps: authenticate reads too.
        session = getattr(self.store, 'android_session', None)
        if session:
            cookies = SimpleCookie(self.headers.get('Cookie', ''))
            supplied = cookies.get('miden_session')
            if not supplied or not secrets.compare_digest(supplied.value, session):
                raise PermissionError('手机本地会话无效，请重新打开应用')
