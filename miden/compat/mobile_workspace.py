"""Materialize a desktop handoff as a normal MIDEN filesystem project on phone.

No second editor model. Baselines survive alongside the real project; imports
never replace an existing book or discard local edits.

Status: 已退出产品范围，仅兼容保留（旧草稿与旧工程恢复）。不接新功能。
"""
import hashlib
import json
import os
import re
import tempfile
from pathlib import Path, PurePosixPath
from miden.workspace.resources import NovelProject, atomic, component
from miden.workspace.project import split_front, meta_dir_for
from miden.compat import mobile_exchange as exchange


def import_project(store, packet):
    if not isinstance(packet, dict) or (packet.get('format'), packet.get('version'), packet.get('kind')) != (exchange.FORMAT, 1, 'project'):
        raise ValueError('请选择电脑端“手机接续”带出的工程包')
    if len(json.dumps(packet, ensure_ascii=False).encode()) > exchange.LIMIT:
        raise ValueError('工程包超过16MB')
    for key in ('projectId', 'transferId'):
        if not isinstance(packet.get(key), str) or not re.fullmatch(r'[A-Za-z0-9-]{8,64}', packet[key]):
            raise ValueError('工程身份无效')
    documents = packet.get('documents')
    if not isinstance(documents, list) or len(documents) > 2000:
        raise ValueError('工程文档列表无效')
    for directory in store.books_root.iterdir():
        meta = meta_dir_for(directory)/'project.json'
        if meta.is_file() and json.loads(meta.read_text(encoding='utf-8')).get('projectId') == packet['projectId']:
            raise ValueError('本机已有同一工程。未覆盖本地稿，请先导出接续修改；重新带出前保留工程备份')
    title = component(packet.get('name', ''))
    target = store.books_root/title
    if target.exists():
        raise ValueError('工程列表已有同名作品，未覆盖')
    ids = {}; paths = set(); prepared = []
    for doc in documents:
        if not isinstance(doc, dict): raise ValueError('文档条目无效')
        path = doc.get('path'); ident = doc.get('docId'); raw = doc.get('source')
        if not isinstance(path, str) or '\\' in path or ':' in path:
            raise ValueError('工程路径无效')
        rel = PurePosixPath(path)
        if rel.is_absolute() or str(rel) != path or any(p in ('..', '.') or p.startswith('.') for p in rel.parts) or rel.suffix.lower() not in ('.md', '.txt'):
            raise ValueError('工程路径越界或文件类型不支持')
        if not isinstance(ident, str) or not re.fullmatch(r'[A-Za-z0-9-]{8,64}', ident) or ident in ids.values() or path.casefold() in paths:
            raise ValueError('文档身份或路径重复')
        if not isinstance(raw, str) or hashlib.sha256(raw.encode()).hexdigest() != doc.get('baseHash'):
            raise ValueError('工程源文校验失败')
        meta, body, _ = split_front(raw)
        if body != doc.get('text') or (meta.get('id') and meta['id'] != ident):
            raise ValueError('工程源文与文档身份不一致')
        ids[path] = ident; paths.add(path.casefold()); prepared.append((path, raw))
    # Validate everything before writing. Incomplete staging stays hidden for recovery.
    staging = Path(tempfile.mkdtemp(prefix='.mobile-import-', dir=store.books_root))
    for path, raw in prepared:
        atomic(staging/path, raw)
    project = NovelProject(staging)
    project._save('project.json', {'projectId': packet['projectId'], 'name': title})
    project._save('ids.json', {'docs': ids})
    project._save('manuscript.json', {'order': [d['docId'] for d in documents if d['resourceType'] in ('chapter','scene')]})
    # Share the same compressed, content-addressed baseline layout as desktop.
    # Do not keep another complete plaintext source/body in a JSON library.
    from miden.workspace import history_store
    for doc in documents:
        obj = exchange.object_path(project, doc['baseHash'])
        if not obj.exists(): history_store.write(Path(str(obj)[:-3]), doc['source'])
    origin = {k:v for k,v in packet.items() if k != 'documents'}
    origin['documents'] = [{k:v for k,v in d.items() if k not in ('source','text')} for d in documents]
    project._save('mobile-origin.json', origin)
    project.open()
    # Check actual resource decoding before publishing on the bookshelf.
    for doc in documents:
        actual = project.document(doc['path'])
        if actual['docId'] != doc['docId'] or actual['resourceType'] != doc['resourceType']:
            raise ValueError('工程资源类型与源文不一致，导入停止')
    os.rename(staging, target)
    store.index_existing()
    return {'name': title, 'projectId': packet['projectId'], 'documents': len(documents), 'excluded': packet.get('excluded', [])}


def export_changes(project):
    path = project.meta_dir/'mobile-origin.json'
    if not path.is_file():
        return {'packet': None, 'unsupported': [],
                'message': '这是本机新建或备份恢复的作品。请导出完整工程备份，在电脑工程列表选择“恢复工程备份”作为新工程打开。接续修改包用于从电脑带入的同一本工程。'}
    origin = json.loads(path.read_text(encoding='utf-8'))
    baseline = {d['docId']: d for d in origin['documents']}
    documents = []; unsupported = []; seen = set()
    for node in project.tree():
        if node.get('directory'): continue
        doc = project.document(node['path']); old = baseline.get(doc['docId'])
        seen.add(doc['docId'])
        if old:
            source = old.get('source') if 'source' in old else exchange.read_object(project, old['baseHash'])
            base_text = split_front(source)[1]
            if not old['editable']:
                if project.read_raw(project.path(doc['path'])) != source: unsupported.append(doc['title'])
                continue
            raw = project.read_raw(project.path(doc['path']))
            old_meta = split_front(source)[0]; new_meta = split_front(raw)[0]
            old_meta.pop('标题', None); new_meta.pop('标题', None)
            if old_meta != new_meta or doc['path'] != old['path']:
                unsupported.append(doc['title']+'（属性或路径）')
            if doc['text'] == base_text and doc['title'] == old['title']:
                continue
            documents.append({'docId': doc['docId'], 'title': doc['title'], 'text': doc['text'], 'baseHash': old['baseHash']})
        elif doc['resourceType'] == 'chapter':
            documents.append({'docId': doc['docId'], 'title': doc['title'], 'text': doc['text'], 'baseHash': None})
        else:
            unsupported.append(doc['title'])
    unsupported.extend(d['title']+'（已删除）' for ident,d in baseline.items() if ident not in seen)
    result = dict(format=exchange.FORMAT, version=1, kind='changes', projectId=origin['projectId'],
                  transferId=origin['transferId'], name=origin['name'], documents=documents)
    if len(json.dumps(result, ensure_ascii=False).encode()) > exchange.LIMIT:
        raise ValueError('修改包超过16MB，请先导出完整工程备份')
    return {'packet': result, 'unsupported': unsupported,
            'message': '接续包包含文字正文与标题、新章节；其他属性、新资料、删除和结构改动请同时导出完整工程备份'}
