"""树结构资源（科技树 / 技能树 / 发展线）的单元测试：
新建骨架、格式校验、失效引用诊断、文明 VI 数据导入。"""
import json
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from miden.workspace.resources import NovelProject, TYPES  # noqa: E402

# 文明6 导入器属于可选的本机数据管线。公开仓库不含 工具/，缺失时相关用例跳过。
_OPTIONAL_TOOLS = ROOT / '工具'
if _OPTIONAL_TOOLS.is_dir():
    sys.path.insert(0, str(_OPTIONAL_TOOLS))
try:
    import import_civ6_tree  # noqa: E402
except ImportError:
    import_civ6_tree = None


def sample_tree():
    return {
        'kind': 'tech',
        'lanes': [{'id': 'era1', 'name': '远古'}, {'id': 'era2', 'name': '古典'}],
        'rows': [{'id': 'tech', 'name': '科技'}],
        'nodes': [
            {'id': 'n1', 'name': '制陶术', 'lane': 'era1', 'row': 'tech', 'col': 0},
            {'id': 'n2', 'name': '写作', 'lane': 'era1', 'row': 'tech', 'col': 1},
        ],
        'edges': [{'id': 'e1', 'from': 'n1', 'to': 'n2', 'kind': 'requires'}],
        'view': {'zoom': 1},
    }


class TreeResourceTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.project = NovelProject(self.tmp.name)

    def tearDown(self):
        self.tmp.cleanup()

    def test_three_tree_types_registered(self):
        for kind in ('tech_tree', 'skill_tree', 'progress_tree'):
            self.assertEqual(TYPES[kind]['view'], 'tree', kind)

    def test_create_writes_midentree_with_envelope(self):
        for kind in ('tech_tree', 'skill_tree', 'progress_tree'):
            doc = self.project.create(kind, '示例' + kind)
            self.assertTrue(doc['path'].endswith('.midentree'))
            raw = json.loads((self.project.root / doc['path']).read_text(encoding='utf-8'))
            self.assertEqual(raw['format'], 'skiman.tree')
            self.assertEqual(raw['version'], 1)
            self.assertEqual(raw['meta']['resourceType'], kind)
            for key in ('lanes', 'rows', 'nodes', 'edges', 'view'):
                self.assertIn(key, raw['tree'])
        self.assertEqual(doc['view'], 'tree')

    def test_validate_accepts_wellformed(self):
        NovelProject.validate_tree(sample_tree())

    def test_validate_rejects_duplicate_node(self):
        tree = sample_tree()
        tree['nodes'].append(dict(tree['nodes'][0]))
        with self.assertRaises(ValueError):
            NovelProject.validate_tree(tree)

    def test_validate_rejects_missing_edge_endpoint(self):
        tree = sample_tree()
        tree['edges'].append({'id': 'e2', 'from': 'n1', 'to': 'n404'})
        with self.assertRaises(ValueError):
            NovelProject.validate_tree(tree)

    def test_validate_rejects_unknown_lane_and_kind(self):
        tree = sample_tree()
        tree['nodes'][0]['lane'] = 'era404'
        with self.assertRaises(ValueError):
            NovelProject.validate_tree(tree)
        tree = sample_tree()
        tree['edges'][0]['kind'] = 'blocks'
        with self.assertRaises(ValueError):
            NovelProject.validate_tree(tree)

    def test_negative_col_allowed(self):
        tree = sample_tree()
        tree['nodes'][0]['col'] = -3
        NovelProject.validate_tree(tree)

    def test_save_rejects_bad_tree(self):
        doc = self.project.create('tech_tree', '校验树')
        broken = sample_tree()
        broken['edges'].append({'id': 'bad', 'from': 'n1', 'to': 'nope'})
        with self.assertRaises(ValueError):
            self.project.save(doc['path'], json.dumps(broken, ensure_ascii=False), doc['revision'])

    def test_diagnostics_report_dangling_definition(self):
        doc = self.project.create('tech_tree', '关联树')
        tree = sample_tree()
        tree['nodes'][0]['entityId'] = 'not-a-real-entry'
        raw = json.loads((self.project.root / doc['path']).read_text(encoding='utf-8'))
        raw['tree'] = tree
        (self.project.root / doc['path']).write_text(json.dumps(raw, ensure_ascii=False, indent=2), encoding='utf-8')
        issues = self.project.diagnostics()
        self.assertTrue(any('树节点引用了失效定义' in i['message'] for i in issues), issues)


class TreeTemplateTest(unittest.TestCase):
    """树模板：全局 `模板/*.midentree` 作为新建树的起始内容。"""

    def setUp(self):
        self.base = Path(tempfile.mkdtemp())
        self.project_dir = self.base / '作品' / '测试书'
        self.project_dir.mkdir(parents=True)
        self.tpl = self.base / '模板'
        self.tpl.mkdir()
        tree = {'kind': 'tech',
                'lanes': [{'id': 'era1', 'name': '远古'}, {'id': 'era2', 'name': '古典'}],
                'rows': [{'id': 'tech', 'name': '科技'}],
                'nodes': [{'id': 'n1', 'name': '制陶术', 'lane': 'era1', 'row': 'tech', 'col': 0},
                          {'id': 'n2', 'name': '写作', 'lane': 'era1', 'row': 'tech', 'col': 1}],
                'edges': [{'id': 'e1', 'from': 'n1', 'to': 'n2', 'kind': 'requires'}],
                'view': {'zoom': 1}}
        (self.tpl / '科技树模板.midentree').write_text(json.dumps({
            'format': 'skiman.tree', 'version': 1,
            'meta': {'id': 'tpl', 'resourceType': 'tech_tree', '标题': '科技树模板',
                     '模板适用': 'tech_tree', '模板分类': '科技树'},
            'tree': tree}, ensure_ascii=False, indent=2), encoding='utf-8')
        self.project = NovelProject(self.project_dir)
        self.project.shared_templates = self.tpl

    def test_tree_template_is_listed(self):
        rows = self.project.templates('tech_tree')
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]['file'], 'tree')
        self.assertEqual(rows[0]['category'], '科技树')

    def test_tree_template_requires_matching_type(self):
        self.assertEqual(self.project.templates('skill_tree'), [])

    def test_create_uses_tree_template(self):
        picked = self.project.templates('tech_tree')[0]
        doc = self.project.create('tech_tree', '我的科技树', None, {'template': picked['path']})
        tree = json.loads(doc['text'])
        self.assertEqual([n['name'] for n in tree['nodes']], ['制陶术', '写作'])
        self.assertEqual(len(tree['edges']), 1)
        raw = json.loads((self.project.root / doc['path']).read_text(encoding='utf-8'))
        self.assertNotEqual(raw['meta']['id'], 'tpl', '新文件要有自己的 id')
        self.assertEqual(raw['meta']['标题'], '我的科技树')
        self.assertEqual(raw['meta']['resourceType'], 'tech_tree')

    def test_tree_template_rejects_bad_file(self):
        (self.tpl / '坏模板.midentree').write_text('{"format":"skiman.tree","version":1,"meta":{"模板适用":"tech_tree"},"tree":{"nodes":[{"id":"a"},{"id":"a"}]}}', encoding='utf-8')
        rows = [r for r in self.project.templates('tech_tree') if r['title'] == '坏模板']
        if rows:
            with self.assertRaises(ValueError):
                self.project.create('tech_tree', '坏树', None, {'template': rows[0]['path']})


@unittest.skipUnless(import_civ6_tree is not None, '缺少本机文明6导入器（工具/ 不在公开仓库内）')
class Civ6ImportTest(unittest.TestCase):
    def test_build_tree_from_fixture(self):
        fixture = {
            'era_order': ['ERA_ANCIENT', 'ERA_CLASSICAL'],
            'era_names': {'ERA_ANCIENT': '远古时代', 'ERA_CLASSICAL': '古典时期'},
            'techs': [
                {'id': 'TECH_POTTERY', 'zh': '制陶术', 'cost': 25, 'era': 'ERA_ANCIENT', 'row': 0, 'prereqs': [], 'desc_zh': '允许收获 [ICON_RESOURCE_Wheat] 小麦。'},
                {'id': 'TECH_WRITING', 'zh': '写作', 'cost': 50, 'era': 'ERA_ANCIENT', 'row': -1, 'prereqs': ['TECH_POTTERY'], 'desc_zh': None},
            ],
            'civics': [{'id': 'CIVIC_CODE', 'zh': '法典', 'cost': 20, 'era': 'ERA_ANCIENT', 'row': 0, 'prereqs': [], 'desc_zh': None}],
        }
        with tempfile.TemporaryDirectory() as tmp:
            source = Path(tmp) / 'civ6.json'
            source.write_text(json.dumps(fixture, ensure_ascii=False), encoding='utf-8')
            document = import_civ6_tree.build_tree(str(source), merged=True, kind='tech_tree', title='测试树')
            tree = document['tree']
            self.assertEqual(document['format'], 'skiman.tree')
            self.assertEqual(len(tree['nodes']), 3)
            self.assertEqual({r['id'] for r in tree['rows']}, {'tech', 'civic'})
            self.assertEqual([l['name'] for l in tree['lanes']], ['远古时代'], '只保留实际用到的阶段列')
            self.assertEqual(len(tree['edges']), 1)
            novel_node = next(n for n in tree['nodes'] if n['id'] == 'TECH_POTTERY')
            self.assertNotIn('ICON_', novel_node['note'])
            NovelProject.validate_tree(tree)

            project_dir = Path(tmp) / '作品' / '导入'
            project_dir.mkdir(parents=True)
            rel = import_civ6_tree.write_into_project(document, str(project_dir), '测试树')
            self.assertTrue((project_dir / rel).is_file())
            with self.assertRaises(FileExistsError):
                import_civ6_tree.write_into_project(document, str(project_dir), '测试树')


if __name__ == '__main__':
    unittest.main()
