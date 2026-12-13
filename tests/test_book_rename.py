"""真实临时书架上的身份、索引、恢复和失败回滚。"""
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from miden.service import book_rename
from miden.service.store import Store
from miden.util import Conflict
from miden.workspace import recycle


class BookRenameTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.store = Store(Path(tmp.name))
        self.old, self.new = '海_01', '行舟'
        self.store.new_book(self.old)
        self.project = self.store.workspace({'book': self.old})
        self.root = self.project.root
        self.preview = book_rename.preview(self.store, self.old)

    def rename(self, **changes):
        return book_rename.rename(self.store, {**self.preview, 'title': self.new, **changes})

    def test_reopen_and_restore(self):
        store = self.store
        ch = store.new_chapter(self.old, '夜航')
        store.write_chapter(self.old, 1, '夜航', '月光下的渡口', ch['revision'])
        path = '04_正文/第001章_夜航.md'
        doc = self.project.document(path)
        note = store.write_note({'title': '渡口', 'book': self.old, 'text': '码头'})
        store.link(self.old, note['id'], 1)
        store.link(self.old, note['id'])
        store.index_existing()
        deleted = self.project.create('setting', '待恢复')
        request = dict(kind='resource', book=self.old, path=deleted['path'])
        record = recycle.remove(store, {**request, **recycle.preview(store, request)})
        before = store.history(self.old, 1)
        result = self.rename()
        self.assertFalse(self.root.exists())
        reopened = Store(store.base)
        project = reopened.workspace({'book': self.new})
        self.assertEqual(project.open()['name'], self.new)
        self.assertEqual(project.open()['projectId'], self.preview['projectId'])
        self.assertEqual(result['root'], str(project.root))
        self.assertEqual(project.document(path)['docId'], doc['docId'])
        self.assertEqual(reopened.chapter(self.new, 1)['text'], '月光下的渡口')
        self.assertEqual(reopened.history(self.new, 1), before)
        self.assertTrue(before)
        self.assertEqual(reopened.note(note['id'])['book'], self.new)
        self.assertEqual(reopened.note(note['id'])['text'], '码头')
        with reopened.connect() as db:
            for table in ('events', 'notes', 'chapter_notes', 'book_notes'):
                self.assertEqual({r[0] for r in db.execute(f'SELECT book FROM {table}')}, {self.new})
        recycle.restore(reopened, record['id'])
        self.assertTrue((project.root / deleted['path']).exists())
        self.assertFalse(self.root.exists())

    def test_reject_invalid_or_stale_targets(self):
        for value in ('', '../外面', 'D:/绝对路径', 'a/b', 'CON', self.old):
            with self.subTest(value=value), self.assertRaises(ValueError):
                self.rename(title=value)
        for key in ('token', 'projectId'):
            with self.assertRaises(Conflict):
                self.rename(**{key: '过时'})
        self.store.new_book(self.new)
        with self.assertRaises(Conflict):
            self.rename()
        target = dict(kind='book', book=self.new)
        recycle.remove(self.store, {**target, **recycle.preview(self.store, target)})
        with self.assertRaises(Conflict):
            self.rename()
        self.assertTrue(self.root.is_dir())

    def test_note_paths_use_both_separators(self):
        note = self.store.write_note({'title': '码头', 'book': self.old, 'text': '笔记'})
        src = self.store.base / note['path']
        dst = src.with_name('新名称.md')
        with self.store.connect() as db:
            db.execute('UPDATE notes SET path=? WHERE id=?', (note['path'].replace('/', '\\'), note['id']))
        src.rename(dst)
        self.store.relocate_notes(src, dst)
        self.assertEqual(self.store.note(note['id'])['text'], '笔记')
        target = dst.parent.with_name('新资料')
        dst.parent.rename(target)
        self.store.relocate_notes(dst.parent, target, folder=True)
        self.assertEqual(self.store.note(note['id'])['text'], '笔记')

    def test_failure_restores_original(self):
        note = self.store.write_note({'title': '保留', 'book': self.old, 'text': '原始记录'})
        original = (self.root / '.miden/project.json').read_bytes()
        real = Path.rename

        def fail_final_step(path, target):
            if path == self.root:
                raise PermissionError('模拟文件夹被占用')
            return real(path, target)

        with patch.object(Path, 'rename', fail_final_step), self.assertRaises(PermissionError):
            self.rename()
        self.assertEqual((self.root / '.miden/project.json').read_bytes(), original)
        self.assertEqual(self.store.note(note['id'])['book'], self.old)
        self.assertFalse(self.store.book(self.new).exists())

    def test_changed_metadata_and_broken_metadata(self):
        meta = self.root / '.miden/project.json'
        payload = json.loads(meta.read_bytes())
        meta.write_text(json.dumps(dict(payload, name='外部修改')), encoding='utf-8')
        with self.assertRaises(Conflict):
            self.rename()
        meta.write_text('{', encoding='utf-8')
        with self.assertRaises(ValueError):
            self.rename()
        self.assertEqual(meta.read_text(encoding='utf-8'), '{')
