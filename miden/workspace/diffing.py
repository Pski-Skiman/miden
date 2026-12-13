"""行级差异：给历史对比/冲突对比用，输出可直接渲染的带行号结果。"""
import difflib


def line_diff(old_text, new_text, context=3):
    old_lines = str(old_text or '').splitlines()
    new_lines = str(new_text or '').splitlines()
    matcher = difflib.SequenceMatcher(None, old_lines, new_lines, autojunk=False)
    rows = []
    added = removed = 0
    for group in matcher.get_grouped_opcodes(context):
        if not rows:
            pass
        elif rows and rows[-1]['type'] != 'hunk':
            rows.append({'type': 'hunk', 'text': '…'})
        for tag, i1, i2, j1, j2 in group:
            if tag == 'equal':
                for offset, line in enumerate(old_lines[i1:i2]):
                    rows.append({'type': ' ', 'old': i1 + offset + 1, 'new': j1 + offset + 1, 'text': line})
            elif tag == 'delete':
                for offset, line in enumerate(old_lines[i1:i2]):
                    rows.append({'type': '-', 'old': i1 + offset + 1, 'new': '', 'text': line})
                    removed += 1
            elif tag == 'insert':
                for offset, line in enumerate(new_lines[j1:j2]):
                    rows.append({'type': '+', 'old': '', 'new': j1 + offset + 1, 'text': line})
                    added += 1
            elif tag == 'replace':
                for offset, line in enumerate(old_lines[i1:i2]):
                    rows.append({'type': '-', 'old': i1 + offset + 1, 'new': '', 'text': line})
                    removed += 1
                for offset, line in enumerate(new_lines[j1:j2]):
                    rows.append({'type': '+', 'old': '', 'new': j1 + offset + 1, 'text': line})
                    added += 1
    return {'rows': rows, 'added': added, 'removed': removed,
            'oldLines': len(old_lines), 'newLines': len(new_lines),
            'same': old_text == new_text}
