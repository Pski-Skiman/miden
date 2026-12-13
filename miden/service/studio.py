"""Local writing workspace. Manuscripts/notes are files; relationships and events use SQLite.

The earlier server stays intact. Pure file-format helpers are reused, never its destructive routes.
"""
import argparse
import errno
import json
import mimetypes
import re
import secrets
import time
from contextlib import contextmanager
from datetime import datetime
from http.server import ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, quote, unquote, urlparse

from miden import paths as miden_paths
from miden.workspace.text_format import SKELETON, split_front
from miden.workspace.resources import (NovelProject, ResourceConflict, FORMAT_SUFFIX,
                       suffix_kind, template_paths)
from miden.service.store import Store
from miden.util import (CN, CHAPTER, Conflict, MissingNote, StaleDocument, atomic_write,
                  bounded, name, revision, text_counts, utf16)
from miden.service.web import STATIC_NAMES, STATIC_SUFFIXES, HandlerBase, legacy_asset
from miden.tools import ai
from miden.tools.namegen_state import (load_global_namegen, load_namegen_state,
                           namegen_ai_generate, namegen_ai_ping, namegen_ai_status,
                           namegen_catalog, save_global_namegen, save_namegen_state)
try:
    from miden.workspace import project as PJ
except Exception as _e:
    PJ = None
    print(f'[警告] 工程模块未加载：{_e}')

BASE = miden_paths.code_root()
SOURCES = miden_paths.sources_root()

def make_handler(store, token):
    # 每个服务实例绑定一个 Store 和一枚会话令牌，请求线程共用这两个对象。
    code_stamp = miden_paths.code_stamp()
    app = BASE / 'app/studio'
    preview = BASE / 'app/ui-preview'
    # store 可能为测试替身（None），资产解析对它保持容错
    assets = miden_paths.assets_root(getattr(store, 'base', None))

    class Handler(HandlerBase):
        """路由分派：读走 GET、写走 POST；业务逻辑在 Store 与各模块里。"""

        def do_GET(self):
            try:
                self.validate_host()
                u = urlparse(self.path)
                q = {k: v[0] for k, v in parse_qs(u.query).items()}
                route = u.path
                if route.startswith('/api/'):
                    if route == '/api/sync/status':
                        from miden.compat import lan_sync
                        with store.lock:
                            data = lan_sync.manager(store).status()
                    elif route == '/api/sync/code':
                        from miden.compat import lan_sync
                        with store.lock:
                            data = {'code': lan_sync.manager(store).pairing(q['address'])}
                    elif route == '/api/sync/qr':
                        from miden.compat import lan_sync
                        with store.lock:
                            svg = lan_sync.manager(store).qr(q['address'])
                        return self.send(200, svg, 'image/svg+xml')
                    elif route == '/api/w/state':
                        with store.lock:
                            data = store.workspace(q).workspace()
                    elif route == '/api/w/review':
                        from miden.workspace import writing_state
                        with store.lock:
                            data = writing_state.read(store.workspace(q))
                    elif route == '/api/w/progress':
                        from miden.workspace import writing_state
                        with store.lock:
                            data = writing_state.progress(store.workspace(q))
                    elif route in ('/api/w/story','/api/w/context','/api/w/organization','/api/w/gacha','/api/w/gacha-runs'):
                        from miden.workspace import story_workbench
                        with store.lock:
                            project = store.workspace(q)
                            if route == '/api/w/story':
                                data = story_workbench.records(project)
                            elif route == '/api/w/context':
                                data = story_workbench.context(project,q['path'],q.get('viewpoint',''))
                            elif route == '/api/w/organization':
                                data = story_workbench.organization(project)
                            elif route == '/api/w/gacha-runs':
                                data = story_workbench.gacha_runs(project,q.get('id'),q.get('offset',0))
                            else:
                                data = story_workbench.gacha_profiles(project) if q.get('profiles')=='1' else story_workbench.gacha_state(project,q.get('owner'),q.get('pool'),q.get('offset',0))
                    elif route == '/api/w/image':
                        with store.lock:
                            project = store.workspace(q)
                            rel = q['path'].replace('\\', '/')
                            image = (project.root / rel).resolve()
                            parts = image.relative_to(project.root).parts
                            if any(p.startswith('.') or p in ('_维护备份',) for p in parts):
                                raise PermissionError('不能读取内部文件')
                            mime = {'.png':'image/png', '.jpg':'image/jpeg', '.jpeg':'image/jpeg', '.gif':'image/gif', '.webp':'image/webp'}.get(image.suffix.lower())
                            if not mime or image.stat().st_size > 20_000_000:
                                raise ValueError('仅支持20MB以内的PNG/JPEG/GIF/WebP图片')
                            return self.send(200, image.read_bytes(), mime)
                    elif route == '/api/w/doc':
                        with store.lock:
                            data = store.workspace(q).document(q['path'])
                    elif route == '/api/w/entity-usage':
                        with store.lock:
                            data = store.workspace(q).entity_usage(q.get('id'))
                    elif route == '/api/w/search':
                        with store.lock:
                            data = store.workspace(q).search(q['q'], library=q.get('library') == '1',
                                                     mode=q.get('mode', 'literal'),
                                                      case=q.get('case', '1') != '0',
                                                      manuscript=q.get('manuscript') == '1')
                    elif route == '/api/w/history':
                        with store.lock:
                            data = store.workspace(q).history_entries(q['path'])
                    elif route == '/api/templates':
                        with store.lock:
                            data = store.shared_templates()
                    elif route == '/api/templates/doc':
                        with store.lock:
                            data = store.read_shared_template(q['name'])
                    elif route == '/api/templates/tree':
                        with store.lock:
                            data = store.read_tree_template(q['name'])
                    elif route == '/api/w/templates':
                        with store.lock:
                            project = store.workspace(q)
                            kind = q.get('kind', 'chapter')
                            data = project.all_templates() if kind in ('', 'all') else project.templates(kind)
                    elif route == '/api/bootstrap':
                        sample = miden_paths.code_root()/'资料库示例'
                        data = {'app': 'miden-local-studio', 'dataRoot': str(store.base), 'token': token, 'codeStamp': code_stamp, 'books': store.books(), 'sourcesRoot': str(store.sources),
                                'examples': [{'name':'资料库示例','root':str(sample)}] if sample.is_dir() else []}
                    elif route == '/api/books':
                        data = {'books': store.books()}
                    elif route == '/api/chapters':
                        data = store.chapters(q['book'])
                    elif route == '/api/chapter':
                        with store.lock:
                            data = store.chapter(q['book'], q['no'])
                    elif route == '/api/notes':
                        data = store.notes(q.get('book'), q.get('usable') == '1')
                    elif route == '/api/note/image':
                        with store.lock:
                            note = store.note(q['id'])
                            source = store.note_path(note)
                            image_root = store.require_book(note['book']) if note['book'] else store.lib
                            image = bounded(image_root, source.parent / q['path'])
                            if any(part.startswith('.') for part in image.relative_to(image_root).parts):
                                raise PermissionError('不能读取内部文件')
                            mime = {'.png':'image/png', '.jpg':'image/jpeg', '.jpeg':'image/jpeg', '.gif':'image/gif', '.webp':'image/webp'}.get(image.suffix.lower())
                            if not mime or image.stat().st_size > 20_000_000:
                                raise ValueError('仅支持20MB以内的PNG/JPEG/GIF/WebP图片')
                            return self.send(200, image.read_bytes(), mime)
                    elif route == '/api/note':
                        data = store.note(q['id'])
                    elif route == '/api/note-search':
                        data = store.search_notes(q['q'], '' if q.get('scope') == 'global' else q.get('book'))
                    elif route == '/api/find':
                        data = store.find(q['book'], q['q'])
                    elif route == '/api/sources':
                        data = store.sources_list()
                    elif route == '/api/source':
                        data = store.source(q['path'])
                    elif route == '/api/p/tree':
                        data = store.project().scan()
                    elif route == '/api/p/doc':
                        data = store.project().read_doc(q['path'])
                    elif route == '/api/p/defs':
                        data = {'entries': store.project().parse_defs()}
                    elif route == '/api/p/problems':
                        data = store.project().problems()
                    elif route == '/api/p/complete':
                        data = store.project().complete(q.get('q', ''))
                    elif route == '/api/p/impact':
                        data = store.project().impact(q['path'])
                    elif route == '/api/p/trash':
                        data = store.project().trash_list()
                    elif route == '/api/p/pair':
                        data = store.project().pair(q['path'])
                    elif route == '/api/p/index/status':
                        with store.connect() as db:
                            store.ensure_schema(db)
                            rows = db.execute('SELECT origin, missing, COUNT(*) c FROM notes GROUP BY origin, missing').fetchall()
                            total = db.execute('SELECT COUNT(*) c FROM notes').fetchone()['c']
                        data = {'total': total,
                                'scanned': sum(r['c'] for r in rows if r['origin'] == 'scanned'),
                                'authored': sum(r['c'] for r in rows if r['origin'] == 'authored'),
                                'missing': sum(r['c'] for r in rows if r['missing']),
                                'detail': [dict(r) for r in rows]}
                    elif route == '/api/p/info':
                        data = store.project().open()
                    elif route == '/api/stats':
                        data = store.stats()
                    elif route == '/api/ai/status':
                        data = {**ai.status(store.base), 'namegen': namegen_ai_status(store.base)}
                    elif route == '/api/namegen/catalog':
                        data = namegen_catalog()
                    elif route == '/api/namegen/state':
                        with store.lock:
                            data = load_global_namegen(store.base) if q.get('global') == '1' else load_namegen_state(store.workspace(q).root)
                    elif route == '/api/namegen/ai':
                        data = namegen_ai_status(store.base)
                    elif route == '/api/history':
                        data = store.history(q['book'], q['no'], q.get('item'))
                    else:
                        return self.send(404, {'error': '接口不存在'})
                    return self.send(200, data)
                if route.startswith('/preview/assets/'):
                    root, rel = assets, unquote(route[len('/preview/assets/'):])
                elif route.startswith('/assets/'):
                    root, rel = assets, unquote(route[len('/assets/'):])
                elif route.startswith('/preview/'):
                    root, rel = preview, unquote(route[len('/preview/'):]) or 'index.html'
                else:
                    root, rel = app, unquote(route.lstrip('/') or 'index.html')
                if root is assets and not (root / rel).is_file():
                    for candidate in legacy_asset(rel):
                        if (root / candidate).is_file():
                            rel = candidate
                            break
                p = bounded(root, root / rel)
                allowed_namegen = root == app and rel.startswith('namegen/') and rel.endswith('.json')
                if root == app and not allowed_namegen and rel not in STATIC_NAMES:
                    return self.send(404, {'error': '页面不存在'})
                if not p.is_file() or (p.suffix not in STATIC_SUFFIXES and not allowed_namegen):
                    return self.send(404, {'error': '页面不存在'})
                if p.suffix == '.ogg':
                    return self.send_audio(p)
                if p.suffix == '.md':
                    return self.send(200, p.read_bytes(), 'text/plain; charset=utf-8')
                return self.send(200, p.read_bytes(), mimetypes.guess_type(p.name)[0] or 'application/octet-stream')
            except MissingNote as e:
                self.send(404, {'error': str(e), 'errorCode': 'note_missing'})
            except (ValueError, KeyError, FileNotFoundError) as e:
                self.send(400, {'error': str(e)})
            except PermissionError as e:
                self.send(403, {'error': str(e)})
            except Exception as e:
                self.send(500, {'error': str(e)})

        def do_POST(self):
            try:
                # 请求在分派前经过来源、会话、类型和大小检查，业务入口再验证目标工程及具体字段。
                self.validate_host()
                if self.headers.get('X-Workspace-Token') != token:
                    raise PermissionError('会话已更新，请刷新页面后重试')
                if self.headers.get_content_type() != 'application/json':
                    raise ValueError('需要 JSON 请求')
                size = int(self.headers.get('Content-Length', '0'))
                maximum = 112_000_000 if urlparse(self.path).path == '/api/restore-backup' else (17_000_000 if urlparse(self.path).path in ('/api/w/mobile-preview','/api/w/mobile-apply','/api/mobile/import') else 3_000_000)
                if not 0 < size <= maximum:
                    raise ValueError('请求内容过大或为空')
                b = json.loads(self.rfile.read(size))
                route = urlparse(self.path).path
                if route.startswith('/api/sync/'):
                    from miden.compat import lan_sync
                    with store.lock:
                        sync = lan_sync.manager(store)
                        action = route.rsplit('/',1)[-1]
                        if action == 'start': data = sync.start(b['scope'],allow_new=bool(b.get('allowNew')))
                        elif action == 'code': data = {'code':sync.pairing(b['address'])}
                        elif action == 'stop': data = sync.stop()
                        elif action == 'pair': data = sync.connect(b['code'],b.get('name','我的安卓设备'))
                        elif action == 'projects':
                            data = lan_sync.request(sync.peer(b['peer']),'/projects',{})
                            data['localProjects'] = []
                            for row in store.books():
                                project = store.workspace({'book':row['name']})
                                data['localProjects'].append({'projectId':project.open()['projectId'],'name':row['name']})
                        elif action == 'preview': data = sync.client_preview(b['peer'],b['projectId'],b.get('choices'))
                        elif action == 'commit': data = sync.client_commit(b['plan'])
                        elif action == 'restore': data = sync.restore(b['book'])
                        elif action in ('revoke','forget'):
                            from miden.compat.sync_files import write_bytes, encode
                            path = sync.root/('clients.json' if action=='revoke' else 'peers.json')
                            peers = lan_sync.read_json(path)
                            peers.pop(b['peer'],None);write_bytes(path,encode(peers));data={'ok':True}
                        else: raise ValueError('同步操作不存在')
                elif route == '/api/mobile/import':
                    from miden.compat import mobile_workspace
                    with store.lock:
                        data = mobile_workspace.import_project(store, b['packet'])
                elif route == '/api/mobile/changes':
                    from miden.compat import mobile_workspace
                    with store.lock:
                        data = mobile_workspace.export_changes(store.workspace(b))
                elif route.startswith('/api/recycle/'):
                    from miden.workspace import recycle
                    with store.lock:
                        action=route.rsplit('/',1)[-1]
                        if action=='preview': data=recycle.preview(store,b)
                        elif action=='remove': data=recycle.remove(store,b)
                        elif action=='list': data=recycle.records(store)
                        elif action=='restore': data=recycle.restore(store,b['id'])
                        elif action=='purge-preview': data=recycle.purge_preview(store,b['id'])
                        elif action=='purge': data=recycle.purge(store,b)
                        else: return self.send(404, {'error':'回收接口不存在'})
                elif route.startswith('/api/templates/'):
                    if route == '/api/templates/new':
                        with store.lock:
                            data = store.new_shared_template(b.get('title', ''), b.get('appliesTo', ''), b.get('body', ''), b.get('category', ''))
                    elif route == '/api/templates/tree/save':
                        with store.lock:
                            data = store.save_tree_template(b['name'], b['tree'], b.get('expected'))
                    elif route == '/api/templates/meta':
                        with store.lock:
                            data = store.update_shared_template_meta(b['name'], b.get('title'), b.get('appliesTo'), b.get('category'))
                    elif route == '/api/templates/delete':
                        with store.lock:
                            data = store.delete_template(b.get('scope', 'global'), b.get('book', ''), b.get('name', ''))
                    elif route == '/api/templates/move':
                        with store.lock:
                            data = store.move_template(b.get('scope', 'global'), b.get('book', ''), b.get('name', ''), b.get('targetScope', 'book'), b.get('targetBook'))
                    elif route == '/api/templates/save':
                        with store.lock:
                            data = store.save_shared_template(b['name'], b['text'], b.get('expected', ''))
                    else:
                        return self.send(404, {'error': '模板接口不存在'})
                elif route == '/api/namegen/ai/ping':
                    data = namegen_ai_ping(store.base)
                elif route == '/api/namegen/ai/generate':
                    if not isinstance(b.get('prompt'), str):
                        raise ValueError('缺少提示词')
                    data = namegen_ai_generate(b['prompt'], b.get('meta'), root=store.base)
                elif route == '/api/namegen/state':
                    with store.lock:
                        is_global = bool(b.get('global'))
                        if is_global:
                            state = load_global_namegen(store.base)
                        else:
                            scope = {k: b[k] for k in ('book', 'root') if b.get(k)}
                            project = store.workspace(scope)
                            state = load_namegen_state(project.root)
                        entry = b.get('entry') if isinstance(b.get('entry'), dict) else {}
                        action = b.get('action')
                        key = (str(entry.get('name', '')), str(entry.get('civ', '')))
                        if action == 'favorite':
                            if not entry.get('name'):
                                raise ValueError('收藏缺少名称')
                            if not any((str(f.get('name', '')), str(f.get('civ', ''))) == key for f in state['favorites']):
                                entry['savedAt'] = datetime.now().isoformat(timespec='seconds')
                                state['favorites'].insert(0, entry)
                            state['favorites'] = state['favorites'][:500]
                        elif action == 'unfavorite':
                            state['favorites'] = [f for f in state['favorites'] if (str(f.get('name', '')), str(f.get('civ', ''))) != key]
                        elif action == 'history':
                            if entry.get('name'):
                                entry['usedAt'] = datetime.now().isoformat(timespec='seconds')
                                state['history'].append(entry)
                        else:
                            raise ValueError('未知的取名器操作')
                        data = save_global_namegen(state, store.base) if is_global else save_namegen_state(project.root, state)
                elif route in ('/api/w/mobile-export','/api/w/mobile-preview','/api/w/mobile-apply'):
                    from miden.compat import mobile_exchange
                    with store.lock:
                        project=store.workspace(b)
                        if route.endswith('mobile-export'): data=mobile_exchange.export_project(project, full_text=bool(b.get('fullText')))
                        elif route.endswith('mobile-preview'): data=mobile_exchange.prepare(project,b.get('packet'))
                        else: data=mobile_exchange.apply(project,b.get('packet'),b.get('token'))
                elif route == '/api/w/backup':
                    from miden.workspace import portable
                    with store.lock:
                        archive = portable.snapshot(store, b)
                    return self.send(200, archive, 'application/zip')
                elif route == '/api/restore-backup':
                    import base64
                    from miden.workspace import portable
                    archive = base64.b64decode(b['archive'], validate=True)
                    with store.lock:
                        data = portable.restore(store, b['name'], archive)
                elif route == '/api/w/diff':
                    from miden.workspace import diffing
                    old_text = b.get('a') or ''
                    new_text = b.get('b') or ''
                    if not isinstance(old_text, str) or not isinstance(new_text, str):
                        raise ValueError('对比内容必须是文本')
                    if len(old_text) + len(new_text) > 4_000_000:
                        raise ValueError('对比内容过大')
                    data = diffing.line_diff(old_text, new_text)
                elif route == '/api/w/export':
                    from miden.workspace import exporters
                    fmt = str(b.get('format') or 'md').lower()
                    with store.lock:
                        project = store.workspace(b)
                        from miden.workspace import story_workbench
                        nodes = story_workbench.organization(project)['chapters']
                        paths = b.get('paths')
                        if paths is None:
                            paths = [n['path'] for n in nodes]
                        if not isinstance(paths, list) or len(paths) != len(set(paths)):
                            raise ValueError('章节选择无效')
                        allowed = {n['path'] for n in nodes}
                        chapters = []
                        for index, path in enumerate(paths):
                            if path not in allowed:
                                raise ValueError('只能导出本工程的正文或场景')
                            doc = project.document(path)
                            match = re.search(r'第(\d+)章', Path(path).name)
                            number = (int(match[1]) if match else index + 1) if doc['resourceType']=='chapter' else None
                            if b.get('chapters') and number not in b['chapters']:
                                continue
                            chapters.append({'no': number, 'title': doc['title'], 'text': doc['text']})
                    if not chapters:
                        raise ValueError('没有可导出的章节')
                    data, mimetype, filename = exporters.build(fmt, project.root.name, chapters)
                    headers = {'Content-Disposition': "attachment; filename*=UTF-8''" + quote(filename)}
                    return self.send(200, data, mimetype, headers)
                elif route.startswith('/api/w/'):

                    with store.lock:
                        project = store.workspace(b)
                        if route == '/api/w/review':
                            from miden.workspace import writing_state
                            data = writing_state.update(project, b)
                        elif route in ('/api/w/story','/api/w/organization','/api/w/gacha','/api/w/gacha-runs','/api/w/chapter-link'):
                            from miden.workspace import story_workbench
                            if route == '/api/w/story':
                                data = story_workbench.add_record(project,b)
                            elif route == '/api/w/organization':
                                data = story_workbench.reorder(project,b)
                            elif route == '/api/w/chapter-link':
                                data = story_workbench.link_chapter(project,b)
                            else:
                                data = story_workbench.save_gacha_run(project,b) if route == '/api/w/gacha-runs' else story_workbench.save_gacha(project,b)
                        elif route == '/api/w/new':
                            data = project.create(b['kind'], b['title'], b.get('parent'), b.get('params'))
                        elif route == '/api/w/calculate':
                            from miden.tools import calculator
                            data = calculator.calculate(b['data'])
                        elif route == '/api/w/folder':
                            data = project.folder(b.get('parent', ''), b['title'])
                        elif route == '/api/w/save':
                            # 路由接收工程作用域、当前稿和读取时的版本号。数据一致性由 Store 与工程模块处理。
                            data = store.save_workspace_document(project, b['path'], b['text'], b['revision'],
                                                                 b.get('metadata'), b.get('book'))
                        elif route == '/api/w/template/apply':
                            data = project.apply_template(b['path'], b['template'], dry=bool(b.get('dry')))
                        elif route == '/api/w/move-folder':
                            from miden.workspace import recycle
                            from miden.workspace.resources import component
                            info=recycle.preview(store,dict(b,kind='resource'))
                            if info['token']!=b.get('token'):raise ResourceConflict('目录内容已变化，请重新预览')
                            source=Path(info['original']);target=project.path(b['to'],folder=True)
                            if not source.is_dir() or source==project.root or target==project.root or target.is_relative_to(source):
                                raise ValueError('目录移动范围无效')
                            for part in target.relative_to(project.root).parts:
                                if component(part)!=part:raise ValueError('目标目录名称无效')
                            if target.exists():raise FileExistsError(str(target))
                            target.parent.mkdir(parents=True,exist_ok=True)
                            source.rename(target)
                            old=source.relative_to(project.root).as_posix();new=target.relative_to(project.root).as_posix()
                            ids=project.ids()
                            for rel,ident in list(ids['docs'].items()):
                                if rel.startswith(old+'/'):
                                    ids['docs'][new+rel[len(old):]]=ident
                                    del ids['docs'][rel]
                            project._save('ids.json',ids)
                            store.relocate_notes(source, target, folder=True)
                            data=dict(path=new)
                        elif route == '/api/w/rename':
                            # Validate both paths, including the extension, before using the legacy mover.
                            source, target = project.path(b['path']), project.path(b['to'])
                            from miden.workspace.resources import component
                            for part in target.relative_to(project.root).parts:
                                if component(part) != part:
                                    raise ValueError('目标路径包含无效名称')
                            if source.suffix != target.suffix:
                                raise ValueError('改名不能改变资源格式')
                            if not source.is_file():
                                raise FileNotFoundError(b['path'])
                            if target.exists():
                                raise ValueError('目标文件已存在')
                            if not b.get('revision') or project.document(b['path'])['revision'] != b['revision']:
                                raise ResourceConflict('文件已被外部修改，请先重新载入')
                            target.parent.mkdir(parents=True, exist_ok=True)
                            source.rename(target)
                            ids = project.ids()
                            ident = ids['docs'].pop(b['path'], None)
                            if ident:
                                ids['docs'][b['to']] = ident
                                project._save('ids.json', ids)
                            store.relocate_notes(source, target)
                            data = project.document(b['to'])
                        else:
                            return self.send(404, {'error': '接口不存在'})
                elif route == '/api/p/index':
                    data = store.rebuild_index(bool(b.get('dry', True)))
                elif route == '/api/p/open':
                    root = b['root']
                    data = store.open_project(root)
                elif route == '/api/p/new':
                    data = store.project().typed_new(b['kind'], b.get('params') or {}, bool(b.get('dry')))
                elif route == '/api/p/doc/save':
                    data = store.project().write_doc(b['path'], b['text'], b.get('revision'), b.get('status'))
                elif route == '/api/p/delete':
                    data = store.project().delete_doc(b['path'], bool(b.get('dry', True)))
                elif route == '/api/p/restore':
                    data = store.project().restore_doc(b['item'])
                elif route == '/api/p/rename':
                    data = store.project().rename(b['from'], b['to'], bool(b.get('dry', True)))
                elif route in ('/api/book/rename-preview', '/api/book/rename'):
                    from miden.service import book_rename
                    with store.lock:
                        data = (book_rename.preview(store, b['book']) if route.endswith('-preview')
                                else book_rename.rename(store, b))
                elif route == '/api/book/new':
                    data = store.new_book(b['title'], b.get('synopsis', ''))
                elif route == '/api/chapter/new':
                    data = store.new_chapter(b['book'], b['title'])
                elif route == '/api/chapter/save':
                    data = store.write_chapter(b['book'], b['no'], b['title'], b['text'], b['revision'], b.get('status', '草稿'))
                elif route == '/api/note/save':
                    data = store.write_note(b)
                elif route == '/api/source/import':
                    source = store.source(b['path'])
                    data = store.write_note({**source, 'title': b.get('title') or source['title'], 'book': b.get('book', ''),
                                             'kind': b.get('kind', '笔记'), 'status': '草稿'})
                elif route == '/api/link':
                    data = store.link(b['book'], b['id'], b.get('no'), b.get('remove', False))
                elif route == '/api/annotate':
                    data = store.annotate(b)
                elif route == '/api/ai':
                    # Only a deliberate UI click reaches this route. No background AI requests.
                    book = b['book']
                    store.require_book(book)
                    allowed = {n['id'] for n in store.notes(book, usable=True)}
                    ids = list(dict.fromkeys(b.get('notes', [])))
                    if len(ids) > 15 or not set(ids).issubset(allowed):
                        raise ValueError('只能使用当前作品可用的资料，最多15篇')
                    context = '\n\n'.join(f'【资料：{n["title"]}；状态：{n["status"]}】\n{n["text"]}' for n in (store.note(i) for i in ids))
                    text = b.get('text', '')
                    prompt = b.get('prompt', '')
                    if not prompt or len(context)+len(text)+len(prompt) > 60_000:
                        raise ValueError('请填写任务；正文和资料总长限制为60000字符')
                    data = ai.chat([{'role': 'system', 'content': ai.SYS},
                                    {'role': 'user', 'content': prompt+'\n\n'+context+'\n\n【当前文本】\n'+text}],
                                   purpose='studio-context', root=store.base)
                else:
                    return self.send(404, {'error': '接口不存在'})
                return self.send(200, data)
            except MissingNote as e:
                self.send(404, {'error': str(e), 'errorCode': 'note_missing'})
            except StaleDocument as e:
                self.send(409, {'error': str(e), 'errorCode': 'stale_document'})
            except (Conflict, ResourceConflict) as e:
                self.send(409, {'error': str(e)})
            except FileExistsError:
                self.send(409, {'error': '目标已存在，未覆盖已有文件或作品'})
            except (ValueError, KeyError, FileNotFoundError) as e:
                self.send(400, {'error': str(e)})
            except PermissionError as e:
                self.send(403, {'error': str(e)})
            except Exception as e:
                self.send(500, {'error': str(e)})

    Handler.store = store
    return Handler


class StudioHTTPServer(ThreadingHTTPServer):
    # Chromium opens several asset connections together after a project reload.
    # Keep a bounded backlog large enough for that burst while large files save.
    request_queue_size = 64


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--port', type=int, default=8871)
    parser.add_argument('--port-fallback', action='store_true')
    parser.add_argument('--data-root', type=Path, default=None)
    parser.add_argument('--sources-root', type=Path, default=None)
    args = parser.parse_args()
    store = Store(args.data_root, args.sources_root)
    handler = make_handler(store, secrets.token_urlsafe(32))
    try:
        # 测试可请求 0 号端口由系统分配，启动器从下一条 ready 输出取得真实端口。
        httpd = StudioHTTPServer(('127.0.0.1', args.port), handler)
    except OSError as error:
        if not args.port_fallback or not args.port or error.errno not in (errno.EACCES, errno.EADDRINUSE):
            raise
        httpd = StudioHTTPServer(('127.0.0.1', 0), handler)
    print(f'MIDEN: http://127.0.0.1:{httpd.server_port}/ | data: {store.base}', flush=True)
    httpd.serve_forever()


if __name__ == '__main__':
    main()
