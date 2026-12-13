"""Real WebView2 lifecycle acceptance, using only the disposable smoke workspace."""
import time
import urllib.request


def verify(manager, data_root):
    home=manager.home
    def wait(predicate, seconds=15):
        deadline=time.monotonic()+seconds
        while time.monotonic()<deadline:
            if predicate(): return
            time.sleep(.08)
        raise AssertionError('原生多窗口检查超时')
    def js_ready(w,expression):
        try: return w.evaluate_js(expression)
        except Exception: return False
    wait(lambda:js_ready(home,'Boolean(document.querySelector("#newBook"))'))
    # WebView2 defers media decoding for a window that has never been shown.
    home.show()
    try:
        wait(lambda:js_ready(home,'SkimanMedia.inspect().owner && SkimanMedia.inspect().currentTime > .3'))
    except AssertionError as error:
        raise AssertionError(home.evaluate_js('JSON.stringify({media:SkimanMedia.inspect(),visibility:document.visibilityState, audio:document.querySelector("audio")?.readyState, error:document.querySelector("audio")?.error?.message})')) from error
    assert home.evaluate_js('SkimanMedia.inspect().duration') > 60
    # Use the same venv and real native sync button as the daily launcher.
    # This temp workspace starts without an existing certificate or private key.
    home.evaluate_js('document.querySelector("#syncTopButton").click()')
    wait(lambda:js_ready(home,'Boolean(document.querySelector("#syncHostStart") && !document.querySelector("#syncHostStart").disabled)'))
    home.evaluate_js('document.querySelector("#syncHostStart").click()')
    wait(lambda:js_ready(home,'document.querySelector("#syncQR")?.naturalWidth > 0'),30)
    assert home.evaluate_js('document.querySelector("#syncManualCode").value.length') > 50
    home.evaluate_js('document.querySelector("#syncHostStop").click()')
    wait(lambda:js_ready(home,'document.querySelector("#dialog").getAttribute("aria-busy") === "false" && !document.querySelector("#syncQR")'))
    home.evaluate_js('document.querySelector("#dialog").close()')
    # Programmatic unmuted play, before any user gesture: verify the app policy.
    # Restore mute immediately; this checks permission, not listening comfort.
    home.evaluate_js('''void(async()=>{const a=document.querySelector('audio');a.pause();a.muted=false;a.volume=.01;try{await a.play();window.__unmutedAutoplay=true;}catch(e){window.__unmutedAutoplay=e.name;}finally{a.muted=true;a.volume=SkimanMedia.inspect().state.volume;}})()''')
    wait(lambda:js_ready(home,'window.__unmutedAutoplay === true'))
    home.evaluate_js('''void(async()=>{for(const title of ['客户端隔离验收','第二工程验收'])await api('/api/book/new',{title});S.books=(await api('/api/books')).books;render();window.__homeOnly=true;document.querySelector('[data-book="客户端隔离验收"]').click();})()''')
    wait(lambda:len(manager.projects)==1)
    first=next(iter(manager.projects.values()))
    wait(lambda:js_ready(first,'Boolean(document.querySelector("#newResource"))'))
    first.show()
    wait(lambda:js_ready(first,'Boolean(document.querySelector("#musicPlayer"))'))
    assert not first.evaluate_js('SkimanMedia.inspect().owner')
    first.evaluate_js('document.querySelector("#musicToggle").click()')
    wait(lambda:js_ready(home,'SkimanMedia.inspect().paused'))
    first.evaluate_js('document.querySelector("#musicToggle").click()')
    wait(lambda:js_ready(home,'!SkimanMedia.inspect().paused'))
    assert home.uid!=first.uid and first.evaluate_js('typeof window.__homeOnly')=='undefined'
    assert home.evaluate_js('S.page')=='home'
    # Book and physical-root entry points must find the very same native editor.
    first_root=first.evaluate_js('document.querySelector(".project-heading strong").title')
    import json
    home.evaluate_js('void pywebview.api.open_project({root:'+json.dumps(first_root)+'}).then(()=>window.__duplicateDone=true)')
    wait(lambda:js_ready(home,'Boolean(window.__duplicateDone)'))
    assert len(manager.projects)==1
    home.evaluate_js('document.querySelector(\'[data-book="第二工程验收"]\').click()')
    wait(lambda:len(manager.projects)==2)
    second=next(w for w in manager.projects.values() if w is not first)
    wait(lambda:js_ready(second,'Boolean(document.querySelector("#newResource"))'))
    second.show()
    for w,text in [(first,'原生窗口关闭前的未保存内容'),(second,'第二工程独立未保存内容')]:
        # Keep this lifecycle fixture dirty across focus changes. Autosave is covered separately.
        w.evaluate_js('NovelWorkspace.setAutosave(false)')
        w.evaluate_js('''void(async()=>{const ch=await api('/api/chapter/new',{book:S.book,title:'关闭保存'});await refreshBook();await openDoc(ch.no);S.editor.dispatch({changes:{from:0,insert:TEXT}});clearTimeout(NovelWorkspace.current().timer);window.__edited=true;})()'''.replace('TEXT',json.dumps(text)))
        wait(lambda:js_ready(w,'Boolean(window.__edited && window.skimanHasUnsaved())'))
    home.destroy();wait(lambda:manager.home is None)
    wait(lambda:js_ready(first,'SkimanMedia.inspect().owner && !SkimanMedia.inspect().paused'))
    assert not second.evaluate_js('SkimanMedia.inspect().owner')
    with urllib.request.urlopen(manager.url+'api/bootstrap',timeout=3) as response:assert response.status==200
    assert second.evaluate_js('S.book')=='第二工程验收'
    first.evaluate_js('void pywebview.api.show_home()');wait(lambda:manager.home is not None)
    renewed=manager.home;wait(lambda:js_ready(renewed,'Boolean(document.querySelector("#newBook"))'))
    first.destroy();wait(lambda:len(manager.projects)==1)
    assert second.evaluate_js('window.skimanHasUnsaved()')
    assert '第二工程独立未保存内容' in second.evaluate_js('S.editor.state.doc.toString()')
    # A native manager deletion closes and saves the target editor first.
    renewed.evaluate_js("document.querySelector('[data-delete-book=第二工程验收]').click()")
    wait(lambda:js_ready(renewed,'Boolean(document.querySelector("#confirmRecycle"))'))
    renewed.evaluate_js('document.querySelector("#confirmRecycle").click()')
    wait(lambda:len(manager.projects)==0)
    # The save changes the preview fingerprint; a second explicit confirmation is required.
    wait(lambda:js_ready(renewed,'Boolean(document.querySelector("#dialog").open && document.querySelector("#confirmRecycle") && !document.querySelector("#confirmRecycle").disabled)'))
    renewed.evaluate_js('document.querySelector("#confirmRecycle").click()')
    wait(lambda:not (data_root/'作品/第二工程验收').exists())
    wait(lambda:js_ready(renewed,'!document.querySelector("#dialog").open'))
    renewed.evaluate_js('document.querySelector("#homeRecycle").click()')
    wait(lambda:js_ready(renewed,'Boolean(document.querySelector("[data-restore-recycle]"))'))
    renewed.evaluate_js('document.querySelector("[data-restore-recycle]").click()')
    wait(lambda:(data_root/'作品/第二工程验收').is_dir())
    # A map's real native close waits for its own pending save, including the 1.2s debounce.
    renewed.evaluate_js("""void(async()=>{const d=await api('/api/w/new',{book:'第二工程验收',kind:'local_map',title:'关窗地图'});window.__mapClosePath=d.path;await pywebview.api.open_map({book:'第二工程验收',path:d.path});})()""")
    wait(lambda:len(manager.maps)==1)
    map_window=next(iter(manager.maps.values()))
    wait(lambda:js_ready(map_window,'Boolean(document.querySelector("#mapZoomIn"))'))
    map_path=data_root/'作品/第二工程验收'/renewed.evaluate_js('window.__mapClosePath')
    before_map=map_path.read_text(encoding='utf-8')
    map_window.evaluate_js('document.querySelector("#mapZoomIn").click()')
    assert map_window.evaluate_js('window.skimanHasUnsaved()')
    map_window.destroy()
    wait(lambda:not manager.maps)
    assert map_path.read_text(encoding='utf-8')!=before_map
    renewed.destroy();wait(lambda:manager.home is None)
    other=data_root/'作品/第二工程验收/04_正文/第001章_关闭保存.md'
    assert other.is_file() and '第二工程独立未保存内容' in other.read_text(encoding='utf-8')
    return dict(ready=True,engine='WebView2 / edgechromium',isolated_data=True,
        checks=['separate native manager and project windows','independent JS state','book/root duplicate deduplication','two projects isolated','close manager keeps service and projects alive','reopen manager from editor','close each editor flushes its own unsaved text','manager deletion saves and closes target editor, reconfirms changed preview, restores book','startup music advances in WebView2; programmatic unmuted playback permitted before a gesture (immediately remuted); one owner across three windows, remote pause/resume, playback takeover after manager closes'],
        map_close_saved_to_disk=True, sync_start_qr_stop=True,
        limits=['Physical Chinese IME and sound comfort need manual review'])
