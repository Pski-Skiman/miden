"""世界书·国家模板与索引：模板属于 worldbook 类型，条目字段与显示列自定。"""
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from miden.workspace.resources import NovelProject  # noqa: E402

FIELDS = ['简称', '原型', '地理位置', '主要种族', '政体', '制度', '思潮', '信仰', '派系']

# 依赖本机个人作品的用例：公开仓库没有 作品/ 时跳过。
BOOKS = ROOT / '作品'
BOOKS_AVAILABLE = BOOKS.is_dir()


class NationTemplateTest(unittest.TestCase):
    def setUp(self):
        self.base = Path(tempfile.mkdtemp())
        self.project_dir = self.base / '作品' / '测试书'
        self.project_dir.mkdir(parents=True)
        self.project = NovelProject(self.project_dir)
        self.project.shared_templates = ROOT / '模板'

    def test_template_is_worldbook_with_category(self):
        rows = {row['title']: row for row in self.project.templates('worldbook')}
        self.assertIn('世界书·国家', rows)
        self.assertEqual(rows['世界书·国家']['category'], '世界与设定')

    def test_template_declares_columns_and_fields(self):
        rows = {row['title']: row for row in self.project.templates('worldbook')}
        body = rows['世界书·国家']['body']
        for field in FIELDS:
            self.assertIn(field, body, '模板缺少字段：' + field)
        self.assertIn('## 条目：示例国', body)

    def test_create_worldbook_from_template_contains_fields(self):
        rows = {row['title']: row for row in self.project.templates('worldbook')}
        doc = self.project.create('worldbook', '国家索引', None, {'template': rows['世界书·国家']['path']})
        for field in FIELDS:
            self.assertIn(field, doc['text'], '新建内容缺少字段：' + field)

    @unittest.skipUnless(BOOKS_AVAILABLE, '本机个人作品目录 作品/ 不存在')
    def test_index_file_has_columns_frontmatter(self):
        book = next((ROOT / '作品').iterdir())
        text = next(book.rglob('世界书·国家.md')).read_text(encoding='utf-8')
        self.assertIn('显示列:', text)
        for field in FIELDS:
            self.assertIn(f'- {field}:', text)
        self.assertEqual(text.count('## 条目：'), 13)

    @unittest.skipUnless(BOOKS_AVAILABLE, '本机个人作品目录 作品/ 不存在')
    def test_catalog_entries_parse_as_definitions(self):
        book = next((ROOT / '作品').iterdir())
        project = NovelProject(book)
        symbols = [s for s in project.symbols() if s['doc'].endswith('世界书·国家.md')]
        self.assertEqual(len(symbols), 13)
        self.assertTrue(all(s['type'] == '国家' for s in symbols))


if __name__ == '__main__':
    unittest.main()
