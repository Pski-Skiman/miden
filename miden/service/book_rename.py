"""书架工程改名。工程内部使用相对路径，工作台的书名索引和外部历史需要一起迁移。"""
import json
import os
from contextlib import ExitStack
from pathlib import Path

from miden.util import CHAPTER, Conflict, atomic_write, name, revision
from miden.workspace import recycle
from miden.workspace.project import META_DIR


def _linked(path):
    return path.is_symlink() or (hasattr(path, 'is_junction') and path.is_junction())


def preview(store, book):
    """只接受书架直接子目录，不把任意外部路径当作可改名的工程。"""
    if _linked(store.books_root):
        raise ValueError('不通过链接目录改名')
    if not isinstance(book, str) or name(book) != book:
        raise ValueError('请选择书架中的作品')
    root, base, _ = recycle.target(store, {'kind': 'book', 'book': book})
    if root.parent != base or root.name != book:
        raise ValueError('请刷新后选择原作品')
    meta = root / META_DIR / 'project.json'
    if _linked(meta.parent) or _linked(meta) or _linked(meta.parent / 'layout.json'):
        raise ValueError('工程信息位于链接目录，无法改名')
    if meta.exists():
        # 错误的元数据不能被 open() 的初始化逻辑替换。
        data = json.loads(meta.read_bytes())
        if not isinstance(data, dict) or not data.get('projectId'):
            raise ValueError('工程身份缺失，请先检查工程信息')
    else:
        store.workspace({'book': book}).open()
    raw = meta.read_bytes()
    ident = json.loads(raw)['projectId']
    token = revision(f'{root}:{root.stat().st_ino}:{raw.hex()}')
    return dict(book=book, root=str(root), projectId=ident, token=token)


def _rewrite(path, data, undo):
    raw = path.read_bytes()
    atomic_write(path, json.dumps(data, ensure_ascii=False, indent=2))
    undo.callback(atomic_write, path, raw.decode('utf-8'))


def _move(src, dst, undo):
    if _linked(src) or _linked(dst) or dst.exists():
        raise Conflict('目标名称已有文件或历史记录，请换一个名称')
    src.rename(dst)
    undo.callback(dst.rename, src)


def _move_history(store, before, after, undo):
    directory = store.tools / 'history'
    if _linked(directory):
        raise ValueError('历史目录是链接，无法改名')
    src = directory / revision(before)[:20]
    dst = directory / revision(after)[:20]
    if dst.exists():
        raise Conflict('新名称下已有历史记录，请使用另一名称')
    if src.is_dir():
        _move(src, dst, undo)


def _update_recycle(store, records, src, dst, undo):
    # 回收件本身不移动，只调整将来恢复的目的地。原始 manifest 保留删除时的现场。
    for record in records:
        original = Path(record['original'])
        if not original.is_relative_to(src):
            continue
        record['original'] = str(dst / original.relative_to(src))
        if Path(record['root']) == src:
            record['root'] = str(dst)
        scope = record.get('scope', {})
        if scope.get('book') == src.name:
            scope['book'] = dst.name
        if scope.get('root') and Path(scope['root']) == src:
            scope['root'] = str(dst)
        ident = record['id']
        if not ident or Path(ident).name != ident or '/' in ident or '\\' in ident:
            raise ValueError('回收记录无效')
        path = recycle.registry(store) / (ident + '.json')
        if _linked(path) or _linked(path.parent):
            raise ValueError('回收记录位于链接目录')
        _rewrite(path, record, undo)


def rename(store, request):
    with store.lock:
        old = request['book']
        if not isinstance(request.get('title'), str):
            raise ValueError('请填写新的作品名称')
        new = name(request['title'])
        info = preview(store, old)
        if info['token'] != request.get('token') or info['projectId'] != request.get('projectId'):
            raise Conflict('作品信息已变化，请重新打开改名窗口')
        src = Path(info['root'])
        dst = src.with_name(new)
        if old == new:
            raise ValueError('请填写不同的作品名称')
        records = recycle.records(store)
        if any(Path(r['original']).is_relative_to(dst) for r in records):
            raise Conflict('回收站中有同名作品或关联文件，请换一个名称')
        if _linked(dst) or dst.exists():
            raise Conflict('已有同名作品，请换一个名称')
        meta = src / META_DIR / 'project.json'
        data = json.loads(meta.read_bytes())
        data['name'] = new
        # 已移入回收站的章节仍可能有旧版写作历史。用事件表和回收记录补齐其章号。
        numbers = {item['no'] for item in store.chapters(old)}
        for record in records:
            original = Path(record['original'])
            if original.is_relative_to(src):
                match = CHAPTER.match(original.name)
                if match:
                    numbers.add(int(match[1]))
        before, after = src.relative_to(store.base).as_posix(), dst.relative_to(store.base).as_posix()

        # 提交 SQLite 成功之前，文件系统的每次成功写入都登记逆操作。
        # 元数据先写后移动，回滚时先把目录移回，最后恢复原始元数据。
        with ExitStack() as undo:
            with store.connect() as db:
                db.execute('BEGIN IMMEDIATE')
                numbers.update(row[0] for row in db.execute('SELECT DISTINCT no FROM events WHERE book=?', (old,)))
                for table in ('notes', 'book_notes', 'chapter_notes', 'events'):
                    if db.execute(f'SELECT 1 FROM {table} WHERE book=? LIMIT 1', (new,)).fetchone():
                        raise Conflict('新名称下已有资料或写作记录，请换一个名称')
                    db.execute(f'UPDATE {table} SET book=? WHERE book=?', (new, old))
                for row in db.execute('SELECT id,path,source FROM notes').fetchall():
                    path = row['path']
                    relative = path.replace('\\', '/')
                    if relative.startswith(after + '/'):
                        raise Conflict('新位置已有资料索引，请换一个名称')
                    if not relative.startswith(before + '/'):
                        continue
                    updated = (after + relative[len(before):]).replace('/', os.sep)
                    _move_history(store, path, updated, undo)
                    # 只替换扫描时自动填写的本地来源，不修改作者填写的描述或正文。
                    source = updated if row['source'] == path else row['source']
                    db.execute('UPDATE notes SET path=?, source=? WHERE id=?', (updated, source, row['id']))
                for number in numbers:
                    _move_history(store, f'{old}/{number}', f'{new}/{number}', undo)
                _update_recycle(store, records, src, dst, undo)
                _rewrite(meta, data, undo)
                _move(src, dst, undo)
            undo.pop_all()
        return dict(book=new, oldRoot=str(src), root=str(dst), projectId=data['projectId'])
