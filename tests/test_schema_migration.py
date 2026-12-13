# -*- coding: utf-8 -*-
"""SQLite 结构版本：按 user_version 顺序升级，重复启动不重复加列。

用临时数据根里的合成库，不接触 `_private/` 真实数据根。
"""
import sqlite3
import tempfile
import unittest
from pathlib import Path

from miden.service import store as ST

# v1 结构：notes 还没有 origin 与 missing 两列。
V1_SCHEMA = '''
CREATE TABLE notes (
  id TEXT PRIMARY KEY, title TEXT NOT NULL, kind TEXT NOT NULL,
  book TEXT NOT NULL, aliases TEXT NOT NULL, path TEXT NOT NULL UNIQUE,
  source TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT '待核对');
CREATE TABLE book_notes (
  book TEXT NOT NULL, note TEXT NOT NULL REFERENCES notes(id), PRIMARY KEY(book,note));
CREATE TABLE chapter_notes (
  book TEXT NOT NULL, no INTEGER NOT NULL, note TEXT NOT NULL REFERENCES notes(id), PRIMARY KEY(book,no,note));
CREATE TABLE events (
  id INTEGER PRIMARY KEY, t TEXT NOT NULL, book TEXT NOT NULL,
  no INTEGER NOT NULL, delta INTEGER NOT NULL);
CREATE TABLE annotations (
  id TEXT PRIMARY KEY, note TEXT NOT NULL REFERENCES notes(id),
  revision TEXT NOT NULL, start INTEGER NOT NULL, end INTEGER NOT NULL,
  quote TEXT NOT NULL, comment TEXT NOT NULL);
'''


def build_v1(path):
    """造一个 v1 老库，并放两条笔记：n1 有章节关联，n2 没有。"""
    path.parent.mkdir(parents=True, exist_ok=True)
    connection = sqlite3.connect(path)
    try:
        connection.executescript(V1_SCHEMA)
        connection.execute("INSERT INTO notes VALUES ('n1','甲','人物','书','[]','书/甲.md','','待核对')")
        connection.execute("INSERT INTO notes VALUES ('n2','乙','人物','书','[]','书/乙.md','','待核对')")
        connection.execute("INSERT INTO chapter_notes VALUES ('书',1,'n1')")
        connection.commit()
    finally:
        connection.close()


class SchemaVersionTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.base = Path(self.tmp.name)
        self.db = self.base / '工具' / 'studio.sqlite3'

    def _columns(self, store):
        with store.connect() as db:
            return {row[1] for row in db.execute('PRAGMA table_info(notes)')}

    def test_fresh_database_reaches_current_version(self):
        store = ST.Store(base=self.base)
        self.assertEqual(store.schema_version(), ST.SCHEMA_VERSION)
        columns = self._columns(store)
        self.assertIn('origin', columns)
        self.assertIn('missing', columns)

    def test_v1_database_is_upgraded_and_marked_authored(self):
        build_v1(self.db)
        store = ST.Store(base=self.base)

        self.assertEqual(store.schema_version(), ST.SCHEMA_VERSION)
        columns = self._columns(store)
        self.assertIn('origin', columns)
        self.assertIn('missing', columns)

        with store.connect() as db:
            rows = {row['id']: dict(row) for row in db.execute('SELECT * FROM notes')}
        self.assertEqual(rows['n1']['origin'], 'authored')
        self.assertEqual(rows['n2']['origin'], 'scanned')
        self.assertEqual(rows['n1']['missing'], 0)

    def test_upgrade_leaves_a_backup_of_the_old_database(self):
        build_v1(self.db)
        ST.Store(base=self.base)
        copies = sorted((self.base / '工具' / 'backup').glob('studio-*.sqlite3'))
        self.assertTrue(copies, '升级前应留一份数据库副本')
        # 副本是升级前的结构（没有 origin 列）
        connection = sqlite3.connect(copies[0])
        try:
            columns = {row[1] for row in connection.execute('PRAGMA table_info(notes)')}
        finally:
            connection.close()
        self.assertNotIn('origin', columns)

    def test_repeated_start_does_not_duplicate_or_revert(self):
        build_v1(self.db)
        first = ST.Store(base=self.base)
        columns_first = self._columns(first)
        second = ST.Store(base=self.base)
        self.assertEqual(self._columns(second), columns_first)
        self.assertEqual(second.schema_version(), ST.SCHEMA_VERSION)

    def test_version_written_by_older_program_is_respected(self):
        """结构已是最新、但 user_version 仍是 0（旧程序写的库）：不重复加列。"""
        build_v1(self.db)
        connection = sqlite3.connect(self.db)
        try:
            connection.execute("ALTER TABLE notes ADD COLUMN origin TEXT NOT NULL DEFAULT 'scanned'")
            connection.execute('ALTER TABLE notes ADD COLUMN missing INTEGER NOT NULL DEFAULT 0')
            connection.execute('PRAGMA user_version = 0')
            connection.commit()
        finally:
            connection.close()

        store = ST.Store(base=self.base)
        self.assertEqual(store.schema_version(), ST.SCHEMA_VERSION)
        self.assertIn('origin', self._columns(store))

    def test_partial_version_only_runs_missing_steps(self):
        """user_version=2 的库只跑 3、4 两步，不重复执行 2。"""
        build_v1(self.db)
        connection = sqlite3.connect(self.db)
        try:
            connection.execute("ALTER TABLE notes ADD COLUMN origin TEXT NOT NULL DEFAULT 'scanned'")
            connection.execute('PRAGMA user_version = 2')
            connection.commit()
        finally:
            connection.close()

        store = ST.Store(base=self.base)
        self.assertEqual(store.schema_version(), ST.SCHEMA_VERSION)
        self.assertIn('missing', self._columns(store))


if __name__ == '__main__':
    unittest.main(verbosity=2)
