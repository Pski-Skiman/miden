"""只用合成凭据和模拟响应，不访问模型服务。"""
import io
import json
import os
import tempfile
import unittest
from pathlib import Path

from miden.tools import ai, ai_credentials, namegen_state
from miden.workspace.portable import secret


class DesktopAITests(unittest.TestCase):
    @unittest.skipUnless(os.name == "nt", "需要 Windows 当前用户的 DPAPI")
    def test_key_scope_and_legacy_file(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            old = "fixture-legacy-0123456789"
            key = "fixture-protected-0123456789"
            legacy = root / "ai-api-key.txt"
            legacy.write_text(old, encoding="utf8")
            self.assertEqual(ai.api_key(root), old)
            ai_credentials.save(root, key)
            self.assertEqual(ai.api_key(root), key)
            self.assertEqual(namegen_state.namegen_ai_key(root), key)
            self.assertFalse(ai.api_key(root / "other"))
            path = ai_credentials.location(root)
            self.assertTrue(secret(path))
            self.assertNotIn(key.encode(), path.read_bytes())
            self.assertNotIn(key, json.dumps(ai.status(root)))
            self.assertFalse(ai._configured_key({"base_url": "https://example.invalid"}, root))
            with self.assertRaises(ValueError):
                ai_credentials.save(root, "invalid")
            self.assertEqual(ai.api_key(root), key)
            path.write_bytes(b"damaged")
            self.assertFalse(ai.api_key(root))
            ai_credentials.clear(root)
            self.assertFalse(namegen_state.namegen_ai_config(root)["key"])
            self.assertEqual(legacy.read_text(encoding="utf8"), old)

    def test_stream_and_incomplete_reply(self):
        rows = [json.dumps({"choices": [{"delta": {"content": x}}]}) for x in ["风", "起"]]
        data = "".join("data: "+row+"\n\n" for row in rows).encode()
        shown = []
        result, _ = ai._read_stream(io.BytesIO(data+b"data: [DONE]\n"), shown.append)
        self.assertEqual(shown, ["风", "起"])
        self.assertEqual(result, "风起")
        with self.assertRaises(ValueError):
            ai._read_stream(io.BytesIO(data), shown.append)
        self.assertFalse(ai.thinking_options("https://example.invalid"))
        self.assertFalse(ai.thinking_options(ai.DEEPSEEK_BASE_URL, "auto"))
