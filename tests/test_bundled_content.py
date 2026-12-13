"""自带内容契约：模板库与资料库示例保持客观中立，不绑定具体作品。"""
import json
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from miden.workspace.project import split_front  # noqa: E402
from miden.workspace.resources import TYPES  # noqa: E402

LOCAL_PATH = r'(?i)\b[A-Z]:[\\/]|(?:^|[/\\])_private[/\\]'
REQUIRED_FIELDS = ('id', 'resourceType', '标题', '状态', '模板适用', '模板分类')
# 自带模板统一归入的 6 个分类。
CATEGORY_WHITELIST = ('创作', '规划', '人物', '世界与设定', '实体与名称', '连续性与资料')
NOTE_KINDS = ('人物', '地点', '物件', '组织', '术语', '设定', '情节', '笔记')


class BundledTemplatesTest(unittest.TestCase):
    def setUp(self):
        self.folder = ROOT / '模板'
        self.assertTrue(self.folder.is_dir())

    def test_markdown_templates_are_valid(self):
        for path in self.folder.glob('*.md'):
            meta, body, _ = split_front(path.read_text(encoding='utf-8'))
            self.assertTrue(meta, path.name + ' 缺少文件头')
            for field in REQUIRED_FIELDS:
                self.assertIn(field, meta, path.name + ' 缺字段 ' + field)
            self.assertEqual(meta['resourceType'], 'template', path.name)
            self.assertIn(meta['模板适用'], TYPES, path.name + ' 适用类型未登记')
            self.assertRegex(meta['id'], r'^[0-9a-f]{32}$', path.name)

    def test_structured_templates_are_valid(self):
        for path in self.folder.iterdir():
            if path.suffix != '.midentree':
                continue
            envelope = json.loads(path.read_text(encoding='utf-8'))
            meta = envelope['meta']
            for field in REQUIRED_FIELDS:
                self.assertIn(field, meta, path.name + ' 缺字段 ' + field)
            self.assertIn(meta['模板适用'], TYPES, path.name)

    def test_template_ids_are_unique(self):
        ids = []
        for path in self.folder.iterdir():
            if path.suffix == '.md':
                meta, _, _ = split_front(path.read_text(encoding='utf-8'))
            else:
                meta = json.loads(path.read_text(encoding='utf-8'))['meta']
            ids.append(meta['id'])
        self.assertEqual(len(ids), len(set(ids)))

    def test_no_local_paths_in_templates(self):
        for path in self.folder.iterdir():
            text = path.read_text(encoding='utf-8')
            self.assertNotRegex(text, LOCAL_PATH, path.name)

    def test_template_categories_are_whitelisted(self):
        for path in self.folder.iterdir():
            if path.suffix == '.md':
                meta, _, _ = split_front(path.read_text(encoding='utf-8'))
            else:
                meta = json.loads(path.read_text(encoding='utf-8'))['meta']
            self.assertIn(meta['模板分类'], CATEGORY_WHITELIST,
                          path.name + ' 分类不在白名单')


class LibrarySampleTest(unittest.TestCase):
    def setUp(self):
        self.folder = ROOT / '资料库示例'
        self.assertTrue(self.folder.is_dir())

    def test_guide_and_index_exist(self):
        self.assertTrue((self.folder / '00_说明.md').is_file())
        self.assertTrue((self.folder / '01_索引示例.md').is_file())

    def test_each_note_kind_has_sample(self):
        for kind in NOTE_KINDS:
            entries = list((self.folder / kind).glob('*.md'))
            self.assertTrue(entries, '缺少类型示例：' + kind)
            for path in entries:
                meta, _, _ = split_front(path.read_text(encoding='utf-8'))
                self.assertEqual(meta['类型'], kind, path.name)
                self.assertIn(meta['状态'], ('草稿', '定稿'))

    def test_no_local_paths_in_samples(self):
        for path in self.folder.rglob('*.md'):
            text = path.read_text(encoding='utf-8')
            self.assertNotRegex(text, LOCAL_PATH, path.name)


if __name__ == '__main__':
    unittest.main()
