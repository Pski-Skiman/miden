"""Typed novel resources. A project is exactly one novel directory.

Markdown is authoritative; resource types drive creation, views and symbol parsing.
No editor session stores a process-wide 'current project'.
"""
import json
import math
import os
import re
import tempfile
import time
import uuid
from pathlib import Path

from miden.tools import calculator
from miden.workspace import history_store

from miden.workspace.project import Project, INTERNAL, LAYOUT_DEFAULT, split_front, sha, new_id


def _type(label, family, folder, view='text', symbol='', fields=None):
    return dict(label=label, family=family, folder=folder, view=view, symbol=symbol, fields=fields or [])


TYPES = {
    'chapter': _type('正文章节', '创作', '04_正文'),
    'scene': _type('场景', '创作', '04_正文'),
    'outline': _type('大纲', '创作', '03_大纲', 'outline'),
    'synopsis': _type('梗概', '创作', '05_梗概'),
    'person_names': _type('人名库', '名称与定义', '02_角色', 'catalog', '人物'),
    'item_names': _type('物品名库', '名称与定义', '01_设定', 'catalog', '物品'),
    'place_names': _type('地名库', '名称与定义', '01_设定', 'catalog', '地点'),
    'nation_names': _type('国家名录', '名称与定义', '01_设定', 'catalog', '国家'),
    'organization_names': _type('组织名库', '名称与定义', '01_设定', 'catalog', '组织'),
    'term_names': _type('术语库', '名称与定义', '01_设定', 'catalog', '术语'),
    'character': _type('人物卡', '卡片', '02_角色', 'card', '人物'),
    'item': _type('物品卡', '卡片', '01_设定', 'card', '物品'),
    'place': _type('地点卡', '卡片', '01_设定', 'card', '地点'),
    'worldbook': _type('世界书', '设定与关系', '01_设定', 'catalog'),
    'relationships': _type('关系图', '设定与关系', '02_角色', 'graph'),
    'nation': _type('国家卡', '世界实体', '01_设定', 'card', '国家', ['简称','原型','地理位置','主要种族','政体','制度','思潮','信仰','派系']),
    'faction': _type('派系 / 势力卡', '世界实体', '01_设定', 'card', '派系', ['宗旨','领导者','势力范围']),
    'camp': _type('阵营卡', '世界实体', '01_设定', 'card', '阵营', ['理念','加入条件','立场']),
    'race': _type('种族卡', '世界实体', '01_设定', 'card', '种族', ['特征','主要分布','文化']),
    'profession': _type('职业卡', '世界实体', '01_设定', 'card', '职业', ['类别','转职条件','能力边界']),
    'skill': _type('技能卡', '世界实体', '01_设定', 'card', '技能', ['来源','条件','效果','消耗','限制']),
    'tech_tree': _type('科技树 / 市政树', '图表与树', '01_设定', 'tree'),
    'skill_tree': _type('技能树', '图表与树', '01_设定', 'tree'),
    'progress_tree': _type('发展线 / 时间线', '图表与树', '03_大纲', 'tree'),
    'world_map': _type('全球地图', '地图与表格', '地图', 'map'),
    'local_map': _type('局部地图', '地图与表格', '地图', 'map'),
    'calculator': _type('数值计算器', '地图与表格', '01_设定', 'calculator'),
    'economy': _type('经济体系表', '地图与表格', '01_设定', 'table'),
    'setting': _type('设定文档', '设定与关系', '01_设定'),
    'rulebook': _type('规则册', '规则与连续性', '01_设定'),
    'state_ledger': _type('人物与资产账本', '规则与连续性', '06_连续性'),
    'timeline': _type('事件时间线', '规则与连续性', '06_连续性'),
    'note': _type('研究笔记', '资料与工具', '参考资料'),
    'template': _type('创作模板', '资料与工具', '_模板'),
    'markdown': _type('普通 Markdown', '资料与工具', ''),
}
# 结构化资源的磁盘后缀和文件内部 format。
FORMAT_SUFFIX = {
    'graph': dict(format='skiman.relationships', suffix='.midengraph'),
    'map': dict(format='skiman.map', suffix='.midenmap'),
    'table': dict(format='skiman.table', suffix='.midentable'),
    'calculator': dict(format='skiman.calculator', suffix='.midencalc'),
    'tree': dict(format='skiman.tree', suffix='.midentree'),
}
TEXT_SUFFIXES = ('.md', '.txt')
STRUCTURED_SUFFIXES = tuple(spec['suffix'] for spec in FORMAT_SUFFIX.values())
RESOURCE_SUFFIXES = TEXT_SUFFIXES + STRUCTURED_SUFFIXES


def suffix_of(value):
    """取小写后缀。可接受路径、带后缀的文件名，或单独的后缀字符串。"""
    if isinstance(value, Path):
        return value.suffix.lower()
    text = str(value)
    if text.startswith('.') and '/' not in text and '\\' not in text:
        return text.lower()
    return Path(text).suffix.lower()


def suffix_kind(value):
    """结构化资源的种类键（graph/map/table/calculator/tree）；文本与未知后缀返回 None。"""
    suffix = suffix_of(value)
    for kind, spec in FORMAT_SUFFIX.items():
        if suffix == spec['suffix']:
            return kind
    return None


def is_structured(value):
    return suffix_kind(value) is not None


def is_resource_suffix(value):
    return suffix_of(value) in {s.lower() for s in RESOURCE_SUFFIXES}


def template_paths(folder, kind_key):
    """列出模板目录中同一类型的内置或用户模板。"""
    suffix = FORMAT_SUFFIX[kind_key]['suffix']
    if not folder.is_dir():
        return []
    return sorted(path for path in folder.iterdir() if path.is_file() and path.suffix.lower() == suffix)


BLOCK = re.compile(r'^#{2,3}\s*条目[:：]\s*(.+?)\s*$', re.M)
RELATIONS = re.compile(r'```novel-relations\s*\n([\s\S]*?)\n```')
KEY = re.compile(r'^[-*]\s*([^:：\n]+)[:：]\s*(.*?)\s*$')

# 模板文件名关键词：`_模板/` 下没有显式“模板适用”时，用它判断模板属于哪类资源。
TEMPLATE_KEYWORDS = {
    'chapter': ('章节', '正文', 'chapter'), 'scene': ('场景', 'scene'),
    'outline': ('大纲', 'outline'), 'synopsis': ('梗概', 'synopsis'),
    'character': ('角色', '人物', 'character'), 'place': ('地点', 'location'),
    'item': ('物品', '道具', 'item'), 'organization_names': ('组织', 'organization'),
    'term_names': ('术语', 'term'), 'person_names': ('人名', 'person'),
    'worldbook': ('世界书', '设定库', 'worldbook'), 'setting': ('设定', 'setting'),
    'note': ('研究', '参考', '资料', 'note'), 'template': ('模板', 'template'),
    'rulebook': ('规则', 'rulebook'), 'timeline': ('时间线', 'timeline'),
    'state_ledger': ('账本', '进度', 'ledger'), 'nation': ('国家', 'nation'),
    'faction': ('派系', 'faction'), 'camp': ('阵营', 'camp'), 'race': ('种族', 'race'),
    'profession': ('职业', 'profession'), 'skill': ('技能', 'skill'),
    'economy': ('经济', 'economy'), 'markdown': ('通用', 'markdown'),
}


class ResourceConflict(ValueError):
    pass


def component(value):
    value = str(value).strip()
    if (not value or value.startswith('.') or value.endswith(('.', ' ')) or len(value) > 80
            or re.search(r'[\\/:*?"<>|\x00-\x1f]', value)
            or re.match(r'^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)', value, re.I)):
        raise ValueError('名称无效：请勿使用路径、保留字符或系统设备名')
    return value


def atomic(path, text):
    # 临时文件与目标同目录。写入并刷盘后替换目标，异常时清理未被替换的临时文件。
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, temp = tempfile.mkstemp(prefix='.miden-', dir=path.parent)
    try:
        with os.fdopen(fd, 'w', encoding='utf-8', newline='\n') as out:
            out.write(text)
            out.flush()
            os.fsync(out.fileno())
        os.replace(temp, path)
    finally:
        if os.path.exists(temp):
            os.unlink(temp)


class NovelProject(Project):
    @staticmethod
    def _with_front(meta, body):
        # The separator owns one newline; leading manuscript whitespace belongs to the author.
        return '---\n'+'\n'.join(f'{k}: {v}' for k, v in meta.items())+'\n---\n'+body

    def path(self, rel, folder=False):
        # 对调用方只开放工程内的资源。真实路径须归属工程根，内部元数据走专用入口。
        rel = str(rel).replace('\\', '/')
        p = (self.root / rel).resolve()
        p.relative_to(self.root)
        parts = p.relative_to(self.root).parts
        if any(x.startswith('.') or x in INTERNAL or x == '_维护备份' for x in parts):
            raise ValueError('不能在内部元数据或备份目录中操作资源')
        if not folder and not is_resource_suffix(p):
            raise ValueError('不支持的资源文件类型')
        return p

    def resource_type(self, rel, meta):
        explicit = meta.get('resourceType')
        if explicit in TYPES:
            return explicit
        old = meta.get('类型', '')
        for k in ('character', 'place', 'item'):
            if old == TYPES[k]['symbol'] or (k == 'item' and old == '物件'):
                return k
        if Path(rel).name == '全局定义.md':
            return 'worldbook'
        # Legacy directory detection is a fallback, never the identity of new resources.
        return {'正文': 'chapter', '大纲': 'outline', '梗概': 'synopsis',
                '角色': 'character', '设定': 'setting', '资料': 'note',
                '模板': 'template'}.get(self.type_of(rel), 'markdown')

    def files(self):
        for directory, dirs, files in os.walk(self.root):
            dirs[:] = sorted(d for d in dirs if not d.startswith('.') and d not in INTERNAL
                             and d != '_维护备份' and not (Path(directory)/d).is_symlink())
            for f in sorted(files):
                p = Path(directory)/f
                if is_resource_suffix(p) and not p.is_symlink():
                    yield p

    def tree(self):
        nodes = []
        paths = list(self.files())
        identities = self.ids()
        changed = False
        for p in paths:
            rel = p.relative_to(self.root).as_posix()
            if rel not in identities['docs']:
                identities['docs'][rel] = new_id(10)
                changed = True
        if changed:
            self._save('ids.json', identities)
        for directory, dirs, files in os.walk(self.root):
            dirs[:] = sorted(d for d in dirs if not d.startswith('.') and d not in INTERNAL
                             and d != '_维护备份' and not (Path(directory)/d).is_symlink())
            for d in dirs:
                rel = (Path(directory)/d).relative_to(self.root).as_posix()
                nodes.append(dict(path=rel, name=d, directory=True))
        for p in paths:
            rel = p.relative_to(self.root).as_posix()
            doc = self.document(rel)
            meta, kind = doc['meta'], doc['resourceType']
            nodes.append(dict(path=rel, name=p.name, directory=False, resourceType=kind,
                              type=TYPES[kind]['label'], docId=doc['docId']))
            # 复用目录扫描已读取的文档头，让右栏按章找大纲和记录，无需重读整部作品。
            if meta.get('章ID') and (kind in ('outline', 'synopsis', 'scene') or
                    (meta.get('midenRecord') == '1' and meta.get('记录类型') != '秘密认知')):
                nodes[-1].update(chapterId=meta['章ID'], linkedTitle=doc['title'])
        rank = {ident:i for i,ident in enumerate(self._load('manuscript.json',{}).get('order',[]))}
        chapters = sorted([n for n in nodes if n.get('resourceType') in ('chapter','scene')],
                          key=lambda n:[int(t) if t.isdigit() else t for t in re.split(r'(\d+)',n['path'])])
        chapters.sort(key=lambda n:rank.get(n['docId'],len(rank)))
        for i,node in enumerate(chapters):
            node['manuscriptOrder'] = i
        return sorted(nodes, key=lambda n: (not n['directory'], n['path']))

    def read_raw(self, path):
        stat = path.stat()
        signature = (stat.st_mtime_ns,stat.st_size)
        cache = getattr(self,'_raw_cache',None)
        if cache is None:
            self._raw_cache = cache = {}
        entry = cache.get(path)
        if entry and entry[0] == signature:
            return entry[1]
        raw = path.read_text(encoding='utf-8')
        cache[path] = (signature,raw)
        return raw

    def document(self, rel):
        # Markdown 与结构化 JSON 在磁盘上的形状不同，这里把它们转换成同一份编辑器数据。
        p = self.path(rel)
        raw = self.read_raw(p)
        key = suffix_kind(p)
        if key:
            envelope = json.loads(raw)
            fmt = FORMAT_SUFFIX[key]['format']
            if envelope.get('format') != fmt or envelope.get('version') != 1:
                raise ValueError('无法识别结构化资源格式或版本')
            meta = envelope['meta']
            kind = meta['resourceType']
            if kind not in TYPES:
                raise ValueError('未知资源类型')
            return dict(path=p.relative_to(self.root).as_posix(),
                        text=json.dumps(envelope[key], ensure_ascii=False, indent=2),
                        revision=sha(raw), meta=meta, resourceType=kind, view=TYPES[kind]['view'],
                        docId=meta['id'], title=meta['标题'])
        meta, body, _ = split_front(raw)
        kind = self.resource_type(rel, meta)
        return dict(path=p.relative_to(self.root).as_posix(), text=body,
                    revision=sha(raw), meta=meta, resourceType=kind, view=TYPES[kind]['view'],
                    docId=meta.get('id') or self.doc_id(rel), title=meta.get('标题') or p.stem)

    def folder(self, parent, title):
        target = self.path(parent, folder=True)/component(title)
        target.resolve().relative_to(self.root)
        target.mkdir(exist_ok=False)
        return dict(path=target.relative_to(self.root).as_posix())

    # ---------- 模板 ----------
    SHARED_PREFIX = '@全局/'

    def template_dir(self):
        return self.root / '_模板'

    def shared_template_dir(self):
        """全局模板库目录。工作台打开工程时会注入 base/模板；未注入时按常见布局推断。"""
        shared = getattr(self, 'shared_templates', None)
        if shared:
            return Path(shared)
        if self.root.parent.name == '作品':
            return self.root.parent.parent / '模板'
        return self.root.parent / '模板'

    def templates(self, kind):
        """`_模板/` 下可用的模板。front matter 写「模板适用」优先，其次按文件名关键词匹配。"""
        if kind not in TYPES:
            return []
        desc = TYPES[kind]
        names = {kind, desc['label']}
        if desc['symbol']:
            names.add(desc['symbol'])
        keywords = TEMPLATE_KEYWORDS.get(kind, ())
        found = []
        sources = []
        shared = self.shared_template_dir()
        if shared.is_dir():
            sources.append(('global', shared, self.SHARED_PREFIX))
        folder = self.template_dir()
        if folder.is_dir():
            sources.append(('book', folder, ''))
        # 结构化模板：`模板/*.midentree` 作为树的起始内容
        for scope, source_dir, prefix in sources:
            for path in template_paths(source_dir, 'tree'):
                try:
                    envelope = json.loads(path.read_text(encoding='utf-8'))
                except ValueError:
                    continue
                if envelope.get('format') != FORMAT_SUFFIX['tree']['format']:
                    continue
                meta = envelope.get('meta') or {}
                applies = str(meta.get('模板适用') or '').strip()
                if applies and applies not in names:
                    continue
                if not applies and not any(word.lower() in path.stem.lower() for word in keywords):
                    continue
                found.append(dict(
                    path=prefix + path.name, scope=scope,
                    title=meta.get('标题') or path.stem,
                    category=str(meta.get('模板分类') or '').strip(),
                    file='tree', tree=envelope.get('tree') or {},
                    body='', explicit=bool(applies),
                    default=str(meta.get('默认') or '') == '是',
                ))
        for scope, source_dir, prefix in sources:
            for path in sorted(source_dir.glob('*.md')):
                raw = path.read_text(encoding='utf-8')
                meta, body, _ = split_front(raw)
                applies = str(meta.get('模板适用') or meta.get('模板类型') or '').strip()
                explicit = False
                if applies:
                    if applies not in names:
                        continue
                    explicit = True
                elif not any(word.lower() in path.stem.lower() for word in keywords):
                    continue
                found.append(dict(
                    path=prefix + path.name,
                    scope=scope,
                    title=meta.get('标题') or path.stem,
                    category=str(meta.get('模板分类') or '').strip(),
                    file='md',
                    body=body.lstrip('\n'),
                    explicit=explicit,
                    default=str(meta.get('默认') or '') == '是',
                ))
        # 默认模板优先，其次本书模板优先于全局模板，再按明确程度、分类与路径
        found.sort(key=lambda item: (not item['default'], item['scope'] != 'book', not item['explicit'],
                                     item.get('category') or '', item['path']))
        return found

    def all_templates(self):
        """全局模板库 + 本书 `_模板/` 的全部模板（主界面「模板」页用），带适用类型。"""
        sources = []
        shared = self.shared_template_dir()
        if shared.is_dir():
            sources.append(('global', shared, self.SHARED_PREFIX))
        folder = self.template_dir()
        if folder.is_dir():
            sources.append(('book', folder, ''))
        out = []
        entries = []
        for scope, source_dir, prefix in sources:
            entries.extend((scope, prefix, path) for path in sorted(source_dir.glob('*.md')))
        for scope, prefix, path in entries:
            meta, body, _ = split_front(path.read_text(encoding='utf-8'))
            applies = str(meta.get('模板适用') or meta.get('模板类型') or '').strip()
            out.append(dict(
                path=prefix + path.name,
                scope=scope,
                title=meta.get('标题') or path.stem,
                appliesTo=applies,
                category=str(meta.get('模板分类') or '').strip(),
                explicit=bool(applies),
                body=body.lstrip('\n'),
            ))
        return out

    def template_body(self, rel):
        """读取模板正文。支持 `@全局/名称.md`（全局模板库）与本书 `_模板/` 下的文件。"""
        rel = str(rel)
        if rel.startswith(self.SHARED_PREFIX):
            name = rel[len(self.SHARED_PREFIX):]
            if not name or '/' in name or '\\' in name:
                raise ValueError('全局模板名无效')
            path = self.shared_template_dir() / name
            if not path.is_file():
                raise ValueError('全局模板不存在：' + name)
            meta, body, _ = split_front(path.read_text(encoding='utf-8'))
            return body.lstrip('\n')
        path = self.path(rel)
        if path.suffix.lower() != '.md' or path.parent != self.template_dir().resolve():
            raise ValueError('模板必须放在 _模板/ 目录下的 .md 文件')
        meta, body, _ = split_front(path.read_text(encoding='utf-8'))
        return body.lstrip('\n')

    HEADING = re.compile(r'^(#{1,6})\s+(.+?)\s*$', re.M)

    @staticmethod
    def _merge_sections(body, template_heads, added):
        """把缺失小节插到模板顺序对应的位置，而不是一律堆到末尾。"""
        preamble, blocks, current = [], [], None
        for line in body.split('\n'):
            match = re.match(r'^##\s+(.+?)\s*$', line)
            if match:
                current = [match.group(1), [line]]
                blocks.append(current)
            elif current is None:
                preamble.append(line)
            else:
                current[1].append(line)
        order = {head: index for index, head in enumerate(template_heads)}
        for head in added:
            position = len(blocks)
            for index, block in enumerate(blocks):
                if order.get(block[0], len(template_heads)) > order[head]:
                    position = index
                    break
            blocks.insert(position, [head, ['## ' + head, '']])
        pieces = ['\n'.join(preamble).rstrip('\n')]
        for _head, block_lines in blocks:
            pieces.append('\n'.join(block_lines).rstrip('\n'))
        return '\n\n'.join(piece for piece in pieces if piece.strip()) + '\n'


    def _headings(self, text):
        return [(len(m.group(1)), m.group(2).strip()) for m in self.HEADING.finditer(text)]

    def apply_template(self, rel, template, dry=False):
        """把模板里缺失的小节补到已有文件末尾：只加「标题 + 空行」，不动任何已有文字。

        返回 {path, type, template, existing, added, skipped, revision, preview}。
        dry=True 只预览不写盘。
        """
        path = self.path(rel)
        if path.suffix.lower() != '.md':
            raise ValueError('只有 Markdown 资源能按模板补齐')
        raw = path.read_text(encoding='utf-8')
        meta, body, offset = split_front(raw)
        head_raw = raw[:offset]          # front matter 原样保留，不重新序列化
        kind = self.resource_type(rel, meta)
        if TYPES.get(kind, {}).get('view') == 'catalog':
            raise ValueError('定义库/名库不参与模板补齐（会把示例条目混进定义）')
        tpl_body = self.template_body(template)
        # 只套用二级及以下的小节；模板的一级标题是“文件标题”，不该复制进正文
        tpl_heads = [head for level, head in self._headings(tpl_body)
                     if level >= 2 and not head.startswith('条目：')]
        if not tpl_heads:
            raise ValueError('这个模板没有可套用的小节标题（## …）')
        existing = [head for level, head in self._headings(body) if level >= 2]
        have = set(existing)
        added, skipped = [], []
        for head in tpl_heads:
            if head in have:
                skipped.append(head)
                continue
            have.add(head)
            added.append(head)
        preview = None
        revision = sha(path.read_text(encoding='utf-8'))
        if added:
            merged = self._merge_sections(body, tpl_heads, added)
            preview = merged
            if not dry:
                now = path.read_text(encoding='utf-8')
                if sha(now) != sha(raw):
                    raise ResourceConflict('文件已被修改，请重新预览')
                backup = self.meta_dir / 'history' / self.doc_id(rel) / (str(time.time_ns()) + '-' + revision[:10] + '.md')
                history_store.write(backup, raw)
                atomic(path, head_raw + merged)
                revision = sha(path.read_text(encoding='utf-8'))
        return dict(path=rel, type=kind, template=template, existing=existing,
                    added=added, skipped=skipped, revision=revision,
                    preview=preview if dry else None)

    def tree_from_template(self, template):
        """读取 `.midentree` 树模板，供新建科技树、技能树和发展线时使用。"""
        rel = str(template)
        if rel.startswith(self.SHARED_PREFIX):
            name = rel[len(self.SHARED_PREFIX):]
            if not name or '/' in name or '\\' in name or suffix_kind(name) != 'tree':
                raise ValueError('树模板名无效')
            path = self.shared_template_dir() / name
        else:
            path = self.path(rel)
            if path.parent != self.template_dir().resolve():
                raise ValueError('树模板必须放在 _模板/ 或全局模板库')
        if not path.is_file():
            raise ValueError('树模板不存在：' + str(template))
        envelope = json.loads(path.read_text(encoding='utf-8'))
        if envelope.get('format') != FORMAT_SUFFIX['tree']['format']:
            raise ValueError('不是树模板文件')
        tree = envelope.get('tree') or {}
        self.validate_tree(tree)
        return json.loads(json.dumps(tree))

    def body_for(self, kind, title, desc, chosen=''):
        """新建资源的正文：指定模板 → 该类型默认模板 → 内置骨架。"""
        if chosen:
            return self.template_body(chosen)
        found = self.templates(kind)
        if found:
            return found[0].get('body') or ''
        body = '' if kind == 'chapter' else f'# {title}\n\n'
        if desc['view'] == 'catalog':
            body += '在「条目」视图添加定义；保存后直接用于本书补全与定义跳转。\n'
        elif kind == 'relationships':
            body += '```novel-relations\n' + json.dumps({'nodes': [], 'edges': []}, ensure_ascii=False, indent=2) + '\n```\n'
        elif kind == 'rulebook':
            body += '| 规则ID | 规则 | 适用对象 | 状态 | 来源 |\n| --- | --- | --- | --- | --- |\n'
        elif kind == 'state_ledger':
            body += '| 事件ID | 人物 | 属性/资产 | 变化 | 发生时间 | 依据章节 | 状态 |\n| --- | --- | --- | --- | --- | --- | --- |\n'
        elif kind == 'timeline':
            body += '| 事件ID | 故事时间 | 叙述顺序 | 视角/剧情线 | 地点 | 事件 | 依据 |\n| --- | --- | --- | --- | --- | --- | --- |\n'
        return body

    def create(self, kind, title, parent=None, params=None):
        if kind not in TYPES:
            raise ValueError('未知资源类型')
        title = component(title)
        params = params or {}
        desc = TYPES[kind]
        if parent is None:
            folder = desc['folder']
            for family, candidates in LAYOUT_DEFAULT.items():
                if folder in candidates:
                    folder = next((d for d in candidates if (self.root/d).is_dir()), folder)
                    break
        else:
            folder = str(parent)
        directory = self.path(folder, folder=True)
        # 标题可能已带末尾扩展名，统一按资源类型补全。
        stem = title
        for suffix in sorted(RESOURCE_SUFFIXES, key=len, reverse=True):
            if stem.lower().endswith(suffix):
                stem = stem[:-len(suffix)]
                break
        if desc['view'] in FORMAT_SUFFIX:
            filename = stem + FORMAT_SUFFIX[desc['view']]['suffix']
        else:
            filename = stem + '.md'
        if kind == 'chapter':
            no = int(params.get('no') or 1)
            if not 1 <= no <= 9999:
                raise ValueError('章号应在 1 到 9999 之间')
            # Avoid creating a second chapter with the same number in any folder.
            if any(re.match(rf'^第0*{no}章_', p.name) for p in self.files()):
                raise ValueError('本工程已有这个章号')
            filename = f'第{no:03d}章_{stem}.md'
        p = directory/filename
        self.path(p.relative_to(self.root).as_posix())
        supplied_id=params.get('documentId')
        if supplied_id is not None:
            if not isinstance(supplied_id,str) or not re.fullmatch(r'[A-Za-z0-9-]{8,64}',supplied_id):
                raise ValueError('文档ID格式无效')
            if any(self.document(node.relative_to(self.root).as_posix())['docId']==supplied_id for node in self.files()):
                raise ValueError('文档ID已存在，未创建')
        meta = {'id': supplied_id or uuid.uuid4().hex, 'resourceType': kind,
                '标题': stem, '状态': '草稿'}
        if desc['view'] == 'card':
            meta.update({'类型': desc['symbol'], '别名': params.get('aliases', '')})
            if params.get('linkedEntityId'):
                if params['linkedEntityId'] not in {s['entryId'] for s in self.symbols()}:
                    raise ValueError('关联的定义不存在')
                meta['linkedEntityId'] = params['linkedEntityId']
            else:
                meta['entityId'] = uuid.uuid4().hex
        if kind == 'template':
            applies = str(params.get('appliesTo') or '').strip()
            if applies and applies not in TYPES:
                raise ValueError('模板适用类型不存在')
            if applies:
                meta['模板适用'] = applies
            category = str(params.get('category') or '').strip()
            if category:
                meta['模板分类'] = category[:20]
        if kind != 'template' and params.get('template') and desc.get('fields'):
            for field in desc['fields']:
                meta.setdefault(field, '')
        body = str(params.get('body') or '') if kind == 'template' else self.body_for(kind, meta['标题'], desc, params.get('template'))
        if kind in ('chapter','scene') and 'initialText' in params:
            if not isinstance(params['initialText'],str):raise ValueError('初始正文必须为文字')
            body=params['initialText']
        if kind == 'template' and not body: body = self.body_for(kind, meta['标题'], desc, params.get('template'))
        directory.mkdir(parents=True, exist_ok=True)
        # Exclusive creation is important: a preview or stale tree cannot authorize overwrites.
        with p.open('x', encoding='utf-8', newline='\n') as out:
            if kind == 'relationships':
                out.write(json.dumps(dict(format=FORMAT_SUFFIX['graph']['format'], version=1, meta=meta,
                                          graph=dict(nodes=[], edges=[])), ensure_ascii=False, indent=2))
            elif desc['view'] == 'map':
                data = (dict(layout='sphere', subdivision=5, width=128, height=81, tiles={}, markers=[])
                        if kind=='world_map' else dict(layout='square', width=24, height=16, tiles={}, markers=[]))
                out.write(json.dumps(dict(format=FORMAT_SUFFIX['map']['format'], version=1, meta=meta, map=data), ensure_ascii=False, indent=2))
            elif kind == 'calculator':
                out.write(json.dumps(dict(format=FORMAT_SUFFIX['calculator']['format'], version=1, meta=meta, calculator=calculator.initial()), ensure_ascii=False, indent=2))
            elif desc['view'] == 'tree':
                tree = None
                if params.get('template'):
                    tree = self.tree_from_template(params['template'])
                if not tree:
                    tree = dict(kind={'tech_tree': 'tech', 'skill_tree': 'skill'}.get(kind, 'timeline'),
                                lanes=[], rows=[], nodes=[], edges=[], view=dict(zoom=1))
                out.write(json.dumps(dict(format=FORMAT_SUFFIX['tree']['format'], version=1, meta=meta, tree=tree), ensure_ascii=False, indent=2))
            elif desc['view'] == 'table':
                columns=[dict(key=k,label=l,type=t) for k,l,t in [('name','名称','text'),('kind','类别（币种/商品）','text'),
                    ('unit','单位','text'),('price','标价','number'),('currency','计价币','text'),
                    ('rate','相对基准倍率','number'),('status','状态','text'),('source','来源','text')]]
                out.write(json.dumps(dict(format=FORMAT_SUFFIX['table']['format'],version=1,meta=meta,table=dict(columns=columns,rows=[])),ensure_ascii=False,indent=2))
            else:
                out.write(self._with_front(meta, body))
        self.doc_id(p.relative_to(self.root).as_posix())
        return self.document(p.relative_to(self.root).as_posix())

    def save(self, rel, text, expected, metadata=None):
        p = self.path(rel)
        raw = p.read_text(encoding='utf-8')
        # 保存使用读取时获得的完整文件版本，正文和元数据的外部变更都会触发冲突。
        if not expected or sha(raw) != expected:
            raise ResourceConflict('文件已被其他操作或外部编辑修改；你的编辑仍保留，请核对后重新载入')
        envelope = json.loads(raw) if is_structured(p) else None
        meta, oldbody, _ = split_front(raw) if envelope is None else (envelope['meta'], '', 0)
        metadata = metadata or {}
        allowed = {'标题', '状态', '别名', '年龄', '身份', '动机', '外貌', '用途', '所属', 'linkedEntityId'}
        allowed.update(TYPES[self.resource_type(rel,meta)].get('fields', []))
        if self.resource_type(rel,meta) in ('outline','synopsis','scene'):
            allowed.add('章ID')
        if meta.get('midenRecord') == '1':
            from miden.workspace.story_workbench import FIELDS
            allowed.update(FIELDS)
            allowed.add('记录类型')
            # 记录沿用磁盘字段“采用状态”。只改动提交的键，避免另写一份互相冲突的状态。
            if '状态' in metadata or '采用状态' in metadata:
                metadata = dict(metadata)
                metadata['采用状态'] = metadata.pop('状态', metadata.get('采用状态'))
                if '状态' in meta:
                    metadata['状态'] = metadata['采用状态']
        if set(metadata)-allowed:
            raise ValueError('不允许修改内部身份和资源类型')
        for k, v in metadata.items():
            if not isinstance(v, str) or '\n' in v or '\r' in v:
                raise ValueError('属性必须是单行文字')
            meta[k] = v
        if 'linkedEntityId' in metadata and metadata['linkedEntityId']:
            if metadata['linkedEntityId'] not in {s['entryId'] for s in self.symbols()}:
                raise ValueError('关联的定义不存在')
        if text == oldbody and not metadata:
            return self.document(rel)
        if envelope is not None:
            value = json.loads(text)
            key = suffix_kind(p)
            validator = {'graph': self.validate_graph, 'map': self.validate_map,
                         'table': self.validate_table, 'calculator': calculator.validate,
                         'tree': self.validate_tree}[key]
            validator(value)
            envelope.update(meta=meta, **{key:value})
            out = json.dumps(envelope, ensure_ascii=False, indent=2)
        else:
            # Keep unknown YAML and formatting intact. A content edit must not flatten lists
            # or nested author metadata into the small scalar subset used by this UI.
            match = re.match(r'\A---\n(.*?)\n---\n', raw, re.S)
            if match:
                header = match.group(1)
                for key, value in metadata.items():
                    pattern = re.compile(r'^'+re.escape(key)+r':[^\n]*$', re.M)
                    oldline = pattern.search(header)
                    if oldline and re.search(r':\s*[\[{|>]', oldline.group()):
                        raise ValueError(f'{key} 使用了结构化 YAML，请先在外部源文件中编辑此属性')
                    if oldline:
                        tail = header[oldline.end():].splitlines()
                        following = next((line for line in tail if line.strip() and not line.lstrip().startswith('#')), '')
                        if following[:1].isspace():
                            raise ValueError(f'{key} 有缩进续行，请先在外部源文件中编辑此属性')
                    header = pattern.sub(lambda _: key+': '+value, header) if oldline else header+'\n'+key+': '+value
                out = '---\n'+header+'\n---\n'+text
            else:
                out = self._with_front(metadata,text) if metadata else text
        if out != raw:
            # 先留可恢复的旧稿再替换正文。历史归档、正文和上层索引有各自的写入边界。
            docid = self.doc_id(rel)
            backup = self.meta_dir/'history'/docid/(str(time.time_ns())+'-'+sha(raw)[:10]+'.md')
            history_store.write(backup, raw)
            atomic(p, out)
        return self.document(rel)

    def symbols(self):
        entries, cards = [], []
        for p in self.files():
            if is_structured(p):
                continue
            rel = p.relative_to(self.root).as_posix()
            raw = self.read_raw(p)
            meta, rawbody, _ = split_front(raw)
            body = rawbody
            kind = self.resource_type(rel, meta)
            desc = TYPES[kind]
            if desc['view'] == 'card' or (meta.get('类型') and desc['view'] != 'catalog'):
                if meta.get('linkedEntityId'):
                    cards.append((meta['linkedEntityId'], rel))
                else:
                    entries.append(dict(entryId=meta.get('entityId') or meta.get('id') or self.doc_id(rel),
                                        name=meta.get('标题') or p.stem, type=desc['symbol'] or meta.get('类型'),
                                        aliases=self.aliases(meta.get('别名', '')), doc=rel, line=1,
                                        status=meta.get('状态', '草稿'), description=body[:500], card=rel,
                                        insertable=meta.get('状态') != '待命名'))
            if desc['view'] == 'catalog':
                matches = list(BLOCK.finditer(body))
                for i, m in enumerate(matches):
                    end = matches[i+1].start() if i+1 < len(matches) else len(body)
                    block = body[m.end():end]
                    kv = {}
                    for line in block.splitlines():
                        a = KEY.match(line)
                        if a:
                            kv[a.group(1).strip()] = a.group(2)
                    entries.append(dict(entryId=kv.get('id') or sha(self.doc_id(rel)+'#'+m.group(1))[:20],
                                        name=m.group(1), type=desc['symbol'] or kv.get('类型', '设定'),
                                        aliases=self.aliases(kv.get('别名', '')), doc=rel,
                                        line=body[:m.start()].count('\n')+1, status=kv.get('状态', '草稿'),
                                        description=kv.get('说明', block.strip())[:500],
                                        declaredId=bool(kv.get('id'))))
        for eid, rel in cards:
            for e in entries:
                if e['entryId'] == eid:
                    e['card'] = rel
        return entries

    @staticmethod
    def aliases(value):
        return [v.strip() for v in re.split(r'[,，、/]', value) if v.strip()]

    def diagnostics(self, symbols=None):
        symbols = self.symbols() if symbols is None else symbols
        issues = []
        for field, label in [('entryId', '重复定义 ID'), ('name', '同名定义，请选择具体来源')]:
            groups = {}
            for s in symbols:
                groups.setdefault(s[field], []).append(s)
            for value, group in groups.items():
                if len(group) > 1:
                    issues.extend(dict(message=f'{label}：{value}', path=s['doc'], line=s['line']) for s in group)
        ids = {s['entryId'] for s in symbols}
        documents = {}
        for p in self.files():
            rel = p.relative_to(self.root).as_posix()
            doc = self.document(rel)
            documents.setdefault(doc['docId'], []).append(rel)
            if doc['meta'].get('linkedEntityId') and doc['meta']['linkedEntityId'] not in ids:
                issues.append(dict(message='关联的实体定义已不存在', path=rel, line=1))
            if doc['resourceType'] == 'relationships':
                try:
                    graph = json.loads(doc['text'])
                    self.validate_graph(graph)
                    nodes = graph.get('nodes', [])
                    for node in nodes:
                        if node.get('entityId') not in ids:
                            issues.append(dict(message='关系图包含失效实体', path=rel, line=1))
                    nids = {n.get('entityId') for n in nodes}
                    if any(e.get('from') not in nids or e.get('to') not in nids for e in graph.get('edges', [])):
                        issues.append(dict(message='关系边的端点不存在', path=rel, line=1))
                except (ValueError, TypeError, AttributeError):
                    issues.append(dict(message='关系图数据格式错误，请在源文中修正', path=rel, line=1))
            if doc['view'] == 'tree':
                try:
                    tree = json.loads(doc['text'])
                    self.validate_tree(tree)
                    for node in tree.get('nodes', []):
                        if node.get('entityId') and node['entityId'] not in ids:
                            issues.append(dict(message='树节点引用了失效定义：' + str(node.get('name') or node.get('id')), path=rel, line=1))
                except (ValueError, TypeError, AttributeError) as exc:
                    issues.append(dict(message='树数据格式错误：' + str(exc), path=rel, line=1))
            if doc['view'] == 'map':
                try:
                    data=json.loads(doc['text']);self.validate_map(data)
                    for kind, item in self.map_reference_items(data):
                        if item.get('entityId') and item['entityId'] not in ids:
                            message = ('地图标记引用了失效实体' if kind == 'marker'
                                       else '地图地理要素引用了失效实体：' + item['label'])
                            issues.append(dict(message=message, path=rel, line=1))
                except (ValueError,TypeError,AttributeError):
                    issues.append(dict(message='地图数据格式错误',path=rel,line=1))
        for ident, paths in documents.items():
            if len(paths)>1:
                issues.extend(dict(message='重复文档 ID（文件仍独立打开保存）：'+ident,path=path,line=1) for path in paths)
        return issues

    @staticmethod
    def map_reference_items(data):
        for marker in data['markers']:
            yield 'marker', marker
        cartography = data.get('cartography', {})
        for collection, kind in (('regions', 'region'), ('lines', 'line')):
            for feature in cartography.get(collection, []):
                yield kind, feature

    def entity_usage(self, entity_id):
        """Find saved, explicit references in the current project's graphs and maps."""
        if not isinstance(entity_id, str) or not entity_id.strip():
            raise ValueError('缺少有效的实体 ID')
        results, unreadable = [], 0
        for path in self.files():
            graph_or_map = suffix_kind(path)
            if graph_or_map not in ('graph', 'map'):
                continue
            rel = path.relative_to(self.root).as_posix()
            try:
                doc = self.document(rel)
                payload = json.loads(doc['text'])
                if graph_or_map == 'graph' and doc['view'] == 'graph':
                    self.validate_graph(payload)
                    references = (('node', node) for node in payload['nodes'])
                elif graph_or_map == 'map' and doc['view'] == 'map':
                    self.validate_map(payload)
                    references = self.map_reference_items(payload)
                else:
                    raise ValueError('资源格式与类型不符')
                counts = {}
                for kind, item in references:
                    if item.get('entityId') == entity_id:
                        counts[kind] = counts.get(kind, 0) + 1
            except (OSError, ValueError, TypeError, KeyError, AttributeError):
                unreadable += 1
                continue
            if counts:
                if len(results) >= 200:
                    return dict(results=results, unreadable=unreadable, truncated=True)
                results.append(dict(path=rel, title=doc['title'], resourceType=doc['resourceType'], counts=counts))
        return dict(results=results, unreadable=unreadable, truncated=False)

    def search(self, term, library=False, mode='literal', case=True, manuscript=False):
        """全文检索：literal（默认）/ word（词边界）/ regex（正则），可区分大小写。"""
        term = str(term).strip()
        if not term or len(term) > 200:
            raise ValueError('检索词应为1至200字')
        mode = mode if mode in ('literal', 'word', 'regex') else 'literal'
        flags = 0 if case else re.IGNORECASE
        if mode == 'regex':
            try:
                pattern = re.compile(term, flags)
            except re.error as error:
                raise ValueError('正则表达式无效：' + str(error))
        else:
            escaped = re.escape(term)
            if mode == 'word':
                escaped = r'(?<![0-9A-Za-z_])(?:' + escaped + r')(?![0-9A-Za-z_])'
            pattern = re.compile(escaped, flags)
        matches = []
        for path in self.files():
            if suffix_kind(path) in ('graph', 'tree') or (library and suffix_of(path) != '.md'):
                continue
            if manuscript and path.suffix.lower() not in ('.md', '.txt'):
                continue
            rel = path.relative_to(self.root).as_posix()
            doc = self.document(rel)
            if library and doc['resourceType'] in ('chapter', 'scene', 'synopsis', 'outline', 'template'):
                continue
            if manuscript and doc['resourceType'] not in ('chapter', 'scene'):
                continue
            text = doc['text']
            for found in pattern.finditer(text):
                if len(matches) >= 200:
                    break
                start_at = found.start()
                line_start = text.rfind('\n', 0, start_at) + 1
                line = text.count('\n', 0, start_at) + 1
                offset = len(text[:start_at].encode('utf-16-le')) // 2
                matches.append(dict(path=rel, **{'from': offset},
                                    to=offset + len(found.group(0).encode('utf-16-le')) // 2,
                                    line=line, column=start_at - line_start + 1,
                                    excerpt=text[max(0, start_at - 24):found.end() + 64],
                                    resourceType=doc['resourceType'], revision=doc['revision']))
            if len(matches) >= 200:
                break
        return matches

    def workspace(self):
        info = self.open()
        symbols = self.symbols()
        return dict(**info, nodes=self.tree(), types=TYPES, symbols=symbols,
                    issues=self.diagnostics(symbols))

    def history_entries(self, rel):
        folder = self.meta_dir/'history'/self.doc_id(rel)
        def body(p):
            raw = history_store.read(p)
            key = suffix_kind(rel)
            return json.dumps(json.loads(raw)[key],ensure_ascii=False,indent=2) if key else split_front(raw)[1]
        return [dict(id=p.name, text=body(p))
                for p in history_store.entries(folder)[:50]]

    @staticmethod
    def validate_tree(tree):
        """科技树/技能树/发展线：节点、前置边、阶段列与泳道都要互相一致。"""
        if not isinstance(tree, dict):
            raise ValueError('树数据必须是对象')
        lanes = tree.get('lanes', [])
        rows = tree.get('rows', [])
        nodes = tree.get('nodes', [])
        edges = tree.get('edges', [])
        for name, value, limit in (('lanes', lanes, 60), ('rows', rows, 60), ('nodes', nodes, 4000), ('edges', edges, 8000)):
            if not isinstance(value, list) or len(value) > limit:
                raise ValueError(f'{name} 数量不合法')
        lane_ids = set()
        for lane in lanes:
            if not isinstance(lane, dict) or not isinstance(lane.get('id'), str) or not lane['id']:
                raise ValueError('阶段列需要字符串 id')
            if lane['id'] in lane_ids:
                raise ValueError('阶段列 id 重复：' + lane['id'])
            lane_ids.add(lane['id'])
            if len(str(lane.get('name', ''))) > 40:
                raise ValueError('阶段列名称过长')
        row_ids = set()
        for row in rows:
            if not isinstance(row, dict) or not isinstance(row.get('id'), str) or not row['id']:
                raise ValueError('泳道需要字符串 id')
            if row['id'] in row_ids:
                raise ValueError('泳道 id 重复：' + row['id'])
            row_ids.add(row['id'])
        node_ids = set()
        for node in nodes:
            if not isinstance(node, dict) or not isinstance(node.get('id'), str) or not node['id']:
                raise ValueError('节点需要字符串 id')
            if node['id'] in node_ids:
                raise ValueError('节点 id 重复：' + node['id'])
            node_ids.add(node['id'])
            if len(str(node.get('name', ''))) > 60:
                raise ValueError('节点名称过长：' + node['id'])
            lane = node.get('lane')
            if lane and lane not in lane_ids:
                raise ValueError('节点引用了不存在的阶段列：' + str(lane))
            row = node.get('row')
            if row and row_ids and row not in row_ids:
                raise ValueError('节点引用了不存在的泳道：' + str(row))
            col = node.get('col', 0)
            if not isinstance(col, (int, float)) or not -100 <= col <= 400:
                raise ValueError('节点列位置不合法：' + node['id'])
            for key in ('x', 'y'):
                if key in node and (not isinstance(node[key], (int, float)) or abs(node[key]) > 100000):
                    raise ValueError('节点坐标不合法：' + node['id'])
        for edge in edges:
            if not isinstance(edge, dict):
                raise ValueError('关系必须是对象')
            if edge.get('from') not in node_ids or edge.get('to') not in node_ids:
                raise ValueError('关系的端点不存在：' + str(edge.get('id')))
            if edge.get('kind', 'requires') not in ('requires', 'leads', 'unlocks'):
                raise ValueError('关系类型不支持：' + str(edge.get('kind')))

    @staticmethod
    def validate_graph(graph):
        if not isinstance(graph, dict) or not isinstance(graph.get('nodes'), list) or not isinstance(graph.get('edges'), list):
            raise ValueError('关系图必须包含 nodes 和 edges 列表')
        nodes, edges = graph['nodes'], graph['edges']
        if len(nodes) > 500 or len(edges) > 2000:
            raise ValueError('当前关系图上限为500个节点和2000条边')
        ids = []
        for n in nodes:
            if (not isinstance(n, dict) or not isinstance(n.get('entityId'), str)
                    or any(type(n.get(k, 0)) not in (int, float) or not math.isfinite(n.get(k,0)) for k in ('x', 'y'))):
                raise ValueError('节点应引用实体 ID，并提供数字坐标')
            ids.append(n['entityId'])
        if len(ids) != len(set(ids)):
            raise ValueError('关系图中同一实体不能重复添加')
        for e in edges:
            if (not isinstance(e, dict) or not isinstance(e.get('id'), str)
                    or not isinstance(e.get('label'), str) or e.get('from') not in ids or e.get('to') not in ids):
                raise ValueError('关系边必须有 ID、关系文字及有效的节点端点')

    @staticmethod
    def validate_cartography(value):
        if not isinstance(value,dict) or type(value.get('version')) is not int or value.get('version')!=1:
            raise ValueError('地理图层格式应为版本1对象')
        radius=value.get('radiusKm')
        if radius is not None and (type(radius) not in (int,float) or not math.isfinite(radius) or not 1<=radius<=1000000):
            raise ValueError('世界半径应为1至1000000公里，或留空')
        if value.get('radiusBasis','unset') not in ('unset','reference','custom','volume-estimate'):
            raise ValueError('世界半径依据无效')
        styles=value.get('terrainStyles',{})
        color=lambda v:isinstance(v,str) and re.fullmatch(r'#[0-9a-fA-F]{6}',v)
        if not isinstance(styles,dict) or len(styles)>64:
            raise ValueError('地形样式最多64项')
        for ident,style in styles.items():
            if (not isinstance(ident,str) or not re.fullmatch(r'[a-z][a-z0-9_]{0,39}',ident) or not isinstance(style,dict)
                    or not isinstance(style.get('label'),str) or not 1<=len(style['label'].strip())<=40 or not color(style.get('color'))):
                raise ValueError('地形类型、名称或颜色无效')
        layers=value.get('layers',{})
        locks=value.get('locks',{})
        if not isinstance(locks,dict) or any(k not in ('political','rivers','roads','physical','biomes','development','transport') or type(v) is not bool for k,v in locks.items()):
            raise ValueError('地理图层编辑锁无效')
        if not isinstance(layers,dict) or any(k not in ('political','rivers','roads','labels','grid','graticule','physical','biomes','development','transport') or type(v) is not bool for k,v in layers.items()):
            raise ValueError('地理图层开关无效')
        identifiers=set()
        for key,kinds,minimum in [('regions',{'region'},3),('lines',{'river','road','border'},2)]:
            features=value.get(key,[])
            if not isinstance(features,list) or len(features)>300:
                raise ValueError('每组地理要素最多300项')
            for f in features:
                if (not isinstance(f,dict) or not isinstance(f.get('id'),str) or not 1<=len(f['id'])<=100
                        or f['id'] in identifiers or not isinstance(f.get('kind'),str) or f.get('kind') not in kinds
                        or not isinstance(f.get('label'),str) or not 1<=len(f['label'].strip())<=80
                        or f.get('status') not in ('draft','confirmed')):
                    raise ValueError('地理要素身份、类型、名称或状态无效')
                identifiers.add(f['id'])
                if f.get('layer','political') not in ('political','rivers','roads','physical','biomes','development','transport'):raise ValueError('地理要素图层无效')
                for field,limit in [('category',40),('description',4000)]:
                    if field in f and (not isinstance(f[field],str) or len(f[field])>limit):raise ValueError('地理分类或说明过长')
                if 'fillOnly' in f and type(f['fillOnly']) is not bool:raise ValueError('范围着色选项无效')
                if 'entityId' in f and not isinstance(f['entityId'],str):raise ValueError('要素关联定义格式错误')
                if 'color' in f and not color(f['color']):raise ValueError('要素颜色应为#RRGGBB')
                if f.get('style','solid') not in ('solid','dashed','dotted'):raise ValueError('线型无效')
                width=f.get('width',2.5)
                if type(width) not in (int,float) or not math.isfinite(width) or not .5<=width<=10:raise ValueError('线宽应为0.5至10')
                points=f.get('points')
                if not isinstance(points,list) or not minimum<=len(points)<=2000:raise ValueError('地理要素坐标点数量无效')
                for point in points:
                    if (not isinstance(point,list) or len(point)!=2
                            or any(type(n) not in (int,float) or not math.isfinite(n) for n in point)
                            or not -180<=point[0]<=180 or not -90<=point[1]<=90):
                        raise ValueError('地理要素应使用有效经纬度坐标')
        return set(styles)

    @staticmethod
    def validate_map(data):
        if not isinstance(data,dict) or data.get('layout') not in ('hex','square','sphere'):
            raise ValueError('地图类型应为 hex、square 或 sphere')
        w,h=data.get('width'),data.get('height')
        if type(w) is not int or type(h) is not int:
            raise ValueError('地图长宽需为整数')
        if not isinstance(data.get('tiles'),dict) or not isinstance(data.get('markers'),list):
            raise ValueError('地图必须有地形和标记列表')
        sphere = data['layout']=='sphere'
        if sphere:
            level=data.get('subdivision')
            if type(level) is not int or not 3<=level<=6:
                raise ValueError('球形地图使用3至6级网格')
            count=10*4**level+2
            width=2**(level+2)
            if (w,h)!=(width,math.ceil(count/width)):
                raise ValueError('球形地图的坐标索引尺寸与细度不符')
            camera=data.get('camera',{})
            if not isinstance(camera,dict): raise ValueError('球形地图视角格式错误')
            for key,low,high in [('yaw',-math.pi,math.pi),('pitch',-math.pi/2,math.pi/2),('zoom',0.6,16)]:
                value=camera.get(key,1 if key=='zoom' else 0)
                if type(value) not in (int,float) or not math.isfinite(value) or not low<=value<=high:
                    raise ValueError('球形地图视角超出范围')
        elif not (1<=w<=80 and 1<=h<=80):
            raise ValueError('局部地图长宽需为1至80的整数')
        terrains={'water','plain','forest','mountain','desert','snow','road','floor','wall',
 'jungle','conifer','ice','volcanic','swamp',
 'v2_sea','v2_seaice','v2_snowfield','v2_taiga','v2_steppe','v2_hills','v2_jungle',
 'v2_plateau','v2_volcanic','v2_beach'}
        if 'cartography' in data:
            if not sphere:raise ValueError('当前地理图层仅适用于球形世界地图')
            terrains.update(NovelProject.validate_cartography(data['cartography']))
        for key,terrain in data['tiles'].items():
            try: x,y=map(int,key.split(','))
            except (ValueError,AttributeError): raise ValueError('地图坐标错误')
            if not (0<=x<w and 0<=y<h) or (sphere and y*w+x>=count) or not isinstance(terrain,str) or terrain not in terrains:
                raise ValueError('地形或坐标无效')
        for marker in data['markers']:
            if (not isinstance(marker,dict) or type(marker.get('x')) is not int or type(marker.get('y')) is not int
                    or not (0<=marker['x']<w and 0<=marker['y']<h)
                    or (sphere and marker['y']*w+marker['x']>=count)
                    or not isinstance(marker.get('label',''),str)):
                raise ValueError('地图标记格式或坐标错误')
            if 'color' in marker and (not isinstance(marker['color'],str) or not re.fullmatch(r'#[0-9a-fA-F]{6}',marker['color'])):
                raise ValueError('地图标记颜色应为#RRGGBB')
            if 'symbol' in marker and (not isinstance(marker['symbol'],str) or not 1<=len(marker['symbol'])<=4):
                raise ValueError('地图标记符号应为1至4字符')
            if 'icon' in marker and marker['icon'] not in ('house','village','town','castle','tower','temple','tent','bridge','port','tree','pine','giant_tree','forest','dead_tree','rock','boulders','crystal','mine','mountain','snow_peak','volcano','plateau','cave','canyon','rift','lake','river','spring','waterfall','swamp','well','ruins','gate','shrine','danger'):
                raise ValueError('地图图标无效')
            if marker.get('kind','landmark') not in ('landmark','city','capital','port','peak','ruin'):
                raise ValueError('地图标记类型无效')
            if marker.get('labelLevel','global') not in ('global','regional','local'):
                raise ValueError('地图标记注记层级无效')
            if 'description' in marker and (not isinstance(marker['description'],str) or len(marker['description'])>4000):raise ValueError('地点说明过长')
            if marker.get('layer','physical') not in ('physical','transport','political','biomes','development'):raise ValueError('地点图层无效')

    @staticmethod
    def validate_table(data):
        if not isinstance(data,dict) or not isinstance(data.get('columns'),list) or not isinstance(data.get('rows'),list):
            raise ValueError('表格必须有列和行')
        if len(data['columns'])>30 or len(data['rows'])>5000:
            raise ValueError('当前表格上限为30列、5000行')
        keys=[]
        for c in data['columns']:
            if not isinstance(c,dict) or not isinstance(c.get('key'),str) or not isinstance(c.get('label'),str) or c.get('type') not in ('text','number'):
                raise ValueError('表格列定义无效')
            keys.append(c['key'])
        if len(set(keys))!=len(keys): raise ValueError('表格列ID重复')
        for row in data['rows']:
            if not isinstance(row,dict) or set(row)-set(keys): raise ValueError('表格行字段无效')
            for c in data['columns']:
                value=row.get(c['key'],'')
                if c['type']=='number' and value!='' and (type(value) not in (int,float) or not math.isfinite(value)):
                    raise ValueError('数字列只能填写有限数值，待定值请留空')
                if c['type']=='text' and not isinstance(value,str): raise ValueError('文字列只能填写文字')
