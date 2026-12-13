"""Persistence tests use generated simulations, never authored novels."""
import json
import subprocess
import tempfile
import unittest
from pathlib import Path
from miden.workspace.resources import NovelProject, ResourceConflict
from miden.workspace import story_workbench as story

ROOT = Path(__file__).resolve().parents[1]

class GachaArchiveTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        script = """
const G=require(process.argv[1]),out={};
for(const mode of ['generic','book']){
 const r=G.createRunner(G.DEFAULT_POOL,{mode,seed:42}),snapshots=[];
 for(let i=0;i<3;i++){r.draw(1000);snapshots.push(r.snapshot());}
 const restored=G.createRunner(r.pool,{mode,snapshot:r.snapshot()});
 if(JSON.stringify(r.draw(10))!==JSON.stringify(restored.draw(10)))throw Error('RNG continuation differs');
 out[mode]=snapshots;
}process.stdout.write(JSON.stringify(out));
"""
        # The test is also runnable from an isolated implementation copy.
        engine=ROOT/'app/studio/gacha.js'
        if not engine.exists():
            engine=Path.cwd()/'app/studio/gacha.js'
        cls.snapshots=json.loads(subprocess.check_output(['node','-e',script,str(engine)],encoding='utf-8'))

    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.p=NovelProject(Path(self.temp.name)/'one');self.p.open()
        self.other=NovelProject(Path(self.temp.name)/'two');self.other.open()

    def test_generic_complete_history_resume_isolation_and_conflict(self):
        saved=None
        for snapshot in self.snapshots['generic']:
            data={'title':'合成档案','snapshot':snapshot}
            if saved:data.update(id=saved['id'],revision=saved['revision'])
            saved=story.save_gacha_run(self.p,data)
            if snapshot['total']==1000:stale=saved.copy()
        self.assertEqual(saved['recordCount'],3000)
        self.assertEqual(len(saved['snapshot']['history']),2000)
        reopened=NovelProject(self.p.root);reopened.open()
        self.assertEqual(story.gacha_runs(reopened,saved['id'])['snapshot'],self.snapshots['generic'][-1])
        self.assertEqual(story.gacha_runs(reopened,saved['id'])['records'][0]['n'],1)
        self.assertEqual(story.gacha_runs(reopened,saved['id'],200)['records'][0]['n'],201)
        self.assertEqual(story.gacha_runs(self.other),{'runs':[]})
        with self.assertRaises(ResourceConflict):
            story.save_gacha_run(self.p,dict(data,revision=stale['revision']))
        with self.assertRaises(ValueError):story.gacha_runs(self.p,'../outside')
        with self.assertRaises(ValueError):
            story.save_gacha_run(self.p,dict(data,revision=saved['revision'],snapshot=self.snapshots['generic'][0]))

    def test_book_complete_history_and_legacy_compatibility(self):
        state=story.gacha_state(self.p,'合成人物','界律')
        for snapshot in self.snapshots['book']:
            state=story.save_gacha(self.p,dict(owner='合成人物',pool='界律',revision=state['revision'],snapshot=snapshot))
        self.assertEqual(state['recordCount'],3000)
        self.assertNotIn('_records',state['snapshot'])
        self.assertEqual(state['snapshot'],self.snapshots['book'][-1])
        reopened=NovelProject(self.p.root);reopened.open()
        self.assertEqual(story.gacha_state(reopened,'合成人物','界律')['records'][0]['n'],1)
        self.assertEqual(story.gacha_state(reopened,'合成人物','界律',2800)['records'][-1]['n'],3000)
        self.assertIsNone(story.gacha_state(reopened,'另一人物','界律')['snapshot'])
        self.assertIsNone(story.gacha_state(self.other,'合成人物','界律')['snapshot'])
        # Existing old files with a truncated history are readable, with an honest gap marker.
        key=json.dumps(['旧人物','转生'],ensure_ascii=False)
        path=self.p.meta_dir/'gacha.json';path.write_text(json.dumps({key:self.snapshots['book'][-1]},ensure_ascii=False),encoding='utf-8')
        old=story.gacha_state(self.p,'旧人物','转生')
        self.assertEqual(old['recordCount'],2000)
        self.assertEqual(old['recordStart'],1001)
        self.assertEqual(old['snapshot'],self.snapshots['book'][-1])

    def test_character_picker_preserves_legacy_keys_and_isolates_projects(self):
        character=self.p.create('character','同名人物')
        ident=character['meta']['entityId']
        state=story.gacha_state(self.p,'同名人物','界律')
        story.save_gacha(self.p,dict(owner='同名人物',pool='界律',revision=state['revision'],snapshot=self.snapshots['book'][0]))
        raw=(self.p.meta_dir/'gacha.json').read_bytes()
        profile=next(p for p in story.gacha_profiles(self.p)['owners'] if p['label']=='同名人物')
        self.assertEqual(profile['owner'],'同名人物')
        self.assertEqual(profile['pools'],{'界律':1000})
        self.assertTrue(profile['legacy'])
        self.assertEqual((self.p.meta_dir/'gacha.json').read_bytes(),raw)
        # If an ID-keyed journal also exists, neither record may be silently merged.
        state=story.gacha_state(self.p,ident,'转生')
        story.save_gacha(self.p,dict(owner=ident,pool='转生',revision=state['revision'],snapshot=self.snapshots['book'][0]))
        profiles=story.gacha_profiles(self.p)['owners']
        self.assertEqual({p['owner'] for p in profiles},{ident,'同名人物'})
        self.assertEqual(story.gacha_profiles(self.other),{'owners':[]})

if __name__=='__main__':unittest.main()
