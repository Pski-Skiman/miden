"""发布版只通过桌面服务处理工程，发布物无需手机端和证书工具。"""
import threading
import unittest
import urllib.request
import urllib.error
from http.server import ThreadingHTTPServer

from miden.service.studio import make_handler


class DesktopScopeTests(unittest.TestCase):
    def test_desktop_routes(self):
        with ThreadingHTTPServer(("127.0.0.1", 0), make_handler(None, "fixture")) as httpd:
            threading.Thread(target=httpd.serve_forever, daemon=True).start()
            try:
                base = "http://127.0.0.1:"+str(httpd.server_port)
                for path in ("/", "/ai-panel.js", "/workbench-tools.js"):
                    with urllib.request.urlopen(base+path, timeout=4) as response:
                        page = response.read()
                        self.assertNotIn(b"mobileHandoff", page)
                        self.assertNotIn(b"src=\"sync.js", page)
                for path, body in (("/api/sync/status", None), ("/sync.js", None),
                                   ("/api/sync/start", b"{}"), ("/api/w/mobile-export", b"{}")):
                    request = urllib.request.Request(base+path, data=body, headers={
                        "Content-Type": "application/json", "X-Workspace-Token": "fixture"})
                    with self.assertRaises(urllib.error.HTTPError) as err:
                        urllib.request.urlopen(request, timeout=4)
                    self.assertEqual(err.exception.code, 404)
            finally:
                httpd.shutdown()
