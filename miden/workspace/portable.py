"""Portable single-novel packages, including only related authored database records."""
import io
import json
import os
import re
import shutil
import tempfile
import uuid
import zipfile
from pathlib import Path, PurePosixPath

from miden.workspace.project import meta_dir_for
from miden.util import name as validate_name

FORMAT = 'miden.project-backup'
SKIP_DIRS = {'.git', 'node_modules', '__pycache__', '_维护备份', '.venv'}


def secret(path):
    name = path.name.lower()
    return (name in {'ai.json', 'credentials.json', 'bridge.token'}
            or name.endswith('-api-key.txt') or name.startswith('.env')
            or path.suffix.lower() in {'.dpapi', '.pem', '.key', '.pfx'})


def linked(path):
    return path.is_symlink() or getattr(path, 'is_junction', lambda: False)()


def snapshot(store, scope):
    # ZIP 中分开保存工程文件和关联数据清单。只带上这份工程的资料与引用。
    project = store.workspace(scope)
    root = project.root
    book = root.name if root.parent == store.books_root.resolve() else ''
    metadata = {'format': FORMAT, 'version': 1, 'name': root.name, 'notes': [],
                'annotations': [], 'book_notes': [], 'chapter_notes': [], 'events': [], 'skipped': []}
    out = io.BytesIO()
    with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as bundle:
        for directory, dirs, names in os.walk(root, followlinks=False):
            dirs[:] = [n for n in dirs if n not in SKIP_DIRS and not linked(Path(directory)/n)]
            for name in names:
                path = Path(directory)/name
                if linked(path) or secret(path) or name.endswith('.tmp'):
                    metadata['skipped'].append(path.relative_to(root).as_posix())
                    continue
                bundle.write(path, 'project/'+path.relative_to(root).as_posix())
        with store.connect() as db:
            referenced = set()
            if book:
                for table in ('book_notes', 'chapter_notes', 'events'):
                    metadata[table] = [dict(r) for r in db.execute(f'SELECT * FROM {table} WHERE book=?', (book,))]
                referenced = {r['note'] for table in ('book_notes', 'chapter_notes') for r in metadata[table]}
            for row in db.execute('SELECT * FROM notes'):
                note = dict(row)
                path = (store.base/note['path']).resolve()
                local = path.is_relative_to(root)
                if not local and note['id'] not in referenced:
                    continue
                if not path.is_file() or linked(path) or secret(path):
                    continue
                relative = path.relative_to(root).as_posix() if local else '参考资料/备份关联资料/'+note['id']+'.md'
                note['relative'] = relative
                metadata['notes'].append(note)
                if not local:
                    bundle.write(path, 'project/'+relative)
            ids = {n['id'] for n in metadata['notes']}
            metadata['annotations'] = [dict(r) for r in db.execute('SELECT * FROM annotations') if r['note'] in ids]
        bundle.writestr('manifest.json', json.dumps(metadata, ensure_ascii=False))
    return out.getvalue()


def safe_name(raw):
    if not isinstance(raw, str) or '\\' in raw or ':' in raw or raw.startswith('/') or not raw:
        raise ValueError('备份包含无效路径')
    parts = raw.split('/')
    if any(p in ('', '.', '..') or p.endswith((' ', '.')) or re.search(r'[<>"|?*\x00-\x1f]', p) or re.match(r'^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)', p, re.I) for p in parts):
        raise ValueError('备份包含越界或系统保留路径')
    return PurePosixPath(raw)


def restore(store, name, archive):
    name = validate_name(name)
    target = store.books_root/name
    if target.exists():
        raise FileExistsError('已有同名作品，未覆盖')
    try:
        opened = zipfile.ZipFile(io.BytesIO(archive))
    except zipfile.BadZipFile as error:
        raise ValueError('文件不是有效的工程备份 ZIP') from error
    with opened as bundle:
        # 先核对整个归档的目录、文件名和展开规模，再写到新建的暂存目录。
        seen = set()
        total = 0
        for item in bundle.infolist():
            if item.is_dir():
                continue
            safe_name(item.orig_filename)
            safe_name(item.filename)
            if item.filename.casefold() in seen or (item.external_attr >> 16) & 0o170000 == 0o120000:
                raise ValueError('备份包含重名文件或符号链接')
            seen.add(item.filename.casefold())
            total += item.file_size
            if total > 512*1024*1024 or len(seen) > 30000:
                raise ValueError('备份展开超过512MB或30000个文件，请分批恢复')
            if item.filename != 'manifest.json' and not item.filename.startswith('project/'):
                raise ValueError('备份包含未知区域')
        try:
            metadata = json.loads(bundle.read('manifest.json'))
        except (KeyError, ValueError, UnicodeDecodeError) as error:
            raise ValueError('备份缺少有效的工程说明') from error
        if metadata.get('format') != FORMAT or metadata.get('version') != 1:
            raise ValueError('备份格式或版本不支持')
        staging = Path(tempfile.mkdtemp(prefix='.miden-restore-', dir=store.books_root))
        moved = False
        try:
            for item in bundle.infolist():
                if not item.filename.startswith('project/') or item.is_dir():
                    continue
                relative = safe_name(item.filename[len('project/'):])
                if secret(Path(relative)):
                    raise ValueError('备份包含凭据文件，未恢复')
                destination = staging/str(relative)
                destination.parent.mkdir(parents=True, exist_ok=True)
                destination.write_bytes(bundle.read(item))
            project_meta = meta_dir_for(staging)/'project.json'
            if project_meta.exists():
                # 恢复会创建新的工程。清单里的资料记录也分配新 ID，并据此重建引用关系。
                data = json.loads(project_meta.read_text(encoding='utf-8'))
                data.update(projectId=uuid.uuid4().hex, name=name)
                project_meta.write_text(json.dumps(data, ensure_ascii=False), encoding='utf-8')
            mapping = {}
            with store.connect() as db:
                for note in metadata.get('notes', []):
                    relative = safe_name(note['relative'])
                    if not (staging/str(relative)).is_file():
                        raise ValueError('关联资料缺少原文件')
                    ident = uuid.uuid4().hex
                    mapping[note['id']] = ident
                    db.execute('INSERT INTO notes(id,title,kind,book,aliases,path,source,status,origin,missing) VALUES(?,?,?,?,?,?,?,?,?,?)',
                               (ident, note['title'], note['kind'], name, note['aliases'],
                                (target/str(relative)).relative_to(store.base).as_posix(), note['source'], note['status'], note.get('origin', 'authored'), 0))
                for row in metadata.get('annotations', []):
                    if row['note'] in mapping:
                        db.execute('INSERT INTO annotations VALUES(?,?,?,?,?,?,?)',
                                   (uuid.uuid4().hex, mapping[row['note']], row['revision'], row['start'], row['end'], row['quote'], row['comment']))
                for row in metadata.get('book_notes', []):
                    if row['note'] in mapping:
                        db.execute('INSERT INTO book_notes(book,note) VALUES(?,?)', (name, mapping[row['note']]))
                for row in metadata.get('chapter_notes', []):
                    if row['note'] in mapping:
                        db.execute('INSERT INTO chapter_notes(book,no,note) VALUES(?,?,?)', (name, row['no'], mapping[row['note']]))
                for row in metadata.get('events', []):
                    db.execute('INSERT INTO events(t,book,no,delta) VALUES(?,?,?,?)', (row['t'], name, row['no'], row['delta']))
                os.rename(staging, target)
                moved = True
        except Exception:
            if moved:
                # 文件移入书架后数据库仍可能提交失败。将这一份恢复文件移出书架供排查。
                failed = store.tools/'backup'/('恢复失败-'+uuid.uuid4().hex)
                failed.parent.mkdir(parents=True, exist_ok=True)
                os.rename(target, failed)
            raise
        finally:
            # Only our fresh extraction directory can be removed, never a user's target.
            if staging.exists() and staging.parent.resolve() == store.books_root.resolve() and staging.name.startswith('.miden-restore-'):
                shutil.rmtree(staging)
    return {'name': name, 'root': str(target)}
