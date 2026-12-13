import copy
import errno
import json
import socket
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from miden.service.studio import Store
from miden.workspace.resources import ResourceConflict
from miden.compat import lan_sync as L
from miden.compat import sync_files as F

HTTP_SERVER_BIND=L.ThreadingHTTPServer.server_bind


class LANSyncTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.addCleanup(self.tmp.cleanup)
        root=Path(self.tmp.name)
        self.desktop=Store(root/'desktop',root/'sources');self.phone=Store(root/'phone',root/'empty')
        self.desktop.new_book('局域网合成小说');self.project=self.desktop.workspace({'book':'局域网合成小说'})
        self.doc=self.project.create('chapter','第一章',params={'no':1,'initialText':'出发。'})
        self.character=self.project.create('character','人物档案')
        self.host=L.Sync(self.desktop);self.client=L.Sync(self.phone)
        self.host.start({'book':'局域网合成小说'},port=0,bind='127.0.0.1');self.addCleanup(self.host.stop)
        paired=self.client.connect(self.host.pairing('127.0.0.1'))
        self.peer=paired['id'];self.ident=self.project.open()['projectId']

    def sync(self,choices=None):
        preview=self.client.client_preview(self.peer,self.ident,choices)
        self.assertEqual(preview['conflicts'],[],preview)
        return self.client.client_commit(preview['plan'])

    def test_default_port_unavailable_repair_preserves_device_and_sync(self):
        self.host.stop()
        with socket.socket() as occupied:
            occupied.bind(('127.0.0.1',0))
            occupied.listen()
            with patch.object(L,'SYNC_FALLBACK_PORT',occupied.getsockname()[1]), patch.object(
                L.ThreadingHTTPServer,'server_bind',autospec=True,side_effect=self.bind_without_default
            ):
                status=self.host.start({'book':'局域网合成小说'},bind='127.0.0.1')
        self.assertNotEqual(status['port'],L.SYNC_PORT)
        self.assertEqual(self.client.connect(self.host.pairing('127.0.0.1'))['id'],self.peer)
        self.sync()
        self.assertEqual(self.local().document(self.doc['path'])['text'],'出发。')

    @staticmethod
    def bind_without_default(server):
        if server.server_address[1]==L.SYNC_PORT:
            raise PermissionError(errno.EACCES,'reserved test port')
        HTTP_SERVER_BIND(server)

    def local(self):return self.client.find_local(self.ident)
    def edit(self,project,doc,text,metadata=None):
        current=project.document(doc['path']);project.save(doc['path'],text,current['revision'],metadata)

    def test_download_edit_attributes_new_reference_and_repeat(self):
        self.assertTrue(self.sync()['ok']);local=self.local()
        self.assertEqual(local.document(self.doc['path'])['text'],'出发。')
        self.edit(local,self.doc,'手机续写。')
        self.edit(local,self.character,'手机人物资料',{'年龄':'19'})
        new=local.create('setting','新世界设定')
        self.sync()
        self.assertEqual(self.project.document(self.doc['path'])['text'],'手机续写。')
        self.assertEqual(self.project.document(self.character['path'])['meta']['年龄'],'19')
        self.assertEqual(self.project.document(new['path'])['docId'],new['docId'])
        preview=self.client.client_preview(self.peer,self.ident)
        self.assertEqual(preview['counts']['upload'],0);self.assertEqual(preview['counts']['download'],0)

    def test_conflict_preview_and_explicit_resolution(self):
        self.sync();self.edit(self.local(),self.doc,'手机稿');self.edit(self.project,self.doc,'电脑稿')
        result=self.client.client_preview(self.peer,self.ident)
        self.assertIn(self.doc['path'],result['conflicts'])
        with self.assertRaises(ResourceConflict):self.client.client_commit(result['plan'])
        self.assertEqual(self.project.document(self.doc['path'])['text'],'电脑稿')
        self.sync({self.doc['path']:'phone'})
        self.assertEqual(self.project.document(self.doc['path'])['text'],'手机稿')
        self.assertTrue(list((self.desktop.tools/'sync/backups').glob('*.json')))

    def test_preview_cas_and_lost_reply_replay(self):
        self.sync();self.edit(self.local(),self.doc,'接续稿')
        preview=self.client.client_preview(self.peer,self.ident)
        self.edit(self.project,self.doc,'预览后电脑改动')
        with self.assertRaises(ResourceConflict):self.client.client_commit(preview['plan'])
        self.edit(self.project,self.doc,'出发。')
        preview=self.client.client_preview(self.peer,self.ident)
        actual=L.request
        def lost(peer,route,body):
            result=actual(peer,route,body)
            if route=='/commit':raise ValueError('模拟连接在电脑提交后中断')
            return result
        with patch.object(L,'request',side_effect=lost),self.assertRaises(ValueError):self.client.client_commit(preview['plan'])
        self.assertEqual(self.project.document(self.doc['path'])['text'],'接续稿')
        self.assertTrue(self.client.client_commit(preview['plan'])['ok'])
        self.assertEqual(self.local().document(self.doc['path'])['text'],'接续稿')

    def test_local_cas_deletion_and_recovery(self):
        self.sync();local=self.local();preview=self.client.client_preview(self.peer,self.ident)
        self.edit(local,self.doc,'预览后手机改动')
        with self.assertRaises(ResourceConflict):self.client.client_commit(preview['plan'])
        self.sync()
        # Simulate authored removal. Sync must keep recoverable old bytes.
        target=local.path(self.character['path']);raw=target.read_bytes();target.unlink()
        self.sync();self.assertFalse(self.project.path(self.character['path']).exists())
        self.assertEqual(self.host.objects.get(F.digest(raw)),raw)
        self.assertTrue(self.host.restore('局域网合成小说')['ok'])
        self.assertEqual(self.project.path(self.character['path']).read_bytes(),raw)

    def test_security_scoping_pin_revocation_and_qr(self):
        # A consumed ticket cannot be used to pair another device.
        self.host.start({'book':'局域网合成小说'},port=0)
        code=self.host.pairing('127.0.0.1');self.assertIn(b'<svg',self.host.qr('127.0.0.1'))
        self.client.connect(code)
        with self.assertRaises(PermissionError):self.client.connect(code)
        peer=copy.deepcopy(self.client.peer(self.peer));peer['pin']='0'*64
        with self.assertRaises(PermissionError):L.request(peer,'/projects',{})
        with self.assertRaises(PermissionError):L.request(self.client.peer(self.peer),'/manifest',{'projectId':'not-shared-project'})
        F.write_bytes(self.host.root/'clients.json',b'{}')
        with self.assertRaises(PermissionError):L.request(self.client.peer(self.peer),'/projects',{})
        for path in ('../outside.md','.miden/history/foo.json','ai-api-key.txt','vendor-api-key.txt','a/../../b.md','a\\b.md','CON.md'):
            with self.subTest(path=path),self.assertRaises(ValueError):F.safe_path(path)

    def test_phone_created_book_can_join_desktop_with_explicit_host_option(self):
        self.phone.new_book('手机开写的新书')
        phone=self.phone.workspace({'book':'手机开写的新书'})
        chapter=phone.create('chapter','手机初稿',params={'no':1,'initialText':'不需要先到电脑上建书。'})
        ident=phone.open()['projectId']
        with self.assertRaises(PermissionError):self.client.client_preview(self.peer,ident)
        self.host.allow_new=True
        preview=self.client.client_preview(self.peer,ident)
        result=self.client.client_commit(preview['plan']);self.assertTrue(result['ok'])
        desktop=self.host.find_local(ident)
        self.assertIsNotNone(desktop)
        self.assertEqual(desktop.document(chapter['path'])['docId'],chapter['docId'])
        self.edit(desktop,chapter,'电脑接着写')
        preview=self.client.client_preview(self.peer,ident)
        self.client.client_commit(preview['plan'])
        self.assertEqual(phone.document(chapter['path'])['text'],'电脑接着写')

    def test_rescan_keeps_identity_baseline_and_empty_desktop_can_receive(self):
        self.sync();self.edit(self.local(),self.doc,'换网络后继续写')
        self.host.start({'book':'局域网合成小说'},port=0)
        paired=self.client.connect(self.host.pairing('127.0.0.1'))
        self.assertEqual(paired['id'],self.peer)
        self.sync();self.assertEqual(self.project.document(self.doc['path'])['text'],'换网络后继续写')
        self.host.stop()
        data=self.host.start({},port=0,bind='127.0.0.1',allow_new=True)
        self.assertTrue(data['running']);self.assertEqual(data['projects'],[])

    def test_corrupt_upload_and_invalid_identity_do_not_publish(self):
        self.sync();self.edit(self.local(),self.doc,'待上传内容')
        preview=self.client.client_preview(self.peer,self.ident)
        entry=self.client.client_plans[preview['plan']]
        values=self.client.objects.export(entry['upload']);key=next(iter(values));values[key]='ZmFrZQ=='
        with self.assertRaises(ValueError):L.request(self.client.peer(self.peer),'/commit',{'projectId':self.ident,'token':entry['remoteToken'],'objects':values})
        self.assertEqual(self.project.document(self.doc['path'])['text'],'出发。')
        before=F.snapshot(self.project,self.host.objects);after=dict(before)
        meta_key=next(path for path in after if path.endswith('/project.json'))
        meta=json.loads(self.host.objects.get(after[meta_key]));meta['projectId']='different-project'
        after[meta_key]=self.host.objects.put(F.encode(meta))
        with self.assertRaises(ValueError):F.apply(self.project,before,after,self.host.objects,self.desktop,'bad-identity')
        self.assertEqual(F.snapshot(self.project,self.host.objects),before)

    def test_concurrent_move_and_edit_cannot_duplicate_identity(self):
        self.sync()
        original=self.doc['path'];moved=str(Path(original).parent/'第001章_电脑改名.md').replace('\\','/')
        self.project.rename(original,moved,dry=False)
        self.edit(self.local(),self.doc,'改名前手机的修改')
        preview=self.client.client_preview(self.peer,self.ident,{original:'phone'})
        with self.assertRaises(ValueError):self.client.client_commit(preview['plan'])
        self.assertEqual(self.project.document(moved)['text'],'出发。')
        self.assertEqual(self.local().document(original)['text'],'改名前手机的修改')


class CertificateRuntimeTests(unittest.TestCase):
    def test_launcher_without_openssl_on_path_and_restart_keeps_pin(self):
        with tempfile.TemporaryDirectory() as temporary:
            root=Path(temporary);store=Store(root/'desktop',root/'sources')
            host=L.Sync(store);self.addCleanup(host.stop)
            # The user's project venv/Pythonw has no OpenSSL on PATH.
            with patch.dict(L.os.environ,{'PATH':''}):
                host.start({},port=0,bind='127.0.0.1',allow_new=True)
            phone=L.Sync(Store(root/'phone',root/'empty'))
            self.assertIn('id',phone.connect(host.pairing('127.0.0.1')))
            pin=host.pin;before=(host.root/'private.key').read_bytes();host.stop()
            # Paired phones pin this certificate; restarting must not regenerate it.
            with patch.object(L,'openssl_executable',side_effect=AssertionError('must reuse certificate')):
                host.start({},port=0,bind='127.0.0.1',allow_new=True)
            self.assertEqual(host.pin,pin)
            self.assertEqual((host.root/'private.key').read_bytes(),before)


if __name__=='__main__':unittest.main()
