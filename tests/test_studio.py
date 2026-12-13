import io
import json
import os
import sys
import tempfile
import threading
import unittest
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from http.server import ThreadingHTTPServer
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from miden.service.studio import Store, Conflict, make_handler, revision, utf16
from miden.desktop.client import main as desktop_main
from miden.desktop.windows import WindowManager


class DesktopStartupTests(unittest.TestCase):
    def test_server_reports_unicode_paths_in_utf8(self):
        message = 'MIDEN: http://127.0.0.1:8871/ | data: 中文 工程'
        with (
            io.TextIOWrapper(io.BytesIO(), encoding='gbk', newline='\n') as stdout,
            io.TextIOWrapper(io.BytesIO(), encoding='gbk', newline='\n') as stderr,
            mock.patch.object(sys, 'argv', ['MIDEN.exe', '--server']),
            mock.patch.object(sys, 'stdout', stdout),
            mock.patch.object(sys, 'stderr', stderr),
            mock.patch('miden.service.studio.main', side_effect=lambda: print(message)),
        ):
            desktop_main()
            stdout.flush()
            self.assertEqual(stdout.buffer.getvalue().decode('utf-8'), message + '\n')
            self.assertEqual(stderr.encoding, 'utf-8')


class StudioTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix='skiman-store-')
        self.root = Path(self.temp.name)
        self.sources = self.root / 'sources'
        self.sources.mkdir()
        self.store = Store(self.root / 'workspace', self.sources)
        self.store.new_book('测试作品')

    def tearDown(self):
        self.temp.cleanup()

    def chapter(self, text='林砚走进青梧渡。'):
        doc = self.store.new_chapter('测试作品', '起笔')
        return self.store.write_chapter('测试作品', doc['no'], doc['title'], text, doc['revision'])

    def note(self, book='测试作品'):
        return self.store.write_note({'title': '青梧渡', 'kind': '地点', 'book': book,
                                      'aliases': ['青渡'], 'text': '渡口。\n这是一条测试来源。', 'status': '候选'})

    def test_files_and_database_survive_reopen(self):
        doc = self.chapter()
        note = self.note()
        self.store.link(doc['book'], note['id'], doc['no'])
        reopened = Store(self.store.base, self.sources)
        self.assertEqual(reopened.chapter(doc['book'], doc['no'])['text'], doc['text'])
        self.assertIn(note['id'], reopened.chapter(doc['book'], doc['no'])['links'])
        self.assertEqual(reopened.note(note['id'])['aliases'], ['青渡'])
        self.assertTrue((self.store.base / note['path']).is_file())

    def test_conflicts_preserve_newer_chapter_and_note(self):
        old = self.chapter()
        new = self.store.write_chapter(old['book'], old['no'], old['title'], '新内容', old['revision'])
        with self.assertRaises(Conflict):
            self.store.write_chapter(old['book'], old['no'], old['title'], '旧窗口覆盖', old['revision'])
        self.assertEqual(self.store.chapter(old['book'], old['no'])['text'], new['text'])
        note = self.note()
        self.store.write_note({**note, 'text': '另一窗口的新资料'})
        with self.assertRaises(Conflict):
            self.store.write_note({**note, 'text': '旧资料覆盖'})
        self.assertEqual(self.store.note(note['id'])['text'], '另一窗口的新资料')

    def test_idempotent_save_and_no_frontmatter_drift(self):
        doc = self.chapter('第一行\n\n第二行')
        before = self.store.stats()['days']
        for _ in range(4):
            doc = self.store.write_chapter(doc['book'], doc['no'], doc['title'], doc['text'], doc['revision'])
        self.assertEqual(doc['text'], '第一行\n\n第二行')
        self.assertEqual(before, self.store.stats()['days'])

    def test_history_survives_title_change(self):
        doc = self.chapter('旧正文')
        updated = self.store.write_chapter(doc['book'], doc['no'], '新标题', '新正文', doc['revision'])
        versions = self.store.history(doc['book'], doc['no'])
        self.assertTrue(any(self.store.history(doc['book'], doc['no'], r['id'])['text'] == '旧正文' for r in versions))
        self.assertEqual(updated['title'], '新标题')

    def test_scopes_and_literal_search_utf16(self):
        doc = self.chapter('😀林砚走到青梧渡。')
        note = self.note()
        self.store.new_book('另一作品')
        self.assertEqual(self.store.notes('另一作品', usable=True), [])
        with self.assertRaises(ValueError):
            self.store.link('另一作品', note['id'])
        global_note = self.store.write_note({'title': '通用资料', 'kind': '笔记', 'book': '', 'text': '共同参考'})
        self.assertNotIn(global_note['id'], [n['id'] for n in self.store.notes('另一作品', usable=True)])
        self.store.link('另一作品', global_note['id'])
        self.assertIn(global_note['id'], [n['id'] for n in self.store.notes('另一作品', usable=True)])
        result = self.store.find(doc['book'], '青梧渡')['results'][0]
        self.assertEqual(result['from'], utf16('😀林砚走到'))

    def test_annotations_use_source_revision_and_utf16(self):
        note = self.note()
        note = self.store.write_note({**note, 'text': '😀青梧渡，是一个渡口。'})
        annotated = self.store.annotate({'id': note['id'], 'revision': note['revision'],
                                         'start': 2, 'end': 5, 'quote': '青梧渡', 'comment': '来源待核对'})
        self.assertEqual(annotated['annotations'][0]['quote'], '青梧渡')
        self.store.write_note({**note, 'text': '新的资料正文'})
        with self.assertRaises(Conflict):
            self.store.annotate({'id': note['id'], 'revision': note['revision'], 'start': 2, 'end': 5, 'quote': '青梧渡'})
        self.assertEqual(len(self.store.note(note['id'])['annotations']), 1)

    def test_source_import_and_fulltext_leave_original_unchanged(self):
        p = self.sources / '示例.md'
        p.write_text('原始内容：独特的研究关键词', encoding='utf-8')
        original = p.read_bytes()
        data = self.store.source('示例.md')
        note = self.store.write_note({**data, 'book': '测试作品', 'kind': '笔记'})
        self.store.write_note({**note, 'text': '副本编辑'})
        self.assertEqual(p.read_bytes(), original)
        self.assertEqual(len(self.store.search_notes('副本编辑')), 1)
        with self.assertRaises(ValueError):
            self.store.source('../outside.md')
        for invalid in ['', '../其他', '.hidden', 'CON', 'bad/name']:
            with self.assertRaises(ValueError):
                self.store.new_book(invalid)

    def test_http_rejects_foreign_origin_token_and_private_files(self):
        httpd = ThreadingHTTPServer(('127.0.0.1', 0), make_handler(self.store, 'test-token'))
        thread = threading.Thread(target=httpd.serve_forever, daemon=True)
        thread.start()
        base = f'http://127.0.0.1:{httpd.server_port}'
        try:
            bootstrap = json.load(urllib.request.urlopen(base+'/api/bootstrap'))
            self.assertEqual(bootstrap['token'], 'test-token')
            with urllib.request.urlopen(base+'/art-preview-credits.md') as response:
                self.assertEqual(response.headers.get_content_type(), 'text/plain')
                self.assertEqual(response.headers.get_content_charset(), 'utf-8')
                self.assertTrue(response.read().decode('utf-8').strip())
            req = urllib.request.Request(base+'/api/book/new', data=b'{}', headers={'Content-Type': 'application/json'})
            with self.assertRaises(urllib.error.HTTPError) as caught:
                urllib.request.urlopen(req)
            self.assertEqual(caught.exception.code, 403)
            req = urllib.request.Request(base+'/api/books', headers={'Origin': 'https://other.example'})
            with self.assertRaises(urllib.error.HTTPError) as caught:
                urllib.request.urlopen(req)
            self.assertEqual(caught.exception.code, 403)
            for path in ['/studio.py', '/node_modules/codemirror/dist/index.js', '/assets/../../ai-api-key.txt']:
                with self.assertRaises(urllib.error.HTTPError):
                    urllib.request.urlopen(base+path)
        finally:
            httpd.shutdown()
            httpd.server_close()

    def test_http_ai_uses_selected_root_for_keys_and_logs(self):
        default = self.root / 'default-workspace'
        default.mkdir()
        (default / 'ai-api-key.txt').write_text('test-default-key-0123456789', encoding='utf-8')
        local_key = 'test-workspace-key-0123456789'
        local_open = urllib.request.urlopen

        result = {'choices': [{'message': {'content': '["Example"]'}}]}
        calls = []

        def fake_open(request, timeout):
            self.assertEqual(request.get_header('Authorization'), 'Bearer ' + local_key)
            calls.append(request)
            return io.BytesIO(json.dumps(result).encode('utf-8'))

        httpd = ThreadingHTTPServer(('127.0.0.1', 0), make_handler(self.store, 'test-token'))
        threading.Thread(target=httpd.serve_forever, daemon=True).start()
        base = f'http://127.0.0.1:{httpd.server_port}'

        def api(path, body=None):
            request = urllib.request.Request(base + path)
            if body is not None:
                request.data = json.dumps(body).encode('utf-8')
                request.add_header('Content-Type', 'application/json')
                request.add_header('X-Workspace-Token', 'test-token')
            with local_open(request, timeout=5) as response:
                return json.load(response)

        try:
            with mock.patch.dict(os.environ, {'MIDEN_DATA_ROOT': str(default)}), \
                    mock.patch('miden.tools.namegen_state.namegen_ai_opener', return_value=mock.Mock(open=fake_open)), \
                    mock.patch('miden.tools.ai.urllib.request.urlopen', side_effect=fake_open):
                self.assertFalse(api('/api/namegen/ai')['available'])
                self.assertFalse(api('/api/ai/status')['hasKey'])
                self.assertIn('没有 API Key', api('/api/ai', {'book': '测试作品', 'prompt': '检查正文'})['error'])

                secrets = self.store.base / 'secrets'
                secrets.mkdir()
                (secrets / 'ai-api-key.txt').write_text(local_key, encoding='utf-8-sig')
                self.assertTrue(api('/api/namegen/ai')['available'])
                status = api('/api/ai/status')
                self.assertTrue(status['hasKey'])
                self.assertEqual(status['host'], 'api.deepseek.com')
                self.assertEqual(status['model'], 'deepseek-flash')
                self.assertEqual(status['namegen']['model'], status['model'])
                self.assertTrue(status['namegen']['available'])
                self.assertNotIn(local_key, json.dumps(status))
                with self.assertRaises(urllib.error.HTTPError) as unexpected_get:
                    api('/api/namegen/ai/ping')
                self.assertEqual(unexpected_get.exception.code, 404)
                self.assertEqual(calls, [])

                self.assertTrue(api('/api/namegen/ai/ping', {})['ok'])
                names = api('/api/namegen/ai/generate', {'prompt': '生成测试名字'})
                self.assertEqual(names['items'][0]['name'], 'Example')
                review = api('/api/ai', {'book': '测试作品', 'prompt': '检查正文'})
                self.assertEqual(review['text'], '["Example"]')

            self.assertEqual([request.full_url for request in calls], [
                'https://api.deepseek.com/models',
                'https://api.deepseek.com/chat/completions',
                'https://api.deepseek.com/chat/completions',
            ])
            self.assertEqual(calls[0].get_method(), 'GET')
            self.assertIsNone(calls[0].data)
            for request in calls[1:]:
                payload = json.loads(request.data)
                self.assertEqual(payload['model'], 'deepseek-flash')
                self.assertEqual(payload['thinking'], {'type': 'disabled'})
            self.assertTrue((self.store.base / 'logs/namegen-ai.jsonl').is_file())
            self.assertTrue((self.store.tools / 'ai日志.jsonl').is_file())
            self.assertFalse((default / 'logs').exists())
            self.assertFalse((default / '工具').exists())
        finally:
            httpd.shutdown()
            httpd.server_close()

    def test_desktop_workspace_save_and_missing_chapter_links(self):
        chapter = self.chapter('第一稿')
        other = self.store.new_chapter(chapter['book'], '另一章')
        note = self.note()
        book = chapter['book']
        for number in (chapter['no'], other['no']):
            self.store.link(book, note['id'], number)

        server = ThreadingHTTPServer(('127.0.0.1', 0), make_handler(self.store, 'test-token'))
        threading.Thread(target=server.serve_forever, daemon=True).start()
        base = f'http://127.0.0.1:{server.server_port}'

        def api(path, params=None, body=None):
            url = base + path + ('?' + urllib.parse.urlencode(params) if params else '')
            if body is None:
                request = urllib.request.Request(url)
            else:
                request = urllib.request.Request(url, json.dumps(body).encode('utf-8'), headers={
                    'Content-Type': 'application/json', 'X-Workspace-Token': 'test-token',
                })
            with urllib.request.urlopen(request, timeout=5) as response:
                return json.load(response)

        try:
            with urllib.request.urlopen(base, timeout=5) as response:
                page = response.read().decode('utf-8')
            for asset in ('ui-messages.js', 'ui-language.js', 'workspace-session.js', 'workbench-home.css'):
                self.assertIn(asset, page)
                with urllib.request.urlopen(f'{base}/{asset}', timeout=5) as response:
                    self.assertTrue(response.read())

            tree = api('/api/w/state', {'book': book})
            target = next(row for row in tree['nodes'] if row['name'].startswith('第001章_'))
            doc = api('/api/w/doc', {'book': book, 'path': target['path']})
            # 模拟两个编辑器都读到同一版本。第一次写入后，第二次提交旧版本应发生冲突。
            write = {'book': book, 'path': doc['path'], 'revision': doc['revision'], 'text': '第一稿。续写'}
            saved = api('/api/w/save', body=write)
            self.assertEqual(saved['docId'], doc['docId'])
            self.assertNotEqual(saved['revision'], doc['revision'])
            with self.assertRaises(urllib.error.HTTPError) as caught:
                api('/api/w/save', body={**write, 'text': '过期编辑'})
            self.assertEqual(caught.exception.code, 409)
            with caught.exception as response:
                self.assertEqual(json.load(response)['errorCode'], 'stale_document')
            with self.store.connect() as db:
                self.assertEqual(db.execute('SELECT SUM(delta) FROM events WHERE book=? AND no=1', (book,)).fetchone()[0], 5)

            note_path = Path(note['path']).relative_to(Path('作品') / book).as_posix()
            note_doc = api('/api/w/doc', {'book': book, 'path': note_path})
            renamed_title = '青梧旧渡'
            api('/api/w/save', body={'book': book, 'path': note_doc['path'], 'revision': note_doc['revision'],
                                     'text': note_doc['text'], 'metadata': {'标题': renamed_title}})
            self.assertEqual(api('/api/notes', {'book': book, 'usable': 1})[0]['title'], renamed_title)

            with mock.patch('miden.workspace.writing_state.record_progress', side_effect=OSError('test progress write failure')):
                saved = api('/api/w/save', body={**write, 'revision': saved['revision'], 'text': '补写'})
            self.assertEqual(saved['warnings'], ['progress_unavailable'])
            self.assertEqual(api('/api/w/doc', {'book': book, 'path': target['path']})['text'], '补写')
            saved = api('/api/w/save', body={**write, 'revision': saved['revision']})
            self.assertNotIn('warnings', saved)

            params = {'book': book, 'no': chapter['no']}
            note_file = self.store.base / note['path']
            original = note_file.read_bytes()
            note_file.unlink()
            readback = api('/api/chapter', params)
            self.assertEqual(readback['text'], write['text'])
            self.assertEqual(readback['links'], [note['id']])
            linked = dict(id=note['id'], title=renamed_title, path=note['path'], missing=True)
            self.assertEqual(readback['linkedNotes'], [linked])
            self.assertEqual(api('/api/notes', {'book': book, 'usable': 1}), [])
            with self.assertRaises(urllib.error.HTTPError) as caught:
                api('/api/note', {'id': note['id']})
            self.assertEqual(caught.exception.code, 404)
            with caught.exception as response:
                error = json.load(response)
            self.assertEqual(error['errorCode'], 'note_missing')
            self.assertNotIn(str(self.root), error['error'])

            api('/api/link', body={**params, 'id': note['id'], 'remove': True})
            self.assertEqual(api('/api/chapter', params)['links'], [])
            note_file.write_bytes(original)
            reopened = Store(self.store.base, self.sources)
            self.assertEqual(reopened.chapter(book, chapter['no'])['text'], write['text'])
            self.assertEqual(reopened.chapter(book, other['no'])['linkedNotes'][0]['missing'], False)
            self.assertEqual(reopened.note(note['id'])['text'], note['text'])
        finally:
            server.shutdown()
            server.server_close()

    def test_draft_and_final_status(self):
        # 从资料库和创作窗口分别保存，重开后仍使用作者选定的状态。
        note = self.store.write_note({'title': '月台', 'text': '大雨'})
        self.assertEqual(note['status'], '草稿')
        final = self.store.write_note({**note, 'status': '定稿'})
        self.assertEqual(self.store.note(final['id'])['status'], '定稿')
        chapter = self.chapter()
        self.store.write_chapter('测试作品', 1, '起笔', '夜航', chapter['revision'], '定稿')
        self.assertEqual(self.store.chapter('测试作品', 1)['status'], '定稿')

    def test_existing_notes_are_indexed_without_rewriting(self):
        source = self.store.lib / '已有角色.md'
        source.write_text('---\n年龄: 29\n---\n原有角色资料', encoding='utf-8')
        original = source.read_bytes()
        store = Store(self.store.base, self.sources)
        self.assertEqual(source.read_bytes(), original)
        row = next(n for n in store.notes() if n['title'] == '已有角色')
        self.assertEqual(row['status'], '草稿')
        note = store.note(row['id'])
        store.write_note({**note, 'text': '编辑后的角色资料'})
        self.assertIn('年龄: 29', source.read_text(encoding='utf-8'))

    def test_reference_routes_keep_project_scope_and_revision(self):
        self.store.new_book('另一本书')
        chapter = self.chapter('😀雾港')
        project = self.store.workspace({'book': chapter['book']})
        person = project.create('character', '林砚')
        entity = person['meta']['entityId']
        graph = project.create('relationships', '船员关系')
        project.save(graph['path'], json.dumps({'nodes': [{'entityId': entity}], 'edges': []}), graph['revision'])

        with ThreadingHTTPServer(('127.0.0.1', 0), make_handler(self.store, 'test-token')) as server:
            threading.Thread(target=server.serve_forever, daemon=True).start()
            base = f'http://127.0.0.1:{server.server_port}'

            def get(route, **query):
                with urllib.request.urlopen(f'{base}{route}?{urllib.parse.urlencode(query)}', timeout=5) as response:
                    return json.load(response)

            try:
                path = '/api/w/entity-usage'
                usage = get(path, book=chapter['book'], id=entity)
                self.assertEqual(usage['results'][0]['path'], graph['path'])
                self.assertEqual(get(path, book='另一本书', id=entity)['results'], [])
                hits = get('/api/w/search', book=chapter['book'], q='雾港', manuscript=1)
                self.assertEqual(len(hits), 1)
                workspace_doc = get('/api/w/doc', book=chapter['book'], path=hits[0]['path'])
                self.assertEqual(hits[0]['revision'], workspace_doc['revision'])
                self.assertEqual((hits[0]['from'], hits[0]['to']), (2, 4))
            finally:
                server.shutdown()

    def test_map_windows_use_physical_project_and_resource(self):
        self.store.new_book('另一本书')
        first = self.store.workspace({'book': '测试作品'})
        second = self.store.workspace({'book': '另一本书'})
        path = first.create('world_map', '同名地图')['path']
        self.assertEqual(path, second.create('world_map', '同名地图')['path'])
        chapter = first.create('chapter', '起笔')['path']
        webview = mock.Mock()
        first_window, second_window = mock.MagicMock(), mock.MagicMock()
        first_window.uid, second_window.uid = 1, 2
        webview.create_window.side_effect = (first_window, second_window)

        with ThreadingHTTPServer(('127.0.0.1', 0), make_handler(self.store, 'test-token')) as server:
            threading.Thread(target=server.serve_forever, daemon=True).start()
            manager = WindowManager(webview, f'http://127.0.0.1:{server.server_port}/')
            try:
                self.assertEqual(manager.open_map({'book': '测试作品', 'path': path}), {'opened': True})
                self.assertEqual(manager.open_map({'root': str(first.root), 'path': path}),
                                 {'opened': True, 'reused': True})
                first_window.restore.assert_called_once_with()
                self.assertEqual(manager.open_map({'book': '另一本书', 'path': path}), {'opened': True})
                with self.assertRaisesRegex(ValueError, '没有这个地图资源'):
                    manager.open_map({'book': '测试作品', 'path': chapter})
                self.assertEqual(webview.create_window.call_count, 2)
            finally:
                server.shutdown()

    def test_note_search_scope_and_disappearing_source(self):
        self.store.new_book('另一工程')
        note = self.store.write_note({'title': '本书资料', 'book': '测试作品', 'text': '共用检索词'})
        other = self.store.write_note({'title': '另一本书', 'book': '另一工程', 'text': '共用检索词'})
        global_note = self.store.write_note({'title': '全局资料', 'text': '共用检索词'})
        missing = self.store.write_note({'title': '临时资料', 'book': '测试作品', 'text': '共用检索词'})
        read_note = self.store.note

        def expire_during_search(ident):
            if ident == missing['id']:
                path = self.store.base / missing['path']
                if path.exists():
                    path.rename(path.with_suffix('.hold'))
            return read_note(ident)

        with ThreadingHTTPServer(('127.0.0.1', 0), make_handler(self.store, 'test-token')) as server:
            threading.Thread(target=server.serve_forever, daemon=True).start()
            base = f'http://127.0.0.1:{server.server_port}'

            def search(**scope):
                params = urllib.parse.urlencode({'q': '共用检索词', **scope})
                with urllib.request.urlopen(base + '/api/note-search?' + params, timeout=5) as response:
                    return {item['id'] for item in json.load(response)}

            try:
                with mock.patch.object(self.store, 'note', side_effect=expire_during_search):
                    self.assertEqual(search(book='测试作品'), {note['id']})
                self.assertEqual(search(scope='global'), {global_note['id']})
                self.assertEqual(search(), {note['id'], other['id'], global_note['id']})
            finally:
                server.shutdown()


    def test_chapter_counts_report_characters_and_hanzi(self):
        doc = self.chapter('abc中文，空格\n换行')
        row = next(item for item in self.store.chapters('测试作品') if item['no'] == doc['no'])
        # 字符数不含空格与换行、标点计入；汉字数只统计汉字。chars 保留旧字段，等于汉字数。
        self.assertEqual(row['characters'], 10)
        self.assertEqual(row['hanzi'], 6)
        self.assertEqual(row['chars'], 6)
        book = next(item for item in self.store.books() if item['name'] == '测试作品')
        self.assertEqual((book['chapters'], book['characters'], book['hanzi']), (1, 10, 6))
        stats = self.store.stats()
        summary = next(item for item in stats['books'] if item['name'] == '测试作品')
        self.assertEqual((summary['chapters'], summary['characters'], summary['hanzi']), (1, 10, 6))

    def test_legacy_chapter_filename_is_read_and_counted(self):
        self.store.new_book('旧名作品')
        legacy = self.store.books_root / '旧名作品' / '04_正文' / '第003章.md'
        legacy.write_text('---\n状态: 草稿\n---\n旧章　正文\n', encoding='utf-8')
        rows = self.store.chapters('旧名作品')
        self.assertEqual([row['no'] for row in rows], [3])
        self.assertEqual(rows[0]['title'], '第3章')
        self.assertIn('旧章', self.store.chapter('旧名作品', 3)['text'])
        self.assertEqual(self.store.chapter_path('旧名作品', 3).name, '第003章.md')
        book = next(item for item in self.store.books() if item['name'] == '旧名作品')
        self.assertEqual(book['chapters'], 1)
        self.assertGreater(book['hanzi'], 0)


if __name__ == '__main__':
    unittest.main()
