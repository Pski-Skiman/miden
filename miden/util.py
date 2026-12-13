"""路径边界、文件名、原子写、文本口径与文档版本号。

`studio.py` 的 HTTP 层与 `store.py` 的数据层共用这些纯函数与异常，
放在这里避免两边各留一份。
"""
import hashlib
import os
import re
import tempfile


CN = re.compile(r'[\u3400-\u9fff]')
# 章节文件名同时接受当前写法「第001章_标题.md」与旧写法「第001章.md」。
CHAPTER = re.compile(r'^第(\d{3,4})章(?:_(.+))?\.md$')


def text_counts(body):
    """返回正文字符数与汉字数：字符不含空白（空格、换行、制表符），标点计入。"""
    return {'characters': sum(1 for ch in body if not ch.isspace()), 'hanzi': len(CN.findall(body))}


class Conflict(ValueError):
    pass


class StaleDocument(Conflict):
    def __init__(self):
        super().__init__('磁盘文件已变化。当前编辑已保留，请比较或另存后再重新载入。')


class MissingNote(ValueError):
    def __init__(self):
        super().__init__('资料文件已不在原位置。可以恢复原文件或解除本章关联。')


def revision(text):
    return hashlib.sha256(text.encode('utf-8')).hexdigest()


def name(value):
    value = str(value).strip()
    if (not value or len(value) > 60 or value.startswith('.') or
            re.search(r'[\\/:*?"<>|\x00-\x1f]', value) or value.endswith(('.', ' ')) or
            re.match(r'^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)', value, re.I)):
        raise ValueError('名称不能为空，最多60字，请勿使用路径或文件名保留字符')
    return value


def bounded(root, path):
    path = path.resolve()
    if not path.is_relative_to(root.resolve()):
        raise ValueError('文件路径超出当前工作区')
    return path


def atomic_write(path, text):
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(prefix='.writing-', suffix='.tmp', dir=path.parent)
    try:
        with os.fdopen(fd, 'w', encoding='utf-8', newline='\n') as out:
            out.write(text)
            out.flush()
            os.fsync(out.fileno())
        os.replace(tmp, path)
    finally:
        if os.path.exists(tmp):
            os.unlink(tmp)


def utf16(text):
    return len(text.encode('utf-16-le')) // 2
