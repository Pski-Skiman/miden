"""Author-controlled Markdown records and stable manuscript organization.

Reading never initializes canon. Metadata files only hold order and simulation state.
"""
import json
import re
from pathlib import Path
from uuid import uuid4
from miden.workspace.project import sha
from miden.workspace.resources import atomic, ResourceConflict

# 旧接口的事实登记仍遵守原来源校验。新建稿件的定稿与否由作者直接选择。
STATES = ('草稿', '定稿', '研究参考', '候选', '已采用设定', '正文发生事实', '已撤回')
KINDS = ('设定', '事件', '人物状态', '秘密认知', '伏笔', '来源对照', '空间设施', '抽奖采纳', '规则核对', '作者反馈')
FIELDS = ('采用状态', '章ID', '关联实体', '视角', '可见范围', '故事时间', '叙述顺序', '身体年龄', '记忆经历',
          '事件ID', '所属', '实例ID', '字段', '值', '阶段', '来源', '可靠性', '前置条件', '原记录ID')


def records(project):
    result = []
    for path in project.files():
        # Most manuscripts are large; only the explicit author record directory is indexed.
        if not path.is_relative_to(project.root/'创作记录') or path.suffix != '.md':
            continue
        doc = project.document(path.relative_to(project.root).as_posix())
        if doc['meta'].get('midenRecord') != '1':
            continue
        result.append(dict(id=doc['meta'].get('recordId', doc['docId']), kind=doc['meta'].get('记录类型','设定'),
                           title=doc['title'], path=doc['path'], revision=doc['revision'],
                           fields={k:doc['meta'].get(k,'') for k in FIELDS}, text=doc['text']))
    return result


def add_record(project, data):
    kind = data.get('kind', '设定')
    if kind not in KINDS:
        raise ValueError('未知的创作记录类型')
    title = str(data.get('title', '')).strip()
    fields = data.get('fields', {})
    if not isinstance(fields, dict) or not title or len(title) > 120:
        raise ValueError('请填写120字以内的记录标题')
    clean = {k:str(fields.get(k, '')).strip() for k in FIELDS}
    clean['采用状态'] = clean['采用状态'] or '草稿'
    if clean['采用状态'] not in STATES or any('\n' in v or '\r' in v or len(v)>2000 for v in [title,*clean.values()]):
        raise ValueError('记录状态或单行字段无效')
    if clean['采用状态'] in ('已采用设定','正文发生事实') and not clean['来源']:
        raise ValueError('采用设定或登记事实时请填写来源')
    if clean['章ID'] and clean['章ID'] not in {n.get('docId') for n in project.tree() if n.get('resourceType') in ('chapter','scene')}:
        raise ValueError('关联章节已不存在，请重新选择')
    if kind == '伏笔' and clean['阶段'] not in ('', '计划', '已埋', '强化', '回收', '撤回'):
        raise ValueError('伏笔阶段无效')
    if kind == '空间设施' and clean['阶段'] not in ('', '规划', '施工', '建成', '损毁'):
        raise ValueError('设施阶段无效')
    text = str(data.get('text', ''))
    if len(text)>100000:
        raise ValueError('记录正文过长')
    existing = project.document(data['path']) if data.get('path') else None
    if existing and (existing['meta'].get('midenRecord')!='1' or not project.path(data['path']).is_relative_to(project.root/'创作记录')):
        raise ValueError('只能通过此入口编辑明确登记的创作记录')
    ident = existing['meta']['recordId'] if existing else uuid4().hex
    meta = {'id':ident, 'resourceType':'note', '标题':title, 'midenRecord':'1', 'recordId':ident, '记录类型':kind, **clean}
    if existing:
        return project.save(existing['path'],text,data.get('revision'),metadata={'标题':title,'记录类型':kind,**clean})
    path = project.root/'创作记录'/f'{kind}-{ident[:12]}.md'
    atomic(path, project._with_front(meta, text))
    return project.document(path.relative_to(project.root).as_posix())


def organization(project):
    # 已保存的章序按 docId 排列。新出现的章或场景按自然文件顺序补到末尾。
    path = project.meta_dir/'manuscript.json'
    raw = path.read_text(encoding='utf-8') if path.exists() else ''
    saved = json.loads(raw).get('order', []) if raw else []
    nodes = [n for n in project.tree() if n.get('resourceType') in ('chapter','scene')]
    def natural(node):
        return [int(t) if t.isdigit() else t for t in re.split(r'(\d+)', node['path'])]
    nodes.sort(key=natural)
    rank = {value:i for i,value in enumerate(saved)}
    nodes.sort(key=lambda n:rank.get(n['docId'],len(rank)))
    related=[]
    for path in project.files():
        doc=project.document(path.relative_to(project.root).as_posix())
        if doc['resourceType'] in ('outline','synopsis','scene'):
            related.append({'path':doc['path'],'title':doc['title'],'resourceType':doc['resourceType'],
                            'chapterId':doc['meta'].get('章ID',''),'revision':doc['revision']})
    return {'revision':sha(raw), 'order':[n['docId'] for n in nodes], 'chapters':nodes,'related':related}


def link_chapter(project,data):
    doc=project.document(data['path'])
    if doc['resourceType'] not in ('outline','synopsis','scene'):
        raise ValueError('只能关联大纲、梗概或场景')
    chapter_id=data.get('chapterId','')
    if chapter_id and len([n for n in project.tree() if n.get('resourceType')=='chapter' and n['docId']==chapter_id])!=1:
        raise ValueError('目标章节不存在或身份有歧义')
    return project.save(doc['path'],doc['text'],data.get('revision'),{'章ID':chapter_id})


def reorder(project, data):
    # 计划保存的必须是当前章节集合的一种新排列。若章序或集合已变，要求重新读取。
    current = organization(project)
    if data.get('revision') != current['revision']:
        raise ResourceConflict('章节顺序已变化，请重新打开组织面板')
    order = data.get('order')
    if not isinstance(order,list) or any(not isinstance(i,str) for i in order) or len(order)!=len(set(order)) or set(order)!=set(current['order']):
        raise ValueError('章节集合已变化，请刷新后重排')
    if len(current['order']) != len(set(current['order'])):
        raise ValueError('存在重复文档ID，请先修正身份后再重排')
    atomic(project.meta_dir/'manuscript.json',json.dumps({'version':1,'order':order},ensure_ascii=False,indent=2))
    return organization(project)


def context(project, path, viewpoint=''):
    doc = project.document(path)
    rows = records(project)
    # Explicit chapter links are authoritative. Name matches are only candidate references.
    linked = [r for r in rows if r['fields']['章ID']==doc['docId']]
    visible = [r for r in linked if r['kind']!='秘密认知' or r['fields']['可见范围']=='读者已知' or
               (viewpoint and r['fields']['视角']==viewpoint and r['fields']['可见范围']=='角色已知')]
    symbols = [s for s in project.symbols() if any(n and n in doc['text'] for n in [s['name'],*s.get('aliases',[])])]
    return {'docId':doc['docId'], 'records':visible, 'symbols':symbols, 'hiddenSecrets':len(linked)-len(visible)}


def gacha_profiles(project):
    """Expose existing storage keys unchanged; new characters use stable entity IDs."""
    path=project.meta_dir/'gacha.json'
    states=json.loads(path.read_text(encoding='utf-8')) if path.exists() else {}
    saved={}
    for key,snapshot in states.items():
        owner,pool=json.loads(key)
        saved.setdefault(owner,{})[pool]=snapshot.get('total',0)
    characters=[s for s in project.symbols() if s['type']=='人物']
    owners=[];used=set()
    for person in characters:
        name=person['name'];ident=person['entryId']
        # Keep old name-keyed journals accessible without moving or merging them.
        unique=sum(p['name']==name for p in characters)==1
        owner=name if ident not in saved and name in saved and unique else ident
        if owner in used: continue
        used.add(owner)
        owners.append({'owner':owner,'label':name,'pools':saved.get(owner,{}),'legacy':owner==name})
    for owner,pools in saved.items():
        if owner not in used:
            owners.append({'owner':owner,'label':owner,'pools':pools,'legacy':True})
    return {'owners':owners}


def gacha_state(project, owner, pool, offset=0):
    if not isinstance(owner,str) or not owner.strip() or len(owner)>120 or pool not in ('界律','转生'):
        raise ValueError('请选择人物并填写正确卡池')
    path=project.meta_dir/'gacha.json'
    raw=path.read_text(encoding='utf-8') if path.exists() else ''
    all_states=json.loads(raw) if raw else {}
    snapshot=all_states.get(json.dumps([owner,pool],ensure_ascii=False))
    records=[]
    if snapshot:
        snapshot=dict(snapshot)
        records=snapshot.pop('_records',snapshot.get('history',[]))
    offset=max(0,int(offset))
    return {'revision':sha(raw),'snapshot':snapshot,'records':records[offset:offset+200],
            'recordCount':len(records),'offset':offset,'recordStart':records[0]['n'] if records else 1}


def gacha_runs(project, run_id=None, offset=0):
    """Named generic simulations belong to the physical project, never localStorage."""
    folder = project.meta_dir/'gacha-runs'
    if not run_id:
        runs=[]
        if folder.exists():
            for path in sorted(folder.glob('*.json')):
                state=json.loads(path.read_text(encoding='utf-8'))
                runs.append({'id':path.stem,'title':state['title'],'total':state['snapshot']['total']})
        return {'runs':runs}
    if not isinstance(run_id,str) or not re.fullmatch(r'[0-9a-f]{32}',run_id):
        raise ValueError('抽奖档案ID无效')
    raw=(folder/(run_id+'.json')).read_text(encoding='utf-8')
    state=json.loads(raw)
    offset=max(0,int(offset))
    return {'id':run_id,'title':state['title'],'revision':sha(raw),'snapshot':state['snapshot'],
            'records':state['records'][offset:offset+200], 'recordCount':len(state['records']), 'offset':offset}


def save_gacha_run(project, data):
    """CAS and one atomic file keep the complete journal and continuation snapshot together.

    Call under the workspace store lock, as other project writes are. Resetting a
    simulation creates a new archive; it cannot erase previous results.
    """
    title=data.get('title','').strip()
    if not title or len(title)>120:
        raise ValueError('请填写120字以内的档案名称')
    snapshot=data.get('snapshot')
    if not isinstance(snapshot,dict) or snapshot.get('version')!=1 or snapshot.get('mode')!='generic':
        raise ValueError('通用抽奖快照无效')
    pool=snapshot.get('pool')
    if not isinstance(pool,list) or not 1<=len(pool)<=100 or any(not isinstance(p,dict) for p in pool):
        raise ValueError('奖池无效')
    ids=[]
    for p in pool:
        if (not isinstance(p.get('id'),str) or not p['id'] or len(p['id'])>120 or
                not isinstance(p.get('name'),str) or len(p['name'])>120 or
                type(p.get('rate')) not in (int,float) or not 0<=p['rate']<=1e12 or
                type(p.get('pity')) is not int or not 0<=p['pity']<=1e9 or
                not isinstance(p.get('color'),str) or not re.fullmatch(r'#[0-9a-fA-F]{6}',p['color']) or
                not isinstance(p.get('items'),list) or not 1<=len(p['items'])<=10000 or
                any(not isinstance(v,str) or len(v)>2000 for v in p['items'])):
            raise ValueError('奖池字段无效')
        ids.append(p['id'])
    if len(set(ids))!=len(ids):
        raise ValueError('稀有度名称不能重复')
    valid_int=lambda v:type(v) is int and 0<=v<=2**53-1
    if (not valid_int(snapshot.get('total')) or
            any(not valid_int(snapshot.get(k)) or snapshot[k]>0xffffffff for k in ('seed','rngState')) or
            any(not isinstance(snapshot.get(k),list) or len(snapshot[k])!=len(pool) or not all(valid_int(v) for v in snapshot[k]) for k in ('actual','counters')) or
            sum(snapshot['actual'])!=snapshot['total'] or not isinstance(snapshot.get('history'),list) or len(snapshot['history'])>2000):
        raise ValueError('抽奖计数或随机状态无效')
    run_id=data.get('id')
    records=[]
    if run_id:
        old=gacha_runs(project,run_id)
        if old['revision']!=data.get('revision'):
            raise ResourceConflict('抽奖档案已在其他窗口变化，请重新读取后续抽')
        state=json.loads((project.meta_dir/'gacha-runs'/(run_id+'.json')).read_text(encoding='utf-8'))
        before=state['snapshot']
        if snapshot['pool']!=before['pool'] or snapshot['seed']!=before['seed'] or snapshot['total']<=before['total'] or snapshot['total']-before['total']>1000:
            raise ValueError('续抽必须沿用原卡池和种子；重置请新建档案')
        records=state['records']
    elif snapshot['total']>2000:
        raise ValueError('当前临时模拟超过2000抽，无法完整建档，请从新模拟开始')
    else:
        run_id=uuid4().hex
    previous=len(records)
    added=[r for r in snapshot['history'] if isinstance(r,dict) and valid_int(r.get('n')) and r['n']>previous]
    if [r['n'] for r in added]!=list(range(previous+1,snapshot['total']+1)):
        raise ValueError('抽奖记录缺失或顺序无效')
    for r in added:
        if (r.get('rarity') not in ids or not isinstance(r.get('name'),str) or len(r['name'])>120 or
                not isinstance(r.get('item'),str) or len(r['item'])>2000 or
                not isinstance(r.get('color'),str) or not re.fullmatch(r'#[0-9a-fA-F]{6}',r['color']) or type(r.get('forced')) is not bool):
            raise ValueError('抽奖结果字段无效')
    state={'version':1,'title':title,'snapshot':snapshot,'records':records+added}
    raw=json.dumps(state,ensure_ascii=False,allow_nan=False)
    if len(raw.encode('utf-8'))>50_000_000:
        raise ValueError('当前档案已达50MB，请保留旧档并新建档案继续记录')
    atomic(project.meta_dir/'gacha-runs'/(run_id+'.json'),raw)
    return gacha_runs(project,run_id,max(0,len(state['records'])-200))


def save_gacha(project, data):
    current=gacha_state(project,data.get('owner'),data.get('pool'))
    if current['revision']!=data.get('revision'):
        raise ResourceConflict('抽奖模拟已在其他窗口变化，请重新载入')
    snapshot=data.get('snapshot')
    if not isinstance(snapshot,dict) or snapshot.get('mode')!='book' or len(json.dumps(snapshot))>2_000_000:
        raise ValueError('抽奖模拟数据无效')
    expected=[('C',30,0),('B',25,0),('A',20,0),('S',15,10),('SS',8,25),('SSS',2,50)]
    pool=snapshot.get('pool',[])
    valid_int=lambda n:type(n) is int and n>=0
    if (snapshot.get('version')!=1 or len(pool)!=6 or
            [(p.get('id'),p.get('rate'),p.get('pity')) for p in pool if isinstance(p,dict)]!=expected or
            not valid_int(snapshot.get('seed')) or snapshot['seed']>0xffffffff or
            not valid_int(snapshot.get('rngState')) or snapshot['rngState']>0xffffffff or
            not valid_int(snapshot.get('total')) or
            any(not isinstance(snapshot.get(k),list) or len(snapshot[k])!=6 or not all(valid_int(v) for v in snapshot[k]) for k in ('counters','actual')) or
            sum(snapshot.get('actual',[]))!=snapshot['total'] or
            not isinstance(snapshot.get('history'),list) or len(snapshot['history'])>2000):
        raise ValueError('工程抽奖规则、计数或随机状态无效')
    numbers=[]
    for item in snapshot['history']:
        if not isinstance(item,dict) or not valid_int(item.get('n')) or not 1<=item['n']<=snapshot['total'] or item.get('rarity') not in {p[0] for p in expected}:
            raise ValueError('抽奖历史记录无效')
        numbers.append(item['n'])
    if numbers!=sorted(set(numbers)):
        raise ValueError('抽奖历史序号重复或顺序无效')
    path=project.meta_dir/'gacha.json'
    states=json.loads(path.read_text(encoding='utf-8')) if path.exists() else {}
    key=json.dumps([data['owner'],data['pool']],ensure_ascii=False)
    before=states.get(key)
    records=before.get('_records',before.get('history',[])) if before else []
    previous=before['total'] if before else 0
    if snapshot['total']<previous or snapshot['total']-previous>1000:
        raise ValueError('工程抽奖必须连续续抽，不能重置覆盖旧记录')
    added=[r for r in snapshot['history'] if r['n']>previous]
    if [r['n'] for r in added]!=list(range(previous+1,snapshot['total']+1)):
        raise ValueError('工程抽奖新增历史不连续')
    snapshot=dict(snapshot)
    snapshot['_records']=records+added
    states[key]=snapshot
    serialized=json.dumps(states,ensure_ascii=False,allow_nan=False)
    if len(serialized.encode('utf-8'))>50_000_000:
        raise ValueError('工程抽奖档案已达50MB，请保留旧档再建立新人物/卡池记录')
    atomic(path,serialized)
    return gacha_state(project,data['owner'],data['pool'])
