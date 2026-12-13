"""Content-addressed, three-way project synchronization. No network or SQLite copying.

Manifests are path -> SHA256. Missing paths are deletions only relative to an
agreed baseline. Every replaced/deleted byte remains in the local object store.

Status: 已退出产品范围，仅兼容保留（旧数据读取与旧备份恢复）。不接新功能。
"""
import base64
import gzip
import hashlib
import json
import os
import re
import tempfile
import time
import uuid
from pathlib import Path, PurePosixPath
from miden.workspace.portable import secret, linked
from miden.workspace.resources import NovelProject, ResourceConflict, FORMAT_SUFFIX, RESOURCE_SUFFIXES, suffix_kind
from miden.workspace.project import META_DIR

LIMIT = 64 * 1024 * 1024
MAX_FILES = 6000
EXTENSIONS = {*RESOURCE_SUFFIXES,'.png','.jpg','.jpeg','.webp','.gif','.ogg'}
PRIVATE = {'.git','.history','node_modules','__pycache__','_维护备份','.venv','history','trash','mobile-objects','mobile-sessions','sync-objects','sync-backups'}
META_ROOTS = (META_DIR,)


def meta_root(path):
    """同步路径所属的元数据目录名；普通资源路径返回 None。"""
    parts = PurePosixPath(path).parts
    return parts[0] if parts and parts[0] in META_ROOTS else None


def meta_root_of(manifest):
    """合并后清单中的元数据目录名。"""
    heads = {PurePosixPath(path).parts[0] for path in manifest if PurePosixPath(path).parts}
    return META_DIR if META_DIR in heads else None


def digest(raw): return hashlib.sha256(raw).hexdigest()
def encode(value): return json.dumps(value,ensure_ascii=False,sort_keys=True,separators=(',',':')).encode('utf-8')
def manifest_id(value): return digest(encode(value))


def identifier(value):
    if not isinstance(value,str) or not re.fullmatch(r'[A-Za-z0-9-]{8,64}',value): raise ValueError('同步身份无效')
    return value


def safe_path(value):
    if not isinstance(value,str) or len(value)>700 or '\\' in value or ':' in value: raise ValueError('同步路径无效')
    path=PurePosixPath(value)
    if path.is_absolute() or str(path)!=value or not path.parts or any(p in ('..','.') or p.endswith((' ','.')) for p in path.parts): raise ValueError('同步路径越界')
    if any(p.casefold().split('.')[0] in {'con','prn','aux','nul',*(f'com{i}' for i in range(1,10)),*(f'lpt{i}' for i in range(1,10))} for p in path.parts): raise ValueError('同步路径使用系统保留名')
    if any(p in PRIVATE for p in path.parts) or secret(Path(value)): raise ValueError('不能同步内部历史、回收站或凭据')
    if path.parts[0] in META_ROOTS:
        if len(path.parts)<2 or path.suffix!='.json' or any(p.startswith(('mobile-','sync-','.')) for p in path.parts[1:]): raise ValueError('不能同步本机状态')
        if path.name in {'index.json','session.json','cache.json'}: raise ValueError('不能同步派生缓存')
    elif any(p.startswith('.') for p in path.parts) or path.suffix.lower() not in EXTENSIONS:
        raise ValueError('同步文件类型不支持')
    return value


def checked_manifest(value):
    if not isinstance(value,dict) or len(value)>MAX_FILES: raise ValueError('同步文件清单过大或无效')
    if sum(len(str(p).encode('utf-8'))+64 for p in value)>4*1024*1024: raise ValueError('同步路径清单超过4MiB')
    folded=set()
    for path,sha in value.items():
        safe_path(path)
        if path.casefold() in folded or not isinstance(sha,str) or not re.fullmatch('[a-f0-9]{64}',sha): raise ValueError('同步清单路径重复或哈希无效')
        folded.add(path.casefold())
    # A file cannot also be an ancestor directory.
    for path in folded:
        if any(str(parent) in folded for parent in PurePosixPath(path).parents if str(parent)!='.'): raise ValueError('同步路径存在文件与目录冲突')
    return value


def write_bytes(path,raw):
    path=Path(path);path.parent.mkdir(parents=True,exist_ok=True)
    fd,name=tempfile.mkstemp(prefix='.sync-',dir=path.parent)
    try:
        with os.fdopen(fd,'wb') as stream: stream.write(raw);stream.flush();os.fsync(stream.fileno())
        os.replace(name,path)
    finally:
        if os.path.exists(name): os.unlink(name)


class Objects:
    def __init__(self,store): self.root=store.tools/'sync'/'objects'
    def path(self,sha):
        if not isinstance(sha,str) or not re.fullmatch('[a-f0-9]{64}',sha): raise ValueError('对象哈希无效')
        return self.root/sha[:2]/(sha+'.gz')
    def put(self,raw):
        sha=digest(raw);path=self.path(sha)
        if not path.exists(): write_bytes(path,gzip.compress(raw,mtime=0))
        return sha
    def get(self,sha):
        with gzip.open(self.path(sha),'rb') as stream: raw=stream.read(LIMIT+1)
        if len(raw)>LIMIT or digest(raw)!=sha: raise ValueError('同步对象损坏，请保留原稿重新检查')
        return raw
    def export(self,hashes): return {sha:base64.b64encode(self.get(sha)).decode('ascii') for sha in set(hashes)}
    def receive(self,values,required):
        if not isinstance(values,dict) or set(values)!=set(required): raise ValueError('上传对象与预览不一致')
        total=0
        for sha,value in values.items():
            if not isinstance(value,str) or len(value)>LIMIT*4//3+8: raise ValueError('对象过大')
            raw=base64.b64decode(value,validate=True);total+=len(raw)
            if total>LIMIT or digest(raw)!=sha: raise ValueError('上传对象校验失败')
            self.put(raw)


def snapshot(project,objects):
    project.open();project.tree()  # Initialize stable identities before taking a snapshot.
    result={};total=0
    for directory,dirs,names in os.walk(project.root,followlinks=False):
        dirs[:]=[d for d in dirs if d not in PRIVATE and (not d.startswith('.') or d in META_ROOTS) and not linked(Path(directory)/d)]
        for name in names:
            path=Path(directory)/name
            if linked(path): continue
            rel=path.relative_to(project.root).as_posix()
            try: safe_path(rel)
            except ValueError: continue
            raw=path.read_bytes();total+=len(raw)
            if total>LIMIT or len(result)>=MAX_FILES: raise ValueError('单书同步当前限制64MiB/6000文件，请拆分大附件')
            result[rel]=objects.put(raw)
    return checked_manifest(result)


_MISSING=object()
def merge_values(base,left,right):
    if left==right: return left
    if left==base: return right
    if right==base: return left
    if isinstance(left,dict) and isinstance(right,dict) and (base is _MISSING or isinstance(base,dict)):
        base={} if base is _MISSING else base;out={}
        for key in set(base)|set(left)|set(right):
            value=merge_values(base.get(key,_MISSING),left.get(key,_MISSING),right.get(key,_MISSING))
            if value is not _MISSING: out[key]=value
        return out
    raise ResourceConflict('双方修改了同一内容')


def plan(base,desktop,phone,objects,choices=None):
    for manifest in (base,desktop,phone): checked_manifest(manifest)
    choices=choices or {};merged={};rows=[];conflicts=[]
    for path in sorted(set(base)|set(desktop)|set(phone)):
        b,l,r=base.get(path),desktop.get(path),phone.get(path)
        status='same'
        if l==r: result=l
        elif l==b: result=r;status='upload'
        elif r==b: result=l;status='download'
        else:
            result=None;status='conflict'
            if meta_root(path) and path.endswith('.json') and l and r:
                try:
                    old=json.loads(objects.get(b)) if b else _MISSING
                    value=merge_values(old,json.loads(objects.get(l)),json.loads(objects.get(r)))
                    result=objects.put(encode(value));status='merge'
                except (ValueError,ResourceConflict): pass
            if status=='conflict':
                if choices.get(path) in ('desktop','phone'):
                    result=l if choices[path]=='desktop' else r;status='resolved'
                else: conflicts.append(path)
        if result is not None: merged[path]=result
        if status!='same': rows.append({'path':path,'status':status,'desktopDeleted':l is None,'phoneDeleted':r is None})
    unknown=set(choices)-{row['path'] for row in rows}
    if unknown: raise ValueError('冲突选择包含未知文件')
    if not conflicts: checked_manifest(merged)
    return {'merged':merged,'items':rows,'conflicts':conflicts,
            'counts':dict(upload=sum(desktop.get(p)!=merged.get(p) for p in set(desktop)|set(merged)),
                          download=sum(phone.get(p)!=merged.get(p) for p in set(phone)|set(merged)),
                          deleteDesktop=len(set(desktop)-set(merged)),deletePhone=len(set(phone)-set(merged)),conflict=len(conflicts))}


def validate_project(manifest,objects,project_id):
    checked_manifest(manifest)
    meta=meta_root_of(manifest)
    if not meta or meta+'/project.json' not in manifest: raise ValueError('不能删除工程身份')
    info=json.loads(objects.get(manifest[meta+'/project.json']))
    if info.get('projectId')!=project_id: raise ValueError('工程身份被修改，未同步')
    if sum(len(objects.get(sha)) for sha in manifest.values())>LIMIT: raise ValueError('合并工程超过64MiB')
    ids=set()
    ids_key=meta+'/ids.json'
    registry=json.loads(objects.get(manifest[ids_key])).get('docs',{}) if ids_key in manifest else {}
    for path,sha in manifest.items():
        if path.endswith('.json'): json.loads(objects.get(sha))
        kind=suffix_kind(path)
        if Path(path).suffix.lower() in {'.md','.txt'} or kind:
            raw=objects.get(sha).decode('utf-8')
            if not kind:
                from miden.workspace.project import split_front
                meta_data=split_front(raw)[0]
            else:
                envelope=json.loads(raw)
                expected=FORMAT_SUFFIX[kind]['format']
                if envelope.get('format')!=expected or envelope.get('version')!=1: raise ValueError('结构化资源版本无效：'+path)
                meta_data=envelope.get('meta',{})
            ident=meta_data.get('id') or registry.get(path)
            if not ident: raise ValueError('合并后文档缺少身份，请先处理文件移动/身份冲突：'+path)
            identifier(ident)
            if ident in ids: raise ValueError('合并后文档身份重复，请先处理重命名/移动冲突：'+path)
            ids.add(ident)


def apply(project,before,after,objects,store,transaction):
    if snapshot(project,objects)!=before: raise ResourceConflict('预览后本机稿件已变化，请重新预览，未覆盖')
    validate_project(after,objects,project.open()['projectId'])
    if before==after: return {'state':'unchanged'}
    # Back up the manifest first. All old bytes already exist in the object store.
    record={'id':transaction,'root':str(project.root),'before':before,'after':after,'at':time.time(),'state':'prepared'}
    record_path=store.tools/'sync'/'backups'/(transaction+'.json')
    write_bytes(record_path,encode(record))
    for rel in sorted(set(before)|set(after)):
        if before.get(rel)==after.get(rel): continue
        target=(project.root/rel)
        # Reject links or a concurrent external writer at the actual write boundary.
        if any(linked(p) for p in [target,project.root,*list(target.parents)[:len(PurePosixPath(rel).parts)-1]]): raise ResourceConflict('同步目标变成了链接，操作停止')
        actual=digest(target.read_bytes()) if target.is_file() else None
        if actual!=before.get(rel): raise ResourceConflict('同步期间文件被外部修改；原稿及同步前版本保留，请重新预览')
        if rel in after: write_bytes(target,objects.get(after[rel]))
        elif target.exists():
            # Recoverable removal, never an unbacked permanent deletion.
            removed=store.tools/'sync'/'removed'/transaction/rel
            removed.parent.mkdir(parents=True,exist_ok=True);os.replace(target,removed)
    record['state']='applied';write_bytes(record_path,encode(record))
    return record
