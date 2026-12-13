#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""早期入口：轻量工作台。

三个区域，各管各的：
  作品    作品\\<名称>\\   正文与设定，按项目骨架存放
  资料库  资料库\\          人自己的资料，工作台只提供读写，不预设结构与用途
  数据    工具\\字数日志.jsonl

取舍：
- 不建数据库。作品 = 目录，章节 = 文件，资料 = 文件；Obsidian / 记事本都能直接打开。
- 不做投稿、审核、平台对接。只做"能写、能找、能统计"。
- 只用标准库，默认端口 8860（阅读器在 8850，不冲突）。
"""
import json
import os
import re
import shutil
import sys
from datetime import date, datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse

from miden.paths import code_root
from miden.workspace.text_format import SKELETON, split_front

try:
    from miden.tools import ai as AI
except Exception as _e:
    AI = None
    print(f"[警告] AI 模块未加载：{_e}")

BASE = code_root()
BOOKS = BASE / "作品"
LIB = BASE / "资料库"
LOGF = BASE / "工具" / "字数日志.jsonl"
UI = Path(__file__).with_name("ui.html")

CN = re.compile(r"[\u4e00-\u9fff]")
CH_NAME = re.compile(r"^第(\d{3,4})章_(.+)\.md$")


def count_chars(t: str) -> int:
    return len(CN.findall(t))


def safe_name(name: str, limit=60) -> str:
    s = re.sub(r'[\\/:*?"<>|\r\n\t]', "", (name or "").strip())
    s = re.sub(r"\s+", " ", s).strip(" .")
    return s[:limit]


def atomic_write(path: Path, text: str):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(text, encoding="utf-8")
    os.replace(tmp, path)


def inside(root: Path, p: Path) -> bool:
    try:
        p.resolve().relative_to(root.resolve())
        return True
    except ValueError:
        return False


def build_front(meta: dict, body: str) -> str:
    if not meta:
        return body
    return "---\n" + "\n".join(f"{k}: {v}" for k, v in meta.items()) + "\n---\n\n" + body


def book_dir(name: str) -> Path:
    p = BOOKS / safe_name(name)
    if not inside(BOOKS, p):
        raise ValueError("非法名称")
    return p


def ch_path(name: str, no: int):
    d = book_dir(name) / "04_正文"
    for f in d.glob(f"第{no:03d}章_*.md"):
        return f
    return None


# ---------- 作品 ----------
def list_books():
    BOOKS.mkdir(parents=True, exist_ok=True)
    out = []
    for d in sorted(BOOKS.iterdir()):
        if not d.is_dir() or d.name.startswith("."):
            continue
        chs, chars = [], 0
        cdir = d / "04_正文"
        if cdir.is_dir():
            for f in cdir.glob("*.md"):
                if CH_NAME.match(f.name):
                    _, body = split_front(f.read_text(encoding="utf-8", errors="ignore"))
                    chars += count_chars(body)
                    chs.append(f)
        out.append({"name": d.name, "chapters": len(chs), "chars": chars,
                    "mtime": datetime.fromtimestamp(d.stat().st_mtime).strftime("%m-%d %H:%M")})
    out.sort(key=lambda x: x["mtime"], reverse=True)
    return out


def book_detail(name: str):
    d = book_dir(name)
    if not d.is_dir():
        raise ValueError("作品不存在")
    chapters = []
    cdir = d / "04_正文"
    if cdir.is_dir():
        for f in cdir.glob("*.md"):
            m = CH_NAME.match(f.name)
            if not m:
                continue
            meta, body = split_front(f.read_text(encoding="utf-8", errors="ignore"))
            chapters.append({"no": int(m.group(1)), "title": m.group(2),
                             "chars": count_chars(body), "status": meta.get("状态", "草稿"),
                             "mtime": datetime.fromtimestamp(f.stat().st_mtime).strftime("%m-%d %H:%M")})
    chapters.sort(key=lambda x: x["no"])
    outline = ""
    for f in ("章纲.md", "卷纲.md"):
        p = d / "03_大纲" / f
        if p.is_file():
            outline = p.read_text(encoding="utf-8")
            break
    return {"name": d.name, "chapters": chapters, "outline": outline}


def new_book(name: str):
    d = book_dir(name)
    if d.exists():
        raise ValueError("同名作品已存在")
    for sub in SKELETON:
        (d / sub).mkdir(parents=True)
    atomic_write(d / "00_项目卡.md", f"""# 00｜项目卡｜{d.name}

- **名称**：{d.name}
- **一句话卖点**：
- **视角**：
- **单章字数**：
- **当前进度**：
""")
    atomic_write(d / "03_大纲" / "章纲.md", "# 章纲\n\n| 章 | 标题 | 本章发生什么 | 结尾状态 |\n| --- | --- | --- | --- |\n")
    atomic_write(d / "05_梗概" / "章节摘要.md", "# 章节摘要\n\n| 章 | 一行摘要 |\n| --- | --- |\n")
    atomic_write(d / "06_连续性" / "状态卡.md", "# 状态卡\n\n## 时间锚\n\n## 人物现状\n\n## 物品归属\n")
    return {"name": d.name}


def snapshot(name: str, no: int):
    """保存前把旧版复制到 <书>/.history，按份数裁剪。"""
    f = ch_path(name, no)
    if not f or not f.is_file():
        return
    hd = book_dir(name) / ".history"
    hd.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    shutil.copy2(f, hd / f"{f.stem}.{stamp}.md")
    olds = sorted(hd.glob(f"{f.stem}.*.md"))
    keep = 30
    for extra in olds[:-keep] if len(olds) > keep else []:
        extra.unlink()


def history(name: str, no: int):
    f = ch_path(name, no)
    hd = book_dir(name) / ".history"
    if not f or not hd.is_dir():
        return {"items": []}
    items = []
    for p in sorted(hd.glob(f"{f.stem}.*.md"), reverse=True):
        _, body = split_front(p.read_text(encoding="utf-8", errors="ignore"))
        items.append({"file": p.name, "chars": count_chars(body),
                      "when": datetime.fromtimestamp(p.stat().st_mtime).strftime("%m-%d %H:%M:%S")})
    return {"items": items}


def restore(name: str, no: int, hist_file: str):
    hd = book_dir(name) / ".history"
    src = hd / Path(hist_file).name
    if not src.is_file() or not inside(hd, src):
        raise ValueError("历史版本不存在")
    meta, body = split_front(src.read_text(encoding="utf-8", errors="ignore"))
    cur = ch_path(name, no)
    title = cur.stem.split("_", 1)[1] if cur else "未命名"
    return save_chapter(name, no, title, body, meta.get("状态"))


def save_chapter(name: str, no: int, title: str, text: str, status=None):
    d = book_dir(name) / "04_正文"
    d.mkdir(parents=True, exist_ok=True)
    old = ch_path(name, no)
    snapshot(name, no)
    meta = {}
    if old and old.is_file():
        meta, _ = split_front(old.read_text(encoding="utf-8", errors="ignore"))
    if status:
        meta["状态"] = status
    meta.setdefault("状态", "草稿")
    meta["字数"] = str(count_chars(text))
    meta["更新"] = datetime.now().strftime("%Y-%m-%d %H:%M")
    new = d / f"第{no:03d}章_{safe_name(title) or '未命名'}.md"
    atomic_write(new, build_front(meta, text))
    if old and old != new and old.exists():
        old.unlink()
    with LOGF.open("a", encoding="utf-8") as fp:
        fp.write(json.dumps({"t": datetime.now().isoformat(timespec="seconds"),
                             "p": name, "no": no, "chars": count_chars(text)},
                            ensure_ascii=False) + "\n")
    return {"no": no, "title": safe_name(title), "chars": count_chars(text), "status": meta["状态"]}


# ---------- 查找 / 替换 / 词条 ----------
def rename_all(name: str, old: str, new: str, include_lib: bool = False, dry: bool = True):
    """全书改名：正文 + 章纲 + 梗概 + 角色卡 + 设定（可选资料库）。

    先 dry 出影响面（每文件几处），用户确认后才落盘。等价 IDE 的 Rename。
    """
    if not old:
        raise ValueError("原名不能为空")
    if not new or old == new:
        raise ValueError("新名不能为空且不能与原名相同")
    d = book_dir(name)
    if not d.is_dir():
        raise ValueError("作品不存在")
    targets = [p for p in d.rglob("*.md") if ".history" not in p.parts]
    if include_lib:
        targets += [p for p in (root() / "资料库").rglob("*.md")] if (root() / "资料库").is_dir() else []
    hits, total = [], 0
    for p in targets:
        txt = p.read_text(encoding="utf-8", errors="ignore")
        n = txt.count(old)
        if not n:
            continue
        total += n
        try:
            rel = str(p.relative_to(d))
        except ValueError:
            rel = "资料库/" + str(p.relative_to(root() / "资料库"))
        hits.append({"file": rel, "count": n})
        if not dry:
            atomic_write(p, txt.replace(old, new))
    hits.sort(key=lambda x: -x["count"])
    return {"old": old, "new": new, "total": total, "files": hits, "applied": not dry}


def reorder(name: str, no: int, direction: int):
    """章节上移/下移：交换章号并同步文件名，保持 frontmatter 不变。

    做法：把两章内容读进内存 → 交换章号 → 重写两个文件 → 删旧文件。
    这样不会出现"号被占"的中间态。
    """
    chs = book_chapters(name)
    idx = [i for i, (n, _, _) in enumerate(chs) if n == no]
    if not idx:
        raise ValueError("章节不存在")
    i = idx[0]
    j = i + direction
    if j < 0 or j >= len(chs):
        raise ValueError("已经到头了")
    a_no, a_title, a_path = chs[i]
    b_no, b_title, b_path = chs[j]
    a_meta, a_body = split_front(a_path.read_text(encoding="utf-8", errors="ignore"))
    b_meta, b_body = split_front(b_path.read_text(encoding="utf-8", errors="ignore"))
    d = book_dir(name) / "04_正文"
    atomic_write(d / f"第{b_no:03d}章_{safe_name(a_title)}.md", build_front(a_meta, a_body))
    atomic_write(d / f"第{a_no:03d}章_{safe_name(b_title)}.md", build_front(b_meta, b_body))
    a_path.unlink()
    b_path.unlink()
    return {"ok": True, "moved": a_no, "to": b_no}


def book_chapters(name: str):
    """返回 [(no, title, Path)]，按章号排序。"""
    d = book_dir(name) / "04_正文"
    out = []
    if d.is_dir():
        for f in d.glob("*.md"):
            m = CH_NAME.match(f.name)
            if m:
                out.append((int(m.group(1)), m.group(2), f))
    out.sort(key=lambda x: x[0])
    return out


def find_in(book: str, q: str, scope="chapter", no=0, limit=400):
    if not q:
        raise ValueError("查找内容为空")
    targets = []
    if scope == "book":
        targets = book_chapters(book)
    else:
        f = ch_path(book, no)
        if not f:
            raise ValueError("章节不存在")
        targets = [(no, f.stem.split("_", 1)[1], f)]
    out = []
    for cno, title, f in targets:
        _, body = split_front(f.read_text(encoding="utf-8", errors="ignore"))
        hits = []
        start = 0
        while True:
            i = body.find(q, start)
            if i < 0 or len(hits) >= limit:
                break
            hits.append({"at": i,
                         "before": body[max(0, i - 14):i].replace("\n", " "),
                         "after": body[i + len(q):i + len(q) + 14].replace("\n", " ")})
            start = i + len(q)
        if hits:
            out.append({"no": cno, "title": title, "count": len(hits), "hits": hits[:20]})
    return {"query": q, "scope": scope,
            "total": sum(x["count"] for x in out), "chapters": out}


def replace_in(book: str, q: str, rep: str, scope="chapter", no=0, dry=True):
    if not q:
        raise ValueError("替换内容为空")
    targets = book_chapters(book) if scope == "book" else [(no, None, ch_path(book, no))]
    changed, total = [], 0
    for cno, title, f in targets:
        if not f or not f.is_file():
            continue
        raw = f.read_text(encoding="utf-8", errors="ignore")
        meta, body = split_front(raw)
        n = body.count(q)
        if not n:
            continue
        total += n
        if not dry:
            newbody = body.replace(q, rep)
            meta["字数"] = str(count_chars(newbody))
            meta["更新"] = datetime.now().strftime("%Y-%m-%d %H:%M")
            atomic_write(f, build_front(meta, newbody))
        changed.append({"no": cno, "count": n})
    return {"query": q, "replace": rep, "scope": scope,
            "total": total, "chapters": changed, "applied": not dry}


def lexicon(book: str):
    """人名/词条来源：资料库/人名库*.md 的列表行 + 该作品的 02_角色 文件名。"""
    names, seen = [], set()
    def add(x):
        x = (x or "").strip().strip("-*·• 　")
        x = re.sub(r"^(姓名|名字|角色)[:：]\s*", "", x)
        if x and 1 < len(x) <= 12 and x not in seen and not x.startswith("#"):
            seen.add(x); names.append(x)
    LIB.mkdir(parents=True, exist_ok=True)
    for f in LIB.rglob("*.md"):
        if "人名" in f.name or "角色" in f.name or "词条" in f.name:
            for line in f.read_text(encoding="utf-8", errors="ignore").splitlines():
                if line.strip().startswith(("-", "*", "|")):
                    cell = line.strip().lstrip("-*|").split("|")[0]
                    add(cell)
    rd = book_dir(book) / "02_角色"
    if rd.is_dir():
        for f in rd.glob("*.md"):
            add(f.stem.lstrip("_"))
    return {"names": names[:200]}


def repeat_check(book: str, no: int):
    """低成本排错：连续重复字、半角标点、英文引号、行首多余空格。"""
    f = ch_path(book, no)
    if not f:
        raise ValueError("章节不存在")
    _, body = split_front(f.read_text(encoding="utf-8", errors="ignore"))
    issues = []
    for m in re.finditer(r"([\u4e00-\u9fff])\1{2,}", body):
        issues.append({"kind": "重复字", "text": m.group(0),
                       "ctx": body[max(0, m.start()-12):m.end()+12].replace("\n", " ")})
    for m in re.finditer(r"[\u4e00-\u9fff][,.!?;:]", body):
        issues.append({"kind": "半角标点", "text": m.group(0),
                       "ctx": body[max(0, m.start()-10):m.end()+10].replace("\n", " ")})
    for m in re.finditer(r'["\']', body):
        issues.append({"kind": "直引号", "text": m.group(0),
                       "ctx": body[max(0, m.start()-10):m.end()+10].replace("\n", " ")})
    return {"count": len(issues), "issues": issues[:60]}


# ---------- 资料库（人所有，工作台只提供读写） ----------
def lib_tree():
    LIB.mkdir(parents=True, exist_ok=True)

    def walk(d: Path, depth=0):
        out = []
        if depth > 6:
            return out
        for p in sorted(d.iterdir(), key=lambda x: (x.is_file(), x.name)):
            if p.name.startswith("."):
                continue
            rel = str(p.relative_to(LIB)).replace("\\", "/")
            if p.is_dir():
                out.append({"type": "dir", "path": rel, "name": p.name})
                out += walk(p, depth + 1)
            elif p.suffix.lower() in (".md", ".txt"):
                out.append({"type": "file", "path": rel, "name": p.name,
                            "kb": round(p.stat().st_size / 1024, 1),
                            "mtime": datetime.fromtimestamp(p.stat().st_mtime).strftime("%m-%d %H:%M")})
        return out

    return walk(LIB)


def lib_path(rel: str) -> Path:
    p = (LIB / unquote(rel or "")).resolve()
    if not inside(LIB, p):
        raise PermissionError("路径越界")
    return p


def stats():
    today = date.today().isoformat()
    days = {}
    if LOGF.is_file():
        for line in LOGF.read_text(encoding="utf-8", errors="ignore").splitlines():
            try:
                r = json.loads(line)
            except Exception:
                continue
            d = r.get("t", "")[:10]
            days[d] = days.get(d, 0) + r.get("chars", 0)
    return {"today": days.get(today, 0), "total": sum(days.values()),
            "days": sorted(days.items())[-14:],
            "bestDay": max(days.items(), key=lambda x: x[1])[0] if days else ""}


class H(BaseHTTPRequestHandler):
    server_version = "NovelDesk/1.1"

    def log_message(self, *a):
        pass

    def _send(self, code, body, ctype="application/json; charset=utf-8"):
        if isinstance(body, (dict, list)):
            body = json.dumps(body, ensure_ascii=False)
        if isinstance(body, str):
            body = body.encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _j(self, o, c=200):
        self._send(c, o)

    def do_GET(self):
        u = urlparse(self.path)
        q = {k: v[0] for k, v in parse_qs(u.query).items()}
        p = u.path
        try:
            if p in ("/", "/index.html"):
                return self._send(200, UI.read_text(encoding="utf-8"), "text/html; charset=utf-8")
            if p == "/api/books":
                return self._j({"books": list_books()})
            if p == "/api/book":
                return self._j(book_detail(q.get("b", "")))
            if p == "/api/chapter":
                f = ch_path(q.get("b", ""), int(q.get("no", "0")))
                if not f:
                    return self._j({"error": "章节不存在"}, 404)
                meta, body = split_front(f.read_text(encoding="utf-8", errors="ignore"))
                return self._j({"no": int(q.get("no", 0)), "title": f.stem.split("_", 1)[1],
                                "text": body, "status": meta.get("状态", "草稿")})
            if p == "/api/note":
                f = book_dir(q.get("b", "")) / "03_素材与灵感" / "灵感.md"
                return self._j({"text": f.read_text(encoding="utf-8") if f.is_file() else ""})
            if p == "/api/lib/tree":
                return self._j({"root": str(LIB), "items": lib_tree()})
            if p == "/api/lib/read":
                f = lib_path(q.get("path", ""))
                if not f.is_file():
                    return self._j({"error": "文件不存在"}, 404)
                return self._j({"path": q.get("path"), "text": f.read_text(encoding="utf-8", errors="ignore")})
            if p == "/api/find":
                return self._j(find_in(q.get("b", ""), q.get("q", ""),
                                       q.get("scope", "chapter"), int(q.get("no", 0) or 0)))
            if p == "/api/lexicon":
                return self._j(lexicon(q.get("b", "")))
            if p == "/api/check":
                return self._j(repeat_check(q.get("b", ""), int(q.get("no", 0) or 0)))
            if p == "/api/history":
                return self._j(history(q.get("b", ""), int(q.get("no", 0) or 0)))
            if p == "/api/ai/status":
                return self._j(AI.status())
            if p == "/api/stats":
                return self._j(stats())
            return self._j({"error": "not found"}, 404)
        except PermissionError as e:
            return self._j({"error": str(e)}, 403)
        except Exception as e:
            return self._j({"error": f"{type(e).__name__}: {e}"}, 500)

    def do_POST(self):
        u = urlparse(self.path)
        n = int(self.headers.get("Content-Length", "0"))
        try:
            b = json.loads(self.rfile.read(n).decode("utf-8") or "{}")
        except Exception:
            return self._j({"error": "bad json"}, 400)
        try:
            if u.path == "/api/book/new":
                return self._j(new_book(b.get("name", "")))
            if u.path == "/api/book/delete":
                d = book_dir(b.get("name", ""))
                if d.is_dir():
                    shutil.rmtree(d)
                return self._j({"ok": True})
            if u.path == "/api/chapter/save":
                return self._j(save_chapter(b.get("b", ""), int(b.get("no", 0)),
                                            b.get("title", ""), b.get("text", ""), b.get("status")))
            if u.path == "/api/chapter/delete":
                f = ch_path(b.get("b", ""), int(b.get("no", 0)))
                if f:
                    f.unlink()
                return self._j({"ok": True})
            if u.path == "/api/rename":
                return self._j(rename_all(b.get("b", ""), b.get("old", ""), b.get("new", ""),
                                          bool(b.get("include_lib")), bool(b.get("dry", True))))
            if u.path == "/api/chapter/move":
                return self._j(reorder(b.get("b", ""), int(b.get("no", 0) or 0), int(b.get("dir", -1))))
            if u.path == "/api/restore":
                return self._j(restore(b.get("b", ""), int(b.get("no", 0) or 0), b.get("file", "")))
            if u.path == "/api/ai/action":
                r = AI.action(b.get("kind", ""), b.get("text", ""), b.get("extra", ""))
                return self._j(r, 200 if "error" not in r else 400)
            if u.path == "/api/ai/config":
                c = AI.cfg()
                for k in ("provider", "model", "base_url", "key", "key_file", "enabled", "timeout"):
                    if k in b:
                        c[k] = b[k]
                AI.save_cfg(c)
                return self._j(AI.status())
            if u.path == "/api/outline/save":
                atomic_write(book_dir(b.get("b", "")) / "03_大纲" / "章纲.md", b.get("text", ""))
                return self._j({"ok": True})
            if u.path == "/api/note/save":
                atomic_write(book_dir(b.get("b", "")) / "03_素材与灵感" / "灵感.md", b.get("text", ""))
                return self._j({"ok": True})
            if u.path == "/api/replace":
                return self._j(replace_in(b.get("b", ""), b.get("q", ""), b.get("replace", ""),
                                          b.get("scope", "chapter"), int(b.get("no", 0) or 0),
                                          bool(b.get("dry", True))))
            if u.path == "/api/lib/save":
                atomic_write(lib_path(b.get("path", "")), b.get("text", ""))
                return self._j({"ok": True})
            if u.path == "/api/lib/new":
                p = lib_path(b.get("path", ""))
                if p.exists():
                    raise ValueError("已存在")
                if b.get("isDir"):
                    p.mkdir(parents=True)
                else:
                    atomic_write(p, b.get("text", ""))
                return self._j({"ok": True, "path": str(p.relative_to(LIB)).replace("\\", "/")})
            if u.path == "/api/lib/delete":
                p = lib_path(b.get("path", ""))
                if p.is_dir():
                    shutil.rmtree(p)
                elif p.is_file():
                    p.unlink()
                return self._j({"ok": True})
            return self._j({"error": "not found"}, 404)
        except PermissionError as e:
            return self._j({"error": str(e)}, 403)
        except ValueError as e:
            return self._j({"error": str(e)}, 400)
        except Exception as e:
            return self._j({"error": f"{type(e).__name__}: {e}"}, 500)


def main():
    port = int(sys.argv[sys.argv.index("--port") + 1]) if "--port" in sys.argv else 8860
    BOOKS.mkdir(parents=True, exist_ok=True)
    LIB.mkdir(parents=True, exist_ok=True)
    LOGF.parent.mkdir(parents=True, exist_ok=True)
    print(f"工作台 http://127.0.0.1:{port}/")
    print(f"  作品：{BOOKS}")
    print(f"  资料库：{LIB}")
    ThreadingHTTPServer(("127.0.0.1", port), H).serve_forever()


if __name__ == "__main__":
    main()
