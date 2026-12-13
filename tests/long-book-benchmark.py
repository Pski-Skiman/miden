"""Generated disposable corpus; never uses the author's book."""
import sys, tempfile, time, json
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from miden.workspace.resources import NovelProject

root=Path(tempfile.mkdtemp(prefix='miden-long-'))
assert not root.is_relative_to(Path(__file__).resolve().parents[1]/'作品')
(root/'04_正文').mkdir()
(root/'01_设定').mkdir()
for i in range(400):
    (root/'04_正文'/f'第{i+1:04}章_合成.md').write_text('合成测试的正文只为验收使用。'*179,encoding='utf-8')
(root/'04_正文/第0401章_长章.md').write_text('隔离长章验收文字。'*10000,encoding='utf-8')
for i in range(200):
    (root/'01_设定'/f'合成定义{i}.md').write_text(f'---\nresourceType: character\nid: person{i}\n标题: 合成人物{i}\n---\n仅用于合成压力测试。',encoding='utf-8')
times={}
def measure(name,fn):
    start=time.perf_counter();result=fn();times[name]=round((time.perf_counter()-start)*1000,2);return result
p=NovelProject(root)
state=measure('cold_workspace_ms',p.workspace)
measure('warm_workspace_ms',lambda:NovelProject(root).workspace())
doc=measure('long_chapter_open_ms',lambda:p.document('04_正文/第0401章_长章.md'))
measure('save_long_chapter_ms',lambda:p.save(doc['path'],doc['text']+'保存验收',doc['revision']))
measure('search_miss_ms',lambda:p.search('不存在的独立检索词'))
measure('search_hit_ms',lambda:p.search('长章验收'))
measure('reopen_ms',lambda:NovelProject(root).workspace())
report={'root':str(root),'chapterCount':401,'resourceCount':len(state['nodes']),'chineseChars':sum(sum('\u4e00'<=c<='\u9fff' for c in f.read_text(encoding='utf-8')) for f in root.rglob('*.md')),'stateBytes':len(json.dumps(state).encode()),'timings':times}
text=json.dumps(report,ensure_ascii=False,indent=2)
if len(sys.argv)>1:Path(sys.argv[1]).write_text(text,encoding='utf-8')
print(text)
