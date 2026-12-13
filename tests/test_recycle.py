import json
import tempfile
import unittest
from pathlib import Path
from miden.service.studio import Store
from miden.workspace.resources import ResourceConflict
from miden.workspace import recycle


class RecycleTests(unittest.TestCase):
    def test_purge_requires_confirmation_and_unchanged_bucket(self):
        doc=self.p.create('markdown','待清理');record=self.remove(dict(kind='resource',book='甲',path=doc['path']))
        preview=recycle.purge_preview(self.store,record['id'])
        with self.assertRaises(ValueError):recycle.purge(self.store,dict(id=record['id'],token=preview['token']))
        (Path(preview['bucket'])/'extra.txt').write_text('变化',encoding='utf-8')
        with self.assertRaises(ResourceConflict):recycle.purge(self.store,dict(id=record['id'],token=preview['token'],confirmation='永久删除'))
        preview=recycle.purge_preview(self.store,record['id'])
        result=recycle.purge(self.store,dict(id=record['id'],token=preview['token'],confirmation='永久删除'))
        self.assertTrue(result['purged']);self.assertFalse(Path(preview['bucket']).exists())
        self.assertEqual(recycle.records(self.store),[])

    def test_purge_rejects_escape_and_forged_payload(self):
        for ident in ['..','../x','',None]:
            with self.assertRaises(ValueError):recycle.purge_preview(self.store,ident)
        doc=self.p.create('markdown','未动');record=self.remove(dict(kind='resource',book='甲',path=doc['path']))
        path=recycle.registry(self.store)/(record['id']+'.json');record['payload']=str(self.p.root)
        path.write_text(json.dumps(record),encoding='utf-8')
        with self.assertRaises(ValueError):recycle.purge_preview(self.store,record['id'])
        self.assertTrue(self.p.root.exists())

    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.addCleanup(self.tmp.cleanup)
        self.store=Store(Path(self.tmp.name)/'workspace',Path(self.tmp.name)/'sources')
        self.store.new_book('甲');self.p=self.store.workspace({'book':'甲'})

    def remove(self,request):
        preview=recycle.preview(self.store,request)
        return recycle.remove(self.store,dict(request,token=preview['token']))

    def test_folder_restore_preserves_files_and_db(self):
        doc=self.p.create('calculator','公式',parent='子目录')
        req=dict(kind='resource',book='甲',path='子目录')
        record=self.remove(req);self.assertFalse((self.p.root/'子目录').exists())
        self.assertTrue((Path(record['payload']).parents[1]/'studio-before.sqlite3').exists())
        recycle.restore(self.store,record['id']);self.assertEqual(self.p.document(doc['path'])['docId'],doc['docId'])
        self.assertEqual(recycle.records(self.store),[])

    def test_preview_change_blocks_delete(self):
        doc=self.p.create('markdown','一');req=dict(kind='resource',book='甲',path=doc['path']);preview=recycle.preview(self.store,req)
        self.p.save(doc['path'],'changed',doc['revision'])
        with self.assertRaises(ResourceConflict):recycle.remove(self.store,dict(req,token=preview['token']))
        self.assertTrue((self.p.root/doc['path']).exists())

    def test_book_restore_and_name_reservation(self):
        doc=self.p.create('chapter','正文');record=self.remove(dict(kind='book',book='甲'))
        self.assertEqual(self.store.books(),[])
        with self.assertRaises(ValueError):self.store.new_book('甲')
        recycle.restore(self.store,record['id']);self.assertEqual(self.store.books()[0]['name'],'甲')
        self.assertTrue((self.p.root/doc['path']).is_file())

    def test_reject_root_escape_and_restore_collision(self):
        for rel in ['', '.', '../', '../../工具', '子目录/..']:
            with self.subTest(rel=rel),self.assertRaises(ValueError):recycle.preview(self.store,dict(kind='resource',book='甲',path=rel))
        doc=self.p.create('markdown','同名');record=self.remove(dict(kind='resource',book='甲',path=doc['path']))
        (self.p.root/doc['path']).write_text('new',encoding='utf-8')
        with self.assertRaises(FileExistsError):recycle.restore(self.store,record['id'])
        self.assertTrue(Path(record['payload']).exists())

    def test_deleted_note_disappears_and_returns_with_annotations(self):
        note=self.store.write_note(dict(title='人物甲',kind='人物',book='甲',aliases=[],status='候选',text='保留批注'))
        with self.store.connect() as db:
            db.execute('INSERT INTO annotations VALUES (?,?,?,?,?,?,?)',('annotation',note['id'],note['revision'],0,2,'保留','不能丢失'))
        record=self.remove(dict(kind='note',id=note['id']))
        self.assertNotIn(note['id'],[n['id'] for n in self.store.notes('甲',usable=True)])
        recycle.restore(self.store,record['id'])
        self.assertIn(note['id'],[n['id'] for n in self.store.notes('甲',usable=True)])
        self.assertEqual(self.store.note(note['id'])['annotations'][0]['comment'],'不能丢失')
