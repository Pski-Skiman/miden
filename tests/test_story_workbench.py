import json
import tempfile
import unittest
import subprocess
import sys
from pathlib import Path
from unittest.mock import patch
from miden.workspace.resources import NovelProject, ResourceConflict
from miden.workspace import story_workbench as story
from miden.workspace import writing_state


class StoryTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.p=NovelProject(Path(self.temp.name))
        self.p.open()
        self.a=self.p.create('chapter','合成甲',params={'no':1})
        self.b=self.p.create('chapter','合成乙',params={'no':2})

    def record(self,**kw):
        data={'kind':'人物状态','title':'合成状态','fields':{'章ID':self.a['docId'],'值':'','来源':'合成验收'},'text':'仅作工具测试'}
        data.update(kw)
        return story.add_record(self.p,data)

    def test_read_does_not_initialize_canon(self):
        before=set(self.p.root.rglob('*'))
        self.assertEqual(story.records(self.p),[])
        self.assertEqual(story.context(self.p,self.a['path'])['records'],[])
        self.assertEqual(set(self.p.root.rglob('*')),before)

    def test_record_status_matches_inspector(self):
        doc = self.record(fields={'采用状态': '定稿'})
        self.assertEqual(story.records(self.p)[0]['fields']['采用状态'], '定稿')
        self.p.save(doc['path'], doc['text'], doc['revision'], {'状态': '草稿'})
        self.assertEqual(story.records(self.p)[0]['fields']['采用状态'], '草稿')

    def test_unknown_source_and_explicit_adoption(self):
        doc=self.record()
        row=story.records(self.p)[0]
        self.assertEqual(row['fields']['采用状态'],'草稿')
        self.assertEqual(row['fields']['值'],'')
        with self.assertRaises(ValueError):self.record(fields={'采用状态':'正文发生事实'})
        story.add_record(self.p,dict(path=doc['path'],revision=doc['revision'],kind='人物状态',title='已核验',fields={'采用状态':'正文发生事实','来源':'验收章节','值':'3'},text='作者明确修改'))
        self.assertEqual(story.records(self.p)[0]['fields']['值'],'3')
        with self.assertRaises(ResourceConflict):story.add_record(self.p,dict(path=doc['path'],revision=doc['revision'],kind='人物状态',title='冲突',fields={},text='旧窗口'))

    def test_secrets_and_plans_not_automatic_facts(self):
        self.record(kind='秘密认知',title='不能提前出现',fields={'章ID':self.a['docId'],'可见范围':'角色已知','视角':'合成甲'})
        self.record(kind='伏笔',fields={'章ID':self.a['docId'],'阶段':'计划'})
        normal=story.context(self.p,self.a['path'])
        self.assertEqual(normal['hiddenSecrets'],1)
        self.assertTrue(all(r['kind']!='秘密认知' for r in normal['records']))
        self.assertEqual(normal['records'][0]['fields']['采用状态'],'草稿')
        self.assertEqual(len(story.context(self.p,self.a['path'],'合成甲')['records']),2)
        self.assertEqual(story.context(self.p,self.b['path'],'合成甲')['records'],[])

    def test_order_persists_through_rename_and_conflicts(self):
        state=story.organization(self.p)
        ordered=list(reversed(state['order']))
        story.reorder(self.p,{'revision':state['revision'],'order':ordered})
        with self.assertRaises(ResourceConflict):story.reorder(self.p,{'revision':state['revision'],'order':ordered})
        new='04_正文/改名后.md'
        old=self.p.path(self.b['path']);old.rename(self.p.path(new))
        ids=self.p.ids();ids['docs'][new]=ids['docs'].pop(self.b['path']);self.p._save('ids.json',ids)
        reopened=NovelProject(self.p.root)
        self.assertEqual(story.organization(reopened)['order'],ordered)
        self.assertEqual(sorted([n for n in reopened.tree() if 'manuscriptOrder' in n],key=lambda n:n['manuscriptOrder'])[0]['path'],new)

    def test_failed_atomic_write_keeps_original_and_retry(self):
        doc=self.p.save(self.a['path'],'原稿。',self.a['revision'])
        raw=self.p.path(doc['path']).read_bytes()
        from miden.workspace import resources
        original=resources.os.replace
        # 只让正文替换失败，保留其余文件操作，验证失败后的原稿、临时文件与重试行为。
        def reject_target(src,dst):
            if Path(dst)==self.p.path(doc['path']):raise OSError('合成磁盘失败')
            return original(src,dst)
        with patch('miden.workspace.resources.os.replace',side_effect=reject_target):
            with self.assertRaises(OSError):self.p.save(doc['path'],'失败编辑',doc['revision'])
        self.assertEqual(self.p.path(doc['path']).read_bytes(),raw)
        self.assertFalse(list(self.p.path(doc['path']).parent.glob('*.tmp')))
        self.assertEqual(self.p.save(doc['path'],'可重试编辑',doc['revision'])['text'],'可重试编辑')

    def test_metadata_change_preserves_comment_text_hash(self):
        doc=self.p.save(self.a['path'],'重复文字。重复文字。',self.a['revision'])
        rev=writing_state.read(self.p)['revision']
        comment=writing_state.update(self.p,dict(action='add',revision=rev,path=doc['path'],documentRevision=doc['revision'],start=5,end=10,quote='重复文字。',comment='第二处'))['comments'][0]
        updated=self.p.save(doc['path'],doc['text'],doc['revision'],{'状态':'修订'})
        from miden.workspace.project import sha
        self.assertNotEqual(comment['documentRevision'],updated['revision'])
        self.assertEqual(comment['textHash'],sha(updated['text']))

    def test_abrupt_process_exit_before_and_after_atomic_replace(self):
        doc=self.p.save(self.a['path'],'进程中断前的完整原稿',self.a['revision'])
        source=Path(__file__).resolve().parents[1]
        script='''
import os,sys
from pathlib import Path
sys.path.insert(0,sys.argv[1])
from miden.workspace.resources import NovelProject
p=NovelProject(sys.argv[2]);doc=p.document(sys.argv[3]);replace=os.replace
def stop(src,dst):
    if Path(dst)==p.path(doc['path']):
        if sys.argv[4]=='before':os._exit(12)
        replace(src,dst);os._exit(13)
    return replace(src,dst)
os.replace=stop
p.save(doc['path'],'进程中断后的完整新稿',doc['revision'])
'''
        for phase,code,text in [('before',12,'进程中断前的完整原稿'),('after',13,'进程中断后的完整新稿')]:
            child=subprocess.run([sys.executable,'-X','utf8','-c',script,str(source),str(self.p.root),doc['path'],phase],capture_output=True,timeout=15)
            self.assertEqual(child.returncode,code,child.stderr)
            self.assertEqual(NovelProject(self.p.root).document(doc['path'])['text'],text)
            self.assertIsInstance(json.loads((self.p.meta_dir/'ids.json').read_text(encoding='utf-8')),dict)

    def test_map_locks_are_optional_and_validated(self):
        doc=self.p.create('world_map','隔离地图')
        data=json.loads(doc['text'])
        data['cartography']={'version':1,'regions':[],'lines':[],'layers':{},'locks':{'political':True}}
        self.p.validate_map(data)
        data['cartography']['locks']={'political':'yes'}
        with self.assertRaises(ValueError):self.p.validate_map(data)

    def test_synopsis_link_uses_stable_id_and_preserves_body(self):
        doc=self.p.create('synopsis','合成梗概')
        updated=story.link_chapter(self.p,dict(path=doc['path'],revision=doc['revision'],chapterId=self.b['docId']))
        self.assertEqual(updated['text'],doc['text'])
        self.assertEqual(story.organization(self.p)['related'][0]['chapterId'],self.b['docId'])
        with self.assertRaises(ResourceConflict):story.link_chapter(self.p,dict(path=doc['path'],revision=doc['revision'],chapterId=self.a['docId']))

    def test_project_isolation_and_gacha_conflict(self):
        state=story.gacha_state(self.p,'合成人物','界律')
        snapshot={'version':1,'mode':'book','seed':1,'rngState':1,'total':0,'counters':[0]*6,'actual':[0]*6,'history':[],
                  'pool':[dict(id=k,rate=r,pity=p) for k,r,p in [('C',30,0),('B',25,0),('A',20,0),('S',15,10),('SS',8,25),('SSS',2,50)]]}
        with self.assertRaises(ValueError):story.save_gacha(self.p,dict(owner='合成人物',pool='界律',revision=state['revision'],snapshot={'mode':'book'}))
        story.save_gacha(self.p,dict(owner='合成人物',pool='界律',revision=state['revision'],snapshot=snapshot))
        with self.assertRaises(ResourceConflict):story.save_gacha(self.p,dict(owner='合成人物',pool='转生',revision=state['revision'],snapshot=snapshot))
        self.assertIsNone(story.gacha_state(self.p,'合成人物','转生')['snapshot'])
        with tempfile.TemporaryDirectory() as other:self.assertIsNone(story.gacha_state(NovelProject(other),'合成人物','界律')['snapshot'])

if __name__=='__main__':unittest.main()
