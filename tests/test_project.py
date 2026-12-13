# -*- coding: utf-8 -*-
"""按任务书 §14 的验收用例（P01–P12）跑隔离样例。

只测用脚本可判定的部分；输入法、原生窗口、审美这些不在本文件范围。
运行：python tests/test_project.py
"""
import json
import sys
import tempfile
import time
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from miden.service.store import Store
from miden.workspace import project as PJ


class ProjectAcceptance(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp(prefix="novel_acc_"))
        self.p = PJ.Project(self.tmp)
        self.p.open()

    # P01 新建工程
    def test_P01_new_project(self):
        info = self.p.open()
        self.assertTrue(info["projectId"])
        self.assertTrue((self.tmp / ".miden" / "project.json").is_file())
        # 重复打开不换 ID
        again = PJ.Project(self.tmp).open()
        self.assertEqual(again["projectId"], info["projectId"])

    # P02 打开旧工程：编号与非编号目录都能识别，且不改动原文件
    def test_P02_open_existing_numbered_and_plain(self):
        for d in ("04_正文", "02_角色"):
            (self.tmp / d).mkdir(parents=True, exist_ok=True)
        (self.tmp / "04_正文" / "第001章_旧章.md").write_text("旧内容", encoding="utf-8")
        (self.tmp / "02_角色" / "旧角色.md").write_text("角色内容", encoding="utf-8")
        # 非编号结构
        other = Path(tempfile.mkdtemp(prefix="novel_plain_"))
        for d in ("正文", "角色"):
            (other / d).mkdir(parents=True, exist_ok=True)
        (other / "正文" / "第002章_普通.md").write_text("普通", encoding="utf-8")
        (other / "角色" / "普通角色.md").write_text("角色", encoding="utf-8")
        po = PJ.Project(other)
        nodes = {n["path"]: n["type"] for n in po.open() and po.scan()["nodes"]}
        self.assertEqual(nodes.get("正文/第002章_普通.md"), "正文")
        self.assertEqual(nodes.get("角色/普通角色.md"), "角色")
        # 打开不改内容
        self.assertEqual((other / "正文" / "第002章_普通.md").read_text(encoding="utf-8"), "普通")

    # P03 树上不同文件各自可编辑保存
    def test_P03_typed_files_editable(self):
        ch = self.p.typed_new("章", {"name": "开篇", "no": 1})["created"][0]
        role = self.p.typed_new("角色", {"name": "陈默"})["created"][0]
        for rel in (ch, role):
            d = self.p.read_doc(rel)
            self.p.write_doc(rel, d["text"] + "\n补充。", d["revision"])
            self.assertIn("补充。", self.p.read_doc(rel)["text"])

    # P04 别名补全 + 跳转定义
    def test_P04_alias_completion(self):
        self.p.typed_new("角色", {"name": "陈默", "aliases": "小默,阿默"})
        hit = self.p.complete("小")
        self.assertEqual(hit["count"], 1)
        self.assertEqual(hit["items"][0]["label"], "陈默")
        self.assertEqual(self.p.complete("阿")["items"][0]["label"], "陈默")

    # P05 一个文件里声明多个条目
    def test_P05_multi_entry_file(self):
        self.p.typed_new("定义", {"name": "灵能", "type": "规则"})
        self.p.typed_new("定义", {"name": "育灵体", "type": "设定"})
        names = [e["name"] for e in self.p.parse_defs()]
        self.assertIn("灵能", names)
        self.assertIn("育灵体", names)

    # P06 重复 ID / 同名不同条目 / 别名冲突要能定位
    def test_P06_conflicts_reported(self):
        gp = self.p.global_def_file()
        gp.write_text(
            "# 全局定义\n\n## 条目：甲\n- id: dup1\n- 类型: 人物\n\n"
            "## 条目：乙\n- id: dup1\n- 类型: 人物\n\n"
            "## 条目：丙\n- id: c3\n- 别名: 同名\n\n## 条目：丁\n- id: c4\n- 别名: 同名\n\n",
            encoding="utf-8")
        issues = self.p.problems()["issues"]
        kinds = {i["kind"] for i in issues}
        self.assertIn("重复 ID", kinds)
        self.assertIn("别名冲突", kinds)
        # 带位置
        dup = [i for i in issues if i["kind"] == "重复 ID"][0]
        self.assertTrue(all(":" in w for w in dup["where"]))

    # P07 两本书同名不混
    def test_P07_book_isolation(self):
        a = Path(tempfile.mkdtemp(prefix="novel_a_"))
        b = Path(tempfile.mkdtemp(prefix="novel_b_"))
        pa, pb = PJ.Project(a), PJ.Project(b)
        pa.open(); pb.open()
        pa.typed_new("角色", {"name": "陈默"})
        self.assertEqual(len(pa.parse_defs()), 1)
        self.assertEqual(len(pb.parse_defs()), 0)
        self.assertNotEqual(pa.open()["projectId"], pb.open()["projectId"])

    # P08 正文 + 章纲配对；P09 梗概早于正文要提示
    def test_P08_P09_pairing_and_stale(self):
        ch = self.p.typed_new("章", {"name": "开篇", "no": 1})["created"][0]
        self.p.typed_new("大纲", {"no": "1", "name": "开篇", "summary": "他进矿区"})
        pair = self.p.pair(ch)
        self.assertEqual(pair["no"], 1)
        self.assertTrue(pair["outline"])
        self.assertIn("他进矿区", pair["outline"]["row"])
        # 梗概后建但比正文"旧"：手工把章纲文件时间设早，验证 warn
        outline_file = self.tmp / pair["outline"]["file"]
        t = time.time() - 3600
        import os
        os.utime(outline_file, (t, t))
        self.assertTrue(any("过期" in w for w in self.p.pair(ch)["warn"]))

    # P10 改名后身份与配对保持
    def test_P10_rename_keeps_identity(self):
        ch = self.p.typed_new("章", {"name": "开篇", "no": 1})["created"][0]
        docid = self.p.id_of_path(ch)
        new = "04_正文/第001章_改名后.md"
        r = self.p.rename(ch, new, dry=False)
        self.assertEqual(r["docId"], docid)
        self.assertEqual(self.p.id_of_path(new), docid)
        self.assertFalse((self.tmp / ch).is_file())
        self.assertTrue((self.tmp / new).is_file())

    # P11 外部修改后保存要被拒
    def test_P11_external_edit_conflict(self):
        ch = self.p.typed_new("章", {"name": "开篇", "no": 1})["created"][0]
        d = self.p.read_doc(ch)
        (self.tmp / ch).write_text("外部改过了", encoding="utf-8")
        with self.assertRaises(Exception):
            self.p.write_doc(ch, "我的新内容", d["revision"])

    # P12 重建索引不删作者数据
    def test_P12_rebuild_keeps_authored(self):
        store = Store(base=self.tmp)
        store.index_existing()
        note = store.write_note({"book": "", "title": "作者条目", "kind": "人物",
                                 "aliases": ["阿作"], "text": "作者写的"})
        before = len(store.notes())
        # 删一个扫描文件，让重建产生 missing
        targets = [r for r in store.notes() if r["origin"] == "scanned"]
        if targets:
            f = self.tmp / targets[0]["path"]
            if f.is_file():
                f.unlink()
        res = store.rebuild_index(dry=False)
        after = store.notes()
        self.assertEqual(len(after), before, "重建不应减少行数")
        self.assertTrue(any(r["id"] == note["id"] and r["origin"] == "authored" for r in after))
        self.assertTrue(res["backup"].get("db"))

    # 回收站：删除可恢复
    def test_delete_is_recoverable(self):
        ch = self.p.typed_new("章", {"name": "开篇", "no": 1})["created"][0]
        r = self.p.delete_doc(ch, dry=False)
        self.assertFalse((self.tmp / ch).is_file())
        self.p.restore_doc(r["movedTo"])
        self.assertTrue((self.tmp / ch).is_file())


    # P13 AI 只在明确调用时发生；脚本与索引不得自动调模型
    def test_P13_no_implicit_ai_calls(self):
        from miden.tools import ai
        called = []
        original = ai.chat
        ai.chat = lambda *a, **k: (called.append(1), {"text": "x"})[1]
        try:
            self.p.typed_new("角色", {"name": "陈默", "aliases": "小默"})
            self.p.parse_defs()
            self.p.problems()
            self.p.scan()
            self.p.complete("小")
        finally:
            ai.chat = original
        self.assertEqual(called, [], "工程/索引操作不应触发任何模型调用")

    # 模板：_模板/ 下的模板会被新建章节/角色套用
    def test_template_applied(self):
        (self.tmp / "_模板").mkdir(exist_ok=True)
        (self.tmp / "_模板" / "章节模板.md").write_text("# 章节模板\n\n## 场景提示\n", encoding="utf-8")
        ch = self.p.typed_new("章", {"name": "开篇", "no": 1})["created"][0]
        self.assertIn("章节模板", self.p.read_doc(ch)["text"])


    # P16 迁移可重入 + 备份可恢复
    def test_P16_migration_idempotent_and_restorable(self):
        import shutil
        from miden.service import studio
        store = studio.Store(base=self.tmp)
        with store.connect() as con:
            store.ensure_schema(con)
            cols1 = [r[1] for r in con.execute("PRAGMA table_info(notes)")]
            store.ensure_schema(con)          # 再跑一次不应报错
            cols2 = [r[1] for r in con.execute("PRAGMA table_info(notes)")]
        self.assertEqual(cols1, cols2)
        self.assertIn("origin", cols1)
        self.assertIn("missing", cols1)
        # 备份 = 完整可读副本
        store.write_note({"book": "", "title": "迁移前条目", "kind": "人物", "aliases": [], "text": "x"})
        bak = store.backup_db()
        self.assertTrue(Path(bak["db"]).is_file())
        import sqlite3
        con2 = sqlite3.connect(bak["db"])
        n = con2.execute("SELECT COUNT(*) FROM notes").fetchone()[0]
        con2.close()
        self.assertGreaterEqual(n, 1)


if __name__ == "__main__":
    unittest.main(verbosity=2)
