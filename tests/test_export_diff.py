"""导出（md/txt/docx）与行级差异、全文检索选项。"""
import io
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path
from xml.etree import ElementTree

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from miden.workspace import diffing  # noqa: E402
from miden.workspace import exporters  # noqa: E402
from miden.workspace.resources import NovelProject  # noqa: E402

CHAPTERS = [
    {'no': 1, 'title': '启程', 'text': '正文第一段。\n\n# 小节\n正文第二段 & <特殊字符>。'},
    {'no': 2, 'title': '试炼', 'text': '第二章正文。'},
]


class ExportTest(unittest.TestCase):
    def test_markdown_and_text(self):
        md = exporters.build('md', '测试书', CHAPTERS)[0].decode('utf-8')
        self.assertIn('# 测试书', md)
        self.assertIn('## 第1章 启程', md)
        self.assertIn('## 第2章 试炼', md)
        txt = exporters.build('txt', '测试书', CHAPTERS)[0].decode('utf-8')
        self.assertIn('第1章 启程', txt)
        self.assertNotIn('##', txt)

    def test_docx_structure(self):
        data, mimetype, filename = exporters.build('docx', '测试书', CHAPTERS)
        self.assertTrue(filename.endswith('.docx'))
        self.assertIn('wordprocessingml', mimetype)
        with zipfile.ZipFile(io.BytesIO(data)) as bundle:
            names = set(bundle.namelist())
            for part in ('[Content_Types].xml', '_rels/.rels', 'word/document.xml',
                         'word/styles.xml', 'word/_rels/document.xml.rels'):
                self.assertIn(part, names)
            xml = bundle.read('word/document.xml').decode('utf-8')
            ElementTree.fromstring(xml)  # 可解析的 OOXML
            self.assertIn('测试书', xml)
            self.assertIn('第1章 启程', xml)
            self.assertIn('&amp;', xml, '特殊字符应被转义')
            self.assertIn('w:br w:type="page"', xml, '章与章之间应分页')

    def test_unknown_format(self):
        with self.assertRaises(ValueError):
            exporters.build('pdf', '测试书', CHAPTERS)


class DiffTest(unittest.TestCase):
    def test_equal(self):
        result = diffing.line_diff('a\nb', 'a\nb')
        self.assertTrue(result['same'])
        self.assertEqual((result['added'], result['removed']), (0, 0))

    def test_replace_and_insert(self):
        result = diffing.line_diff('一\n二\n三', '一\n二改\n三\n四')
        kinds = [(row['type'], row['text']) for row in result['rows'] if row['type'] != 'hunk']
        self.assertIn(('-', '二'), kinds)
        self.assertIn(('+', '二改'), kinds)
        self.assertIn(('+', '四'), kinds)
        self.assertEqual(result['added'], 2)
        self.assertEqual(result['removed'], 1)
        numbers = [(row['old'], row['new']) for row in result['rows'] if row['type'] in '-+']
        self.assertTrue(all(old or new for old, new in numbers), '变更行应有行号')


class SearchOptionsTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.base = Path(tempfile.mkdtemp())
        cls.book = cls.base / '作品' / '测试书'
        cls.book.mkdir(parents=True)
        (cls.book / '01_设定').mkdir()
        (cls.book / '04_正文').mkdir()
        (cls.book / '01_设定' / '词条.md').write_text(
            '---\nid: abc\nresourceType: setting\n标题: 词条\n---\n# 词条\nAlpha 大衍 Alpha\n第二行 大衍\n', encoding='utf-8')
        (cls.book / '04_正文' / '001.md').write_text(
            '---\nid: def\nresourceType: chapter\n标题: 第一章\n---\n# 第一章\nAlpha 正文\n', encoding='utf-8')
        cls.project = NovelProject(cls.book)

    def test_literal_case(self):
        self.assertEqual(len(self.project.search('Alpha')), 3)
        self.assertEqual(len(self.project.search('alpha')), 0)
        self.assertEqual(len(self.project.search('alpha', case=False)), 3)

    def test_word_boundary(self):
        self.assertEqual(len(self.project.search('Alph', mode='word')), 0)
        self.assertEqual(len(self.project.search('Alpha', mode='word')), 3)

    def test_regex_and_error(self):
        matches = self.project.search(r'Alpha|大衍', mode='regex')
        self.assertEqual(len(matches), 5)
        self.assertIn('line', matches[0])
        self.assertIn('column', matches[0])
        with self.assertRaises(ValueError):
            self.project.search('([', mode='regex')

    def test_library_scope_excludes_chapters(self):
        self.assertEqual(len(self.project.search('Alpha', library=True)), 2)


if __name__ == '__main__':
    unittest.main()
