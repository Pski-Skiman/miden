# -*- coding: utf-8 -*-
"""MIDEN 元数据目录、资源后缀、回收站及完整工程备份。"""
import json
import shutil
import tempfile
import unittest
from pathlib import Path

from miden.workspace import portable
from miden.workspace import project as PJ
from miden.workspace.project import meta_dir_for
from miden.workspace.resources import (FORMAT_SUFFIX, NovelProject, RESOURCE_SUFFIXES,
                       is_resource_suffix, suffix_kind, suffix_of)
from miden.service.studio import Store

# 后缀种类 -> resources.TYPES 里的资源类型，供新建样例使用。
SAMPLE_TYPE = {'graph': 'relationships', 'map': 'world_map', 'table': 'economy',
               'calculator': 'calculator', 'tree': 'skill_tree'}


class MetaDirLayoutTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)

    def test_new_project_uses_miden(self):
        p = PJ.Project(self.root)
        p.open()
        # Windows 临时目录可能使用 8.3 短名，工程打开后使用解析过的长路径。
        self.assertTrue(p.meta_dir.samefile(self.root/'.miden'))
        self.assertTrue((self.root/'.miden'/'project.json').is_file())

    def test_missing_dirs_default_to_miden_without_creating(self):
        path = meta_dir_for(self.root)
        self.assertEqual(path, self.root/'.miden')
        self.assertFalse(path.exists())

    def test_retired_metadata_directory_is_not_reinitialized(self):
        (self.root / '.novel').mkdir()
        with self.assertRaisesRegex(ValueError, '已停用'):
            PJ.Project(self.root).open()
        self.assertFalse((self.root / '.miden').exists())


class ResourceSuffixTest(unittest.TestCase):
    def test_lookup_is_case_insensitive_and_path_aware(self):
        self.assertEqual(suffix_kind('地图/全球.midenMAP'), 'map')
        self.assertEqual(suffix_kind(Path('地图/全球.MidenMap')), 'map')
        self.assertEqual(suffix_of('.MIDENCALC'), '.midencalc')
        self.assertIsNone(suffix_kind('note.md'))
        self.assertTrue(is_resource_suffix('a.midentree'))
        self.assertTrue({'.md', '.txt'} <= set(RESOURCE_SUFFIXES))

    def test_retired_suffixes_are_not_resources(self):
        for suffix in ('.novelmap', '.novelgraph', '.noveltable', '.novelcalc', '.noveltree'):
            with self.subTest(suffix=suffix):
                self.assertFalse(is_resource_suffix(suffix))


class StructuredSuffixTest(unittest.TestCase):
    """五种专用资源的读写与扫描。"""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.p = NovelProject(Path(self.tmp.name)/'book')
        self.p.root.mkdir()

    def test_all_five_kinds_create_with_new_suffix(self):
        for kind, spec in FORMAT_SUFFIX.items():
            with self.subTest(kind=kind):
                doc = self.p.create(SAMPLE_TYPE[kind], '样例-' + kind)
                self.assertTrue(doc['path'].endswith(spec['suffix']), doc['path'])
                raw = json.loads((self.p.root/doc['path']).read_text(encoding='utf-8'))
                self.assertEqual(raw['format'], spec['format'])
                self.assertEqual(raw['version'], 1)
                self.assertEqual(raw['meta']['resourceType'], SAMPLE_TYPE[kind])

    def test_uppercase_suffix_is_not_dropped(self):
        doc = self.p.create('relationships', '大写样例')
        created = self.p.root/doc['path']
        loud = created.with_suffix('.midenGRAPH')
        shutil.move(str(created), str(loud))
        rel = loud.relative_to(self.p.root).as_posix()
        self.assertEqual(self.p.document(rel)['resourceType'], 'relationships')
        self.assertIn(rel, [p.relative_to(self.p.root).as_posix() for p in self.p.files()])


class TrashPrefixTest(unittest.TestCase):
    def test_restore_accepts_miden_trash_prefix(self):
        with tempfile.TemporaryDirectory() as tmp:
            project = NovelProject(Path(tmp) / 'book')
            project.root.mkdir()
            project.open()
            doc = project.create('note', '资料')
            moved = project.delete_doc(doc['path'], dry=False)['movedTo']
            self.assertTrue(moved.startswith('.miden/trash/'), moved)
            project.restore_doc(moved)
            self.assertTrue((project.root / doc['path']).is_file())


class PortableIdentityTest(unittest.TestCase):
    """完整工程备份恢复到独立身份。"""

    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.store = Store(Path(self.temp.name)/'workspace')

    def test_new_project_backup_restores_with_fresh_identity(self):
        self.store.new_book('新工程')
        p = self.store.workspace({'book': '新工程'})
        doc = p.create('chapter', '第一章')
        p.save(doc['path'], '新正文', doc['revision'])
        ident = p.open()['projectId']
        archive = portable.snapshot(self.store, {'book': '新工程'})
        result = portable.restore(self.store, '恢复新工程', archive)
        restored = self.store.workspace({'book': result['name']})
        self.assertNotEqual(restored.open()['projectId'], ident)
        self.assertTrue((restored.root/'.miden'/'project.json').is_file())
        self.assertEqual(restored.read_doc(doc['path'])['text'], '新正文')

if __name__ == '__main__':
    unittest.main()
