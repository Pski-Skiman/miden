"""多文明取名器：台账状态、目录数据与 AI 调用。

HTTP 层通过本模块的函数读写台账与发起 AI 请求。AI 返回候选名称，由作者选择是否保存。
"""
import json
import os
import re
import time
import urllib.error
import urllib.request
from datetime import datetime
from pathlib import Path

from miden import paths as miden_paths
from miden.tools import ai_credentials
from miden.tools.ai import DEEPSEEK_BASE_URL, DEEPSEEK_MODEL, thinking_options, cfg
from miden.util import atomic_write
from miden.workspace.project import META_DIR, meta_dir_for

BASE = miden_paths.code_root()


NAMEGEN_DIR = 'namegen'
NAMEGEN_MAX_HISTORY = 300


def namegen_data_dir():
    return BASE/'app/studio/namegen/data'


def _project_meta_dir(root, create=False):
    return meta_dir_for(root, create=create)


def app_meta_dir(base=None):
    """数据根的应用级元数据目录。"""
    return Path(base or BASE)/META_DIR


def load_namegen_state(root):
    """项目级取名台账：收藏 + 使用历史，落在工程元数据目录的 namegen/state.json。"""
    path = _project_meta_dir(root)/NAMEGEN_DIR/'state.json'
    state = {'favorites': [], 'history': []}
    if path.is_file():
        try:
            data = json.loads(path.read_text(encoding='utf-8'))
            if isinstance(data, dict):
                if isinstance(data.get('favorites'), list):
                    state['favorites'] = [item for item in data['favorites'] if isinstance(item, dict)]
                if isinstance(data.get('history'), list):
                    state['history'] = [item for item in data['history'] if isinstance(item, dict)]
        except (ValueError, OSError):
            pass  # 损坏的状态不阻断取名器启动，下一次写入会重建
    return state


def save_namegen_state(root, state):
    path = _project_meta_dir(root, create=True)/NAMEGEN_DIR/'state.json'
    path.parent.mkdir(parents=True, exist_ok=True)
    state['history'] = state.get('history', [])[-NAMEGEN_MAX_HISTORY:]
    atomic_write(path, json.dumps(state, ensure_ascii=False, indent=1) + '\n')
    return state


def namegen_global_path(base=None):
    return app_meta_dir(base)/'namegen'/'global.json'


def load_global_namegen(base=None):
    path = namegen_global_path(base)
    state = {'favorites': [], 'history': []}
    if path.is_file():
        try:
            data = json.loads(path.read_text(encoding='utf-8'))
            if isinstance(data, dict):
                if isinstance(data.get('favorites'), list):
                    state['favorites'] = [f for f in data['favorites'] if isinstance(f, dict)]
                if isinstance(data.get('history'), list):
                    state['history'] = [h for h in data['history'] if isinstance(h, dict)]
        except (ValueError, OSError):
            pass
    return state


def save_global_namegen(state, base=None):
    path = namegen_global_path(base)
    path.parent.mkdir(parents=True, exist_ok=True)
    state['history'] = state.get('history', [])[-NAMEGEN_MAX_HISTORY:]
    atomic_write(path, json.dumps(state, ensure_ascii=False, indent=1) + '\n')
    return state


def _valid_namegen_key(key):
    return len(key) >= 20 and key.isascii() and all(ch.isprintable() and not ch.isspace() for ch in key)


def namegen_ai_status(root=None):
    available = _valid_namegen_key(namegen_ai_config(root)['key'])
    return {'available': available, 'keyFile': miden_paths.AI_KEY_FILENAME,
            'provider': 'DeepSeek', 'baseUrl': DEEPSEEK_BASE_URL, 'model': DEEPSEEK_MODEL,
            'note': '检测到本地 AI API Key。AI 生成的名称请人工核对。' if available
                    else '请在设置 → AI API 配置 AI API Key。'}


NAMEGEN_AI_MAX_PROMPT = 4000


def namegen_ai_config(root=None):
    """读取密钥文件：第一行密钥；可选 proxy= / timeout= 行（不改动密钥本身）。"""
    path = miden_paths.ai_key_file(root)
    key, proxy, timeout = '', '', 90
    try:
        lines = path.read_text(encoding='utf-8-sig').splitlines()
    except (OSError, ValueError):
        lines = []
    for line in lines:
        text = line.strip()
        if not text:
            continue
        if text.startswith('proxy='):
            proxy = text.split('=', 1)[1].strip()
        elif text.startswith('timeout='):
            try:
                timeout = max(20, min(300, int(text.split('=', 1)[1].strip())))
            except ValueError:
                pass
        elif not key:
            key = text
    # 旧文件可继续提供代理和超时，受保护的密钥优先。
    stored = ai_credentials.load(root)
    return {'key': key if stored is None else stored, 'proxy': proxy, 'timeout': timeout}


def namegen_ai_opener(config):
    handlers = []
    proxy = config.get('proxy') or os.environ.get('HTTPS_PROXY') or os.environ.get('https_proxy') or ''
    if proxy:
        handlers.append(urllib.request.ProxyHandler({'http': proxy, 'https': proxy}))
    return urllib.request.build_opener(*handlers)


def _require_namegen_key(key):
    if not key:
        raise ValueError('请在设置 → AI API 保存密钥，或配置 ai-api-key.txt')
    if not _valid_namegen_key(key):
        raise ValueError('ai-api-key.txt 内容不完整（应为单行密钥）')
    return key


def namegen_ai_key(root=None):
    return _require_namegen_key(namegen_ai_config(root)['key'])


def namegen_ai_log(entry, root=None):
    try:
        path = (root or miden_paths.data_root())/'logs'/'namegen-ai.jsonl'
        path.parent.mkdir(parents=True, exist_ok=True)
        with path.open('a', encoding='utf-8') as handle:
            handle.write(json.dumps({'at': datetime.now().isoformat(timespec='seconds'), **entry}, ensure_ascii=False) + '\n')
    except OSError:
        pass


def namegen_ai_ping(root=None):
    """探测接口可达性：请求 /models（不计费），支持代理配置。"""
    # 此检查只用凭据查询模型列表，用来区分本机配置缺失、授权失败和网络错误。
    started = time.monotonic()
    config = namegen_ai_config(root)
    try:
        key = _require_namegen_key(config['key'])
    except ValueError as error:
        return {'ok': False, 'elapsedMs': 0, 'error': str(error)}
    try:
        opener = namegen_ai_opener(config)
        request = urllib.request.Request(DEEPSEEK_BASE_URL + '/models',
                                         headers={'Authorization': 'Bearer ' + key})
        with opener.open(request, timeout=15) as response:
            response.read(2048)
        return {'ok': True, 'elapsedMs': int((time.monotonic() - started) * 1000),
                'proxy': bool(config.get('proxy') or os.environ.get('HTTPS_PROXY') or os.environ.get('https_proxy'))}
    except urllib.error.HTTPError as error:
        detail = '密钥未获授权' if error.code in (401, 403) else '接口请求失败'
        return {'ok': False, 'elapsedMs': int((time.monotonic() - started) * 1000),
                'status': error.code, 'error': f'{detail}（HTTP {error.code}）'}
    except Exception as error:
        return {'ok': False, 'elapsedMs': int((time.monotonic() - started) * 1000),
                'error': f'{type(error).__name__}: {error}'.replace(key, '[已隐藏]')[:200]}


def namegen_ai_generate(prompt, meta=None, *, root=None):
    """把作者编辑过的提示词发给 DeepSeek，返回候选名。密钥只在本地读取，不回显。"""
    prompt = (prompt or '').strip()
    if not prompt:
        raise ValueError('提示词不能为空')
    if len(prompt) > NAMEGEN_AI_MAX_PROMPT:
        raise ValueError(f'提示词过长（上限 {NAMEGEN_AI_MAX_PROMPT} 字）')
    meta = meta if isinstance(meta, dict) else {}
    civ_name = str(meta.get('civName') or '')
    type_label = str(meta.get('typeLabel') or '')
    count = max(1, min(50, int(meta.get('count') or 10)))
    system = ('你是中文奇幻/历史题材的命名助手。按作者给定的文明原型、名称类型与提示词给出中文名字。'
              '只输出 JSON 数组（不要 Markdown 代码块），每项形如 {"name":"中文名","meaning":"可能的含义或构词依据（不确定就写推测）"}。'
              '不要声称这些名字是历史原名；著名历史人物与真实国家名尽量避开。')
    user = f'文明原型：{civ_name}\n名称类型：{type_label}\n数量：{count}\n\n作者提示词：\n{prompt}'
    body = {'model': DEEPSEEK_MODEL,
            'messages': [{'role': 'system', 'content': system}, {'role': 'user', 'content': user}],
            **thinking_options(DEEPSEEK_BASE_URL, cfg(root).get('thinking', 'disabled')),
            'temperature': 1.0, 'max_tokens': 1500}
    config = namegen_ai_config(root)
    key = _require_namegen_key(config['key'])
    opener = namegen_ai_opener(config)
    request = urllib.request.Request(DEEPSEEK_BASE_URL + '/chat/completions',
                                     data=json.dumps(body).encode('utf-8'),
                                     headers={'Content-Type': 'application/json',
                                              'Authorization': 'Bearer ' + key})
    started = time.time()
    last_error = None
    for attempt in (1, 2):
        try:
            with opener.open(request, timeout=config['timeout']) as response:
                payload = json.loads(response.read().decode('utf-8'))
            namegen_ai_log({'ok': True, 'attempt': attempt, 'elapsedMs': int((time.time() - started) * 1000),
                            'civ': civ_name, 'type': type_label, 'count': count}, root)
            break
        except urllib.error.HTTPError as error:
            detail = error.read().decode('utf-8', 'replace').replace(key, '[已隐藏]')[:200]
            namegen_ai_log({'ok': False, 'attempt': attempt, 'status': error.code, 'detail': detail[:160]}, root)
            raise ValueError(f'AI 接口返回 {error.code}：{detail}')
        except (urllib.error.URLError, TimeoutError, OSError) as error:
            last_error = str(error).replace(key, '[已隐藏]')
            namegen_ai_log({'ok': False, 'attempt': attempt, 'error': f'{type(error).__name__}: {last_error}'[:200],
                            'elapsedMs': int((time.time() - started) * 1000)}, root)
            if attempt == 1:
                time.sleep(2)
                continue
    else:
        raise ValueError(f'AI 接口连接超时/不可用（已重试，{int((time.time() - started) * 1000)}ms）：{last_error}')
    content = (payload.get('choices') or [{}])[0].get('message', {}).get('content', '')
    items = []
    match = re.search(r'\[.*\]', content, flags=re.S)
    if match:
        try:
            parsed = json.loads(match.group(0))
            if isinstance(parsed, list):
                for entry in parsed[:count]:
                    if isinstance(entry, dict) and entry.get('name'):
                        items.append({'name': str(entry['name']).strip(),
                                      'meaning': str(entry.get('meaning') or 'AI 未给出依据')})
                    elif isinstance(entry, str) and entry.strip():
                        items.append({'name': entry.strip(), 'meaning': 'AI 未给出依据'})
        except ValueError:
            items = []
    if not items:
        for line in content.splitlines():
            name = re.sub(r'^[\s\-*\d.、)）]+', '', line).strip()
            if 2 <= len(name) <= 30 and not name.startswith(('```', '{', '[')):
                items.append({'name': name, 'meaning': 'AI 未给出依据'})
    if not items:
        raise ValueError('AI 没有返回可用的名字，请调整提示词后重试')
    return {'model': body['model'], 'prompt': prompt, 'raw': content[:4000], 'items': items[:count]}


def namegen_catalog():
    catalog = json.loads((namegen_data_dir()/'civilizations.json').read_text(encoding='utf-8'))
    for civ in catalog.get('civilizations', []):
        civ['types'] = []
        civ['pools'] = 0
        civ['historical'] = 0
        if civ.get('status') == 'ready' and civ.get('dataFile'):
            data = json.loads((namegen_data_dir()/civ['dataFile']).read_text(encoding='utf-8'))
            civ['types'] = sorted((data.get('rules') or {}).keys())
            civ['pools'] = len(data.get('lexicon') or {})
            civ['historical'] = len(data.get('historical') or [])
    # 示例文明只用于演示框架，页面会标注「示例」，正式资料到库后替换为 ready 条目
    for sample in catalog.get('samples', []):
        sample['status'] = 'sample'
        sample['sample'] = True
        sample['types'] = []
        sample['pools'] = 0
        sample['historical'] = 0
        if sample.get('dataFile'):
            data = json.loads((namegen_data_dir()/sample['dataFile']).read_text(encoding='utf-8'))
            sample['types'] = sorted((data.get('rules') or {}).keys())
            sample['pools'] = len(data.get('lexicon') or {})
            sample['historical'] = len(data.get('historical') or [])
    return catalog


# ── SQLite 结构与版本 ─────────────────────────────────────────
# 结构只按版本号前进，不再靠"有没有这一列"猜状态。老库没有 user_version 时，
# 先按实际列推断已经到哪一步，再补齐缺的迁移。
