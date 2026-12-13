import copy
import hashlib
import json
import tempfile
import threading
import unittest
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from miden.service.studio import Store, StudioHTTPServer, make_handler
from miden.workspace.resources import ResourceConflict, atomic
from miden.compat import mobile_exchange as exchange
from miden.compat import mobile_workspace as mobile


class FullMobileTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(); self.addCleanup(self.tmp.cleanup)
        base = Path(self.tmp.name)
        self.desktop = Store(base/'desktop', base/'sources')
        self.phone = Store(base/'phone', base/'empty')
        self.desktop.new_book('合成测试小说')
        self.project = self.desktop.workspace({'book':'合成测试小说'})
        self.chapter = self.project.create('chapter','出发',params={'no':1})
        self.person = self.project.create('character','旅人')
        path = self.project.path(self.person['path'])
        atomic(path, self.project.read_raw(path).replace('---\n','---\n未知作者字段: 保留\n',1))
        self.packet = exchange.export_project(self.project, full_text=True)

    def imported(self):
        mobile.import_project(self.phone, self.packet)
        return self.phone.workspace({'book':'合成测试小说'})

    def test_real_project_roundtrip_with_reference_edit_and_new_chapter(self):
        project = self.imported()
        self.assertEqual(project.open()['projectId'],self.packet['projectId'])
        self.assertEqual([d['docId'] for d in self.packet['documents']],
                         [project.document(d['path'])['docId'] for d in self.packet['documents']])
        for doc in self.packet['documents']:
            self.assertEqual(project.read_raw(project.path(doc['path'])),doc['source'])
        for doc in [self.chapter,self.person]:
            current = project.document(doc['path'])
            project.save(doc['path'],'手机编辑：'+doc['title'],current['revision'])
        new = project.create('chapter','手机新章',params={'no':2,'initialText':'新章内容'})
        changes = mobile.export_changes(project)
        self.assertEqual(changes['unsupported'],[])
        preview = exchange.prepare(self.project,changes['packet'])
        self.assertEqual(preview['counts']['update'],2)
        self.assertEqual(preview['counts']['create'],1)
        self.assertTrue(exchange.apply(self.project,changes['packet'],preview['token'])['ok'])
        self.assertIn('未知作者字段: 保留',self.project.read_raw(self.project.path(self.person['path'])))
        self.assertIn(new['docId'],[n.get('docId') for n in self.project.tree()])
        self.assertEqual(exchange.prepare(self.project,changes['packet'])['counts']['already-applied'],3)

    def test_duplicate_import_does_not_replace_local_edit(self):
        project=self.imported();doc=project.document(self.chapter['path'])
        project.save(doc['path'],'不要覆盖',doc['revision'])
        with self.assertRaises(ValueError):mobile.import_project(self.phone,self.packet)
        self.assertEqual(project.document(doc['path'])['text'],'不要覆盖')

    def test_invalid_packets_write_no_published_book(self):
        for case in ('path','hash','id','duplicate','type'):
            packet=copy.deepcopy(self.packet);doc=packet['documents'][0]
            if case=='path':doc['path']='../outside.md'
            if case=='hash':doc['source']='篡改'
            if case=='id':doc['docId']='bad'
            if case=='duplicate':packet['documents'].append(doc)
            if case=='type':doc['resourceType']='character'
            with self.subTest(case=case),self.assertRaises(ValueError):mobile.import_project(self.phone,packet)
            self.assertFalse((self.phone.books_root/self.packet['name']).exists())

    def test_conflict_preserves_both_sides(self):
        project=self.imported();doc=project.document(self.chapter['path'])
        project.save(doc['path'],'手机稿',doc['revision'])
        self.project.save(doc['path'],'电脑稿',self.project.document(doc['path'])['revision'])
        packet=mobile.export_changes(project)['packet'];preview=exchange.prepare(self.project,packet)
        self.assertEqual(preview['counts']['conflict'],1)
        with self.assertRaises(ResourceConflict):exchange.apply(self.project,packet,preview['token'])
        self.assertEqual(project.document(doc['path'])['text'],'手机稿')
        self.assertEqual(self.project.document(doc['path'])['text'],'电脑稿')

    def test_unsynced_metadata_and_new_resources_are_reported(self):
        project=self.imported();doc=project.document(self.person['path'])
        project.save(doc['path'],'修改正文',doc['revision'],{'年龄':'19'})
        project.create('outline','新大纲')
        result=mobile.export_changes(project)
        self.assertEqual(len(result['unsupported']),2)
        self.assertEqual(len(result['packet']['documents']),1)

    def test_localhost_requires_cookie_including_assets(self):
        self.phone.android_session='test-session'
        server=StudioHTTPServer(('127.0.0.1',0),make_handler(self.phone,'token'))
        thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start()
        self.addCleanup(server.server_close);self.addCleanup(server.shutdown)
        base=f'http://127.0.0.1:{server.server_port}'
        for path in ('/api/bootstrap','/','/assets/ui/lantern.png'):
            with self.assertRaises(HTTPError) as error:urlopen(base+path)
            self.assertEqual(error.exception.code,403)
            with urlopen(Request(base+path,headers={'Cookie':'miden_session=test-session'})) as result:
                self.assertEqual(result.status,200)
        with self.assertRaises(PermissionError):self.phone.workspace({'root':str(self.desktop.books_root/self.packet['name'])})


if __name__=='__main__': unittest.main()
