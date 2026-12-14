"""创作助手与取名器共用的 HTTP 入口。会话与请求大小仍由主服务统一校验。"""
import json

from miden.tools import ai, ai_credentials
from miden.tools.namegen_state import namegen_ai_generate, namegen_ai_ping, namegen_ai_status

READ = {'/api/ai/status', '/api/namegen/ai'}
WRITE = {'/api/ai', '/api/ai/key', '/api/namegen/ai/ping', '/api/namegen/ai/generate'}


def status(store, route):
    names = namegen_ai_status(store.base)
    if route == '/api/namegen/ai':
        return names
    return {**ai.status(store.base), 'namegen': names}


def _messages(store, b):
    book = b['book']
    store.require_book(book)
    allowed = {n['id'] for n in store.notes(book, usable=True)}
    ids = list(dict.fromkeys(b.get('notes', [])))
    if len(ids) > 15 or not set(ids).issubset(allowed):
        raise ValueError('只能使用当前作品可用的资料，最多15篇')
    context = '\n\n'.join(f'【资料：{n["title"]}；状态：{n["status"]}】\n{n["text"]}' for n in (store.note(i) for i in ids))
    text = b.get('text', '')
    prompt = b.get('prompt', '')
    if not prompt or len(context)+len(text)+len(prompt) > 60_000:
        raise ValueError('请填写任务；正文和资料总长限制为60000字符')
    return [{'role': 'system', 'content': ai.SYS},
            {'role': 'user', 'content': prompt+'\n\n'+context+'\n\n【当前文本】\n'+text}]


def post(handler, store, route, b):
    if route == '/api/ai/key':
        with store.lock:
            if b.get('action') == 'save':
                ai_credentials.save(store.base, b.get('key'))
            elif b.get('action') == 'clear':
                ai_credentials.clear(store.base)
            else:
                raise ValueError('请选择保存或清除密钥')
        return handler.send(200, {'ok': True})
    if route == '/api/namegen/ai/ping':
        return handler.send(200, namegen_ai_ping(store.base))
    if route == '/api/namegen/ai/generate':
        if not isinstance(b.get('prompt'), str):
            raise ValueError('缺少提示词')
        return handler.send(200, namegen_ai_generate(b['prompt'], b.get('meta'), root=store.base))

    # 临界区只读取已授权的资料。网络等待和逐段显示不会阻塞正文保存。
    with store.lock:
        messages = _messages(store, b)
    if b.get('stream') is not True:
        return handler.send(200, ai.chat(messages, purpose='studio-context', root=store.base))

    # 一行一个 JSON 对象，末行含完整结果或错误。客户端断开时不要重发 HTTP 响应。
    handler.send_response(200)
    handler.send_header('Content-Type', 'application/x-ndjson; charset=utf-8')
    handler.send_header('Cache-Control', 'no-store')
    handler.send_header('Connection', 'close')
    handler.end_headers()
    handler.close_connection = True

    def write(row):
        handler.wfile.write((json.dumps(row, ensure_ascii=False)+'\n').encode('utf-8'))
        handler.wfile.flush()

    try:
        result = ai.chat(messages, purpose='studio-context', root=store.base,
                         emit=lambda part: write({'delta': part}))
        write({'result': result})
    except OSError:
        return
    except Exception:
        try:
            write({'result': {'error': 'AI 请求失败，请检查服务配置'}})
        except OSError:
            return
