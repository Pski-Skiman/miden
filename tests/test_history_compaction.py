import gzip,tempfile,unittest
from pathlib import Path
from miden.workspace import history_store
from scripts.compact_history import compact
from miden.service.studio import Store

class HistoryCompactionTests(unittest.TestCase):
    def test_exact_bytes_and_reversal(self):
        with tempfile.TemporaryDirectory() as temp:
            folder=Path(temp)/'.miden/history/doc';folder.mkdir(parents=True)
            p=folder/'123.md';raw=('中文\r\n' * 1000).encode('utf-8');p.write_bytes(raw)
            report=compact(folder.parent,apply=True)
            self.assertLess(report['after'],report['before']);self.assertFalse(p.exists())
            self.assertEqual(gzip.decompress(p.with_suffix('.md.gz').read_bytes()),raw)
            self.assertEqual(history_store.read(p.with_suffix('.md.gz')),raw.decode('utf-8').replace('\r\n','\n'))
            compact(folder.parent,restore=True,apply=True);self.assertEqual(p.read_bytes(),raw)

    def test_compressed_and_legacy_history_in_editor(self):
        with tempfile.TemporaryDirectory() as temp:
            store=Store(Path(temp)/'workspace',Path(temp)/'sources');store.new_book('甲')
            project=store.workspace({'book':'甲'});doc=project.create('chapter','章')
            original=(project.root/doc['path']).read_text(encoding='utf-8')
            project.save(doc['path'],'新正文',doc['revision'])
            folder=project.meta_dir/'history'/project.doc_id(doc['path'])
            self.assertTrue(list(folder.glob('*.md.gz')))
            (folder/'000.md').write_text(original,encoding='utf-8')
            self.assertEqual(len(project.history_entries(doc['path'])),2)

    def test_reject_non_history_root(self):
        with tempfile.TemporaryDirectory() as temp:
            with self.assertRaises(ValueError):compact(temp,apply=True)
