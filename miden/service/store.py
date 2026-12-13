"""数据访问层：SQLite 结构版本，以及工程、书、章节、资料、历史的读写。

从 `studio.py` 原样搬出，未改函数体。HTTP 层只通过本模块的 `Store` 访问数据；
库结构按 `PRAGMA user_version` 顺序迁移（`SCHEMA_VERSION` / `SCHEMA_MIGRATIONS`）。
"""
import json
import os
import pathlib
import re
import shutil
import sqlite3
import threading
import time
import uuid
from contextlib import contextmanager
from datetime import datetime
from pathlib import Path

from miden.workspace import history_store
from miden import paths as miden_paths
from miden.workspace.resources import (FORMAT_SUFFIX, NovelProject, ResourceConflict,
                       suffix_kind, template_paths)
from miden.workspace.text_format import SKELETON, split_front
from miden.service.templates_store import TemplatesMixin
from miden.util import (CN, CHAPTER, Conflict, MissingNote, StaleDocument,
                  atomic_write, bounded, name, revision, text_counts, utf16)
try:
    from miden.workspace import project as PJ
except Exception as _e:  # 工程模块缺失时仍允许服务启动，与原先一致
    PJ = None
    print(f'[警告] 工程模块未加载：{_e}')


SCHEMA_VERSION = 4

SCHEMA_TABLES = '''
CREATE TABLE IF NOT EXISTS notes (
  id TEXT PRIMARY KEY, title TEXT NOT NULL, kind TEXT NOT NULL,
  book TEXT NOT NULL, aliases TEXT NOT NULL, path TEXT NOT NULL UNIQUE,
  source TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT '草稿',
  origin TEXT NOT NULL DEFAULT 'scanned',
  missing INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS book_notes (
  book TEXT NOT NULL, note TEXT NOT NULL REFERENCES notes(id), PRIMARY KEY(book,note));
CREATE TABLE IF NOT EXISTS chapter_notes (
  book TEXT NOT NULL, no INTEGER NOT NULL, note TEXT NOT NULL REFERENCES notes(id), PRIMARY KEY(book,no,note));
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY, t TEXT NOT NULL, book TEXT NOT NULL,
  no INTEGER NOT NULL, delta INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS annotations (
  id TEXT PRIMARY KEY, note TEXT NOT NULL REFERENCES notes(id),
  revision TEXT NOT NULL, start INTEGER NOT NULL, end INTEGER NOT NULL,
  quote TEXT NOT NULL, comment TEXT NOT NULL);
'''


def _add_column(db, table, column, ddl):
    """加列；老库已经有时跳过错，让同一份迁移可重复执行。"""
    cols = {row[1] for row in db.execute(f'PRAGMA table_info({table})')}
    if column in cols:
        return False
    db.execute(f'ALTER TABLE {table} ADD COLUMN {ddl}')
    return True


def _migrate_origin(db):
    _add_column(db, 'notes', 'origin', "origin TEXT NOT NULL DEFAULT 'scanned'")


def _migrate_missing(db):
    _add_column(db, 'notes', 'missing', "missing INTEGER NOT NULL DEFAULT 0")


def _migrate_authored(db):
    for source in ('annotations', 'chapter_notes', 'book_notes'):
        db.execute(f"UPDATE notes SET origin='authored' WHERE id IN (SELECT DISTINCT note FROM {source})")


# (目标版本, 步骤, 说明)。版本 1 是基础建表，每次都执行，不占版本号推进。
SCHEMA_MIGRATIONS = (
    (2, _migrate_origin, 'notes.origin'),
    (3, _migrate_missing, 'notes.missing'),
    (4, _migrate_authored, 'authored 标记'),
)


class Store(TemplatesMixin):
    # 工程文件承载正文与资源，SQLite 保存资料索引、关联及写作事件等工作台数据。
    def __init__(self, base=None, sources=None):
        self.base = Path(base or miden_paths.data_root()).resolve()
        self.sources = Path(sources or miden_paths.sources_root(self.base)).resolve()
        self.books_root = self.base / '作品'
        self.lib = self.base / '资料库'
        self.tools = self.base / '工具'
        self.tools.mkdir(parents=True, exist_ok=True)
        self.books_root.mkdir(exist_ok=True)
        self.lib.mkdir(exist_ok=True)
        # 全局模板库属于用户数据：首次运行时把随程序分发的默认模板复制过来，
        # 之后用户新增/修改的模板都落在数据根，打包后程序目录只读也不受影响。
        self.templates = self.base / '模板'
        # 只在「默认数据根」上播种默认模板：临时数据根（测试、冒烟）保持空，
        # 避免预置模板与用例自己创建的模板重名。
        if self.base == miden_paths.data_root().resolve() and not self.templates.is_dir():
            bundled = miden_paths.code_root() / '模板'
            if bundled.is_dir():
                shutil.copytree(bundled, self.templates, dirs_exist_ok=True)
        self.templates.mkdir(parents=True, exist_ok=True)
        self.lock = threading.RLock()
        self.db = self.tools / 'studio.sqlite3'
        self._backup_before_upgrade()
        with self.connect() as db:
            self.ensure_schema(db)
        self.index_existing()

    def _backup_before_upgrade(self):
        """库结构要升级时先留一份副本；升级失败仍能用旧库打开。"""
        if not self.db.is_file():
            return None
        try:
            with self.connect() as db:
                current = self._schema_version(db)
        except sqlite3.Error:
            return None
        if current >= SCHEMA_VERSION:
            return None
        return self.backup_db().get('db')

    def schema_version(self):
        with self.connect() as db:
            return self._schema_version(db)

    @contextmanager
    def connect(self):
        # 每次操作持有自己的连接。上下文管理 SQLite 的事务和连接寿命，范围限于该数据库。
        db = sqlite3.connect(self.db, timeout=10)
        db.row_factory = sqlite3.Row
        db.execute('PRAGMA foreign_keys=ON')
        try:
            with db:
                yield db
        finally:
            db.close()

    def project(self):
        """当前工程：默认取数据根；可用 open_project 切到任意目录。"""
        if getattr(self, "_proj", None) is None:
            self._proj = PJ.Project(self.base)
        return self._proj

    def open_project(self, root):
        p = Path(root).expanduser().resolve()
        if not p.is_dir():
            raise FileNotFoundError(f'目录不存在：{p}')
        self._proj = PJ.Project(p)
        return self._proj.open()

    def workspace(self, scope):
        """Resolve each request independently; one novel never inherits another's index."""
        # 项目管理器按书架名称打开，独立工程按根目录打开。两种入口最后都取得同一类工程对象。
        if scope.get('root'):
            if not Path(scope['root']).expanduser().is_absolute():
                raise ValueError('工程目录需要使用绝对路径')
            root = Path(scope['root']).expanduser().resolve()
            if getattr(self, 'android_session', None) and not root.is_relative_to(self.books_root.resolve()):
                raise PermissionError('手机端只打开应用内的工程，请从工程列表导入')
            if not root.is_dir() or root == self.base or root in self.base.parents:
                raise ValueError('请选择单个工程目录，不能将软件目录或整个磁盘当作工程')
        else:
            root = self.require_book(scope['book'])
        project = NovelProject(root)
        project.shared_templates = self.templates_dir
        return project

    # ---------- 全局模板库 ----------
    def book(self, title):
        return bounded(self.books_root, self.books_root / name(title))

    def ensure_schema(self, db):
        """保证基础表存在，并按 SCHEMA_VERSION 顺序补齐结构迁移。

        - 基础建表幂等，每次都执行；
        - 迁移按 PRAGMA user_version 前进，重复调用不重复加列；
        - 老库没有版本号时按实际列推断，避免把已升级的库再补一遍。
        """
        db.executescript(SCHEMA_TABLES)
        version = self._schema_version(db)
        for target, step, _label in SCHEMA_MIGRATIONS:
            if version >= target:
                continue
            step(db)
            db.execute(f'PRAGMA user_version={int(target)}')
        return version

    def _schema_version(self, db):
        """库结构版本：user_version 与实际列取大，兼容手工改过库或旧程序写过的库。"""
        raw = db.execute('PRAGMA user_version').fetchone()[0] or 0
        cols = {row[1] for row in db.execute('PRAGMA table_info(notes)')}
        if not cols:
            detected = 0
        elif 'missing' in cols:
            detected = 3
        elif 'origin' in cols:
            detected = 2
        else:
            detected = 1
        return max(int(raw), detected)

    def backup_db(self):
        """重建前备份数据库与身份映射（工具/backup/，不覆盖同名）。"""
        import shutil as _sh
        dst_dir = Path(self.base) / '工具' / 'backup'
        dst_dir.mkdir(parents=True, exist_ok=True)
        stamp = time.strftime('%Y%m%d-%H%M%S')
        out = {}
        if Path(self.db).is_file():
            p = dst_dir / ('studio-%s.sqlite3' % stamp)
            _sh.copy2(self.db, p)
            out['db'] = str(p)
        ids = self.project().meta_dir / 'ids.json'
        if ids.is_file():
            p2 = dst_dir / ('ids-%s.json' % stamp)
            _sh.copy2(ids, p2)
            out['ids'] = str(p2)
        return out

    def rebuild_index(self, dry=False):
        """安全重建：只增补与标记，不删除作者数据（任务书 §12）。"""
        scan = self.project().scan()
        added, missing, revived = [], [], []
        with self.connect() as db:
            self.ensure_schema(db)
            def norm(p):
                return str(p).replace('\\', '/')
            rows = {norm(r['path']): dict(r) for r in db.execute('SELECT * FROM notes')}
            for node in scan['nodes']:
                rel = node['path']
                if norm(rel) in rows:
                    if rows[norm(rel)].get('missing'):
                        revived.append(rel)
                        if not dry:
                            db.execute('UPDATE notes SET missing=0 WHERE path=?', (rows[norm(rel)]['path'],))
                    continue
                added.append(rel)
                if not dry:
                    db.execute('INSERT INTO notes(id,title,kind,book,aliases,path,source,status,origin,missing)'
                               ' VALUES (?,?,?,?,?,?,?,?,?,0)',
                               (uuid.uuid4().hex, node['name'][:60], node['type'] or '笔记', '', '[]',
                                rel, rel, '草稿', 'scanned'))
            present = {norm(n['path']) for n in scan['nodes']}
            for rel, row in rows.items():
                if rel not in present and not row.get('missing'):
                    missing.append(row['path'])
                    if not dry:
                        db.execute('UPDATE notes SET missing=1 WHERE path=?', (row['path'],))
        return {'dry': dry, 'files': len(scan['nodes']), 'known': len(rows),
                'added': added, 'missing': missing, 'revived': revived,
                'backup': None if dry else self.backup_db()}

    def index_existing(self):
        """Index existing project notes without rewriting or certifying their contents."""
        candidates = [(p, '', '笔记') for p in self.lib.rglob('*') if p.is_file()]
        for book in self.books_root.iterdir():
            if not book.is_dir() or book.name.startswith('.'):
                continue
            card = book / '00_项目卡.md'
            if card.is_file():
                candidates.append((card, book.name, '笔记'))
            for folder in SKELETON:
                if folder == '04_正文':
                    continue
                kind = '人物' if folder == '02_角色' else '情节' if folder == '03_大纲' else '设定' if folder == '01_设定' else '笔记'
                candidates.extend((p, book.name, kind) for p in (book/folder).rglob('*') if p.is_file())
        with self.connect() as db:
            self.ensure_schema(db)
            known = {r[0] for r in db.execute('SELECT path FROM notes')}
            for p, book, kind in candidates:
                if p.suffix.lower() not in ('.md', '.txt') or any(s.startswith('.') for s in p.relative_to(self.base).parts):
                    continue
                bounded(self.base, p)
                rel = str(p.relative_to(self.base))
                if rel in known:
                    continue
                meta, _ = split_front(p.read_text(encoding='utf-8-sig'))
                title = meta.get('标题') or p.stem
                aliases = [v.strip() for v in re.split('[,，、]', meta.get('别名', '')) if v.strip()]
                db.execute('INSERT INTO notes(id,title,kind,book,aliases,path,source,status,origin,missing)'
                           ' VALUES (?,?,?,?,?,?,?,?,?,0)',
                           (uuid.uuid4().hex, title[:60], kind, book, json.dumps(aliases, ensure_ascii=False), rel,
                            meta.get('来源', rel), meta.get('状态') or '草稿', 'scanned'))
                known.add(rel)

    def require_book(self, title):
        path = self.book(title)
        if not path.is_dir():
            raise ValueError('作品不存在')
        return path

    def chapters(self, book):
        root = self.require_book(book)
        rows = []
        for p in NovelProject(root).files():
            match = CHAPTER.match(p.name)
            if not match:
                continue
            bounded(root, p)
            meta, body = split_front(p.read_text(encoding='utf-8'))
            if meta.get('resourceType') and meta['resourceType'] != 'chapter':
                continue
            counts = text_counts(body)
            rows.append({'no': int(match[1]), 'title': meta.get('标题') or match[2] or f'第{int(match[1])}章',
                         'chars': counts['hanzi'], 'characters': counts['characters'], 'hanzi': counts['hanzi'],
                         'status': meta.get('状态', '草稿')})
        return sorted(rows, key=lambda r: r['no'])

    def books(self):
        rows = []
        for p in self.books_root.iterdir():
            if not p.is_dir() or p.name.startswith('.'):
                continue
            chs = self.chapters(p.name)
            rows.append({'name': p.name, 'chapters': len(chs),
                         'chars': sum(c['hanzi'] for c in chs),
                         'characters': sum(c['characters'] for c in chs),
                         'hanzi': sum(c['hanzi'] for c in chs)})
        return sorted(rows, key=lambda r: r['name'])

    def new_book(self, title, synopsis=''):
        with self.lock:
            title = name(title)
            from miden.workspace import recycle
            if recycle.reserved_book(self,title):
                raise ValueError('回收站中有同名作品，请先恢复或使用不同名称，避免混用历史与批注')
            root = self.book(title)
            root.mkdir(exist_ok=False)
            for folder in SKELETON:
                (root / folder).mkdir()
            atomic_write(root / '00_项目卡.md', f'# {title}\n\n{synopsis}\n')
            atomic_write(root / '03_大纲/章纲.md', '# 章纲\n\n')
            return {'name': title, 'chapters': []}

    def chapter_path(self, book, no):
        root = self.require_book(book)
        no = int(no)
        if not 1 <= no <= 9999:
            raise ValueError('章号必须在1到9999之间')
        paths = [p for p in NovelProject(root).files() if CHAPTER.match(p.name)
                 and int(CHAPTER.match(p.name)[1]) == no]
        if len(paths) > 1:
            raise ValueError('发现相同章号的多个文件，请先整理文件，避免覆盖')
        return bounded(root, paths[0]) if paths else None

    def chapter(self, book, no):
        p = self.chapter_path(book, no)
        if not p:
            raise ValueError('章节不存在')
        raw = p.read_text(encoding='utf-8')
        meta, body = split_front(raw)
        with self.connect() as db:
            rows = db.execute('''SELECT chapter_notes.note AS id, notes.title, notes.path
                FROM chapter_notes LEFT JOIN notes ON notes.id=chapter_notes.note
                WHERE chapter_notes.book=? AND chapter_notes.no=?''', (book, int(no))).fetchall()
        links = [r['id'] for r in rows]
        linked_notes = []
        for row in rows:
            try:
                available = bool(row['path']) and self.note_path(row).is_file()
            except (ValueError, OSError):
                available = False
            linked_notes.append(dict(id=row['id'], title=row['title'], path=row['path'], missing=not available))
        return {'book': book, 'no': int(no),
                'title': meta.get('标题') or CHAPTER.match(p.name)[2] or f'第{int(no)}章',
                 'text': body, 'status': meta.get('状态', '草稿'), 'revision': revision(raw),
                 'links': links, 'linkedNotes': linked_notes}

    def snapshot(self, path, key=None):
        raw = path.read_text(encoding='utf-8')
        history = self.tools / 'history' / revision(key or str(path.relative_to(self.base)))[:20]
        stamp = datetime.now().strftime('%Y%m%d-%H%M%S-%f') + '-' + uuid.uuid4().hex[:6]
        history_store.write(history / (stamp + '.md'), raw)

    def write_chapter(self, book, no, title, text, expected, status='草稿', create=False):
        with self.lock:
            root = self.require_book(book)
            old = self.chapter_path(book, no)
            if create and old:
                raise Conflict('这个章号已存在，请刷新章节列表')
            if not create and not old:
                raise ValueError('章节不存在')
            title = name(title)
            # 旧客户端仍可提交原来的状态，工作台只提供草稿和定稿。
            if status not in ('草稿', '定稿', '待写', '修订', '完成'):
                raise ValueError('未知章节状态')
            raw = old.read_text(encoding='utf-8') if old else ''
            if revision(raw) != expected:
                raise StaleDocument()
            meta, prior = split_front(raw)
            meta.update({'状态': status, '字数': str(len(CN.findall(text)))})
            if '标题' in meta:
                meta['标题'] = title
            new_raw = '---\n' + '\n'.join(f'{k}: {v}' for k, v in meta.items()) + '\n---\n' + text
            if raw == new_raw and old and (CHAPTER.match(old.name)[2] or f'第{int(no)}章') == title:
                return self.chapter(book, no)
            if old:
                self.snapshot(old, f'{book}/{int(no)}')
            target = bounded(root, (old.parent if old else root / '04_正文') / f'第{int(no):03d}章_{title}.md')
            if target.exists() and target != old:
                raise Conflict('同名章节文件已存在')
            atomic_write(target, new_raw)
            if old and old != target:
                old.unlink()  # Renaming only, after durable replacement and a recovery snapshot.
            with self.connect() as db:
                db.execute('INSERT INTO events(t,book,no,delta) VALUES (?,?,?,?)',
                           (datetime.now().isoformat(timespec='seconds'), book, int(no), len(CN.findall(text))-len(CN.findall(prior))))
            return self.chapter(book, no)

    def save_workspace_document(self, project, path, text, expected, metadata=None, book=None):
        # 同一服务实例串行处理这些保存。进程之外的编辑通过工程模块的版本检查发现。
        with self.lock:
            try:
                before = project.document(path)
                saved = project.save(path, text, expected, metadata)
            except (ResourceConflict, FileNotFoundError) as error:
                raise StaleDocument() from error

            # 正文先落盘。随后更新的进度与索引若失败，反馈警告，已保存的正文仍然有效。
            warnings = []
            chapter = saved['resourceType'] == 'chapter' and before['text'] != saved['text']
            if chapter:
                from miden.workspace import writing_state
                delta = len(CN.findall(saved['text'])) - len(CN.findall(before['text']))
                try:
                    writing_state.record_progress(project, delta)
                except (OSError, ValueError, AttributeError, TypeError):
                    warnings.append('progress_unavailable')

            match = CHAPTER.match(Path(path).name) if book and chapter else None
            relative = (project.path(path).relative_to(self.base).as_posix()
                        if project.root.is_relative_to(self.base) else None)
            if match or relative:
                try:
                    with self.connect() as db:
                        if match:
                            db.execute('INSERT INTO events(t,book,no,delta) VALUES (?,?,?,?)',
                                       (datetime.now().isoformat(timespec='seconds'), book, int(match[1]), delta))
                        if relative:
                            aliases = json.dumps(project.aliases(saved['meta'].get('别名', '')), ensure_ascii=False)
                            db.execute('UPDATE notes SET title=?, aliases=?, status=? WHERE path IN (?, ?)',
                                       (saved['title'], aliases, saved['meta'].get('状态', '草稿'),
                                        relative, relative.replace('/', '\\')))
                except sqlite3.Error:
                    warnings.append('records_unavailable')
            if warnings:
                saved['warnings'] = warnings
            return saved

    def new_chapter(self, book, title):
        with self.lock:
            no = max([c['no'] for c in self.chapters(book)] + [0]) + 1
            return self.write_chapter(book, no, title, '', revision(''), create=True)

    def relocate_notes(self, source, target, folder=False):
        # SQLite 中既有 Windows 本机路径，也有以 / 分隔的旧索引。按路径段更新，避免同名前缀误匹配。
        if not source.is_relative_to(self.base) or not target.is_relative_to(self.base):
            return
        old, new = source.relative_to(self.base), target.relative_to(self.base)
        with self.connect() as db:
            for row in db.execute('SELECT id,path,source FROM notes').fetchall():
                path = Path(row['path'].replace('\\', '/'))
                if not (path.is_relative_to(old) if folder else path == old):
                    continue
                result = str(new / path.relative_to(old))
                origin = result if row['source'] == row['path'] else row['source']
                db.execute('UPDATE notes SET path=?,source=? WHERE id=?', (result, origin, row['id']))

    def note_path(self, row):
        p = bounded(self.base, self.base / row['path'])
        if not (p.is_relative_to(self.lib) or p.is_relative_to(self.books_root)):
            raise ValueError('资料路径无效')
        return p

    def note(self, ident):
        with self.connect() as db:
            row = db.execute('SELECT * FROM notes WHERE id=?', (ident,)).fetchone()
        if not row:
            raise ValueError('资料不存在')
        data = dict(row)
        try:
            raw = self.note_path(row).read_text(encoding='utf-8')
        except (FileNotFoundError, IsADirectoryError) as error:
            raise MissingNote() from error
        meta, data['text'] = split_front(raw)
        # 正文侧栏也能改资料状态，已保存的文件优先于以前扫描的索引。
        data['status'] = meta.get('状态') or data['status']
        data['revision'] = revision(raw)
        data['aliases'] = json.loads(data['aliases'])
        with self.connect() as db:
            data['annotations'] = [dict(r) for r in db.execute('SELECT * FROM annotations WHERE note=? ORDER BY start', (ident,))]
        return data

    def annotate(self, data):
        with self.lock:
            note = self.note(data['id'])
            if note['revision'] != data['revision']:
                raise Conflict('资料已经变化，请重新选择要标注的文字')
            start, end = int(data['start']), int(data['end'])
            encoded = note['text'].encode('utf-16-le')
            if not 0 <= start < end <= len(encoded) // 2:
                raise ValueError('标注范围无效')
            quote = encoded[start*2:end*2].decode('utf-16-le')
            if quote != data['quote']:
                raise Conflict('选区和当前原文不一致')
            comment = str(data.get('comment', ''))
            if len(comment) > 3000:
                raise ValueError('批注最多3000字')
            with self.connect() as db:
                db.execute('INSERT INTO annotations VALUES (?,?,?,?,?,?,?)',
                           (uuid.uuid4().hex, note['id'], note['revision'], start, end, quote, comment))
            return self.note(note['id'])

    def notes(self, book=None, usable=False):
        with self.connect() as db:
            if usable:
                self.require_book(book)
                rows = db.execute('''SELECT * FROM notes WHERE book=? OR id IN
                    (SELECT note FROM book_notes WHERE book=?) ORDER BY title''', (book, book)).fetchall()
            elif book is None:
                rows = db.execute('SELECT * FROM notes ORDER BY title').fetchall()
            else:
                rows = db.execute('SELECT * FROM notes WHERE book=? OR book=\'\' ORDER BY title', (book,)).fetchall()
        return [{**dict(r), 'aliases': json.loads(r['aliases'])} for r in rows if self.note_path(r).is_file()]

    def write_note(self, data):
        with self.lock:
            ident = data.get('id')
            old = self.note(ident) if ident else None
            book = old['book'] if old else data.get('book', '')
            if book:
                self.require_book(book)
            title = name(data.get('title', ''))
            kind = data.get('kind', '笔记')
            if kind not in ('人物', '地点', '物件', '组织', '术语', '设定', '情节', '笔记'):
                raise ValueError('未知资料类型')
            aliases = data.get('aliases', [])
            if not isinstance(aliases, list) or len(aliases) > 30:
                raise ValueError('别名格式错误')
            aliases = list(dict.fromkeys(name(a) for a in aliases if str(a).strip()))
            if old and data.get('revision') != old['revision']:
                raise Conflict('资料已被其他窗口修改，请先导出你的修改，再重新载入')
            ident = ident or uuid.uuid4().hex
            path = self.note_path(old) if old else (self.book(book) / '01_设定' / f'{ident}.md' if book else self.lib / f'{ident}.md')
            source = old['source'] if old else str(data.get('source', ''))[:2000].replace('\n', ' ')
            status = data.get('status', old['status'] if old else '草稿')
            if status not in ('草稿', '定稿', '待核对', '候选', '已确认') and not (old and status == old['status']):
                raise ValueError('未知资料状态')
            meta = split_front(path.read_text(encoding='utf-8'))[0] if old else {}
            meta.update({'标题': title, '类型': kind, '别名': ', '.join(aliases), '状态': status, '来源': source})
            raw = '---\n' + '\n'.join(f'{k}: {v}' for k, v in meta.items()) + '\n---\n' + data.get('text', '')
            if old:
                self.snapshot(path)
            atomic_write(path, raw)
            with self.connect() as db:
                db.execute('''INSERT INTO notes(id,title,kind,book,aliases,path,source,status,origin,missing)
                    VALUES (?,?,?,?,?,?,?,?,'authored',0)
                    ON CONFLICT(id) DO UPDATE SET title=excluded.title,kind=excluded.kind,
                    aliases=excluded.aliases,status=excluded.status,origin='authored',missing=0''',
                    (ident, title, kind, book, json.dumps(aliases, ensure_ascii=False), str(path.relative_to(self.base)), source, status))
            return self.note(ident)

    def link(self, book, ident, no=None, remove=False):
        with self.lock:
            self.require_book(book)
            if remove and no is not None:
                if not self.chapter_path(book, no):
                    raise ValueError('章节不存在')
                with self.connect() as db:
                    db.execute('DELETE FROM chapter_notes WHERE book=? AND no=? AND note=?',
                               (book, int(no), ident))
                return {'ok': True}
            note = self.note(ident)
            if note['book'] not in ('', book):
                raise ValueError('其他工程的专属资料不能直接关联到当前工程，请先另建副本')
            with self.connect() as db:
                if no is not None:
                    self.chapter(book, no)
                    db.execute('INSERT OR IGNORE INTO chapter_notes VALUES (?,?,?)', (book, int(no), ident))
                if not remove:
                    db.execute('INSERT OR IGNORE INTO book_notes VALUES (?,?)', (book, ident))
            return {'ok': True}

    def find(self, book, query):
        if not query or len(query) > 100:
            raise ValueError('请输入1到100字的查找内容')
        results = []
        for ch in self.chapters(book):
            doc = self.chapter(book, ch['no'])
            at = 0
            while len(results) < 300:
                at = doc['text'].find(query, at)
                if at < 0:
                    break
                results.append({'no': ch['no'], 'title': ch['title'], 'from': utf16(doc['text'][:at]),
                                'to': utf16(doc['text'][:at+len(query)]), 'revision': doc['revision'],
                                'line': doc['text'].count('\n', 0, at)+1,
                                'excerpt': doc['text'][max(0, at-16):at+len(query)+30]})
                at += len(query)
        return {'results': results, 'limited': len(results) >= 300}

    def sources_list(self):
        if not self.sources.is_dir():
            return []
        return [str(p.relative_to(self.sources)).replace('\\', '/') for p in self.sources.rglob('*')
                if p.is_file() and p.suffix.lower() in ('.md', '.txt') and
                not any(s.startswith(('.', '99_')) for s in p.relative_to(self.sources).parts)][:600]

    def search_notes(self, query, book=None):
        if not query or len(query) > 100:
            raise ValueError('请输入1到100字的查找内容')
        results = []
        for row in self.notes(book):
            if book is not None and row['book'] != book:
                continue
            try:
                note = self.note(row['id'])
            except MissingNote:
                continue
            at = note['text'].find(query)
            if at >= 0 or query in note['title'] or query in ' '.join(note['aliases']):
                at = max(0, at)
                results.append({'id': note['id'], 'title': note['title'], 'book': note['book'],
                                'excerpt': note['text'][max(0, at-20):at+len(query)+70]})
            if len(results) >= 150:
                break
        return results

    def source(self, rel):
        p = bounded(self.sources, self.sources / rel)
        if not p.is_file() or p.suffix.lower() not in ('.md', '.txt') or p.stat().st_size > 1_000_000:
            raise ValueError('只支持1MB以内的 Markdown / TXT 资料')
        return {'title': p.stem, 'text': p.read_text(encoding='utf-8-sig'), 'source': str(p), 'revision': revision(p.read_text(encoding='utf-8-sig'))}

    def stats(self):
        with self.connect() as db:
            days = [dict(r) for r in db.execute('SELECT substr(t,1,10) AS day,sum(delta) AS net,count(*) AS saves FROM events GROUP BY day ORDER BY day DESC LIMIT 30')]
        return {'books': self.books(), 'days': days, 'notes': len(self.notes())}

    def history(self, book, no, item=None):
        p = self.chapter_path(book, no)
        if not p:
            raise ValueError('章节不存在')
        root = self.tools / 'history' / revision(f'{book}/{int(no)}')[:20]
        if item:
            if Path(item).name != item:
                raise ValueError('历史版本路径无效')
            target = bounded(root, root / item)
            return {'text': split_front(history_store.read(target))[1]}
        rows = []
        for f in history_store.entries(root)[:50]:
            counts = text_counts(split_front(history_store.read(f))[1])
            rows.append({'id': f.name, 'chars': counts['hanzi'],
                         'characters': counts['characters'], 'hanzi': counts['hanzi']})
        return rows
