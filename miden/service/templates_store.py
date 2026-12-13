"""模板库读写：目录枚举、单个模板的读写与元数据、增删与移动。

从 `Store` 原样搬出为 mixin，方法体未改；`Store` 继承本类后仍以 `self` 访问
数据根的 `模板/` 目录与工程元数据。
"""
import json
import pathlib
import shutil
from pathlib import Path

from miden.workspace.resources import FORMAT_SUFFIX, NovelProject, ResourceConflict, suffix_kind, template_paths
try:
    from miden.workspace import project as PJ
except Exception as _e:
    PJ = None
    print(f'[警告] 工程模块未加载：{_e}')


class TemplatesMixin:

    @property
    def templates_dir(self):
        return self.templates

    def _template_path(self, name):
        if not name or '/' in name or '\\' in name or '..' in name or not (suffix_kind(name) or Path(name).suffix.lower() == '.md'):
            raise ValueError('模板文件名无效')
        path = (self.templates_dir / name).resolve()
        if self.templates_dir.resolve() not in path.parents:
            raise ValueError('模板路径越界')
        return path

    def shared_templates(self):
        folder = self.templates_dir
        if not folder.is_dir():
            return []
        from miden.workspace import project as PJ
        out = []
        for path in sorted(folder.glob('*.md')):
            meta, body, _ = PJ.split_front(path.read_text(encoding='utf-8'))
            out.append(dict(name=path.name, path='@全局/' + path.name, scope='global', file='md',
                            title=meta.get('标题') or path.stem,
                            appliesTo=str(meta.get('模板适用') or meta.get('模板类型') or '').strip(),
                            category=str(meta.get('模板分类') or '').strip(),
                            body=body.lstrip('\n')))
        for path in template_paths(folder, 'tree'):
            try:
                envelope = json.loads(path.read_text(encoding='utf-8'))
            except ValueError:
                continue
            if envelope.get('format') != FORMAT_SUFFIX['tree']['format']:
                continue
            meta = envelope.get('meta') or {}
            out.append(dict(name=path.name, path='@全局/' + path.name, scope='global', file='tree',
                            title=meta.get('标题') or path.stem,
                            appliesTo=str(meta.get('模板适用') or '').strip(),
                            category=str(meta.get('模板分类') or '').strip(),
                            body=''))
        return out

    def read_shared_template(self, name):
        from miden.workspace import project as PJ
        path = self._template_path(name)
        if not path.is_file():
            raise FileNotFoundError('模板不存在：' + name)
        raw = path.read_text(encoding='utf-8')
        meta, body, _ = PJ.split_front(raw)
        return dict(name=path.name, title=meta.get('标题') or path.stem,
                    appliesTo=str(meta.get('模板适用') or meta.get('模板类型') or '').strip(),
                    category=str(meta.get('模板分类') or '').strip(),
                    text=body, revision=PJ.sha(raw))

    def save_shared_template(self, name, text, expected=''):
        from miden.workspace import project as PJ
        path = self._template_path(name)
        if not path.is_file():
            raise FileNotFoundError('模板不存在：' + name)
        raw = path.read_text(encoding='utf-8')
        if expected and PJ.sha(raw) != expected:
            raise ResourceConflict('模板已被修改；请重新载入后再保存')
        meta, body, _ = PJ.split_front(raw)
        if len(text) > 400000:
            raise ValueError('模板内容过长')
        head = '---\n' + '\n'.join(f'{k}: {v}' for k, v in meta.items()) + '\n---\n'
        path.write_text(head + text.lstrip('\n'), encoding='utf-8', newline='\n')
        return self.read_shared_template(name)

    def read_tree_template(self, name):
        """读取全局 `.midentree` 模板的树结构，供弹框内编辑。"""
        from miden.workspace import project as PJ
        path = self._template_path(name)
        if suffix_kind(path) != 'tree':
            raise ValueError('不是树模板')
        raw = path.read_text(encoding='utf-8')
        data = json.loads(raw)
        if data.get('format') != FORMAT_SUFFIX['tree']['format']:
            raise ValueError('不是树模板格式')
        meta = data.get('meta') or {}
        return dict(name=path.name, title=meta.get('标题') or path.stem,
                    appliesTo=str(meta.get('模板适用') or '').strip(),
                    category=str(meta.get('模板分类') or '').strip(),
                    tree=data.get('tree') or {}, revision=PJ.sha(raw))

    def save_tree_template(self, name, tree, expected=None):
        """保存树模板的树结构；meta（标题/适用类型/分类）原样保留。"""
        from miden.workspace import project as PJ
        from miden.workspace.resources import NovelProject
        path = self._template_path(name)
        if suffix_kind(path) != 'tree':
            raise ValueError('不是树模板')
        raw = path.read_text(encoding='utf-8')
        if expected and expected != PJ.sha(raw):
            raise PJ.ResourceConflict('模板已被修改，请重新打开再保存')
        NovelProject.validate_tree(tree)
        data = json.loads(raw)
        data['tree'] = tree
        path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n', encoding='utf-8', newline='\n')
        return dict(name=path.name, revision=PJ.sha(path.read_text(encoding='utf-8')))

    def update_shared_template_meta(self, name, title=None, appliesTo=None, category=None):
        """改模板的标题、适用类型与分类，正文原样保留。"""
        from miden.workspace import project as PJ
        path = self._template_path(name)
        if not path.is_file():
            raise FileNotFoundError('模板不存在：' + name)
        raw = path.read_text(encoding='utf-8')
        meta, body, _ = PJ.split_front(raw)
        if title:
            meta['标题'] = str(title).strip()[:60]
        if appliesTo is not None:
            from miden.workspace.resources import TYPES
            if appliesTo and appliesTo not in TYPES:
                raise ValueError('模板适用类型不存在')
            if appliesTo:
                meta['模板适用'] = appliesTo
            else:
                meta.pop('模板适用', None)
        if category is not None:
            value = str(category).strip()[:20]
            if value:
                meta['模板分类'] = value
            else:
                meta.pop('模板分类', None)
        head = '---\n' + '\n'.join(f'{k}: {v}' for k, v in meta.items()) + '\n---\n'
        path.write_text(head + body, encoding='utf-8', newline='\n')
        return self.read_shared_template(name)

    def new_shared_template(self, title, appliesTo='', body='', category=''):
        from miden.workspace.resources import TYPES
        name = str(title).strip()
        if not name:
            raise ValueError('需要模板名称')
        name = ''.join(ch for ch in name if ch not in '\\/:*?"<>|\r\n\t')[:60]
        if appliesTo and appliesTo not in TYPES:
            raise ValueError('模板适用类型不存在')
        if not name.endswith('.md'):
            name += '.md'
        self.templates_dir.mkdir(parents=True, exist_ok=True)
        path = self._template_path(name)
        if path.exists():
            raise FileExistsError('同名模板已存在：' + name)
        meta = {'id': __import__('uuid').uuid4().hex, 'resourceType': 'template',
                '标题': name[:-3], '状态': '草稿'}
        if appliesTo:
            meta['模板适用'] = appliesTo
        if category:
            meta['模板分类'] = str(category).strip()[:20]
        text = body or ('# ' + name[:-3] + '\n\n')
        head = '---\n' + '\n'.join(f'{k}: {v}' for k, v in meta.items()) + '\n---\n'
        path.write_text(head + text, encoding='utf-8', newline='\n')
        return self.read_shared_template(name)

    def delete_template(self, scope, book, name):
        from miden.workspace import recycle
        safe = pathlib.PurePath(str(name)).name
        if scope == 'global':
            path = self._template_path(safe)
            request = {'kind': 'template', 'name': path.name}
        elif scope == 'book':
            project = self.workspace({'book': book})
            rel = '_模板/' + safe
            project.path(rel)
            request = {'kind': 'resource', 'book': book, 'path': rel}
        else:
            raise ValueError('模板来源无效')
        info = recycle.preview(self, request)
        return recycle.remove(self, {**request, 'token': info['token']})

    def move_template(self, scope, book, name, target_scope, target_book=None):
        import shutil
        safe = pathlib.PurePath(str(name)).name
        if safe != str(name) or not (suffix_kind(safe) or Path(safe).suffix.lower() == '.md'):
            raise ValueError('模板文件名无效')
        if scope == 'global':
            source = self._template_path(safe)
        elif scope == 'book':
            source = self.workspace({'book': book}).root / '_模板' / safe
        else:
            raise ValueError('模板来源无效')
        if not source.is_file():
            raise FileNotFoundError('模板不存在：' + safe)
        target_book = target_book or book
        if target_scope == 'global':
            folder = self.templates_dir
            destination = folder / safe
        elif target_scope == 'book':
            project = self.workspace({'book': target_book})
            folder = project.root / '_模板'
            destination = folder / safe
        else:
            raise ValueError('目标位置无效')
        if source.resolve() == destination.resolve():
            return {'scope': target_scope, 'book': target_book if target_scope == 'book' else '', 'name': safe, 'unchanged': True}
        if destination.exists():
            raise FileExistsError('目标位置已有同名模板：' + safe)
        folder.mkdir(parents=True, exist_ok=True)
        shutil.move(str(source), str(destination))
        return {'scope': target_scope, 'book': target_book if target_scope == 'book' else '', 'name': safe, 'unchanged': False}
