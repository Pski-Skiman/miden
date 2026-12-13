"""Scoped offline handoff. Desktop files remain authoritative; packets never delete.

Status: 已退出产品范围，仅兼容保留（旧交换包导入）。不接新功能。
"""
import hashlib
import json
import re
import uuid
from pathlib import Path
from miden.workspace.resources import atomic, ResourceConflict, component
from miden.workspace.project import split_front
from miden.workspace import history_store

FORMAT='miden.exchange'
LIMIT=16_000_000

def digest(value):
    return hashlib.sha256(json.dumps(value,ensure_ascii=False,sort_keys=True,separators=(',',':')).encode('utf-8')).hexdigest()

def object_path(project, ident):
    if not re.fullmatch('[0-9a-f]{64}',ident):raise ValueError('基线对象哈希无效')
    return project.meta_dir/'mobile-objects'/ident[:2]/(ident+'.md.gz')

def read_object(project, ident):
    try:raw=history_store.read(object_path(project,ident))
    except (OSError,EOFError,UnicodeError) as error:raise ValueError('带出基线对象缺失或损坏，未应用修改') from error
    if hashlib.sha256(raw.encode('utf-8')).hexdigest()!=ident:raise ValueError('带出基线对象校验失败，未应用修改')
    return raw

def export_project(project, full_text=False):
    info=project.open();nodes=project.tree()
    ordered=sorted([n for n in nodes if n.get('resourceType') in ('chapter','scene')],key=lambda n:n['manuscriptOrder'])
    references=[];excluded=[]
    for n in nodes:
        if n.get('directory') or n in ordered:continue
        if Path(n['path']).suffix.lower() in ('.md','.txt'):references.append(n)
        else:excluded.append({'path':n['path'],'reason':'desktop-only'})
    documents=[]
    for n in ordered+references:
        d=project.document(n['path']);raw=project.read_raw(project.path(n['path']))
        documents.append(dict(docId=d['docId'],path=d['path'],resourceType=d['resourceType'],
                              title=d['title'],text=d['text'],source=raw,
                              baseHash=hashlib.sha256(raw.encode('utf-8')).hexdigest(),
                              editable=full_text or d['resourceType'] in ('chapter','scene')))
    if len({d['docId'] for d in documents})!=len(documents):raise ValueError('工程中有重复文档ID，请先核对')
    packet=dict(format=FORMAT,version=1,kind='project',projectId=info['projectId'],
                transferId=uuid.uuid4().hex,name=info['name'],documents=documents,excluded=excluded)
    if len(json.dumps(packet,ensure_ascii=False).encode('utf-8'))>LIMIT:raise ValueError('本轮工程交换包限制16MB，请先缩小带出资料范围')
    # Content-addressed compressed objects are shared by repeated export manifests.
    for d in documents:
        obj=object_path(project,d['baseHash'])
        if obj.exists():read_object(project,d['baseHash'])
        else:history_store.write(Path(str(obj)[:-3]),d['source'])
    session=dict(projectId=info['projectId'],documents={d['docId']:{k:v for k,v in d.items() if k not in ('source','text')} for d in documents})
    atomic(project.meta_dir/'mobile-sessions'/(packet['transferId']+'.json'),json.dumps(session,ensure_ascii=False))
    return packet

def prepare(project, packet):
    if not isinstance(packet,dict) or packet.get('format')!=FORMAT or packet.get('version')!=1 or packet.get('kind')!='changes':raise ValueError('请选择MIDEN手机修改包')
    if len(json.dumps(packet,ensure_ascii=False).encode('utf-8'))>LIMIT:raise ValueError('交换包超过16MB')
    if packet.get('projectId')!=project.open()['projectId']:raise ValueError('修改包属于其他工程，未写入')
    ident=packet.get('transferId','')
    if not isinstance(ident,str) or not re.fullmatch('[0-9a-f]{32}',ident):raise ValueError('带出记录无效')
    session_path=project.meta_dir/'mobile-sessions'/(ident+'.json')
    if not session_path.is_file():raise ValueError('找不到本次带出基线，请使用原工程接回')
    session=json.loads(session_path.read_text(encoding='utf-8'))
    if session.get('projectId')!=packet['projectId']:raise ValueError('带出记录归属不一致')
    changes=packet.get('documents')
    if not isinstance(changes,list) or len(changes)>2000:raise ValueError('修改文档列表无效')
    current={}
    for node in project.tree():
        if node.get('directory'):continue
        if node['docId'] in current:raise ValueError('当前工程存在重复文档ID')
        current[node['docId']]=project.document(node['path'])
    seen=set();rows=[]
    for change in changes:
        if not isinstance(change,dict):raise ValueError('修改条目无效')
        docid=change.get('docId');text=change.get('text');title=change.get('title')
        if not isinstance(docid,str) or not re.fullmatch(r'[A-Za-z0-9-]{8,64}',docid) or docid in seen:raise ValueError('文档ID无效或重复')
        seen.add(docid)
        if not isinstance(text,str) or len(text)>2_000_000 or not isinstance(title,str) or not title.strip() or len(title)>120:raise ValueError('标题或正文无效')
        old=session['documents'].get(docid);local=current.get(docid)
        row=dict(docId=docid,title=title,status='conflict',reason='',path=local['path'] if local else None,
                 revision=local['revision'] if local else None,text=text)
        if old:
            if not old['editable']:raise ValueError('修改包包含本轮只读资料')
            if change.get('baseHash')!=old['baseHash']:raise ValueError('修改基线不一致')
            base_text=old['text'] if 'text' in old else split_front(read_object(project,old['baseHash']))[1]
            if text==base_text and title==old['title']:row['status']='unchanged'
            elif not local:row['reason']='电脑已删除此文档，手机稿仍在包中'
            elif local['text']==text and local['title']==title:row['status']='already-applied'
            elif hashlib.sha256(project.read_raw(project.path(local['path'])).encode('utf-8')).hexdigest()==old['baseHash']:row['status']='update'
            else:
                row['reason']='电脑和手机均有修改，请保留双方稿件后处理'
                row['comparison']=dict(base=base_text,desktop=local['text'],phone=text)
        else:
            if change.get('baseHash') is not None:raise ValueError('新章不能伪造已有基线')
            component(title)
            if local:
                if local['resourceType']=='chapter' and local['text']==text and local['title']==title:row['status']='already-applied'
                else:row['reason']='新章ID与当前工程冲突'
            else:row['status']='create'
        rows.append(row)
    token=digest({'packet':packet,'rows':rows})
    return {'projectId':packet['projectId'],'token':token,'items':rows,
            'counts':{s:sum(r['status']==s for r in rows) for s in ('update','create','conflict','unchanged','already-applied')}}

def apply(project,packet,token):
    result=prepare(project,packet)
    if result['token']!=token:raise ResourceConflict('预览后内容已变化，请重新预览；未应用')
    if result['counts']['conflict']:raise ResourceConflict('存在冲突，本轮未应用任何修改；手机包和电脑稿均保留')
    applied=[]
    baseline=json.loads((project.meta_dir/'mobile-sessions'/(packet['transferId']+'.json')).read_text(encoding='utf-8'))['documents']
    incoming_new=[r['docId'] for r in result['items'] if r['status'] in ('create','already-applied') and r['docId'] not in baseline]
    try:
        for row in result['items']:
            if row['status']=='update':
                doc=project.document(row['path'])
                project.save(row['path'],row['text'],row['revision'],{'标题':row['title']} if row['title']!=doc['title'] else {})
                applied.append(row['docId'])
            elif row['status']=='create':
                nodes=[n for n in project.tree() if n.get('resourceType') in ('chapter','scene')]
                no=max([int(m.group(1)) for n in nodes if (m:=re.match(r'^第(\d+)章(?:_|\.md$)',Path(n['path']).name))]+[0])+1
                project.create('chapter',row['title'],params={'no':no,'documentId':row['docId'],'initialText':row['text']})
                # Keep the phone ID from the very first file write, including after a partial failure.
                applied.append(row['docId'])
        if incoming_new:
            organization=project._load('manuscript.json',{})
            nodes=[n for n in project.tree() if n.get('resourceType') in ('chapter','scene')]
            order=organization.get('order') or [n['docId'] for n in sorted(nodes,key=lambda n:n['manuscriptOrder']) if n['docId'] not in incoming_new]
            organization['order']=order+[i for i in incoming_new if i not in order]
            project._save('manuscript.json',organization)
    except Exception as error:
        # Individual saves are atomic. Successful prior saves remain visible and replay is idempotent.
        return dict(ok=False,applied=applied,error=str(error),message='部分操作可能已落盘；保留原包，重新预览核对后继续')
    return dict(ok=True,applied=applied,counts=result['counts'])
