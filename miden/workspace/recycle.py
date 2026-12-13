"""Recoverable file/folder/book removal with preview fingerprints and SQLite snapshot."""
from contextlib import closing
import hashlib
import json
import os
import shutil
import sqlite3
import time
import uuid
import re
from pathlib import Path
from miden.paths import code_root
from miden.workspace.resources import atomic, ResourceConflict


def registry(store):
    return store.tools/'recycle-records'


def recycle_root(store):
    if getattr(store, 'android_session', None):
        return store.tools/'recycle'
    return store.tools/'recycle' if store.base==code_root() else store.tools/'test-recycle'


def records(store):
    folder=registry(store)
    result=[]
    for p in sorted(folder.glob('*.json'),reverse=True):
        data=json.loads(p.read_text(encoding='utf-8'))
        if data.get('state') in ('moved','prepared') and Path(data['payload']).exists():
            result.append(data)
    return result


def reserved_book(store, title):
    expected=str(store.book(title))
    return any(r['kind']=='book' and r['original']==expected for r in records(store))


def target(store, request):
    kind=request.get('kind')
    if kind=='book':
        store.require_book(request['book']);base=store.books_root;src=base/request['book'];label=request['book']
    elif kind=='note':
        note=store.note(request['id']);src=store.base/note['path'];base=store.base;label=note['title']
    elif kind=='template':
        path=store._template_path(request.get('name',''))
        base=store.templates_dir;src=path;label=path.name
    elif kind=='resource':
        project=store.workspace(request);rel=request.get('path','')
        if not rel or rel in ('.','/') or '..' in Path(rel).parts or Path(rel).is_absolute():
            raise ValueError('不能按普通资源删除工程根目录')
        project.path(rel,folder=True);base=project.root;src=base/rel;label=src.name
        if src==base: raise ValueError('不能删除工程根目录')
    else: raise ValueError('删除对象类型无效')
    base=base.resolve();src=Path(src)
    # Reject symlinks/junctions at every path segment, not merely the resolved leaf.
    raw=base/Path(os.path.relpath(src,base))
    for node in [raw,*raw.parents]:
        if node==base:break
        if node.is_symlink() or (hasattr(node,'is_junction') and node.is_junction()):
            raise ValueError('不通过链接或目录联接删除内容')
    src=src.resolve();src.relative_to(base)
    if kind=='resource' and src==base:raise ValueError('不能按资源删除工程根目录')
    if not src.exists():raise FileNotFoundError(str(src))
    return src,base,label


def fingerprint(src):
    digest=hashlib.sha256(str(src.resolve()).encode('utf-8'));count=0;size=0;names=[]
    paths=[src]
    if src.is_dir():
        for directory,dirs,files in os.walk(src,followlinks=False):
            paths.extend(Path(directory)/name for name in sorted(dirs+files))
            if len(paths)>20000:raise ValueError('目录内容超过本次安全预览上限，请拆分整理')
    for p in sorted(paths):
        if p.is_symlink() or (hasattr(p,'is_junction') and p.is_junction()):raise ValueError('目录包含链接或目录联接，未移动')
        rel=str(p.relative_to(src)) if p!=src else '.'
        digest.update(rel.encode('utf-8'));digest.update(b'D' if p.is_dir() else b'F')
        if p.is_file():
            count+=1;size+=p.stat().st_size
            if size>1024**3:raise ValueError('目录超过1GiB安全预览上限，请分批处理')
            with p.open('rb') as stream:
                for chunk in iter(lambda:stream.read(1024*1024),b''):digest.update(chunk)
            if len(names)<12:names.append(rel)
    return dict(token=digest.hexdigest(),files=count,bytes=size,examples=names)


def preview(store, request):
    src,base,label=target(store,request)
    return dict(kind=request['kind'],label=label,original=str(src),root=str(base),directory=src.is_dir(),**fingerprint(src))


def remove(store, request):
    # 确认时重新生成预览，只对用户确认过且状态仍一致的目标执行移入回收站。
    info=preview(store,request)
    if request.get('token')!=info['token']:raise ResourceConflict('删除预览后内容已变化，请重新预览；未删除')
    src=Path(info['original']).resolve();base=Path(info['root']).resolve();src.relative_to(base)
    ident=time.strftime('%Y%m%d-%H%M%S')+'-'+uuid.uuid4().hex
    bucket=(recycle_root(store)/ident).resolve();bucket.relative_to(recycle_root(store).resolve())
    bucket.mkdir(parents=True,exist_ok=False);payload=bucket/'content'/src.name
    payload.parent.mkdir()
    # SQLite includes authored annotations and links. Preserve a consistent backup,
    # and retain live rows so restoration does not overwrite later unrelated work.
    with store.connect() as db,closing(sqlite3.connect(bucket/'studio-before.sqlite3')) as snapshot:db.backup(snapshot)
    record=dict(info,id=ident,payload=str(payload),state='prepared',scope={k:request[k] for k in ('book','root','path','id') if k in request})
    # 文件移动前记录来源、暂存位置和状态，移动成功后再把状态标为 moved。
    record_path=registry(store)/(ident+'.json');atomic(record_path,json.dumps(record,ensure_ascii=False,indent=2))
    atomic(bucket/'manifest.json',json.dumps(record,ensure_ascii=False,indent=2))
    shutil.move(str(src),str(payload))
    record['state']='moved';atomic(record_path,json.dumps(record,ensure_ascii=False,indent=2))
    return record


def restore(store, ident):
    if not isinstance(ident,str) or not ident or Path(ident).name!=ident or '/' in ident or '\\' in ident:
        raise ValueError('回收记录ID无效')
    path=registry(store)/(ident+'.json');record=json.loads(path.read_text(encoding='utf-8'))
    src=Path(record['payload']).resolve();src.relative_to(recycle_root(store).resolve())
    dst=Path(record['original']);base=Path(record['root']).resolve();dst.resolve().relative_to(base)
    if not base.is_dir():raise ValueError('原工程目录不存在，请先恢复工程')
    for node in [dst,*dst.parents]:
        if node==base:break
        if node.is_symlink() or (hasattr(node,'is_junction') and node.is_junction()):raise ValueError('恢复目标包含链接，未恢复')
    if dst.exists():raise FileExistsError('原位置已有同名内容，未覆盖')
    if not src.exists():raise FileNotFoundError('回收内容不存在')
    dst.parent.mkdir(parents=True,exist_ok=True);shutil.move(str(src),str(dst))
    record['state']='restored';atomic(path,json.dumps(record,ensure_ascii=False,indent=2))
    return dict(restored=True,original=str(dst))


def purge_preview(store, ident):
    """Validate the registered bucket, never accept a caller-supplied disk path."""
    if not isinstance(ident,str) or not re.fullmatch(r'\d{8}-\d{6}-[0-9a-f]{32}',ident):
        raise ValueError('回收记录ID无效')
    record=json.loads((registry(store)/(ident+'.json')).read_text(encoding='utf-8'))
    root=recycle_root(store).resolve()
    bucket=recycle_root(store)/ident
    if bucket.is_symlink() or bucket.is_junction():raise ValueError('回收目录包含链接')
    bucket=bucket.resolve();bucket.relative_to(root)
    if bucket.parent!=root or record.get('id')!=ident or record.get('state') not in ('moved','prepared'):
        raise ValueError('回收记录状态无效')
    payload=Path(record['payload']).resolve();payload.relative_to(bucket/'content')
    if not payload.exists():raise ValueError('待删除的回收内容不存在')
    return dict(id=ident,label=record['label'],bucket=str(bucket),**fingerprint(bucket))


def purge(store, request):
    info=purge_preview(store,request.get('id'))
    if request.get('confirmation')!='永久删除':raise ValueError('需要明确确认永久删除，操作不可恢复')
    if request.get('token')!=info['token']:raise ResourceConflict('回收内容已变化，请重新预览')
    # purge_preview checked the absolute bucket, its parent, descendants and registry.
    shutil.rmtree(Path(info['bucket']))
    path=registry(store)/(info['id']+'.json')
    record=json.loads(path.read_text(encoding='utf-8'));record.update(state='purged',purgedAt=time.time())
    atomic(path,json.dumps(record,ensure_ascii=False,indent=2))
    return dict(purged=True,bytes=info['bytes'])
