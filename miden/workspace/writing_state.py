"""Portable, project-scoped review notes. Source text remains authoritative."""
import json
import uuid
from datetime import datetime
from miden.workspace.project import sha
from miden.workspace.resources import atomic, ResourceConflict


def read(project):
    path = project.meta_dir / 'review.json'
    raw = path.read_text(encoding='utf-8') if path.exists() else ''
    return {'revision': sha(raw), 'comments': json.loads(raw).get('comments', []) if raw else []}


def update(project, data):
    # 批注集合与被批注正文各有一份版本，添加时要同时检查。
    current = read(project)
    if data.get('revision') != current['revision']:
        raise ResourceConflict('批注已在其他窗口变化，请重新打开批注面板')
    comments = current['comments']
    if data.get('action') == 'add':
        doc = project.document(data['path'])
        if doc['revision'] != data.get('documentRevision'):
            raise ResourceConflict('正文已经变化，请保存后重新选择批注位置')
        text = doc['text']
        # 浏览器传来的选区按 UTF-16 代码单元计数，切片后还要核对作者当时选中的原文。
        encoded = text.encode('utf-16-le')
        start, end = data.get('start'), data.get('end')
        if not isinstance(start, int) or not isinstance(end, int) or not 0 <= start < end <= len(encoded)//2:
            raise ValueError('批注选区无效')
        quote = encoded[start*2:end*2].decode('utf-16-le')
        comment = str(data.get('comment', '')).strip()
        if quote != data.get('quote') or not comment or len(comment) > 3000:
            raise ValueError('批注原文不匹配或批注内容无效')
        comments.append({'id': uuid.uuid4().hex, 'docId': doc['docId'], 'quote': quote,
                         'comment': comment, 'start': start, 'end': end,
                         'documentRevision': doc['revision'], 'resolved': False})
        comments[-1]['textHash'] = sha(text)
    elif data.get('action') in ('resolve', 'delete'):
        item = next((c for c in comments if c['id'] == data.get('id')), None)
        if item is None:
            raise ValueError('批注不存在')
        if data['action'] == 'delete':
            comments.remove(item)
        else:
            item['resolved'] = not item['resolved']
    else:
        raise ValueError('批注操作无效')
    atomic(project.meta_dir/'review.json', json.dumps({'version': 1, 'comments': comments}, ensure_ascii=False, indent=2))
    return read(project)


def progress(project):
    path = project.meta_dir/'progress.json'
    days = json.loads(path.read_text(encoding='utf-8')) if path.exists() else {}
    today = datetime.now().strftime('%Y-%m-%d')
    return {'day': today, 'net': days.get(today, 0), 'days': days}


def record_progress(project, delta):
    data = progress(project)
    data['days'][data['day']] = data['net'] + delta
    atomic(project.meta_dir/'progress.json', json.dumps(data['days'], ensure_ascii=False))
