'use strict';

const MidenWorkspaceSession = (() => {
  const recentKey = 'miden-recent-workspace';
  const sessionKey = root => 'miden-session:' + root.replaceAll('\\', '/').toLowerCase();

  function read(root) {
    try {
      const saved = JSON.parse(localStorage.getItem(sessionKey(root)));
      return Array.isArray(saved?.docs) ? saved : null;
    } catch (_) {
      return null;
    }
  }

  function write(root, active, documents) {
    // 当前根目录的打开位置和未保存稿放入浏览器存储。正式资源通过工程保存接口写盘。
    const docs = documents.filter(doc => doc.projectRoot === root).map(doc => ({
      path: doc.path,
      position: doc.position || {},
      draft: doc.dirty ? {text: doc.text, revision: doc.revision, metadata: doc.metadata} : null
    }));
    localStorage.setItem(sessionKey(root), JSON.stringify({version: 2, active, docs, at: Date.now()}));
  }

  function remember(scope, name, doc) {
    if (!doc?.path) return;
    const target = scope.book ? {book: scope.book} : {root: scope.root};
    try {
      localStorage.setItem(recentKey, JSON.stringify({scope: target, name, title: doc.title}));
    } catch (_) {
      // The project itself remains open and its existing save path still works.
    }
  }

  function recent(books, dataRoot) {
    try {
      const saved = JSON.parse(localStorage.getItem(recentKey));
      if (typeof saved?.name === 'string' && typeof saved.title === 'string') {
        const {book, root} = saved.scope || {};
        if (typeof book === 'string' && books.some(item => item.name === book)) return {...saved, scope: {book}};
        if (!book && typeof root === 'string' && root) return {...saved, scope: {root}};
      }

      const legacy = JSON.parse(localStorage.getItem('skiman-ws-session'));
      const book = legacy?.book;
      if (!dataRoot || !books.some(item => item.name === book)) return null;
      const active = read(dataRoot + '/作品/' + book)?.active;
      if (typeof active === 'string' && active) {
        const title = active.split('/').at(-1).replace(/\.[^.]+$/, '');
        return {scope: {book}, name: book, title};
      }
    } catch (_) {}
    return null;
  }

  // 自动生成的章号和项目卡在界面上按阅读习惯显示，文件名、筛选原文与草稿键保持不变。
  function displayTitle(value) {
    if(value==='00_项目卡')return '项目卡';
    return String(value).replace(/^第0*(\d+)章_/, '第$1章 ');
  }

  // 独立作品和地图窗口持共享锁，改名在同一来源内申请独占锁。忙时直接提示，不排队改名。
  const lockKey = root => 'miden-open:' + root.replaceAll('\\','/').toLowerCase();
  function holdOpen(root) {
    if (!root || !navigator.locks) return;
    navigator.locks.request(lockKey(root), {mode:'shared'}, () =>
      new Promise(resolve => window.addEventListener('pagehide', resolve, {once:true})));
  }

  async function withClosedProject(root, run) {
    if (!navigator.locks) throw Error('当前窗口无法检查作品是否打开，请使用桌面版改名。');
    return navigator.locks.request(lockKey(root), {ifAvailable:true}, lock => {
      if (!lock) throw Error('请先保存并关闭这部作品及其地图窗口，再点确认改名。');
      return run();
    });
  }

  function storageKeys(oldRoot,root) {
    const normalize = value => value.replaceAll('\\','/').toLowerCase();
    const pairs=['skiman-tree:','skiman-definition-tree:','miden-sidebars:','miden-document-mode:']
      .map(prefix=>[prefix+oldRoot,prefix+root]);
    for(const prefix of ['miden-session:','miden-layout:','miden-goal:','miden-proofWords:']){
      pairs.push([prefix+normalize(oldRoot),prefix+normalize(root)]);
    }
    const mapPrefix='miden-map-draft:'+oldRoot+':';
    for(const key of Object.keys(localStorage)){
      if(key.startsWith(mapPrefix))pairs.push([key,'miden-map-draft:'+root+':'+key.slice(mapPrefix.length)]);
    }
    return pairs;
  }

  // 旧工程可能已移走，但目标路径的会话里仍有未保存的草稿。提交前先排除串稿风险。
  function checkTarget(oldRoot,title) {
    const root=oldRoot.slice(0,Math.max(oldRoot.lastIndexOf('\\'),oldRoot.lastIndexOf('/'))+1)+title;
    if(localStorage.getItem(sessionKey(root))!==null||
       Object.keys(localStorage).some(key=>key.startsWith('miden-map-draft:'+root+':'))){
      throw Error('这个名称还有之前的编辑记录，请换一个名称，避免混用草稿。');
    }
  }

  function renamed(old, result) {
    const {oldRoot,root,book}=result;
    const pairs=storageKeys(oldRoot,root);
    // 先写入新键，再清掉旧键。若目标已有偏好，保留目标偏好。
    for(const [before,after] of pairs){
      const value=localStorage.getItem(before);
      if(value===null||before===after)continue;
      if(localStorage.getItem(after)!==null)continue;
      localStorage.setItem(after,value);
      localStorage.removeItem(before);
    }
    const recent=JSON.parse(localStorage.getItem(recentKey)||'null');
    if(recent?.scope?.book===old||recent?.scope?.root===oldRoot){
      recent.name=book;
      recent.scope=recent.scope.book?{book}:{root};
      localStorage.setItem(recentKey,JSON.stringify(recent));
    }
    const legacy=JSON.parse(localStorage.getItem('skiman-ws-session')||'null');
    if(legacy?.book===old)localStorage.setItem('skiman-ws-session',JSON.stringify({...legacy,book}));
  }

  return {read, write, remember, recent, recentKey, displayTitle, holdOpen, withClosedProject, checkTarget, renamed};
})();
