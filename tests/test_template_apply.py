"""按模板补齐已有文件：只加缺失小节，不动已有文字与出处。"""
import json
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from miden.workspace.resources import NovelProject  # noqa: E402


class ApplyTemplateTest(unittest.TestCase):
    def setUp(self):
        self.base = Path(tempfile.mkdtemp())
        self.project_dir = self.base / '作品' / '测试书'
        self.project_dir.mkdir(parents=True)
        self.tpl = self.base / '模板'
        self.tpl.mkdir()
        (self.tpl / '大纲模板.md').write_text(
            '---\ntitle: 大纲模板\n模板适用: outline\n---\n# {标题}\n\n## 主线顺序\n\n## 已定边界\n\n## 分章安排\n',
            encoding='utf-8')
        self.project = NovelProject(self.project_dir)
        self.project.shared_templates = self.tpl
        doc = self.project.create('outline', '第一卷')
        self.rel = doc['path']
        self.path = self.project_dir / self.rel
        # 手写一个没有模板小节、但有正文的文件
        self.path.write_text(
            '---\nid: x\nresourceType: outline\n标题: 第一卷\n状态: 候选\n---\n# 第一卷\n\n我自己写的开头。\n',
            encoding='utf-8')

    def test_dry_run_lists_missing_without_writing(self):
        before = self.path.read_text(encoding='utf-8')
        result = self.project.apply_template(self.rel, '@全局/大纲模板.md', dry=True)
        self.assertEqual(result['added'], ['主线顺序', '已定边界', '分章安排'])
        self.assertEqual(self.path.read_text(encoding='utf-8'), before, '预览不应写盘')
        self.assertIn('## 主线顺序', result['preview'])

    def test_apply_appends_only_missing_and_keeps_text(self):
        result = self.project.apply_template(self.rel, '@全局/大纲模板.md')
        self.assertEqual(result['added'], ['主线顺序', '已定边界', '分章安排'])
        text = self.path.read_text(encoding='utf-8')
        self.assertIn('我自己写的开头。', text)
        self.assertIn('id: x', text, '原 front matter 原样保留')
        self.assertTrue(text.rstrip().endswith('## 分章安排'))
        self.assertNotIn('## {标题}', text, '模板的一级标题不应被当成小节复制')

    def test_second_run_is_noop(self):
        self.project.apply_template(self.rel, '@全局/大纲模板.md')
        again = self.project.apply_template(self.rel, '@全局/大纲模板.md')
        self.assertEqual(again['added'], [])
        self.assertEqual(again['skipped'], ['主线顺序', '已定边界', '分章安排'])

    def test_existing_section_is_kept_and_not_duplicated(self):
        self.path.write_text(
            '---\nid: x\nresourceType: outline\n标题: 第一卷\n状态: 候选\n---\n# 第一卷\n\n## 已定边界\n\n这条已经写过了。\n',
            encoding='utf-8')
        self.project.apply_template(self.rel, '@全局/大纲模板.md')
        text = self.path.read_text(encoding='utf-8')
        self.assertEqual(text.count('## 已定边界'), 1)
        self.assertIn('这条已经写过了。', text)

    def test_missing_sections_insert_in_template_order(self):
        self.path.write_text(
            '---\nid: x\nresourceType: outline\n标题: 第一卷\n状态: 候选\n---\n# 第一卷\n\n开头。\n\n'
            '## 已定边界\n\n已有内容。\n', encoding='utf-8')
        self.project.apply_template(self.rel, '@全局/大纲模板.md')
        text = self.path.read_text(encoding='utf-8')
        order = [line for line in text.splitlines() if line.startswith('## ')]
        self.assertEqual(order, ['## 主线顺序', '## 已定边界', '## 分章安排'])
        self.assertIn('已有内容。', text)

    def test_unknown_section_kept_after_template_sections(self):
        self.path.write_text(
            '---\nid: x\nresourceType: outline\n标题: 第一卷\n状态: 候选\n---\n# 第一卷\n\n'
            '## 临时备注\n\n我自己加的。\n', encoding='utf-8')
        self.project.apply_template(self.rel, '@全局/大纲模板.md')
        text = self.path.read_text(encoding='utf-8')
        order = [line for line in text.splitlines() if line.startswith('## ')]
        self.assertEqual(order[-1], '## 临时备注', '模板外的小节保持在后面，不被吃掉')
        self.assertIn('我自己加的。', text)

    def test_reject_non_markdown(self):
        doc = self.project.create('tech_tree', '科技树')
        with self.assertRaises(ValueError):
            self.project.apply_template(doc['path'], '@全局/大纲模板.md')

    def test_reject_template_without_sections(self):
        (self.tpl / '空模板.md').write_text('---\ntitle: 空\n---\n只有正文，没有小节。\n', encoding='utf-8')
        with self.assertRaises(ValueError):
            self.project.apply_template(self.rel, '@全局/空模板.md')

    def test_external_edit_between_preview_and_apply_is_kept(self):
        self.project.apply_template(self.rel, '@全局/大纲模板.md', dry=True)
        self.path.write_text(self.path.read_text(encoding='utf-8') + '\n外部插入。\n', encoding='utf-8')
        self.project.apply_template(self.rel, '@全局/大纲模板.md')
        text = self.path.read_text(encoding='utf-8')
        self.assertIn('外部插入。', text, '套用只补小节，不能覆盖外部改动')
        self.assertIn('我自己写的开头。', text)
        self.assertIn('## 分章安排', text)


if __name__ == '__main__':
    unittest.main()
