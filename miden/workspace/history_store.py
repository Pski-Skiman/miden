"""Lossless compressed snapshots; old plain-text snapshots remain readable."""
import gzip
import os
import tempfile
from pathlib import Path

def read(path):
    raw=Path(path).read_bytes()
    return (gzip.decompress(raw) if raw[:2]==b'\x1f\x8b' else raw).decode('utf-8').replace('\r\n','\n').replace('\r','\n')

def write(path, text):
    # 历史保存改动前的文本，读取入口同时支持旧明文副本与 gzip 副本。
    path=Path(str(path)+'.gz');path.parent.mkdir(parents=True,exist_ok=True)
    fd,temp=tempfile.mkstemp(prefix='.history-',dir=path.parent)
    try:
        with os.fdopen(fd,'wb') as stream:
            stream.write(gzip.compress(text.encode('utf-8'),compresslevel=6,mtime=0));stream.flush();os.fsync(stream.fileno())
        os.replace(temp,path)
    finally:
        if os.path.exists(temp):os.unlink(temp)

def entries(folder):
    folder=Path(folder)
    return sorted([*folder.glob('*.md'),*folder.glob('*.md.gz')],reverse=True)
