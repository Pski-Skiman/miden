# -*- coding: utf-8 -*-
"""工程层：任意目录当工程打开、类型识别、稳定身份、定义解析、索引与问题面板。

设计约束（对应任务书）：
- MD 是事实源；本模块只读写 MD 与 `.miden/` 元数据目录里的少量配置。
- 旧文件不批量加 frontmatter，身份走元数据目录里的 `ids.json` 持久映射。
- 索引是派生结果，`problems()` 里每条都指出证据位置（文件 + 行号）。
- 不引第三方依赖，不改动 studio.py 既有的保存/冲突/快照机制。
"""
import hashlib
import json
import os
import re
import shutil
import time
import copy
from pathlib import Path

from miden.util import Conflict

# 工程元数据随工程目录保存。projectId 标识工程，文档身份和章序由各自的元数据维护。
META_DIR = ".miden"
INTERNAL = {META_DIR, ".history", ".git", "node_modules", "__pycache__", ".npm-cache"}
DOC_EXT = {".md", ".txt"}

def meta_dir_for(root, create=False):
    """定位工程元数据，阻止将已停用格式的工程误认成空目录。"""
    root = Path(root)
    path = root / META_DIR
    if not path.is_dir() and (root / '.novel').is_dir():
        raise ValueError('该目录使用已停用的工程元数据格式。MIDEN 需要 .miden/ 工程。')
    if create:
        path.mkdir(parents=True, exist_ok=True)
    return path

FRONT = re.compile(r"\A---\n(.*?)\n---\n", re.S)
ENTRY = re.compile(r"^#{2,3}\s*条目[:：]\s*(.+?)\s*$", re.M)
KV = re.compile(r"^[-*]\s*([\w\u4e00-\u9fff]{1,12})[:：]\s*(.+?)\s*$")

LAYOUT_DEFAULT = {
    "正文": ["04_正文", "正文", "chapters", "chapter"],
    "大纲": ["03_大纲", "大纲", "outline"],
    "角色": ["02_角色", "角色", "characters"],
    "设定": ["01_设定", "设定", "world"],
    "梗概": ["05_梗概", "梗概", "synopsis"],
    "连续性": ["06_连续性", "连续性", "continuity"],
    "资料": ["参考资料", "资料", "research", "notes"],
    "模板": ["_模板", "模板", "templates"],
}


def sha(text: str) -> str:
    # 工程接口用这个摘要比较内容版本。调用方从读取接口取得 revision，再原样传回。
    return hashlib.sha1(text.encode("utf-8")).hexdigest()


def chars(text: str) -> int:
    return len(re.findall(r"[\u4e00-\u9fff]", text))


def new_id(n=10) -> str:
    return hashlib.sha1(f"{time.time_ns()}-{os.urandom(8).hex()}".encode()).hexdigest()[:n]


def split_front(text: str):
    m = FRONT.match(text)
    if not m:
        return {}, text, 0
    meta = {}
    for line in m.group(1).splitlines():
        if ":" in line:
            k, v = line.split(":", 1)
            meta[k.strip()] = v.strip()
    return meta, text[m.end():], m.end()


def ratio(text: str) -> str:
    return sha(text)


class Project:
    def __init__(self, root):
        self.root = Path(root).resolve()
        self._json_cache = {}

    # ---------- 配置 ----------
    @property
    def meta_dir(self) -> Path:
        return meta_dir_for(self.root)

    def _load(self, name, default):
        p = self.meta_dir / name
        if p.is_file():
            try:
                stat = p.stat()
                signature = (stat.st_mtime_ns, stat.st_size)
                cached = self._json_cache.get(name)
                if cached and cached[0] == signature:
                    return copy.deepcopy(cached[1])
                data = json.loads(p.read_text(encoding="utf-8"))
                self._json_cache[name] = (signature, data)
                return copy.deepcopy(data)
            except Exception:
                pass
        return default

    def _save(self, name, data):
        self.meta_dir.mkdir(parents=True, exist_ok=True)
        p = self.meta_dir / name
        tmp = p.with_suffix(".tmp")
        try:
            with tmp.open('w',encoding='utf-8',newline='\n') as stream:
                stream.write(json.dumps(data, ensure_ascii=False, indent=2))
                stream.flush()
                os.fsync(stream.fileno())
            os.replace(tmp, p)
        finally:
            tmp.unlink(missing_ok=True)
            self._json_cache.pop(name,None)

    def open(self):
        """打开或初始化工程；返回工程描述。"""
        self.meta_dir.mkdir(parents=True, exist_ok=True)
        info = self._load("project.json", {})
        if not info.get("projectId"):
            info = {"projectId": new_id(12), "name": self.root.name,
                    "createdAt": time.strftime("%Y-%m-%d %H:%M:%S")}
            self._save("project.json", info)
        layout = self._load("layout.json", {})
        if not layout:
            layout = {"map": {}, "default": LAYOUT_DEFAULT}
            self._save("layout.json", layout)
        return {"projectId": info["projectId"], "name": info.get("name") or self.root.name,
                "root": str(self.root),
                "hasGlobalDef": self.global_def_file().is_file(),
                "detected": self.detected_dirs()}

    def detected_dirs(self):
        out = {}
        for t, cands in LAYOUT_DEFAULT.items():
            for c in cands:
                p = self.root / c
                if p.is_dir():
                    out[t] = c
                    break
        return out

    def type_of(self, rel: str):
        parts = Path(rel).parts
        if len(parts) < 2:
            return "普通"
        top = parts[0]
        for t, cands in LAYOUT_DEFAULT.items():
            if top in cands:
                return t
        return "普通"

    # ---------- 身份 ----------
    def ids(self):
        return self._load("ids.json", {"docs": {}})

    def doc_id(self, rel: str) -> str:
        # 缺少内嵌身份的文档通过相对路径登记 ID。首次分配会写入 ids.json。
        rel = rel.replace("\\", "/")
        data = self.ids()
        docs = data.setdefault("docs", {})
        if rel not in docs:
            docs[rel] = new_id(10)
            self._save("ids.json", data)
        return docs[rel]

    def id_of_path(self, rel: str):
        return self.ids().get("docs", {}).get(rel.replace("\\", "/"))

    def path_of_id(self, docid: str):
        for k, v in self.ids().get("docs", {}).items():
            if v == docid and (self.root / k).is_file():
                return k
        return None

    # ---------- 扫描 ----------
    def scan(self):
        nodes, stale = [], []
        known = self.ids().get("docs", {})
        seen = set()
        for dirpath, dirnames, filenames in os.walk(self.root):
            dirnames[:] = [d for d in dirnames if d not in INTERNAL and not d.startswith(".")]
            for fn in sorted(filenames):
                if Path(fn).suffix.lower() not in DOC_EXT:
                    continue
                p = Path(dirpath) / fn
                rel = str(p.relative_to(self.root)).replace("\\", "/")
                seen.add(rel)
                text = p.read_text(encoding="utf-8", errors="ignore")
                meta, body, _ = split_front(text)
                nodes.append({"path": rel, "name": p.stem, "type": self.type_of(rel),
                              "docId": self.doc_id(rel), "chars": chars(body),
                              "mtime": time.strftime("%m-%d %H:%M", time.localtime(p.stat().st_mtime)),
                              "title": meta.get("标题") or p.stem, "status": meta.get("状态", "")})
        for rel in known:
            if rel not in seen:
                stale.append(rel)
        nodes.sort(key=lambda x: x["path"])
        return {"nodes": nodes, "stale": stale}

    # ---------- 文档读写 ----------
    def _bounded(self, rel: str) -> Path:
        p = (self.root / rel).resolve()
        p.relative_to(self.root)
        if p.suffix.lower() not in DOC_EXT:
            raise ValueError("只处理 .md / .txt")
        return p

    def read_doc(self, rel: str):
        p = self._bounded(rel)
        if not p.is_file():
            raise FileNotFoundError(rel)
        text = p.read_text(encoding="utf-8", errors="ignore")
        meta, body, _ = split_front(text)
        return {"path": rel.replace("\\", "/"), "docId": self.doc_id(rel), "text": body,
                "meta": meta, "revision": ratio(text), "chars": chars(body),
                "type": self.type_of(rel), "name": p.stem}

    def write_doc(self, rel: str, text: str, expected=None, status=None):
        p = self._bounded(rel)
        old = p.read_text(encoding="utf-8", errors="ignore") if p.is_file() else None
        if expected is not None and old is not None and ratio(old) != expected:
            raise Conflict("文件已被外部修改，请重新载入再保存")
        meta, _, _ = split_front(old or "")
        if status:
            meta["状态"] = status
        meta["字数"] = str(chars(text))
        meta["更新"] = time.strftime("%Y-%m-%d %H:%M")
        head = "\n".join(f"{k}: {v}" for k, v in meta.items())
        out = f"---\n{head}\n---\n\n{text}" if head else text
        p.parent.mkdir(parents=True, exist_ok=True)
        tmp = p.with_suffix(p.suffix + ".tmp")
        tmp.write_text(out, encoding="utf-8")
        os.replace(tmp, p)
        self.doc_id(str(p.relative_to(self.root)).replace("\\", "/"))
        return {"path": rel, "revision": ratio(out), "chars": chars(text)}

    # ---------- 定义 ----------
    def global_def_file(self) -> Path:
        cfg = self._load("project.json", {})
        return self.root / (cfg.get("globalDef") or "全局定义.md")

    def parse_defs(self):
        entries = []
        gp = self.global_def_file()
        if gp.is_file():
            text = gp.read_text(encoding="utf-8", errors="ignore")
            _, body, _ = split_front(text)
            starts = [(m.start(), m.group(1)) for m in ENTRY.finditer(body)]
            for idx, (pos, name) in enumerate(starts):
                end = starts[idx + 1][0] if idx + 1 < len(starts) else len(body)
                block = body[pos:end]
                kv = {}
                for line in block.splitlines()[1:]:
                    m = KV.match(line.strip())
                    if m:
                        kv[m.group(1)] = m.group(2)
                line_no = body[:pos].count("\n") + 1
                entries.append({"entryId": kv.get("id") or sha(f"{self.doc_id(gp.name)}#{name}")[:10],
                                "name": name, "type": kv.get("类型", "条目"),
                                "aliases": [a.strip() for a in re.split(r"[,，/、]", kv.get("别名", "")) if a.strip()],
                                "status": kv.get("状态", "草稿"), "doc": str(gp.relative_to(self.root)).replace("\\", "/"),
                                "line": line_no})
        for dirpath, dirnames, filenames in os.walk(self.root):
            dirnames[:] = [d for d in dirnames if d not in INTERNAL and not d.startswith(".")]
            for fn in filenames:
                if Path(fn).suffix.lower() != ".md":
                    continue
                p = Path(dirpath) / fn
                rel = str(p.relative_to(self.root)).replace("\\", "/")
                if p == gp:
                    continue
                meta, _, _ = split_front(p.read_text(encoding="utf-8", errors="ignore"))
                if meta.get("类型") or meta.get("别名") or meta.get("id"):
                    entries.append({"entryId": meta.get("id") or self.doc_id(rel),
                                    "name": meta.get("标题") or p.stem,
                                    "type": meta.get("类型", self.type_of(rel)),
                                    "aliases": [a.strip() for a in re.split(r"[,，/、]", meta.get("别名", "")) if a.strip()],
                                    "status": meta.get("状态", "草稿"), "doc": rel, "line": 1})
        return entries

    def problems(self):
        out = []
        entries = self.parse_defs()
        by_id, by_name = {}, {}
        for e in entries:
            by_id.setdefault(e["entryId"], []).append(e)
            by_name.setdefault(e["name"], []).append(e)
        for eid, group in by_id.items():
            if len(group) > 1:
                out.append({"kind": "重复 ID", "level": "错误", "id": eid,
                            "where": [f'{g["doc"]}:{g["line"]}' for g in group],
                            "hint": "同一 id 出现在多个位置，引用会歧义"})
        for nm, group in by_name.items():
            ids = {g["entryId"] for g in group}
            if len(group) > 1 and len(ids) > 1:
                out.append({"kind": "同名不同条目", "level": "提示", "name": nm,
                            "where": [f'{g["doc"]}:{g["line"]}' for g in group],
                            "hint": "同名但 id 不同；补全时需人工区分"})
        alias = {}
        for e in entries:
            for a in e["aliases"]:
                alias.setdefault(a, set()).add(e["entryId"])
        for a, ids in alias.items():
            if len(ids) > 1:
                out.append({"kind": "别名冲突", "level": "错误", "alias": a,
                            "where": [i for i in ids], "hint": "同一别名指向多个条目"})
        scan = self.scan()
        for rel in scan["stale"]:
            out.append({"kind": "失效映射", "level": "提示", "where": [rel],
                        "hint": "ids.json 里的文件已不存在（可能被外部改名或删除）"})
        return {"count": len(out), "issues": out, "entries": len(entries)}

    # ---------- 模板 ----------
    def template_for(self, kind):
        """找 `_模板/` 下第一个匹配该类型的模板文件；没有就返回 None。"""
        tdir = self.root / '_模板'
        if not tdir.is_dir():
            return None
        wanted = {'章': ('章节', '正文', 'chapter'),
                  '角色': ('角色', '人物', 'character'),
                  '地点': ('地点', 'location'),
                  '研究': ('研究', '参考'),
                  '场景': ('场景', 'scene')}.get(kind, ())
        for f in sorted(tdir.glob('*.md')):
            if any(w in f.stem for w in wanted):
                return f
        return None

    def _template_body(self, kind, fallback=''):
        f = self.template_for(kind)
        if not f:
            return fallback
        text = f.read_text(encoding='utf-8', errors='ignore')
        _, body, _ = split_front(text)
        return body.lstrip('\n')

    # ---------- 类型化新建 ----------
    def typed_new(self, kind, params, dry=False):
        name = (params.get("name") or "").strip()
        if not name:
            raise ValueError("需要名称")
        safe = re.sub(r'[\\/:*?"<>|\r\n\t]', "", name)[:50]
        plan = []
        if kind == "章":
            no = int(params.get("no") or 0)
            d = self._dir_for("正文")
            rel = f"{d}/第{no:03d}章_{safe}.md"
            body = params.get("text") or self._template_body("章", "")
            head = {"标题": safe, "状态": "草稿", "人物": params.get("cast", ""),
                    "地点": params.get("place", ""), "情节": params.get("plot", "")}
            plan.append(("file", rel, self._with_front(head, body)))
        elif kind == "角色":
            d = self._dir_for("角色")
            rel = f"{d}/{safe}.md"
            head = {"标题": safe, "类型": "人物", "状态": params.get("status") or "草稿",
                    "别名": params.get("aliases", "")}
            plan.append(("file", rel, self._with_front(head, self._template_body("角色", f"# {safe}\n\n"))))
        elif kind == "地点":
            d = self._dir_for("设定")
            rel = f"{d}/{safe}.md"
            head = {"标题": safe, "类型": "地点", "状态": params.get("status") or "草稿"}
            plan.append(("file", rel, self._with_front(head, f"# {safe}\n\n")))
        elif kind == "定义":
            gp = self.global_def_file()
            text = gp.read_text(encoding="utf-8", errors="ignore") if gp.is_file() else "# 全局定义\n\n"
            block = (f"## 条目：{safe}\n- id: {params.get('id') or new_id(8)}\n"
                     f"- 类型: {params.get('type') or '条目'}\n"
                     f"- 别名: {params.get('aliases', '')}\n"
                     f"- 状态: {params.get('status') or '草稿'}\n\n（说明……）\n\n")
            plan.append(("file", str(gp.relative_to(self.root)).replace("\\", "/"), text + block))
        elif kind == "场景":
            if not params.get("chapter"):
                raise ValueError("场景需要指定所属章节文件")
            rel = params["chapter"].replace("\\", "/")
            src = self.root / rel
            base = src.read_text(encoding="utf-8", errors="ignore") if src.is_file() else ""
            block = f"\n\n### 场景：{safe}\n\n{params.get('text') or ''}\n"
            plan.append(("file", rel, base + block))
        elif kind == "研究":
            d = self._dir_for("资料")
            rel = f"{d}/{safe}.md"
            head = {"标题": safe, "类型": "参考", "状态": "草稿",
                    "来源": params.get("source", "")}
            plan.append(("file", rel, self._with_front(head, params.get("text") or f"# {safe}\n\n")))
        elif kind == "模板":
            d = self._dir_for("模板")
            rel = f"{d}/{safe}.md"
            plan.append(("file", rel, params.get("text") or f"# {safe}\n\n"))
        elif kind == "大纲":
            d = self._dir_for("大纲")
            rel = f"{d}/章纲.md"
            gp = self.root / rel
            text = gp.read_text(encoding="utf-8", errors="ignore") if gp.is_file() else "# 章纲\n\n| 章 | 标题 | 本章发生什么 |\n| --- | --- | --- |\n"
            plan.append(("file", rel, text + f"| {params.get('no','')} | {safe} | {params.get('summary','')} |\n"))
        else:
            raise ValueError(f"未知类型：{kind}")

        conflicts = []
        for _, rel, _ in plan:
            if (self.root / rel).is_file() and kind not in ("定义", "场景", "大纲"):
                conflicts.append({"path": rel, "reason": "文件已存在"})
        if conflicts and not dry:
            raise ValueError("存在同名文件：" + "，".join(c["path"] for c in conflicts))
        if dry:
            return {"dry": True, "plan": [{"path": r} for _, r, _ in plan], "conflicts": conflicts}
        created = []
        for _, rel, content in plan:
            p = self.root / rel
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_text(content, encoding="utf-8")
            self.doc_id(rel)
            created.append(rel)
        return {"created": created}

    def _dir_for(self, t):
        for c in LAYOUT_DEFAULT[t]:
            if (self.root / c).is_dir():
                return c
        c = LAYOUT_DEFAULT[t][0]
        (self.root / c).mkdir(parents=True, exist_ok=True)
        return c

    @staticmethod
    def _with_front(meta, body):
        head = "\n".join(f"{k}: {v}" for k, v in meta.items())
        return f"---\n{head}\n---\n\n{body}"

    # ---------- 补全索引 ----------
    def complete(self, q=""):
        """补全候选：定义条目 + 角色/地点卡片。别名与正名都参与前缀匹配。"""
        cands = []
        seen = set()
        for e in self.parse_defs():
            key = (e["name"], e["entryId"])
            if key in seen:
                continue
            seen.add(key)
            cands.append({"label": e["name"], "type": e["type"], "status": e["status"],
                          "aliases": e["aliases"], "entryId": e["entryId"], "doc": e["doc"]})
        q = (q or "").strip()
        if q:
            hit = [c for c in cands
                   if c["label"].startswith(q) or any(a.startswith(q) for a in c["aliases"])]
        else:
            hit = cands
        return {"query": q, "count": len(hit), "items": hit[:40]}

    # ---------- 正文 ↔ 章纲 / 梗概 配对 ----------
    def pair(self, rel):
        import re as _re
        m = _re.search(r"第(\d{1,4})章", Path(rel).stem)
        no = int(m.group(1)) if m else None
        out = {"chapter": rel, "no": no, "outline": None, "synopsis": None, "warn": []}
        if no is None:
            out["warn"].append("文件名里没有章号，无法配对")
            return out
        for key, folder in (("outline", "大纲"), ("synopsis", "梗概")):
            d = self._dir_for(folder)
            for f in sorted((self.root / d).glob("*.md")):
                for line in f.read_text(encoding="utf-8", errors="ignore").splitlines():
                    if not line.strip().startswith("|"):
                        continue
                    cells = [c.strip() for c in line.strip().strip("|").split("|")]
                    if cells and cells[0].lstrip("第").rstrip("章") == str(no):
                        out[key] = {"file": str(f.relative_to(self.root)).replace("\\", "/"),
                                    "row": line.strip(), "cells": cells}
                        break
                if out[key]:
                    break
        ch = (self.root / rel)
        if ch.is_file():
            ch_t = ch.stat().st_mtime
            for key in ("outline", "synopsis"):
                if out[key]:
                    p2 = self.root / out[key]["file"]
                    if p2.stat().st_mtime < ch_t:
                        out["warn"].append(f"{key} 早于正文修改，可能已过期")
        return out

    def impact(self, rel):
        """一个文件若被改名/删除，会影响什么（供确认）。"""
        rel = rel.replace("\\", "/")
        out = {"file": rel, "docId": self.id_of_path(rel), "defines": [], "refs": 0, "notes": []}
        name = Path(rel).stem
        for e in self.parse_defs():
            if e["doc"] == rel:
                out["defines"].append(e["name"])
            if e["name"] == name:
                out["notes"].append({"kind": "同名条目", "entryId": e["entryId"], "doc": e["doc"]})
        for n in self.scan()["nodes"]:
            if n["path"] == rel:
                continue
            text = (self.root / n["path"]).read_text(encoding="utf-8", errors="ignore")
            if name and name in text:
                out["refs"] += 1
        return out

    def delete_doc(self, rel, dry=True):
        """可恢复删除：移进元数据目录的 trash/<时间戳>/，不直接抹掉内容。"""
        rel = rel.replace("\\", "/")
        src = self._bounded(rel)
        if not src.is_file():
            raise FileNotFoundError(rel)
        imp = self.impact(rel)
        if dry:
            return {"dry": True, "impact": imp}
        stamp = time.strftime("%Y%m%d-%H%M%S")
        dst = self.meta_dir / "trash" / stamp / rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.move(str(src), str(dst))
        return {"ok": True, "movedTo": str(dst.relative_to(self.root)).replace("\\", "/"), "impact": imp}

    def restore_doc(self, trash_rel):
        """从回收目录恢复一个文件。

        trash_rel 支持两种写法：
          - ".miden/trash/<时间戳>/<原相对路径>"（delete_doc 返回的 movedTo）
          - "<时间戳>/<原相对路径>"（trash_list 里的 item）
        """
        trash_rel = trash_rel.replace("\\", "/").lstrip("/")
        trash_rel = trash_rel.removeprefix(META_DIR + "/trash/")
        base = (self.meta_dir / "trash").resolve()
        src = (base / trash_rel).resolve()
        src.relative_to(base)
        parts = trash_rel.split("/", 1)
        if len(parts) < 2:
            raise ValueError("回收路径格式错误")
        target = self.root / parts[1]
        if target.exists():
            raise ValueError("目标位置已有同名文件")
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.move(str(src), str(target))
        return {"ok": True, "restored": str(target.relative_to(self.root)).replace("\\", "/")}

    def trash_list(self):
        base = self.meta_dir / "trash"
        out = []
        if base.is_dir():
            for p in sorted(base.rglob("*"), reverse=True):
                if p.is_file():
                    out.append({"item": str(p.relative_to(self.root)).replace("\\", "/"),
                                "kb": round(p.stat().st_size / 1024, 1)})
        return {"items": out[:100]}

    # ---------- 安全改名 ----------
    def rename(self, old_rel, new_rel, dry=True):
        old_rel = old_rel.replace("\\", "/")
        new_rel = new_rel.replace("\\", "/")
        src = self._bounded(old_rel)
        if not src.is_file():
            raise FileNotFoundError(old_rel)
        dst = (self.root / new_rel).resolve()
        dst.relative_to(self.root)
        if dst.exists():
            raise ValueError("目标已存在")
        impact = [{"from": old_rel, "to": new_rel}]
        if dry:
            inf = self.impact(old_rel)
            return {"dry": True, "impact": impact, "docId": self.id_of_path(old_rel),
                    "defines": inf["defines"], "refs": inf["refs"]}
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.move(str(src), str(dst))
        data = self.ids()
        docs = data.get("docs", {})
        docid = docs.pop(old_rel, None) or new_id(10)
        docs[new_rel] = docid
        self._save("ids.json", data)
        return {"ok": True, "docId": docid, "impact": impact}
