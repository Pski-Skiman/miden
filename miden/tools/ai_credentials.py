"""Windows 当前用户的 DeepSeek 凭据。密文按数据根隔离，旧明文只作兼容读取。"""
import base64
import ctypes as ct
import os
from ctypes import wintypes

from miden import paths
from miden.util import atomic_write

FILE = 'deepseek.dpapi'


class _Blob(ct.Structure):
    _fields_ = [('length', wintypes.DWORD), ('data', ct.c_void_p)]


def _transform(data, protect):
    # DPAPI 在当前用户上下文操作，不允许弹窗，也不使用整机共享的密钥。
    if os.name != 'nt':
        raise ValueError('请在 Windows 桌面端保存密钥')
    dll = ct.WinDLL('crypt32', use_last_error=True)
    fn = dll.CryptProtectData if protect else dll.CryptUnprotectData
    fn.argtypes = [ct.POINTER(_Blob), ct.c_void_p, ct.c_void_p, ct.c_void_p,
                   ct.c_void_p, wintypes.DWORD, ct.POINTER(_Blob)]
    fn.restype = wintypes.BOOL
    buf = ct.create_string_buffer(data)
    source = _Blob(len(data), ct.addressof(buf))
    target = _Blob()
    if not fn(ct.byref(source), None, None, None, None, 1, ct.byref(target)):
        raise ValueError('Windows 无法处理密钥，请在当前账户重新保存') from None
    try:
        return ct.string_at(target.data, target.length)
    finally:
        free = ct.WinDLL('kernel32').LocalFree
        free.argtypes = [ct.c_void_p]
        free.restype = ct.c_void_p
        free(target.data)


def location(root):
    return (root or paths.data_root()) / 'secrets' / FILE


def load(root):
    """None 表示从未启用。空串表示已停用或无法解密，不静默恢复旧密钥。"""
    try:
        encoded = location(root).read_bytes()
    except FileNotFoundError:
        return None
    except OSError:
        return ''
    try:
        return _transform(base64.b64decode(encoded, validate=True), False).decode('ascii') if encoded else ''
    except (ValueError, OSError):
        return ''


def save(root, key):
    if not isinstance(key, str) or not 20 <= len(key.strip()) <= 1024:
        raise ValueError('请输入完整的 DeepSeek API Key')
    key = key.strip()
    if not key.isascii() or any(ch.isspace() or not ch.isprintable() for ch in key):
        raise ValueError('密钥须为单行，不能含空格或换行')
    raw = key.encode('ascii')
    encrypted = _transform(raw, True)
    if _transform(encrypted, False) != raw:
        raise ValueError('密钥校验失败，原配置未变')
    atomic_write(location(root), base64.b64encode(encrypted).decode('ascii'))


def clear(root):
    # 清除密文后留下空标记，防止旧文件中的 Key 被重新启用。
    atomic_write(location(root), '')
