"""导出与差异：把按章排序的正文拼成 md / txt / docx；docx 用最小 OOXML 生成，不依赖第三方库。

用法（服务端）：
    import exporters
    data, mimetype, filename = exporters.build('docx', '示例工程', chapters)
chapters = [{'no': 1, 'title': '启程', 'text': '正文…'}, ...]
"""
import io
import re
import zipfile
from xml.sax.saxutils import escape

INLINE = re.compile(r'(\*\*|__|\*|_|`|~~)')


def _strip_inline(text):
    return INLINE.sub('', text)


def chapter_heading(chapter):
    return f"第{chapter['no']}章 {chapter['title']}".strip() if chapter.get('no') is not None else chapter['title']


def markdown(book, chapters, numbered=True):
    lines = [f'# {book}', '']
    for chapter in chapters:
        heading = chapter_heading(chapter) if numbered else chapter['title']
        lines += [f'## {heading}', '', chapter['text'].strip(), '']
    return '\n'.join(lines).rstrip() + '\n'


def plain(book, chapters, numbered=True):
    lines = [book, '']
    for chapter in chapters:
        heading = chapter_heading(chapter) if numbered else chapter['title']
        lines += ['=' * max(6, len(heading) * 2), heading, '=' * max(6, len(heading) * 2), '',
                  _strip_inline(chapter['text']).strip(), '']
    return '\n'.join(lines).rstrip() + '\n'


def _paragraph(text, style=None, bold=False, size=None, page_break=False):
    props = []
    if style:
        props.append(f'<w:pStyle w:val="{style}"/>')
    run_props = []
    if bold:
        run_props.append('<w:b/>')
    if size:
        run_props.append(f'<w:sz w:val="{size}"/><w:szCs w:val="{size}"/>')
    p = '<w:p>'
    if props:
        p += '<w:pPr>' + ''.join(props) + '</w:pPr>'
    rpr = ('<w:rPr>' + ''.join(run_props) + '</w:rPr>') if run_props else ''
    if page_break:
        p += f'<w:r><w:rPr><w:br w:type="page"/></w:rPr></w:r>'
    p += f'<w:r>{rpr}<w:t xml:space="preserve">{escape(text)}</w:t></w:r></w:p>'
    return p


def _body_xml(book, chapters):
    parts = [_paragraph(book, style='Title', bold=True, size=40), _paragraph('', size=20)]
    for index, chapter in enumerate(chapters):
        heading = chapter_heading(chapter)
        if index:
            parts.append('<w:p><w:r><w:br w:type="page"/></w:r></w:p>')
        parts.append(_paragraph(heading, style='Heading1', bold=True, size=30))
        for raw in chapter['text'].splitlines():
            line = raw.rstrip()
            if not line:
                parts.append('<w:p/>')
                continue
            if line.startswith('#'):
                level = min(3, len(line) - len(line.lstrip('#')))
                parts.append(_paragraph(_strip_inline(line.lstrip('#').strip()), style=f'Heading{min(level + 1, 3)}', bold=True, size=26))
            else:
                parts.append(_paragraph(_strip_inline(line)))
    return ''.join(parts)


STYLES = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="宋体"/><w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr></w:rPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:pPr><w:spacing w:line="360" w:lineRule="auto"/><w:ind w:firstLineChars="200" w:firstLine="420"/></w:pPr></w:style>
<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:pPr><w:jc w:val="center"/><w:spacing w:after="360"/></w:pPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:pPr><w:spacing w:before="240" w:after="240"/></w:pPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:pPr><w:spacing w:before="200" w:after="120"/></w:pPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:pPr><w:spacing w:before="160" w:after="80"/></w:pPr></w:style>
</w:styles>
"""

DOCUMENT = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>{body}
<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr></w:body></w:document>
"""

CONTENT_TYPES = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
</Types>
"""

ROOT_RELS = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>
"""

DOC_RELS = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>
"""


def docx(book, chapters):
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, 'w', zipfile.ZIP_DEFLATED) as bundle:
        bundle.writestr('[Content_Types].xml', CONTENT_TYPES)
        bundle.writestr('_rels/.rels', ROOT_RELS)
        bundle.writestr('word/document.xml', DOCUMENT.format(body=_body_xml(book, chapters)))
        bundle.writestr('word/styles.xml', STYLES)
        bundle.writestr('word/_rels/document.xml.rels', DOC_RELS)
    return buffer.getvalue()


FORMATS = {
    'md': ('text/markdown; charset=utf-8', 'md'),
    'markdown': ('text/markdown; charset=utf-8', 'md'),
    'txt': ('text/plain; charset=utf-8', 'txt'),
    'docx': ('application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'docx'),
}


def build(fmt, book, chapters):
    fmt = (fmt or 'md').lower()
    if fmt not in FORMATS:
        raise ValueError('不支持的导出格式（md / txt / docx）')
    if fmt in ('md', 'markdown'):
        data = markdown(book, chapters).encode('utf-8')
    elif fmt == 'txt':
        data = plain(book, chapters).encode('utf-8')
    else:
        data = docx(book, chapters)
    mimetype, extension = FORMATS[fmt]
    safe = re.sub(r'[\\/:*?"<>|\x00-\x1f]', '_', book)[:60] or 'book'
    return data, mimetype, f'{safe}.{extension}'
