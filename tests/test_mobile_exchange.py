import copy,json,subprocess,tempfile,unittest
from unittest.mock import patch
from pathlib import Path
from miden.service.studio import Store
from miden.workspace.resources import atomic,ResourceConflict
from miden.compat import mobile_exchange as exchange

# 手机端交换用例需要 app/mobile/web 下的 JS 模型；该目录暂不包含在公开仓库。
MOBILE_WEB = Path(__file__).resolve().parents[1] / 'app' / 'mobile' / 'web' / 'model.js'
MOBILE_AVAILABLE = MOBILE_WEB.is_file()


@unittest.skipUnless(MOBILE_AVAILABLE, '安卓端 app/mobile 不在公开仓库内')
class MobileExchangeTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory();self.addCleanup(self.temp.cleanup)
        self.store=Store(Path(self.temp.name)/'workspace',Path(self.temp.name)/'sources')
        self.store.new_book('测试书');self.project=self.store.workspace({'book':'测试书'})
        self.doc=self.project.create('chapter','第一章',params={'no':1})
        self.ref=self.project.create('character','角色资料')
        self.map=self.project.create('world_map','地图')
        self.map_raw=(self.project.root/self.map['path']).read_bytes()

    def phone(self,packet,edit=True):
        script="""import {emptyLibrary,addChapter} from './app/mobile/web/model.js';
import {fromDesktop,toDesktop} from './app/mobile/web/exchange.js';
let raw='';for await(const chunk of process.stdin)raw+=chunk;
const imported=fromDesktop(emptyLibrary(),JSON.parse(raw));const book=imported.library.books[0];
if(process.argv[1]==='edit'){book.chapters[0].text='手机续写正文';addChapter(book,'手机新章','12345678-1234-1234-1234-123456789abc').text='新章原文';}
console.log(JSON.stringify({book,packet:toDesktop(book)}));"""
        r=subprocess.run(['node','--input-type=module','-e',script,'edit' if edit else 'none'],input=json.dumps(packet,ensure_ascii=False),text=True,encoding='utf-8',capture_output=True,cwd=Path(__file__).resolve().parents[1])
        self.assertEqual(r.returncode,0,r.stderr);return json.loads(r.stdout)

    def test_actual_mobile_model_roundtrip_and_repeat(self):
        path=self.project.root/self.doc['path'];raw=path.read_text(encoding='utf-8');raw=raw.replace('---\n','---\n未知字段: 保留\n',1);atomic(path,raw)
        packet=exchange.export_project(self.project);phone=self.phone(packet)
        self.assertEqual(phone['book']['projectId'],packet['projectId'])
        self.assertEqual(phone['book']['chapters'][0]['docId'],self.doc['docId'])
        self.assertIn(self.ref['docId'],[r['docId'] for r in phone['book']['references']])
        preview=exchange.prepare(self.project,phone['packet']);self.assertEqual(preview['counts']['update'],1);self.assertEqual(preview['counts']['create'],1)
        applied=exchange.apply(self.project,phone['packet'],preview['token']);self.assertTrue(applied['ok'],applied)
        self.assertIn('未知字段: 保留',path.read_text(encoding='utf-8'))
        self.assertEqual(self.project.document(self.doc['path'])['text'],'手机续写正文')
        again=exchange.prepare(self.project,phone['packet']);self.assertEqual(again['counts']['already-applied'],2)
        self.assertEqual(len(exchange.apply(self.project,phone['packet'],again['token'])['applied']),0)
        self.assertEqual((self.project.root/self.map['path']).read_bytes(),self.map_raw)
        refreshed=exchange.export_project(self.project);new_phone=self.phone(refreshed,False)
        self.assertEqual(len(new_phone['book']['chapters']),2)
        self.assertEqual(new_phone['packet']['documents'],[])

    def test_conflicts_and_preview_changes_do_not_overwrite(self):
        packet=exchange.export_project(self.project);changes=self.phone(packet)['packet'];preview=exchange.prepare(self.project,changes)
        self.project.save(self.doc['path'],'电脑继续修改',self.project.document(self.doc['path'])['revision'])
        with self.assertRaises(ResourceConflict):exchange.apply(self.project,changes,preview['token'])
        conflict=exchange.prepare(self.project,changes);self.assertEqual(conflict['counts']['conflict'],1)
        self.assertEqual(conflict['items'][0]['comparison']['desktop'],'电脑继续修改')
        with self.assertRaises(ResourceConflict):exchange.apply(self.project,changes,conflict['token'])
        self.assertEqual(self.project.document(self.doc['path'])['text'],'电脑继续修改')

    def test_objects_deduplicate_and_corruption_blocks_apply(self):
        first=exchange.export_project(self.project)
        before=list((self.project.meta_dir/'mobile-objects').rglob('*.gz'))
        exchange.export_project(self.project)
        self.assertEqual(len(before),len(list((self.project.meta_dir/'mobile-objects').rglob('*.gz'))))
        session=json.loads((self.project.meta_dir/'mobile-sessions'/(first['transferId']+'.json')).read_text(encoding='utf-8'))
        self.assertNotIn('text',session['documents'][self.doc['docId']])
        changes=self.phone(first)['packet'];doc=next(d for d in first['documents'] if d['docId']==self.doc['docId'])
        exchange.object_path(self.project,doc['baseHash']).write_bytes(b'corrupted')
        with self.assertRaises(ValueError):exchange.prepare(self.project,changes)

    def test_retry_after_new_chapter_order_write_failure(self):
        packet=exchange.export_project(self.project);changes=self.phone(packet)['packet']
        preview=exchange.prepare(self.project,changes);original=self.project._save
        def fail_order(name,value):
            if name=='manuscript.json':raise OSError('模拟章序落盘失败')
            return original(name,value)
        with patch.object(self.project,'_save',side_effect=fail_order):
            result=exchange.apply(self.project,changes,preview['token'])
        self.assertFalse(result['ok']);self.assertEqual(len(result['applied']),2)
        retry=exchange.prepare(self.project,changes);result=exchange.apply(self.project,changes,retry['token'])
        self.assertTrue(result['ok']);self.assertEqual(result['applied'],[])
        self.assertEqual(self.project._load('manuscript.json',{})['order'].count('12345678-1234-1234-1234-123456789abc'),1)

    def test_project_base_readonly_and_duplicate_checks(self):
        packet=exchange.export_project(self.project);changes=self.phone(packet)['packet']
        for mutation in ('project','base','readonly','duplicate'):
            value=copy.deepcopy(changes)
            if mutation=='project':value['projectId']='different'
            elif mutation=='base':value['documents'][0]['baseHash']='fake'
            elif mutation=='readonly':
                ref=next(d for d in packet['documents'] if not d['editable']);value['documents']=[dict(docId=ref['docId'],title=ref['title'],text='改写资料',baseHash=ref['baseHash'])]
            else:value['documents'].append(value['documents'][0])
            with self.subTest(mutation=mutation),self.assertRaises(ValueError):exchange.prepare(self.project,value)
