# -*- coding: utf-8 -*-
"""工作台的 AI 层（独立运行，不依赖其它项目）。

边界：
- 只产出"建议"，不落盘、不改正文；由界面展示，用户点"采纳"才写入。
- 无 key / 无网 / 超时时返回结构化错误，创作功能不受影响。
- 设置页保存的密钥由 Windows 当前账户保护，状态接口不回传密钥。
- 每次调用记一行到 工具/ai日志.jsonl（用途、tokens、耗时）。
"""
import json
import os
import time
import urllib.error
import urllib.request
from datetime import datetime
from pathlib import Path
from urllib.parse import urlsplit

from miden import paths as miden_paths
from miden.tools import ai_credentials

DEEPSEEK_BASE_URL = "https://api.deepseek.com"
DEEPSEEK_MODEL = "deepseek-flash"

DEFAULT = {
    "provider": "deepseek",
    "base_url": DEEPSEEK_BASE_URL,
    "model": DEEPSEEK_MODEL,
    "key_file": "",
    "key": "",
    "timeout": 60,
    "max_tokens": 900,
    "temperature": 0.7,
    "enabled": True,
}

PROVIDERS = {
    "deepseek": {"base_url": DEEPSEEK_BASE_URL, "model": DEEPSEEK_MODEL},
    "openai": {"base_url": "https://api.openai.com/v1", "model": "gpt-4o-mini"},
}


def cfg(root=None) -> dict:
    path = (root or miden_paths.data_root()) / miden_paths.TOOLS_DIR / "ai.json"
    c = dict(DEFAULT)
    if path.is_file():
        try:
            options = json.loads(path.read_text(encoding="utf-8-sig"))
            if isinstance(options, dict):
                c.update(options)
        except (OSError, ValueError):
            pass
    return c


def save_cfg(c: dict, root=None):
    path = (root or miden_paths.data_root()) / miden_paths.TOOLS_DIR / "ai.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(c, ensure_ascii=False, indent=2), encoding="utf-8")
    os.replace(tmp, path)


def _configured_key(c, root) -> str:
    # 自定义端点必须显式指定凭据，不能自动取得官方 DeepSeek 的密钥。
    base = str(c.get("base_url") or "").rstrip("/")
    official = base in (DEEPSEEK_BASE_URL, DEEPSEEK_BASE_URL + "/v1")
    if official:
        stored = ai_credentials.load(root)
        if stored is not None:
            return stored
    if c.get("key"):
        return str(c["key"]).strip()
    paths = [miden_paths.ai_key_file(root)] if official else []
    if c.get("key_file"):
        paths.insert(0, Path(c["key_file"]))
    for path in paths:
        try:
            lines = path.read_text(encoding="utf-8-sig").splitlines()
        except (OSError, ValueError):
            continue
        for line in lines:
            value = line.strip()
            if value and not value.startswith(("proxy=", "timeout=")):
                return value
    return ""


def api_key(root=None) -> str:
    return _configured_key(cfg(root), root)


def status(root=None):
    # 设置页读取的是本机配置摘要。凭据由请求模块持有，状态读取也不访问外部服务。
    c = cfg(root)
    try:
        host = urlsplit(str(c.get("base_url") or "")).hostname or ""
    except ValueError:
        host = ""
    stored = ai_credentials.load(root)
    return {"credential": "legacy" if stored is None else ("protected" if stored else "inactive"),
            "legacyFile": miden_paths.ai_key_file(root).is_file() or bool(c.get("key") or c.get("key_file")),
            "enabled": bool(c.get("enabled")), "provider": c.get("provider"),
            "model": c.get("model") or DEEPSEEK_MODEL,
            "host": host,
            "hasKey": bool(_configured_key(c, root)),
            "providers": list(PROVIDERS)}


def _log(purpose, tokens, ms, ok, note="", *, root=None):
    path = (root or miden_paths.data_root()) / miden_paths.TOOLS_DIR / "ai日志.jsonl"
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        with path.open("a", encoding="utf-8") as f:
            f.write(json.dumps({"t": datetime.now().isoformat(timespec="seconds"), "purpose": purpose,
                                "tokens": tokens, "ms": ms, "ok": ok, "note": note},
                               ensure_ascii=False) + "\n")
    except OSError:
        pass


def thinking_options(base, mode="disabled"):
    # 按服务配置扩展参数。选择由服务端决定时省略该字段。
    if base in (DEEPSEEK_BASE_URL, DEEPSEEK_BASE_URL + "/v1") and mode in ("enabled", "disabled"):
        return {"thinking": {"type": mode}}
    return {}


def _read_stream(response, emit):
    # 只展示正文，不能把中断的半截回复当成完成的建议。
    parts, usage = [], {}
    for line in response:
        if not line.startswith(b"data:"):
            continue
        row = line[5:].strip()
        if row == b"[DONE]":
            return "".join(parts), usage
        if not row:
            continue
        event = json.loads(row)
        if event.get("error"):
            raise ValueError("AI 服务中断了回复")
        usage = event.get("usage") or usage
        delta = (event.get("choices") or [{}])[0].get("delta") or {}
        if delta.get("content"):
            parts.append(delta["content"])
            emit(delta["content"])
    raise ValueError("AI 回复中断，请重试")


def chat(messages, purpose="chat", max_tokens=None, temperature=None, *, root=None, emit=None):
    # 输入由上层按具体任务组装。这里处理请求、响应和调用记录，采纳建议是另一条写入流程。
    c = cfg(root)
    if not c.get("enabled"):
        return {"error": "AI 已关闭"}
    key = _configured_key(c, root)
    if not key:
        return {"error": "没有 API Key。请在设置 → AI API 配置密钥。"}
    base = (c.get("base_url") or "").rstrip("/")
    if not base:
        return {"error": "未配置 base_url"}
    payload = {"model": c.get("model") or DEEPSEEK_MODEL, "messages": messages,
               "temperature": c.get("temperature", 0.7) if temperature is None else temperature,
               "max_tokens": max_tokens or c.get("max_tokens", 900), "stream": emit is not None and c.get("stream", True)}
    payload.update(thinking_options(base, c.get("thinking", "disabled")))
    req = urllib.request.Request(base + "/chat/completions",
                                 data=json.dumps(payload, ensure_ascii=False).encode("utf-8"), method="POST")
    req.add_header("Content-Type", "application/json")
    req.add_header("Authorization", "Bearer " + key)
    t0 = time.time()
    try:
        with urllib.request.urlopen(req, timeout=int(c.get("timeout", 60))) as r:
            if payload["stream"] and r.headers.get_content_type() == "text/event-stream":
                text, usage = _read_stream(r, emit)
            else:
                data = json.loads(r.read().decode("utf-8"))
                text = (data.get("choices") or [{}])[0].get("message", {}).get("content", "")
                usage = data.get("usage") or {}
        ms = int((time.time() - t0) * 1000)
        _log(purpose, usage.get("total_tokens") or 0, ms, True, root=root)
        return {"text": text, "usage": usage, "ms": ms, "model": payload["model"]}
    except urllib.error.HTTPError as e:
        detail = e.read().decode("utf-8", "replace").replace(key, "[已隐藏]")[:300]
        _log(purpose, 0, int((time.time() - t0) * 1000), False, f"HTTP {e.code}", root=root)
        return {"error": f"HTTP {e.code}: {detail}"}
    except Exception as e:
        _log(purpose, 0, int((time.time() - t0) * 1000), False, type(e).__name__, root=root)
        return {"error": f"{type(e).__name__}: {e}".replace(key, "[已隐藏]")}


SYS = ("你是中文创作者的创作助手。作者本人负责创作，你只给建议，不改写他的正文。"
       "直接给可用文本或问题清单，不客套、不复述任务。避免模板句："
       "不用「他不禁」「嘴角勾起」「倒吸一口凉气」「身体比大脑更快」这类套话。")

ACTIONS = {
    "polish": ("润色下面这段，保持原意与人物口吻，只做语言层面提升。只输出改写后的正文：\n\n{text}", 0.6),
    "tighten": ("压缩下面这段，删冗余、保信息与节奏。只输出压缩后的正文：\n\n{text}", 0.5),
    "expand": ("扩写下面这段，补具体动作、感官与细节，不加新设定。只输出扩写后的正文：\n\n{text}", 0.8),
    "dialogue": ("改写下面这段对白，更像真人说话（少解释性台词，多潜台词）。只输出改写后的正文：\n\n{text}", 0.7),
}


def action(kind, text, extra=""):
    if kind in ACTIONS:
        if not text or len(text) < 4:
            return {"error": "选中文本太短"}
        tpl, temp = ACTIONS[kind]
        return chat([{"role": "system", "content": SYS},
                     {"role": "user", "content": tpl.format(text=text)}], purpose=kind, temperature=temp)
    if kind == "diagnose":
        if not text:
            return {"error": "本章没有内容"}
        p = ("下面是这一章正文。以编辑角度只报能指出位置的具体问题：\n"
             "1) 错别字与标点；2) 句子冗余或重复；3) 视角/人称不一致；4) 与前文可能矛盾的细节。\n"
             "输出：每条一行「- 【类型】原文片段 → 问题 → 建议」，最多 15 条；某类没有问题就写「- 【类型】无」。\n\n"
             + text[:6000])
        return chat([{"role": "system", "content": SYS}, {"role": "user", "content": p}],
                    purpose="diagnose", temperature=0.3)
    if kind == "name":
        p = f"为「{extra or '中文角色'}」起 20 个名字候选，中文语感，不网红味，不生僻。只输出名字，一行一个。"
        return chat([{"role": "system", "content": SYS}, {"role": "user", "content": p}],
                    purpose="name", temperature=0.9, max_tokens=300)
    if kind == "ask":
        p = (extra or "") + "\n\n" + text[:4000]
        return chat([{"role": "system", "content": SYS}, {"role": "user", "content": p}],
                    purpose="ask", temperature=0.5)
    return {"error": f"未知动作: {kind}"}
