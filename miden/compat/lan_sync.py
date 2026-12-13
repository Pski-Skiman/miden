"""On-demand, TLS-pinned LAN sync. The desktop loopback API is never exposed.

Phone -> its local API -> pinned TLS sync-only listener -> selected desktop book.
No cloud account, always-on service, SQLite replication or browser CORS exception.

Status: 已退出产品范围，仅兼容保留（旧配对与旧数据恢复）。不接新功能。
"""
import errno
import hashlib
import http.client
import ipaddress
import json
import os
import secrets
import shutil
import socket
import ssl
import subprocess
import sys
import threading
import time
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse, parse_qs, urlencode

from miden.compat import sync_files as F
from miden.paths import code_root
from miden.workspace.project import meta_dir_for
from miden.workspace.resources import NovelProject, ResourceConflict, component

WIRE_LIMIT=96*1024*1024
SYNC_PORT=8873
SYNC_FALLBACK_PORT=8870


def openssl_executable():
    # The normal desktop launcher uses a venv. Its Scripts directory is not
    # the installed Conda runtime's Library/bin; do not require a global PATH edit.
    candidates=[]
    found=shutil.which('openssl')
    if found: candidates.append(Path(found))
    roots=[Path(sys.executable).parent,Path(sys.prefix),Path(sys.base_prefix)]
    if os.environ.get('CONDA_PREFIX'): roots.append(Path(os.environ['CONDA_PREFIX']))
    roots.extend(Path.home()/name for name in ('anaconda3','miniconda3'))
    for root in roots:
        candidates.extend((root/'Library/bin/openssl.exe',root/'bin/openssl',root/'openssl.exe'))
    for candidate in candidates:
        if candidate.is_file(): return str(candidate)
    raise ValueError('未找到证书生成工具 OpenSSL；已检查当前运行环境及本机 Anaconda/Miniconda 安装位置')


def read_json(path,default=None):
    return json.loads(path.read_text(encoding='utf-8')) if path.is_file() else ({} if default is None else default)


def local_address(value):
    try: address=ipaddress.IPv4Address(value)
    except (ValueError,TypeError): raise ValueError('请输入电脑的局域网IPv4地址') from None
    if not (address.is_private or address.is_loopback) or address.is_unspecified or address.is_multicast or address==ipaddress.IPv4Address('255.255.255.255'):
        raise ValueError('仅连接局域网或本机地址')
    return str(address)


def addresses():
    found=set()
    try:
        for item in socket.getaddrinfo(socket.gethostname(),None,socket.AF_INET):
            value=item[4][0]
            if not ipaddress.ip_address(value).is_loopback:
                try: found.add(local_address(value))
                except ValueError: pass
    except OSError: pass
    return sorted(found,key=lambda ip:(not ip.startswith('192.168.'),ip)) or ['127.0.0.1']


def request(peer,route,body):
    host=local_address(peer['address']);port=int(peer['port'])
    if not 1024<=port<=65535: raise ValueError('同步端口无效')
    pin=peer.get('pin','')
    if not isinstance(pin,str) or len(pin)!=64: raise ValueError('配对证书无效')
    context=ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
    context.check_hostname=False;context.verify_mode=ssl.CERT_NONE
    context.minimum_version=ssl.TLSVersion.TLSv1_2
    connection=http.client.HTTPSConnection(host,port,context=context,timeout=20)
    try:
        connection.connect()
        actual=hashlib.sha256(connection.sock.getpeercert(binary_form=True)).hexdigest()
        # Check the out-of-band QR pin before sending a ticket, credential or text.
        if not secrets.compare_digest(actual,pin): raise PermissionError('电脑证书与配对记录不一致，未发送任何稿件；请重新扫码核对电脑')
        headers={'Content-Type':'application/json'}
        if peer.get('token'): headers['Authorization']='Bearer '+peer['token']
        raw=F.encode(body)
        if len(raw)>WIRE_LIMIT: raise ValueError('本轮传输超过96MiB')
        connection.request('POST',route,body=raw,headers=headers)
        response=connection.getresponse();raw=response.read(WIRE_LIMIT+1)
        if len(raw)>WIRE_LIMIT: raise ValueError('同步响应过大')
        result=json.loads(raw)
        if response.status!=200:
            if response.status==409: raise ResourceConflict(result.get('error','同步预览已过期'))
            if response.status==403: raise PermissionError(result.get('error','配对已撤销'))
            raise ValueError(result.get('error','电脑同步服务出错'))
        return result
    except PermissionError: raise
    except (OSError,http.client.HTTPException) as error:
        raise ValueError('未能连接电脑：请确认同步已开启、地址正确、两端在同一网络，且电脑允许专用网络连接') from error
    finally: connection.close()


class Sync:
    def __init__(self,store):
        self.store=store;self.root=store.tools/'sync';self.objects=F.Objects(store)
        self.server=None;self.shared={};self.epoch=0;self.deadline=0;self.ticket=None;self.ticket_until=0;self.allow_new=False
        self.client_plans={}

    def certificate(self):
        cert=self.root/'certificate.pem';key=self.root/'private.key'
        if not cert.is_file() or not key.is_file():
            executable=openssl_executable()
            self.root.mkdir(parents=True,exist_ok=True)
            config=self.root/'openssl.cnf'
            F.write_bytes(config,b'[req]\ndistinguished_name=dn\n[dn]\n')
            subprocess.run([executable,'req','-x509','-newkey','rsa:2048','-nodes','-keyout',str(key),'-out',str(cert),'-days','3650','-subj','/CN=MIDEN-local-sync','-config',str(config)],
                           capture_output=True,check=True,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0),timeout=30)
        der=ssl.PEM_cert_to_DER_cert(cert.read_text(encoding='ascii'))
        return cert,key,hashlib.sha256(der).hexdigest()

    def start(self,scope,port=SYNC_PORT,bind='0.0.0.0',allow_new=False):
        with self.store.lock:
            return self._start(scope,port,bind,allow_new)

    def _start(self,scope,port,bind,allow_new):
        if getattr(self.store,'android_session',None): raise ValueError('请在电脑端开启同步，手机通过扫码连接')
        if scope.get('book') or scope.get('root'):
            project=self.store.workspace(scope);ident=F.identifier(project.open()['projectId'])
            self.shared[ident]={'scope':scope,'name':project.open()['name']}
        elif not allow_new: raise ValueError('请打开工程，或启用接收手机新工程')
        self.allow_new=bool(allow_new)
        if self.server is None:
            cert,key,self.pin=self.certificate();context=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
            context.minimum_version=ssl.TLSVersion.TLSv1_2;context.load_cert_chain(cert,key)
            manager=self
            class Server(ThreadingHTTPServer):
                daemon_threads=True
                def get_request(self):
                    connection,address=super().get_request();connection.settimeout(20)
                    try: return context.wrap_socket(connection,server_side=True),address
                    except Exception: connection.close();raise
            class Handler(BaseHTTPRequestHandler):
                def log_message(self,*args): pass
                def do_POST(self):
                    try:
                        local_address(self.client_address[0])
                        if self.headers.get('Origin'): raise PermissionError('同步端口不接受网页跨域访问')
                        size=int(self.headers.get('Content-Length','0'))
                        if self.headers.get_content_type()!='application/json' or not 0<size<=WIRE_LIMIT: raise ValueError('同步请求格式或大小无效')
                        if self.path=='/pair' and size>4096: raise ValueError('配对请求过大')
                        with manager.store.lock:
                            if manager.server is not self.server or time.time()>manager.deadline: raise PermissionError('电脑本次同步已停止或到期，请重新开启')
                            auth=self.headers.get('Authorization','')
                            peer=None if self.path=='/pair' else manager.authenticate(auth)
                        body=json.loads(self.rfile.read(size))
                        with manager.store.lock:
                            if manager.server is not self.server or time.time()>manager.deadline: raise PermissionError('电脑本次同步已停止或到期')
                            if self.path!='/pair': peer=manager.authenticate(auth)
                            result=manager.remote(self.path,body,peer)
                        code=200
                    except ResourceConflict as error: code=409;result={'error':str(error)}
                    except PermissionError as error: code=403;result={'error':str(error)}
                    except (ValueError,KeyError,OSError) as error: code=400;result={'error':str(error)}
                    except Exception: code=500;result={'error':'同步未完成，双方原稿与同步前版本保留，请重新预览'}
                    raw=F.encode(result)
                    self.send_response(code);self.send_header('Content-Type','application/json; charset=utf-8');self.send_header('Content-Length',str(len(raw)));self.send_header('Cache-Control','no-store');self.end_headers()
                    try: self.wfile.write(raw)
                    except OSError: pass
            candidates=(port,SYNC_FALLBACK_PORT,0) if port==SYNC_PORT else (port,)
            for candidate in candidates:
                try:
                    self.server=Server((bind,candidate),Handler)
                    break
                except OSError as error:
                    if port!=SYNC_PORT or not candidate or error.errno not in (errno.EACCES,errno.EADDRINUSE):
                        raise
            threading.Thread(target=self.server.serve_forever,daemon=True,name='miden-sync-tls').start()
            # Idle expiry closes the port, rather than leaving a permanent service.
            def expire(server):
                while self.server is server:
                    time.sleep(5)
                    with self.store.lock:
                        if self.server is server and time.time()>self.deadline:
                            self.stop();break
            self.deadline=time.time()+1800
            threading.Thread(target=expire,args=(self.server,),daemon=True,name='miden-sync-expiry').start()
        self.deadline=time.time()+1800
        self.ticket=secrets.token_urlsafe(32);self.ticket_until=time.time()+300
        return self.status()

    def stop(self):
        with self.store.lock:
            server=self.server;self.server=None;self.ticket=None;self.shared={};self.allow_new=False;self.deadline=0
        if server: server.shutdown();server.server_close()
        return self.status()

    def status(self):
        peers=read_json(self.root/'clients.json')
        return {'running':self.server is not None,'port':self.server.server_port if self.server else None,
                'addresses':addresses() if self.server else [],'expiresAt':self.deadline,'pairExpiresAt':self.ticket_until,
                'pairAvailable':bool(self.ticket) and time.time()<self.ticket_until,
                'allowNew':self.allow_new,
                'epoch':self.epoch,'projects':[dict(projectId=k,name=v['name']) for k,v in self.shared.items()],
                'devices':[{'id':k,'name':v['name']} for k,v in peers.items()],
                'peers':[{'id':k,'name':v['name'],'address':v['address'],'port':v['port']} for k,v in read_json(self.root/'peers.json').items()]}

    def pairing(self,address):
        if not self.server or not self.ticket or time.time()>self.ticket_until: raise ValueError('配对码已失效，请重新生成')
        address=local_address(address)
        if address not in addresses() and address!='127.0.0.1': raise ValueError('请选择电脑当前网络地址')
        return 'miden-sync://pair?'+urlencode(dict(address=address,port=self.server.server_port,pin=self.pin,ticket=self.ticket))

    def qr(self,address):
        # Vendored pure-Python QR generator: no Pillow/system install required.
        vendor=code_root()/'app/third_party/python'
        if str(vendor) not in sys.path: sys.path.insert(0,str(vendor))
        import qrcode
        import qrcode.image.svg
        import io
        qr=qrcode.QRCode(box_size=5,border=4);qr.add_data(self.pairing(address));qr.make(fit=True)
        out=io.BytesIO();qr.make_image(image_factory=qrcode.image.svg.SvgPathImage).save(out)
        return out.getvalue()

    def authenticate(self,authorization):
        if not authorization.startswith('Bearer '): raise PermissionError('设备未配对')
        hashed=F.digest(authorization[7:].encode())
        for ident,peer in read_json(self.root/'clients.json').items():
            if secrets.compare_digest(peer['tokenHash'],hashed): return ident
        raise PermissionError('设备配对已撤销，请重新扫码')

    def project(self,ident):
        F.identifier(ident)
        if ident not in self.shared: raise PermissionError('电脑未开启这个工程的同步')
        return self.store.workspace(self.shared[ident]['scope'])

    def base(self,peer,ident,base_id):
        if base_id==F.manifest_id({}): return {}
        self.objects.path(base_id)  # validate digest before building a filename
        path=self.root/'bases'/peer/ident/(base_id+'.json')
        if not path.is_file(): raise ValueError('找不到双方确认的同步基线，请重新配对并预览，未覆盖')
        return F.checked_manifest(read_json(path))

    def receipt(self,entry):
        phone=entry['phone'];merged=entry['result']['merged']
        hashes={sha for path,sha in merged.items() if phone.get(path)!=sha}
        return {'manifest':merged,'baseId':F.manifest_id(merged),'objects':self.objects.export(hashes),'projectId':entry['projectId'],
                'counts':entry['result']['counts'],'name':entry['name']}

    def remote(self,route,body,peer):
        if route=='/pair':
            ticket=body.get('ticket','')
            if not isinstance(ticket,str) or not self.ticket or time.time()>self.ticket_until or not secrets.compare_digest(ticket,self.ticket): raise PermissionError('配对码过期或已使用，请在电脑重新生成')
            name=str(body.get('name','安卓设备')).strip()[:60] or '安卓设备';ident=uuid.uuid4().hex;token=secrets.token_urlsafe(32)
            peers=read_json(self.root/'clients.json')
            previous=body.get('previousId');old=peers.get(previous)
            supplied=body.get('previousToken','')
            if old and isinstance(supplied,str) and secrets.compare_digest(old['tokenHash'],F.digest(supplied.encode())): ident=previous
            peers[ident]={'name':name,'tokenHash':F.digest(token.encode())}
            F.write_bytes(self.root/'clients.json',F.encode(peers));self.ticket=None
            return {'id':ident,'token':token,'name':socket.gethostname()}
        if route=='/projects': return {'projects':self.status()['projects'],'allowNew':self.allow_new}
        ident=F.identifier(body.get('projectId'))
        if route=='/commit':
            saved=read_json(self.root/'plans'/(F.identifier(body.get('token'))+'.json'))
            if saved.get('peer')==peer and saved.get('projectId')==ident and saved.get('state')=='committed': return self.receipt(saved)
        new_project=ident not in self.shared
        if new_project:
            if not self.allow_new: raise PermissionError('电脑没有开启此书的同步或接收手机新书')
            if self.find_local(ident): raise PermissionError('电脑已有这个工程，但未加入本次共享，请在电脑打开它并开启同步')
            project=None
        else: project=self.project(ident)
        if route=='/manifest': return {'manifest':F.snapshot(project,self.objects) if project else {},'name':project.open()['name'] if project else component(body.get('name','手机新工程'))}
        if route=='/preview':
            desktop=F.snapshot(project,self.objects) if project else {}
            if F.manifest_id(desktop)!=body.get('serverVersion'): raise ResourceConflict('电脑稿件有新变化，请重新预览')
            phone=F.checked_manifest(body['manifest']);base=self.base(peer,ident,body['baseId'])
            required={sha for path,sha in phone.items() if F.meta_root(path) and sha not in desktop.values()}
            self.objects.receive(body.get('metadata',{}),required)
            result=F.plan(base,desktop,phone,self.objects,body.get('choices'))
            comparisons={}
            for path in result['conflicts']:
                def text(sha):
                    if not sha: return '（不存在 / 已删除）'
                    raw=self.objects.get(sha)
                    try: value=raw.decode('utf-8')
                    except UnicodeError: return '（二进制附件，保留任一端前另一端已有本机版本）'
                    return value[:120000]+('\n（预览截断，完整内容仍保留）' if len(value)>120000 else '')
                comparisons[path]={'base':text(base.get(path)),'desktop':text(desktop.get(path))}
            token=uuid.uuid4().hex
            upload=sorted({sha for sha in result['merged'].values() if not self.objects.path(sha).is_file()})
            entry={'id':token,'peer':peer,'projectId':ident,'name':project.open()['name'] if project else component(body.get('name','手机新工程')),'newProject':new_project,'before':desktop,'phone':phone,'result':result,'upload':upload,'until':time.time()+600,'state':'preview'}
            F.write_bytes(self.root/'plans'/(token+'.json'),F.encode(entry))
            needed={sha for path,sha in result['merged'].items() if phone.get(path)!=sha and self.objects.path(sha).exists()}
            return {'token':token,'items':result['items'],'counts':result['counts'],'conflicts':result['conflicts'],'comparisons':comparisons,
                    'upload':upload,'download':self.objects.export(needed) if not result['conflicts'] else {}}
        if route=='/commit':
            token=F.identifier(body.get('token'));entry=read_json(self.root/'plans'/(token+'.json'))
            if not entry or entry['peer']!=peer or entry['projectId']!=ident: raise PermissionError('同步预览不属于此设备')
            if entry['state']=='committed': return self.receipt(entry)
            if time.time()>entry['until'] or entry['result']['conflicts']: raise ResourceConflict('同步预览已过期或仍有冲突，请重新预览')
            if (F.snapshot(project,self.objects) if project else {})!=entry['before']: raise ResourceConflict('电脑稿件在预览后变化，请重新预览；未覆盖')
            after=entry['result']['merged']
            self.objects.receive(body.get('objects',{}),entry['upload'])
            if entry['newProject']:
                if project: raise ResourceConflict('这部手机新书已被其他操作加入电脑，请重新预览')
                project=self.import_snapshot(after,ident,entry['name'])
                self.shared[ident]={'scope':{'book':project.root.name},'name':project.root.name}
                entry['name']=project.root.name
            else: F.apply(project,entry['before'],after,self.objects,self.store,token)
            # Register the baseline before responding. Lost replies can be retried;
            # old baselines remain valid, so half-finished transfers are replay-safe.
            F.write_bytes(self.root/'bases'/peer/ident/(F.manifest_id(after)+'.json'),F.encode(after))
            entry['state']='committed';F.write_bytes(self.root/'plans'/(token+'.json'),F.encode(entry))
            changed=entry['newProject'] or entry['before']!=after
            if changed:self.epoch+=1
            self.deadline=time.time()+1800
            if changed:self.store.index_existing()
            return self.receipt(entry)
        raise ValueError('同步接口不存在')

    def connect(self,code,name='我的安卓设备'):
        parsed=urlparse(str(code).strip())
        if parsed.scheme!='miden-sync' or parsed.netloc!='pair': raise ValueError('请扫描MIDEN电脑端的配对码')
        q={k:v[0] for k,v in parse_qs(parsed.query).items()}
        peers=read_json(self.root/'peers.json')
        previous=next(((k,v) for k,v in reversed(list(peers.items())) if v.get('pin')==q.get('pin')),None)
        body={'ticket':q.get('ticket',''),'name':name}
        if previous: body.update(previousId=previous[0],previousToken=previous[1]['token'])
        result=request(q,'/pair',body)
        ident=F.identifier(result['id']);q.pop('ticket',None);q.update(token=result['token'],name=result['name'])
        peers[ident]=q
        F.write_bytes(self.root/'peers.json',F.encode(peers))
        return {'id':ident,'name':result['name']}

    def peer(self,ident):
        F.identifier(ident);peers=read_json(self.root/'peers.json')
        if ident not in peers: raise ValueError('请选择已配对的电脑')
        return peers[ident]

    def find_local(self,ident):
        matches=[]
        for path in self.store.books_root.iterdir():
            if not path.is_dir(): continue
            try:
                meta=meta_dir_for(path)/'project.json'
            except ValueError:
                continue
            if meta.is_file() and read_json(meta).get('projectId')==ident: matches.append(path)
        if len(matches)>1: raise ValueError('本机有多个同身份工程，请先保留副本并核对')
        return NovelProject(matches[0]) if matches else None

    def client_preview(self,peer_id,ident,choices=None):
        peer=self.peer(peer_id);ident=F.identifier(ident)
        local=self.find_local(ident)
        remote=request(peer,'/manifest',{'projectId':ident,'name':local.root.name if local else '手机新工程'})
        manifest=F.snapshot(local,self.objects) if local else {}
        base=read_json(self.root/'client-bases'/peer_id/(ident+'.json'))
        metadata={sha for path,sha in manifest.items() if F.meta_root(path) and sha not in remote['manifest'].values()}
        result=request(peer,'/preview',{'projectId':ident,'manifest':manifest,'baseId':F.manifest_id(base),'serverVersion':F.manifest_id(remote['manifest']),
                                      'metadata':self.objects.export(metadata),'choices':choices or {},'name':local.root.name if local else remote['name']})
        downloaded=result.pop('download');self.objects.receive(downloaded,set(downloaded))
        plan_id=uuid.uuid4().hex
        self.client_plans[plan_id]={'peer':peer_id,'projectId':ident,'before':manifest,'root':str(local.root) if local else None,
                                    'name':remote['name'],'remoteToken':result['token'],'upload':result['upload'],'until':time.time()+600}
        for path,comparison in result['comparisons'].items():
            sha=manifest.get(path)
            comparison['phone']=self.objects.get(sha).decode('utf-8',errors='replace')[:120000] if sha else '（不存在 / 已删除）'
        return {**result,'plan':plan_id,'name':remote['name'],'newBook':local is None}

    def client_commit(self,plan_id):
        entry=self.client_plans.get(plan_id)
        if not entry or time.time()>entry['until']: raise ResourceConflict('预览已过期，请重新预览')
        ident=entry['projectId'];peer=self.peer(entry['peer']);local=self.find_local(ident)
        current=F.snapshot(local,self.objects) if local else {}
        if current!=entry['before']: raise ResourceConflict('手机稿件在预览后变化，请重新预览，未覆盖')
        # The server may already hold some phone objects from a previous interrupted
        # attempt. A small authenticated query avoids uploading unchanged bodies.
        response=request(peer,'/commit',{'projectId':ident,'token':entry['remoteToken'],'objects':self.objects.export(entry['upload'])})
        self.objects.receive(response['objects'],set(response['objects']))
        if not local:
            local=self.import_snapshot(response['manifest'],ident,response['name'])
        else:
            F.apply(local,current,response['manifest'],self.objects,self.store,uuid.uuid4().hex)
        F.write_bytes(self.root/'client-bases'/entry['peer']/(ident+'.json'),F.encode(response['manifest']))
        self.store.index_existing();self.client_plans.pop(plan_id,None)
        return {'ok':True,'name':local.root.name,'counts':response['counts']}

    def import_snapshot(self,manifest,ident,name):
        if self.find_local(ident): raise ResourceConflict('本机已出现同身份工程，未覆盖，请重新预览')
        title=component(name);target=self.store.books_root/title;number=1
        from miden.workspace import recycle
        while target.exists() or recycle.reserved_book(self.store,target.name): target=self.store.books_root/(title+'（同步副本'+str(number)+'）');number+=1
        F.validate_project(manifest,self.objects,ident)
        staging=Path(__import__('tempfile').mkdtemp(prefix='.sync-import-',dir=self.store.books_root))
        for path,sha in manifest.items(): F.write_bytes(staging/path,self.objects.get(sha))
        project=NovelProject(staging)
        project.tree()  # Check actual resource decoding before publishing a book.
        os.rename(staging,target)
        return NovelProject(target)

    def restore(self,book):
        project=self.store.workspace({'book':book});root=str(project.root)
        entries=[read_json(p) for p in (self.root/'backups').glob('*.json')]
        entries=sorted((e for e in entries if e.get('root')==root and e.get('state') in ('applied','prepared')),key=lambda e:e['at'],reverse=True)
        if not entries: raise ValueError('这个工程尚无可撤回的本机同步')
        entry=entries[0]
        current=F.snapshot(project,self.objects)
        if entry['state']=='prepared':
            for path in set(current)|set(entry['before'])|set(entry['after']):
                if current.get(path) not in (entry['before'].get(path),entry['after'].get(path)):
                    raise ResourceConflict('同步失败后又有其他修改，未自动撤回，请保留当前稿后核对版本')
        elif current!=entry['after']: raise ResourceConflict('上次同步后已有新修改，未自动撤回；原版本仍保留')
        F.apply(project,current,entry['before'],self.objects,self.store,uuid.uuid4().hex)
        return {'ok':True,'name':book}


def manager(store):
    if not hasattr(store,'_lan_sync'): store._lan_sync=Sync(store)
    return store._lan_sync
