"""取名器框架测试：JSON Schema、资料导入、项目/全局台账持久化。

资料来自豆包《十三文明历史命名体系资料库》，已拆分到 资料库/命名研究/，
再由 工具/import_naming_library.py 转成 app/studio/namegen/data/civs/*.json。
"""
import contextlib
import json
import re
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from miden.tools import namegen_state  # noqa: E402
from miden.service import studio  # noqa: E402

# 资料导入转换器属于可选的本机数据管线。公开仓库不含 工具/，缺失时相关用例跳过。
_OPTIONAL_TOOLS = ROOT / '工具'
if _OPTIONAL_TOOLS.is_dir():
    sys.path.insert(0, str(_OPTIONAL_TOOLS))
try:
    import import_naming_research as importer  # noqa: E402
    import import_naming_library as library  # noqa: E402
except ImportError:
    importer = library = None

try:
    import jsonschema
except ImportError:
    jsonschema = None

DATA = ROOT / 'app/studio/namegen/data'
SCHEMA = ROOT / 'app/studio/namegen/schema'
LIB = ROOT / '资料库' / '文明原型'
# 个人资料库不进公开仓库；缺失时跳过依赖它的用例。
LIB_AVAILABLE = LIB.is_dir()


def load(path):
    return json.loads(path.read_text(encoding='utf-8'))


@unittest.skipIf(jsonschema is None, '未安装 jsonschema，跳过 Schema 校验')
class NamegenSchemaTest(unittest.TestCase):
    def test_catalog_matches_schema(self):
        jsonschema.validate(load(DATA / 'civilizations.json'), load(SCHEMA / 'civilizations.schema.json'))

    def test_thirteen_civs_ready_with_data_files(self):
        catalog = load(DATA / 'civilizations.json')
        self.assertEqual(len(catalog['civilizations']), 13)
        for civ in catalog['civilizations']:
            self.assertEqual(civ['status'], 'ready', civ['id'])
            self.assertTrue((DATA / civ['dataFile']).is_file(), civ['dataFile'])

    def test_civ_data_matches_schema(self):
        catalog = load(DATA / 'civilizations.json')
        schema = load(SCHEMA / 'civ.schema.json')
        for civ in catalog['civilizations']:
            jsonschema.validate(load(DATA / civ['dataFile']), schema)


@unittest.skipUnless(LIB_AVAILABLE, '本机个人资料库 资料库/文明原型 不存在')
class NamingLibraryTest(unittest.TestCase):
    def test_library_files_exist(self):
        self.assertTrue(LIB.is_dir(), '资料库/文明原型 不存在')
        chapters = list(LIB.glob('*/01_命名_原卷.md'))
        self.assertEqual(len(chapters), 13, '应有 13 章文明资料')

    def test_converter_builds_rules_and_keeps_sources(self):
        text = (LIB / '07_罗马（奥雷利亚王国）' / '01_命名_原卷.md').read_text(encoding='utf-8')
        data = library.build('roman', '古罗马', text)
        self.assertIn('person', data['rules'])
        self.assertIn('place', data['rules'])
        self.assertTrue(data['historical'])
        for item in data['historical']:
            self.assertTrue(item['source'], item['name'])
        self.assertTrue(data['lexicon'])

    def test_generated_names_are_chinese_only(self):
        for civ in load(DATA / 'civilizations.json')['civilizations']:
            data = load(DATA / civ['dataFile'])
            for pool in data['lexicon'].values():
                for entry in pool['entries']:
                    self.assertRegex(entry['w'], r'^[\u4e00-\u9fff·]+$', f"{civ['id']} 词条不是中文：{entry['w']}")

    def test_role_notes_are_kept_only_when_present(self):
        catalog = load(DATA / 'civilizations.json')
        with_notes = 0
        for civ in catalog['civilizations']:
            data = load(DATA / civ['dataFile'])
            if data.get('roleNotes'):
                with_notes += 1
            self.assertFalse(data.get('rolesCovered'), '资料未覆盖阶层时不生成阶层规则')
        self.assertGreater(with_notes, 0, '部分文明应保留阶层说明')


@unittest.skipUnless(importer is not None and library is not None,
                     '缺少本机资料导入转换器（工具/ 不在公开仓库内）')
class NamegenImportTest(unittest.TestCase):
    def test_generic_markdown_importer_still_works(self):
        fixture = (ROOT / 'tests/fixtures/命名资料_测试样例_蒙古.md').read_text(encoding='utf-8')
        civ, problems = importer.parse_markdown(fixture, 'mongol', '蒙古')
        self.assertIn('person', civ['rules'])
        self.assertEqual(importer.validate(civ), [], problems)

    def test_missing_structure_is_reported(self):
        fixture = (ROOT / 'tests/fixtures/命名资料_测试样例_蒙古.md').read_text(encoding='utf-8')
        text = fixture.split('## 命名结构')[0]
        civ, problems = importer.parse_markdown(text, 'mongol', '蒙古')
        self.assertTrue(problems)
        self.assertEqual(civ['rules'], {})


class NamegenStateTest(unittest.TestCase):
    def test_project_state_roundtrip(self):
        with tempfile.TemporaryDirectory() as tmp:
            studio.save_namegen_state(tmp, {'favorites': [{'name': '示例名', 'civ': 'han'}], 'history': []})
            self.assertEqual(studio.load_namegen_state(tmp)['favorites'][0]['name'], '示例名')

    def test_global_state_roundtrip(self):
        with tempfile.TemporaryDirectory() as tmp:
            studio.save_global_namegen({'favorites': [{'name': '全局名', 'civ': 'roman'}], 'history': []}, base=tmp)
            self.assertEqual(studio.load_global_namegen(base=tmp)['favorites'][0]['name'], '全局名')
            self.assertTrue((Path(tmp) / '.miden/namegen/global.json').is_file())

    def test_ai_status_reports_key_file(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            key_file = root / 'ai-api-key.txt'
            key_file.write_text('timeout=90\nproxy=http://localhost:8080\n', encoding='utf-8')
            status = namegen_state.namegen_ai_status(root)
            self.assertFalse(status['available'])
            self.assertEqual(status['keyFile'], key_file.name)
            key_file.write_text('test-key-0123456789abcdef\ntimeout=90\n', encoding='utf-8-sig')
            self.assertTrue(namegen_state.namegen_ai_status(root)['available'])

    def test_corrupted_state_falls_back_to_empty(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / '.miden/namegen/state.json'
            path.parent.mkdir(parents=True)
            path.write_text('{坏掉的 JSON', encoding='utf-8')
            self.assertEqual(studio.load_namegen_state(tmp), {'favorites': [], 'history': []})



class NamegenAiTest(unittest.TestCase):
    """AI 接口：不发起真实网络请求，用假响应验证请求构造与解析。"""

    def test_generate_parses_json_array(self):
        import io
        from unittest import mock
        payload = {'choices': [{'message': {'content': '[{"name":"示例甲","meaning":"推测：与山有关"},{"name":"示例乙","meaning":"AI 未给出依据"}]'}}]}
        fake = io.BytesIO(json.dumps(payload).encode('utf-8'))
        calls = {}

        class FakeOpener:
            def open(self, request, timeout=None):
                calls['request'] = request
                return contextlib.closing(fake)
        # 用假配置提供密钥，避免测试依赖本机是否放了 ai-api-key.txt
        fake_config = {'key': 'test-key-0123456789abcdef', 'proxy': '', 'timeout': 30}
        with mock.patch.object(namegen_state, 'namegen_ai_config', return_value=fake_config), \
                mock.patch.object(namegen_state, 'namegen_ai_opener', return_value=FakeOpener()), \
                mock.patch.object(namegen_state, 'namegen_ai_log'):
            result = namegen_state.namegen_ai_generate('生成两个古罗马人名', {'civName': '古罗马', 'typeLabel': '人物', 'count': 2})
        self.assertEqual([item['name'] for item in result['items']], ['示例甲', '示例乙'])
        self.assertEqual(result['model'], 'deepseek-flash')
        request = calls['request']
        body = json.loads(request.data.decode('utf-8'))
        self.assertEqual(body['model'], 'deepseek-flash')
        self.assertIn('生成两个古罗马人名', body['messages'][-1]['content'])
        self.assertNotIn('sk-', json.dumps(result, ensure_ascii=False), '返回结果不应包含密钥')

    def test_generate_rejects_empty_prompt(self):
        with self.assertRaises(ValueError):
            namegen_state.namegen_ai_generate('   ')

    def test_generate_rejects_overlong_prompt(self):
        with self.assertRaises(ValueError):
            namegen_state.namegen_ai_generate('长' * (namegen_state.NAMEGEN_AI_MAX_PROMPT + 1))

    def test_missing_key_reports_clearly(self):
        from unittest import mock
        empty = {'key': '', 'proxy': '', 'timeout': 90}
        with mock.patch.object(namegen_state, 'namegen_ai_config', return_value=empty):
            with self.assertRaises(ValueError) as ctx:
                namegen_state.namegen_ai_key()
            self.assertIn('ai-api-key.txt', str(ctx.exception))

    def test_ping_reports_authentication_failure(self):
        from urllib.error import HTTPError
        from unittest import mock

        config = {'key': 'test-key-0123456789abcdef', 'proxy': '', 'timeout': 90}
        denied = HTTPError('https://api.example.invalid/models', 401, 'Unauthorized', {}, None)
        opener = mock.Mock()
        opener.open.side_effect = denied
        with mock.patch.object(namegen_state, 'namegen_ai_config', return_value=config), \
                mock.patch.object(namegen_state, 'namegen_ai_opener', return_value=opener):
            result = namegen_state.namegen_ai_ping()
        self.assertFalse(result['ok'])
        self.assertEqual(result['status'], 401)
        self.assertIn('密钥', result['error'])

if __name__ == '__main__':
    unittest.main()
