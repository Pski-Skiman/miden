"""独立地图窗口（原生窗口）的单元测试：不启动 WebView，用假 webview 校验 URL、去重与关闭清理。"""
import io
import json
import unittest
from pathlib import Path
import sys
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from miden.desktop import windows as desktop_windows


class FakeEvent(list):
    def __iadd__(self, handler):
        self.append(handler)
        return self


class FakeWindow:
    def __init__(self, title, url, **kwargs):
        self.title, self.url, self.kwargs = title, url, kwargs
        self.uid = id(self)
        self.events = type('Events', (), {})()
        self.events.loaded = FakeEvent()
        self.events.closed = FakeEvent()
        self.events.closing = FakeEvent()
        self.shown = self.destroyed = 0

    def show(self):
        self.shown += 1

    def restore(self):
        self.shown += 1

    def destroy(self):
        self.destroyed += 1
        for handler in list(self.events.closed):
            handler()


class FakeWebView:
    def __init__(self):
        self.created = []

    def create_window(self, title, url, **kwargs):
        window = FakeWindow(title, url, **kwargs)
        self.created.append(window)
        return window


class MapWindowTest(unittest.TestCase):
    def setUp(self):
        response = {'root': 'D:/作品/示例', 'nodes': [
            {'path': '地图/全球.midenmap', 'name': '全球', 'resourceType': 'world_map'},
            {'path': '地图/局部.midenmap', 'name': '局部', 'resourceType': 'local_map'},
        ]}
        self.fetch = mock.patch('miden.desktop.windows.urllib.request.urlopen',
                                side_effect=lambda *args, **kwargs: io.BytesIO(json.dumps(response).encode()))
        self.fetch.start()
        self.addCleanup(self.fetch.stop)

    def test_open_map_with_book(self):
        webview = FakeWebView()
        manager = desktop_windows.WindowManager(webview, 'http://127.0.0.1:9999/')
        result = manager.open_map({'book': '工程A', 'path': '地图/全球.midenmap', 'title': '全球示意'})
        self.assertTrue(result['opened'])
        self.assertEqual(len(webview.created), 1)
        window = webview.created[0]
        self.assertIn('map-window.html?', window.url)
        self.assertIn('book=%E5%B7%A5%E7%A8%8BA', window.url)
        self.assertIn('path=', window.url)
        self.assertIn('全球示意', window.title)
        self.assertIsNotNone(window.kwargs.get('js_api'))
        self.assertEqual(len(window.events.closing), 1)
        # 首次加载后才显示
        self.assertEqual(window.shown, 0)
        for handler in list(window.events.loaded):
            handler()
        self.assertEqual(window.shown, 1)

    def test_open_map_with_root_and_dedup(self):
        webview = FakeWebView()
        manager = desktop_windows.WindowManager(webview, 'http://127.0.0.1:9999/')
        scope = {'root': 'D:/作品/示例', 'path': '地图/局部.midenmap'}
        manager.open_map(scope)
        again = manager.open_map(scope)
        self.assertTrue(again['reused'])
        self.assertEqual(len(webview.created), 1, '同一张地图应复用窗口')

    def test_open_map_rejects_incomplete_scope(self):
        manager = desktop_windows.WindowManager(FakeWebView(), 'http://127.0.0.1:9999/')
        with self.assertRaises(ValueError):
            manager.open_map({'path': '地图/x.midenmap'})
        with self.assertRaises(ValueError):
            manager.open_map({'book': '工程A'})

    def test_close_cleans_registry(self):
        webview = FakeWebView()
        manager = desktop_windows.WindowManager(webview, 'http://127.0.0.1:9999/')
        scope = {'book': '工程A', 'path': '地图/全球.midenmap'}
        manager.open_map(scope)
        webview.created[0].destroy()
        manager.open_map(scope)
        self.assertEqual(len(webview.created), 2, '关窗后再次打开应新建窗口')


if __name__ == '__main__':
    unittest.main()
