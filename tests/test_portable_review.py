import io
import json
import tempfile
import unittest
import zipfile
from pathlib import Path

from miden.service.studio import Store
from miden.workspace.resources import ResourceConflict
from miden.workspace import portable
from miden.workspace import writing_state


class PortableReviewTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.store = Store(Path(self.temp.name)/'workspace')
        self.store.new_book('源工程')
        self.project = self.store.workspace({'book': '源工程'})

    def test_comments_version_and_portable_restoration(self):
        doc = self.project.create('chapter', '测试章')
        doc = self.project.save(doc['path'], '甲😀乙\n正文。', doc['revision'])
        before = writing_state.read(self.project)
        after = writing_state.update(self.project, dict(action='add', revision=before['revision'],
            path=doc['path'], documentRevision=doc['revision'], start=1, end=3, quote='😀', comment='保留表情'))
        self.assertEqual(after['comments'][0]['quote'], '😀')
        with self.assertRaises(ResourceConflict):
            writing_state.update(self.project, dict(action='delete', id=after['comments'][0]['id'], revision=before['revision']))
        note = self.store.write_note(dict(title='关联资料', kind='人物', book='源工程', aliases=[], text='资料原文', status='待核对'))
        self.store.annotate(dict(id=note['id'], revision=note['revision'], start=0, end=2, quote='资料', comment='测试批注'))
        (self.project.root/'ai-api-key.txt').write_text('fixture-no-real-key', encoding='utf-8')
        (self.project.root/'deepseek.dpapi').write_bytes(b'fixture')
        archive = portable.snapshot(self.store, {'book': '源工程'})
        with zipfile.ZipFile(io.BytesIO(archive)) as bundle:
            self.assertNotIn('project/ai-api-key.txt', bundle.namelist())
            self.assertNotIn('project/deepseek.dpapi', bundle.namelist())
        result = portable.restore(self.store, '恢复工程', archive)
        restored = self.store.workspace({'book': result['name']})
        self.assertEqual(restored.document(doc['path'])['text'], doc['text'])
        self.assertEqual(writing_state.read(restored)['comments'], after['comments'])
        with self.store.connect() as db:
            notes = list(db.execute('SELECT id FROM notes WHERE book=?', ('恢复工程',)))
            self.assertEqual(len(notes), 1)
            self.assertEqual(db.execute('SELECT comment FROM annotations WHERE note=?', (notes[0]['id'],)).fetchone()[0], '测试批注')
        with self.assertRaises(FileExistsError):
            portable.restore(self.store, '恢复工程', archive)
        reopened = Store(self.store.base)
        with reopened.connect() as db:
            restored_note = db.execute('SELECT id FROM notes WHERE book=?', ('恢复工程',)).fetchone()
            self.assertIsNotNone(restored_note)
            self.assertEqual(db.execute('SELECT comment FROM annotations WHERE note=?', (restored_note['id'],)).fetchone()[0], '测试批注')

    def test_malicious_archives_and_external_root(self):
        for filename in ('project/../outside.md', 'project/C:/bad.md', 'project/CON.md', 'project/a\\b.md'):
            output = io.BytesIO()
            with zipfile.ZipFile(output, 'w') as bundle:
                bundle.writestr('manifest.json', json.dumps({'format': portable.FORMAT, 'version': 1}))
                bundle.writestr(filename, 'invalid')
            archive = output.getvalue()
            if '\\' in filename:
                # Windows ZipInfo normalizes separators while writing; inject raw archive headers.
                archive = archive.replace(filename.replace('\\', '/').encode(), filename.encode())
            with self.assertRaises(ValueError, msg=filename):
                portable.restore(self.store, '未创建', archive)
            self.assertFalse((self.store.books_root/'未创建').exists())
        external = Path(self.temp.name)/'文件夹工程'
        external.mkdir()
        (external/'正文.md').write_text('外部原文', encoding='utf-8')
        archive = portable.snapshot(self.store, {'root': str(external)})
        portable.restore(self.store, '外部恢复', archive)
        self.assertEqual((self.store.books_root/'外部恢复/正文.md').read_text(encoding='utf-8'), '外部原文')

    def test_progress_is_project_scoped(self):
        writing_state.record_progress(self.project, 12)
        writing_state.record_progress(self.project, -3)
        self.assertEqual(writing_state.progress(self.project)['net'], 9)
        self.store.new_book('其他工程')
        self.assertEqual(writing_state.progress(self.store.workspace({'book': '其他工程'}))['net'], 0)
