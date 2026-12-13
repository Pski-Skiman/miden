"""Native Windows client using the installed WebView2 engine and project-local pywebview.

Window controls and the folder chooser are bridged to JS. Project file operations use the local API.
"""
import argparse
import io
import json
import os
import secrets
import subprocess
import sys
import tempfile
import threading
import time
import socket
import traceback
import urllib.request
from pathlib import Path

from miden import paths as miden_paths
from miden.desktop.windows import WindowManager

ROOT = miden_paths.code_root()
LIB = ROOT / 'app/desktop/lib'
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(LIB))


PORT_CACHE = "studio-port.txt"


def _port_free(port):
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        try:
            sock.bind(("127.0.0.1", port))
        except OSError:
            return False
    return True


def choose_port(data_root):
    """挑一个稳定端口。

    随机端口会让 WebView2 的 origin 变化，导致 localStorage 里的主题、
    编辑器设置与草稿“消失”。优先复用上次成功的端口，其次按候选列表探测。
    """
    cached = 0
    try:
        cached = int((data_root / PORT_CACHE).read_text(encoding="utf-8").strip())
    except (OSError, ValueError):
        cached = 0
    for candidate in ([cached] if cached else []) + [8871, 8872, 9010, 9011, 9110]:
        if 0 < candidate < 65536 and _port_free(candidate):
            return candidate
    return 0


def remember_port(data_root, url):
    try:
        port = int(url.rstrip("/").rsplit(":", 1)[1])
    except (ValueError, IndexError):
        return
    try:
        (data_root / PORT_CACHE).write_text(str(port) + "\n", encoding="utf-8")
    except OSError:
        pass


def running_service(port, data_root):
    try:
        with urllib.request.urlopen(f'http://127.0.0.1:{port}/api/bootstrap', timeout=.6) as response:
            data = json.load(response)
        if data.get('app') != 'miden-local-studio' or Path(data.get('dataRoot', '')).resolve() != data_root.resolve():
            return False
        return float(data.get('codeStamp') or 0) == miden_paths.code_stamp()
    except Exception:
        return False


def start_service(port, data_root, sources=None):
    # 复用已确认对应这份数据根的服务。返回 None 表示当前客户端不拥有该进程。
    if port and running_service(port, data_root):
        return None, f'http://127.0.0.1:{port}/'
    if miden_paths.is_frozen():
        args = [sys.executable, '--server', '--port', str(port),
                '--port-fallback', '--data-root', str(data_root)]
    else:
        args = [sys.executable, '-X', 'utf8', str(ROOT/'studio.py'), '--port', str(port),
                '--port-fallback', '--data-root', str(data_root)]
    if sources:
        args += ['--sources-root', str(sources)]
    # 服务成功监听后才在标准输出报告实际地址，客户端据此启动窗口。
    process = subprocess.Popen(args, cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                               text=True, encoding='utf-8', creationflags=0x08000000 if os.name == 'nt' else 0)
    output = []
    ready = threading.Event()
    def read_startup():
        line = process.stdout.readline()
        output.append(line)
        ready.set()
    threading.Thread(target=read_startup, daemon=True).start()
    if not ready.wait(15) or not output or 'http://127.0.0.1:' not in output[0]:
        process.terminate()
        try:
            process.wait(timeout=5)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait()
        details = process.stderr.read().strip() or ''.join(output).strip()
        raise RuntimeError(f'本地工作台服务未能启动（退出码 {process.returncode}）\n{details}')
    url = output[0].split('http://', 1)[1].split(' |', 1)[0]
    return process, 'http://' + url


def run(args):
    # App-local WebView2 policy: the user explicitly requested startup music.
    flag = '--autoplay-policy=no-user-gesture-required'
    existing = os.environ.get('WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS', '')
    if flag not in existing.split():
        os.environ['WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS'] = (existing + ' ' + flag).strip()
    import webview
    process = None
    # 冒烟测试使用临时工作区和 WebView 配置目录，避免污染作者的工程和界面状态。
    temporary = tempfile.TemporaryDirectory(prefix='skiman-native-', ignore_cleanup_errors=True) if args.smoke_test else None
    data_root = Path(temporary.name)/'workspace' if temporary else miden_paths.data_root()
    profile = Path(temporary.name)/'profile' if temporary else data_root/'webview-profile'
    data_root.mkdir(parents=True, exist_ok=True)
    profile.mkdir(parents=True, exist_ok=True)
    try:
        process, url = start_service(0 if temporary else choose_port(data_root), data_root,
                                     Path(temporary.name)/'sources' if temporary else None)
        if not temporary:
            remember_port(data_root, url)
        manager = WindowManager(webview, url, hidden=args.smoke_test)
        window = manager.show_home()
        controls = manager.controls[window.uid]
        webview.settings['ALLOW_DOWNLOADS'] = True
        smoke_result = {}
        smoke_done = threading.Event()
        if args.smoke_test:
            def verify():
                try:
                    from miden.desktop.smoke import verify as verify_windows
                    smoke_result.update(verify_windows(manager, data_root))
                except Exception as error:
                    smoke_result.update(passed=False, error=str(error), trace=traceback.format_exc())
                    for current in list(webview.windows):
                        if current.uid in manager.controls:
                            manager.controls[current.uid]._allow_close = True
                        current.destroy()
                finally:
                    smoke_done.set()
            window.events.loaded += lambda: threading.Thread(target=verify, daemon=True).start()
        webview.start(gui='edgechromium', private_mode=False, storage_path=str(profile),
                      icon=str(ROOT/'app/icon.ico'), debug=False)
        if args.smoke_test:
            smoke_done.wait(20)
            manuscript = data_root/'作品/客户端隔离验收/04_正文/第001章_关闭保存.md'
            smoke_result['close_saved_to_disk'] = manuscript.is_file() and '原生窗口关闭前的未保存内容' in manuscript.read_text(encoding='utf-8')
            smoke_result['window_exited'] = True
            smoke_result['passed'] = bool(smoke_result.get('ready') and smoke_result['close_saved_to_disk'])
            (ROOT/'app/desktop/smoke-results.json').write_text(json.dumps(smoke_result, ensure_ascii=False, indent=2), encoding='utf-8')
            print(json.dumps(smoke_result, ensure_ascii=False), flush=True)
            if not smoke_result['passed']:
                raise RuntimeError('原生客户端关闭保存验收未通过')
    finally:
        if process and process.poll() is None:
            process.terminate()
            try:
                process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                process.kill()
        if temporary:
            # WebView2 may briefly retain profile files after exit; keep disposable files if busy.
            try:
                temporary.cleanup()
            except PermissionError:
                pass


def main():
    if '--server' in sys.argv[1:]:
        # 打包后由同一个 exe 以 --server 拉起本机服务，不依赖外部 Python 解释器
        sys.argv = [sys.argv[0]] + [a for a in sys.argv[1:] if a != '--server']
        # 父进程按 UTF-8 读取含数据路径的启动回执及错误信息。
        for stream in (sys.stdout, sys.stderr):
            if isinstance(stream, io.TextIOWrapper):
                stream.reconfigure(encoding='utf-8')
        from miden.service import studio
        studio.main()
        return
    parser = argparse.ArgumentParser()
    parser.add_argument('--smoke-test', action='store_true')
    args = parser.parse_args()
    mutex = None
    if os.name == 'nt' and not args.smoke_test:
        import ctypes
        from ctypes import wintypes
        kernel = ctypes.WinDLL('kernel32', use_last_error=True)
        kernel.CreateMutexW.argtypes = [wintypes.LPVOID, wintypes.BOOL, wintypes.LPCWSTR]
        kernel.CreateMutexW.restype = wintypes.HANDLE
        kernel.CloseHandle.argtypes = [wintypes.HANDLE]
        mutex = kernel.CreateMutexW(None, False, 'Local\\miden-local-writing-studio')
        if ctypes.get_last_error() == 183:
            hwnd = ctypes.windll.user32.FindWindowW(None, '弥灯MIDEN · 项目管理器')
            if not hwnd:
                matches = []
                callback_type = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
                def find_editor(handle, _):
                    text = ctypes.create_unicode_buffer(512)
                    ctypes.windll.user32.GetWindowTextW(handle, text, 512)
                    if text.value.startswith('弥灯MIDEN · '):
                        matches.append(handle)
                    return True
                callback = callback_type(find_editor)
                ctypes.windll.user32.EnumWindows(callback, 0)
                hwnd = matches[0] if matches else None
            if hwnd:
                ctypes.windll.user32.ShowWindow(hwnd, 9)
                ctypes.windll.user32.SetForegroundWindow(hwnd)
            kernel.CloseHandle(mutex)
            return
    try:
        run(args)
    except Exception:
        log = miden_paths.data_root()/'studio-client.log'
        log.parent.mkdir(parents=True, exist_ok=True)
        with log.open('a', encoding='utf-8') as out:
            out.write(time.strftime('%Y-%m-%d %H:%M:%S')+'\n'+traceback.format_exc()+'\n')
        if args.smoke_test:
            raise
        if os.name == 'nt':
            import ctypes
            ctypes.windll.user32.MessageBoxW(0, f'客户端未能启动。错误详情已写入：\n{log}', '弥灯MIDEN', 16)
        raise SystemExit(1)
    finally:
        if mutex:
            kernel.CloseHandle(mutex)


if __name__ == '__main__':
    main()
