"""早期正文的头部读取规则与工程骨架，由新旧工作台共用。"""

import re

FRONT = re.compile(r"\A---\n(.*?)\n---\n", re.S)
SKELETON = ("01_设定", "02_角色", "03_大纲", "03_素材与灵感",
            "04_正文", "05_梗概", "06_连续性", "07_评价")


def split_front(text: str):
    m = FRONT.match(text)
    if not m:
        return {}, text
    meta = {}
    for line in m.group(1).splitlines():
        if ":" in line:
            k, v = line.split(":", 1)
            meta[k.strip()] = v.strip()
    return meta, text[m.end():]
