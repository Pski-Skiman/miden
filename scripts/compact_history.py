"""Lossless history compression, or reversal. Never removes any version."""
import argparse,gzip,hashlib,json,os,tempfile
from pathlib import Path

def compact(root,restore=False,apply=False):
    root=Path(root).resolve(strict=True)
    if root.name!='history' or root.parent.name != '.miden':raise ValueError('仅处理显式指定的 .miden/history')
    report={'root':str(root),'mode':'restore' if restore else 'compress','apply':apply,'before':0,'after':0,'files':[]}
    for directory,dirs,names in os.walk(root,followlinks=False):
        for name in dirs:
            p=Path(directory)/name
            if p.is_symlink() or p.is_junction():raise ValueError('历史目录包含链接，未继续')
        for name in names:
            src=Path(directory)/name
            if not name.endswith('.md.gz' if restore else '.md'):continue
            if src.is_symlink():raise ValueError('历史文件包含链接')
            src.resolve().relative_to(root)
            raw=src.read_bytes();body=gzip.decompress(raw) if restore else raw
            out=body if restore else gzip.compress(raw,compresslevel=6,mtime=0)
            if not restore and len(out)>=len(raw):continue
            dst=src.with_name(src.name[:-3] if restore else src.name+'.gz')
            if dst.exists() and dst.read_bytes()!=out:raise ValueError('目标已存在且内容不同：'+str(dst))
            report['before']+=len(raw);report['after']+=len(out)
            report['files'].append({'source':src.relative_to(root).as_posix(),'target':dst.relative_to(root).as_posix(),'sha256':hashlib.sha256(body).hexdigest()})
            if apply:
                fd,temp=tempfile.mkstemp(prefix='.compact-',dir=src.parent)
                try:
                    with os.fdopen(fd,'wb') as stream:stream.write(out);stream.flush();os.fsync(stream.fileno())
                    check=Path(temp).read_bytes()
                    if (check if restore else gzip.decompress(check))!=body:raise ValueError('压缩校验不一致')
                    if src.read_bytes()!=raw:raise ValueError('历史在处理期间变化，未替换')
                    os.replace(temp,dst)
                    src.unlink() # Exact original bytes are retained in the verified replacement.
                finally:
                    if os.path.exists(temp):os.unlink(temp)
    return report

if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('root');p.add_argument('--apply',action='store_true');p.add_argument('--restore',action='store_true');p.add_argument('--report',required=True);args=p.parse_args()
    report=compact(args.root,args.restore,args.apply);Path(args.report).write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
    print(json.dumps({k:v for k,v in report.items() if k!='files'}|{'versions':len(report['files'])},ensure_ascii=False))
