"""Native project manager and independent editor windows; one shared local service."""
import json
import os
import threading
import time
import urllib.parse
import urllib.request
from pathlib import Path


def _style_titlebar(window):
    """让系统标题栏跟随纸墨灯暗色主题；旧版 Windows 或失败时保持默认外观。"""
    try:
        import ctypes
        handle = int(window.native.Handle.ToInt32())
        dwm = ctypes.windll.dwmapi

        def set_int(code, value):
            data = ctypes.c_int(value)
            dwm.DwmSetWindowAttribute(ctypes.c_void_p(handle), ctypes.c_int(code),
                                      ctypes.byref(data), ctypes.sizeof(data))

        set_int(20, 1)           # DWMWA_USE_IMMERSIVE_DARK_MODE
        set_int(35, 0x00121517)  # DWMWA_CAPTION_COLOR #171512
        set_int(36, 0x00D4E1E8)  # DWMWA_TEXT_COLOR #E8E1D4
        set_int(34, 0x002B343A)  # DWMWA_BORDER_COLOR #3A342B
    except Exception:
        pass


class WindowControls:
    # 此对象通过 js_api 暴露给当前 WebView。工程读写仍走本机服务。
    def __init__(self, manager):
        self._manager = manager
        self._window = None
        self._allow_close = False
        self._checking_close = False

    def close_saved(self):
        if self._window.evaluate_js('window.skimanHasUnsaved ? window.skimanHasUnsaved() : false'):
            return False
        self._allow_close = True
        self._window.destroy()
        return True

    def open_project(self, scope):
        return self._manager.open_project(scope)

    def choose_project_folder(self):
        selected = self._window.create_file_dialog(self._manager.webview.FileDialog.FOLDER)
        return selected[0] if selected else None

    def open_map(self, scope):
        return self._manager.open_map(scope)

    def close_project(self, scope):
        return self._manager.close_project(scope)

    def show_home(self):
        self._manager.show_home()
        return True


class WindowManager:
    def __init__(self, webview, url, hidden=False):
        self.webview, self.url, self.hidden = webview, url, hidden
        self.home = None
        self.projects = {}
        self.maps = {}
        self.controls = {}
        self._lock = threading.RLock()

    def _create(self, title, params, key=None):
        controls = WindowControls(self)
        # pywebview 默认会在加载后注入 body {cursor: default}，盖掉应用箭头并禁用文本选择。
        window = self.webview.create_window(title, self.url+'?'+urllib.parse.urlencode(dict(params,native='1', **({'testAudio':'1'} if self.hidden else {}))),
            js_api=controls, width=1440 if key else 1180, height=960 if key else 800,
            min_size=(900,640), background_color='#171512', hidden=self.hidden, text_select=True)
        controls._window = window
        self.controls[window.uid] = controls
        window.events.loaded += lambda: _style_titlebar(window)
        loaded = threading.Event()
        window.events.loaded += loaded.set
        if not self.hidden:
            window.events.loaded += window.show

        def check_then_close():
            try:
                if window.evaluate_js('window.skimanHasUnsaved ? window.skimanHasUnsaved() : false'):
                    window.evaluate_js('void window.skimanSaveAndClose()')
                else:
                    controls._allow_close = True
                    window.destroy()
            except Exception:
                pass  # Failed inspection cannot authorize losing an editor buffer.
            finally:
                controls._checking_close = False

        def closing():
            # 先拦住关闭事件，再异步检查编辑缓冲；前端保存后可调用 close_saved 重试关窗。
            if controls._allow_close or not loaded.is_set():
                return True
            if not controls._checking_close:
                controls._checking_close = True
                threading.Thread(target=check_then_close, daemon=True).start()
            return False

        def closed():
            with self._lock:
                self.controls.pop(window.uid, None)
                if key and self.projects.get(key) is window:
                    self.projects.pop(key, None)
                if self.home is window:
                    self.home = None

        window.events.closing += closing
        window.events.closed += closed
        return window

    def show_home(self):
        with self._lock:
            if self.home is None:
                self.home = self._create('弥灯MIDEN · 项目管理器', {'window':'home'})
            elif not self.hidden:
                self.home.restore()
                self.home.show()
            return self.home

    def open_project(self, scope):
        if not isinstance(scope, dict) or len(scope)!=1 or not (set(scope)<= {'book','root'}):
            raise ValueError('请选择一个工程')
        if not all(isinstance(v,str) and v.strip() for v in scope.values()):
            raise ValueError('工程路径或名称不能为空')
        # 让服务按统一规则解析目录，再用规范化的绝对路径复用同一工程的窗口。
        with urllib.request.urlopen(self.url+'api/w/state?'+urllib.parse.urlencode(scope), timeout=15) as response:
            state = json.load(response)
        key = os.path.normcase(str(Path(state['root']).resolve()))
        with self._lock:
            window = self.projects.get(key)
            if window is None:
                window = self._create('弥灯MIDEN · '+state['name'], dict(scope,window='project'),key)
                self.projects[key] = window
            elif not self.hidden:
                window.restore()
                window.show()
        return dict(opened=True, root=state['root'])

    def open_map(self, scope):
        """独立的地图窗口：世界地图与局部地图都用原生窗口，而不是浏览器标签页。"""
        if not isinstance(scope, dict):
            raise ValueError('地图目标无效')
        book = str(scope.get('book') or '').strip()
        root = str(scope.get('root') or '').strip()
        path = str(scope.get('path') or '').strip()
        if not path or not (book or root):
            raise ValueError('缺少地图文件或工程作用域')
        project_scope = {'book': book} if book else {'root': root}
        with urllib.request.urlopen(self.url + 'api/w/state?' + urllib.parse.urlencode(project_scope), timeout=15) as response:
            state = json.load(response)
        normalized_path = os.path.normcase(path)
        node = next((item for item in state['nodes'] if os.path.normcase(item['path']) == normalized_path), None)
        if not node or node['resourceType'] not in ('world_map', 'local_map'):
            raise ValueError('当前工程没有这个地图资源')
        key = (os.path.normcase(str(Path(state['root']).resolve())), normalized_path)
        params = dict(project_scope, path=node['path'], title=str(scope.get('title') or node['name']))
        url = self.url + 'map-window.html?' + urllib.parse.urlencode(params)
        with self._lock:
            window = self.maps.get(key)
            if window is not None:
                if not self.hidden:
                    window.restore()
                    window.show()
                return dict(opened=True, reused=True)
            controls = WindowControls(self)
            window = self.webview.create_window('弥灯MIDEN · 地图 · ' + params['title'], url,
                js_api=controls, width=1500, height=1000, min_size=(900, 620), background_color='#171512', hidden=self.hidden, text_select=True)
            controls._window = window
            self.controls[window.uid] = controls
            self.maps[key] = window
            window.events.loaded += lambda: _style_titlebar(window)
        window.events.loaded += (lambda: None if self.hidden else window.show())

        def closed():
            with self._lock:
                self.controls.pop(window.uid, None)
                if self.maps.get(key) is window:
                    self.maps.pop(key, None)

        loaded = threading.Event()
        window.events.loaded += loaded.set

        def map_closing():
            if controls._allow_close or not loaded.is_set():
                return True
            if controls._checking_close:
                return False
            controls._checking_close = True
            def save_and_close():
                try:
                    if window.evaluate_js('window.skimanHasUnsaved ? window.skimanHasUnsaved() : false'):
                        window.evaluate_js('void window.skimanSaveAndClose()')
                    else:
                        controls._allow_close = True
                        window.destroy()
                except Exception:
                    # A failed inspection leaves the window and its draft available.
                    pass
                finally:
                    controls._checking_close = False
            threading.Thread(target=save_and_close, daemon=True).start()
            return False

        window.events.closing += map_closing
        window.events.closed += closed
        return dict(opened=True)

    def close_project(self, scope):
        if not isinstance(scope,dict) or len(scope)!=1 or not(set(scope)<={'book','root'}):
            raise ValueError('工程作用域无效')
        with urllib.request.urlopen(self.url+'api/w/state?'+urllib.parse.urlencode(scope),timeout=15) as response:
            state=json.load(response)
        key=os.path.normcase(str(Path(state['root']).resolve()))
        with self._lock: window=self.projects.get(key)
        if window is None:return True
        window.destroy()
        deadline=time.monotonic()+12
        while time.monotonic()<deadline:
            with self._lock:
                if key not in self.projects:return True
            time.sleep(.1)
        raise ValueError('工程窗口尚未关闭，可能有保存冲突；未删除工程，请先处理该窗口')
