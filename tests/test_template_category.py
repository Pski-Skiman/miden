"""模板「细分分类」：列表带分类、按分类排序、元信息可改、新建资源按分类套用。"""
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from miden.service import studio  # noqa: E402
from miden.workspace.resources import NovelProject  # noqa: E402


class TemplateCategoryTest(unittest.TestCase):
    def setUp(self):
        self.base = Path(tempfile.mkdtemp())
        self.project_dir = self.base / '作品' / '测试书'
        self.project_dir.mkdir(parents=True)
        self.store = studio.Store(base=self.base)
        self.store.new_shared_template('世界书·国家', 'worldbook', '## 条目：示例国\n- 类型: 国家\n- 政体: \n', '国家')
        self.store.new_shared_template('世界书·地理', 'worldbook', '## 条目：示例地\n- 类型: 地点\n', '地理')
        self.store.new_shared_template('人物卡·主角', 'character', '## 核心\n## 动机与目标\n', '主角')

    def test_shared_templates_expose_category(self):
        rows = {r['title']: r for r in self.store.shared_templates()}
        self.assertEqual(rows['世界书·国家']['category'], '国家')
        self.assertEqual(rows['世界书·地理']['category'], '地理')

    def test_templates_sorted_by_category(self):
        project = NovelProject(self.project_dir)
        project.shared_templates = self.base / '模板'
        rows = project.templates('worldbook')
        # 分类按字符序排（确定性优先）；同一个分类内按路径排
        self.assertEqual([r['category'] for r in rows], ['国家', '地理'])

    def test_new_resource_uses_selected_variant(self):
        project = NovelProject(self.project_dir)
        project.shared_templates = self.base / '模板'
        picked = next(r for r in project.templates('worldbook') if r['category'] == '国家')
        doc = project.create('worldbook', '诸国志', None, {'template': picked['path']})
        self.assertIn('政体', doc['text'])
        self.assertIn('示例国', doc['text'])

    def test_move_and_delete_template_are_recoverable(self):
        self.store.move_template('global', '测试书', '世界书·国家.md', 'book', '测试书')
        self.assertTrue((self.project_dir / '_模板' / '世界书·国家.md').is_file())
        self.assertFalse((self.base / '模板' / '世界书·国家.md').exists())
        result = self.store.delete_template('book', '测试书', '世界书·国家.md')
        self.assertEqual(result['state'], 'moved')
        self.assertFalse((self.project_dir / '_模板' / '世界书·国家.md').exists())

    def test_update_meta_changes_category_and_keeps_body(self):
        before = self.store.read_shared_template('世界书·地理.md')['text']
        self.store.update_shared_template_meta('世界书·地理.md', category='地理与气候')
        after = self.store.read_shared_template('世界书·地理.md')
        self.assertEqual(after['category'], '地理与气候')
        self.assertIn(before.strip(), after['text'])

    def test_update_meta_rejects_unknown_type(self):
        with self.assertRaises(ValueError):
            self.store.update_shared_template_meta('世界书·地理.md', appliesTo='not_a_type')

    def test_book_template_can_carry_category(self):
        project = NovelProject(self.project_dir)
        project.shared_templates = self.base / '模板'
        doc = project.create('template', '本书·卷纲', '03_大纲', {'appliesTo': 'outline', 'category': '卷纲'})
        self.assertEqual(doc['meta'].get('模板适用'), 'outline')
        self.assertEqual(doc['meta'].get('模板分类'), '卷纲')


if __name__ == '__main__':
    unittest.main()
