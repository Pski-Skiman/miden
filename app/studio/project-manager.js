'use strict';

// 首页只组织作品选择和创建。跨窗口打开、会话恢复和删除确认仍由原入口处理。
const MidenProjectManager = (() => {
  const volumes=[['moon_volume','月下山'],['leaf_volume','青枝'],['sun_volume','落日'],['star_volume','星芒']]
    .filter(([key])=>SkimanLibrary.icons[key]);
  // 书封是本机外观偏好。没有自选时按书名稳定分配，筛选、排序不会改变图案。
  const coverKey=name=>'miden-cover:'+S.dataRoot+'/作品/'+name;
  function coverId(name){
    if(!volumes.length)return '';
    try{
      const key=localStorage.getItem(coverKey(name));
      if(volumes.some(([k])=>k===key))return key;
    }catch(_){}
    const hash=Array.from(name).reduce((v,c)=>Math.imul(v^c.codePointAt(0),16777619),2166136261)>>>0;
    return volumes[((hash^(hash>>>16))>>>0)%volumes.length][0];
  }
  function cover(name,written=false){
    return SkimanLibrary.icons[coverId(name)]||('assets/cover/'+(written?'written_book':'writable_book')+'.png');
  }
  function chooseCover(book){
    const selected=coverId(book);
    const dialog=modal('选择书封',`<form class="note-create-form">
      <fieldset class="note-create-fields"><legend>${esc(book)}</legend><div class="cover-picker">
       ${volumes.map(([id,label])=>`<label><input type="radio" name="cover" value="${id}" ${id===selected?'checked':''}>
        <img src="${esc(SkimanLibrary.icons[id])}" alt="">${label}</label>`).join('')}
      </div></fieldset>
      <footer class="note-create-actions"><button type="button" id="cancelCover">取消</button><button class="primary">应用</button></footer>
    </form>`);
    dialog.classList.add('note-create-dialog');
    $('#cancelCover',dialog).onclick=()=>dialog.close();
    $('form',dialog).onsubmit=act(e=>{
      e.preventDefault();
      const key=$('input:checked',dialog).value;
      localStorage.setItem(coverKey(book),key);
      for(const img of $$('img[data-cover-name]'))if(img.dataset.coverName===book)img.src=cover(book);
      dialog.close();
    });
  }
  function home() {
    const books = [...S.books].sort((a,b) => SkimanSort.compare(a.name,b.name));
    const recent = MidenWorkspaceSession.recent(books,S.dataRoot);
    const actions = `<div class="project-actions">
      <button id="newBook" class="${recent?'':'primary'}">${uiText('home.new')}</button>
      <button id="openHomeProject">${uiText('home.openFolder')}</button>
    </div>`;
    const list = books.map(book => `<article class="book-card">
      <button class="open-book" data-book="${esc(book.name)}">
        <img src="${esc(cover(book.name,book.chapters))}" data-cover-name="${esc(book.name)}" alt="">
        <strong>${esc(book.name)}</strong>
        <span>${book.chapters?uiText('home.chapters',{chapters:book.chapters,characters:book.chars.toLocaleString()}):''}</span>
      </button>
      <details class="workspace-menu"><summary aria-label="${uiText('home.manage',{name:book.name})}">${uiText('home.more')}</summary>
        <div class="workspace-menu-items">
          <button data-rename-book="${esc(book.name)}">${uiText('home.rename')}</button>
          ${volumes.length>1?`<button data-set-cover="${esc(book.name)}">选择书封</button>`:''}
          <button data-copy-book="${esc(book.name)}">${uiText('home.copyPath')}</button>
          <button data-delete-book="${esc(book.name)}">${uiText('home.remove')}</button></div>
      </details>
    </article>`).join('');
    return `<div class="page project-manager">
      ${recent?`<section class="recent-workspace" aria-label="${uiText('home.recent')}">
        <img src="${esc(cover(recent.name))}" data-cover-name="${esc(recent.name)}" alt="">
        <div><h2>${esc(recent.name)}</h2><p>${esc(MidenWorkspaceSession.displayTitle(recent.title))}</p></div>
        <button class="primary" id="continueBook">${uiText('home.continue')}</button>
      </section>`:''}
      ${books.length?`<section aria-labelledby="projectListHeading">
        <header class="project-manager-heading">
          <h1 id="projectListHeading">${uiText('home.projects')}</h1>
          <input type="search" id="projectFilter" placeholder="${uiText('home.search')}" aria-label="${uiText('home.search')}">
          ${actions}
        </header>
        <div class="shelf">${list}</div>
        <div id="noProjects" role="status" hidden>${uiText('home.noMatch')} <button id="clearProjects">${uiText('home.clear')}</button></div>
      </section>`:`<section class="project-start">
        <h1>${uiText('home.projects')}</h1><p>${uiText('home.empty')}</p>${actions}
      </section>`}
      <div class="project-manager-tools">
        ${S.examples?.length?`<button id="openSampleNovel"><img class="action-glyph" src="${esc(SkimanMedia.icon('journal'))}" alt="">${uiText('home.sample')}</button>`:''}
        <button id="homeRestoreBackup"><img class="action-glyph" src="${esc(SkimanMedia.icon('inbox'))}" alt="">${uiText('home.restore')}</button>
        <button id="homeRecycle"><img class="action-glyph" src="${esc(SkimanMedia.icon('restore_bin'))}" alt="">${uiText('home.trash')}</button>
      </div>
    </div>`;
  }

  function bind() {
    const page = $('.project-manager');
    if (!page) return;
    const on = (id,fn) => {const button=$('#'+id,page); if(button)button.onclick=act(fn);};
    on('newBook',newBook);
    on('openHomeProject',()=>NovelWorkspace.openFolder());
    on('openSampleNovel',()=>NovelWorkspace.openRoot(S.examples[0].root));
    on('homeRecycle',()=>IDEActions.recycleBin());
    on('homeRestoreBackup',()=>MidenTools.restoreBackup());
    on('continueBook',()=>{
      const recent=MidenWorkspaceSession.recent(S.books,S.dataRoot);
      if(recent)return recent.scope.book?selectBook(recent.scope.book):NovelWorkspace.openRoot(recent.scope.root);
    });
    const input=$('#projectFilter',page);
    if(!input)return;
    const books=$$('[data-book]',page);
    for(const button of books)button.onclick=act(()=>selectBook(button.dataset.book));
    // 菜单项执行后收起列表，取消弹窗时可回到原行。
    for(const menu of $$('.book-card details',page))menu.addEventListener('click',event=>{
      if(event.target.closest('button'))menu.open=false;
    });
    for(const button of $$('[data-rename-book]',page))button.onclick=act(()=>renameBook(button.dataset.renameBook));
    for(const button of $$('[data-set-cover]',page))button.onclick=()=>chooseCover(button.dataset.setCover);
    for(const button of $$('[data-copy-book]',page))button.onclick=act(()=>copyFolder(button.dataset.copyBook));
    for(const button of $$('[data-delete-book]',page))button.onclick=act(()=>IDEActions.removeBook(button.dataset.deleteBook));
    input.oninput=()=>{
      const term=input.value.trim().toLowerCase();
      for(const button of books)button.closest('article').hidden=!button.dataset.book.toLowerCase().includes(term);
      $('#noProjects',page).hidden=!!$('article:not([hidden])',page);
    };
    input.onkeydown=event=>{
      if(event.isComposing||event.key!=='Enter')return;
      const matches=$$('article:not([hidden]) [data-book]',page);
      if(matches.length===1)matches[0].click();
    };
    on('clearProjects',()=>{input.value='';input.oninput();input.focus();});
  }

  function newBook() {
    const dialog=modal(MidenLanguage.text('home.new'),`<form id="newBookForm" class="note-create-form">
      <fieldset class="note-create-fields">
        <label>${uiText('home.name')}<input id="bookName" required maxlength="60" autofocus></label>
        <label>${uiText('home.firstChapter')}<input id="firstChapter" maxlength="60"></label>
        <details><summary>${uiText('home.description')}</summary><textarea rows="3" id="bookSynopsis" aria-label="${uiText('home.description')}"></textarea></details>
        <details><summary>${uiText('home.location')}</summary><p class="reference-source">${esc(S.dataRoot)}\\作品</p></details>
      </fieldset>
      <p class="note-create-feedback" role="status"></p>
      <footer class="note-create-actions"><button id="cancelBook" type="button">${uiText('home.cancel')}</button>
        <button class="primary" type="submit">${uiText('home.create')}</button></footer>
    </form>`);
    dialog.classList.add('note-create-dialog');
    const form=$('#newBookForm',dialog),name=$('#bookName',form),chapter=$('#firstChapter',form);
    const submit=$('.primary',form),feedback=$('[role=status]',form),fields=$('fieldset',form);
    const cancel=$('#cancelBook',form);
    let book='',ready=false;
    cancel.onclick=()=>dialog.close();
    const setBusy=guardSubmission(dialog,form,submit);
    form.onsubmit=async event=>{
      event.preventDefault();
      if(submit.disabled)return;
      const title=name.value.trim(),first=chapter.value.trim();
      if(!title){feedback.textContent=MidenLanguage.text('home.missing');name.focus();return;}
      if(!book&&S.books.some(b=>b.name.toLowerCase()===title.toLowerCase())){
        feedback.textContent=MidenLanguage.text('home.duplicate');name.select();return;
      }
      setBusy(true);
      feedback.textContent=MidenLanguage.text(ready?'home.opening':'home.creating');
      try {
        // 创建作品、首章和打开窗口可能分别失败。重试时只执行未完成的步骤。
        if(!book){
          const created=await api('/api/book/new',{title,synopsis:$('#bookSynopsis',form).value});
          book=created.name;
          name.readOnly=$('#bookSynopsis',form).readOnly=true;
          S.books.push({name:book,chapters:0,chars:0});
          if(S.page==='home')render();
        }
        // 只申请第一章。即使首次响应丢失，重试也不会追加同名第二章。
        if(!ready&&first)await api('/api/w/new',{book,kind:'chapter',title:first,params:{no:1,initialText:''}});
        ready=true;
        await selectBook(book);
        if(form.isConnected)dialog.close();
        if(S.page==='write')NovelWorkspace.focusCreatedDocument();
      } catch(error) {
        if(!form.isConnected)return;
        feedback.textContent=(book?MidenLanguage.text(ready?'home.openFailed':'home.chapterFailed'):'')+error.message;
        if(ready)submit.textContent=MidenLanguage.text('home.retryOpen');
        if(book)cancel.textContent=MidenLanguage.text('home.close');
      } finally {
        setBusy(false);
        fields.disabled=ready;
        if(dialog.open&&form.isConnected)(ready?submit:book?chapter:name).focus();
      }
    };
  }
  async function copyFolder(book) {
    const separator=S.dataRoot.includes('\\')?'\\':'/';
    const path=[S.dataRoot,'作品',book].join(separator);
    try{
      await navigator.clipboard.writeText(path);
      toast('已复制作品文件夹路径');
    }catch(_){
      const dialog=modal('作品文件夹',`<input id="bookLocation" class="full-width" readonly aria-label="作品文件夹" value="${esc(path)}">`);
      $('#bookLocation',dialog).select();
    }
  }

  async function renameBook(book) {
    if($('#dialog').open)return;
    const preview=await api('/api/book/rename-preview',{book});
    if(S.page!=='home'||$('#dialog').open)return;
    const dialog=modal(MidenLanguage.text('home.rename'),`<form id="renameBookForm" class="note-create-form">
      <fieldset class="note-create-fields">
        <label>作品名称<input id="renameBookTitle" value="${esc(book)}" required maxlength="60" autofocus></label>
        <p class="muted">作品文件夹会一并改名，正文和项目卡内容保持原样。</p>
      </fieldset>
      <p class="note-create-feedback" role="status"></p>
      <footer class="note-create-actions"><button type="button" id="cancelRename">取消</button>
        <button type="submit" class="primary">确认改名</button></footer>
    </form>`);
    dialog.classList.add('note-create-dialog');
    const form=$('#renameBookForm',dialog),input=$('#renameBookTitle',form),feedback=$('[role=status]',form);
    const submit=$('.primary',form),cancel=$('#cancelRename',form);
    cancel.onclick=()=>dialog.close();
    input.select();
    const setBusy=guardSubmission(dialog,form,submit);
    form.onsubmit=async event=>{
      event.preventDefault();
      if(submit.disabled)return;
      const title=input.value.trim();
      if(!title||title===book){feedback.textContent='请填写新的作品名称。';input.focus();return;}
      setBusy(true);
      feedback.textContent='正在改名…';
      try{
        await flush();
        MidenWorkspaceSession.checkTarget(preview.root,title);
        const result=await MidenWorkspaceSession.withClosedProject(preview.root,()=>api('/api/book/rename',{
          book,title,token:preview.token,projectId:preview.projectId
        }));
        // 独立窗口已经关闭。单页入口还可能保留旧路径的编辑器缓存。
        NovelWorkspace.forgetBook(book,preview.root);
        if(S.book===book){S.book=result.book;S.doc=null;S.usable=[];S.chapters=[];}
        const row=S.books.find(item=>item.name===book);
        if(row)row.name=result.book;
        let message='已改名为「'+result.book+'」';
        try{
          MidenWorkspaceSession.renamed(book,result);
          if(volumes.length){
            localStorage.setItem(coverKey(result.book),coverId(book));
            localStorage.removeItem(coverKey(book));
          }
          localStorage.setItem('miden-books-changed',String(Date.now()));
        }catch(_){message+='，上次的窗口位置未能完整恢复。';}
        // 弹窗关闭前合并统计，避免迟到的刷新打断下一次选择。改名已提交，刷新失败仍展示新名称。
        ++refreshTicket;
        try{S.books=(await api('/api/books')).books;}
        catch(_){message+='，暂时无法更新字数。';}
        dialog.close();render();toast(message);
        $$('[data-book]').find(button=>button.dataset.book===result.book)?.focus();
      }catch(error){
        feedback.textContent=error.message;
      }finally{
        setBusy(false);
        if(form.isConnected&&dialog.open)input.focus();
      }
    };
  }

  // 作品窗口独立保存。首页重新获得焦点时更新统计，不打断搜索和打开中的菜单。
  let refreshTicket=0;
  async function refreshBooks(){
    if(S.page!=='home'||!S.token)return;
    const ticket=++refreshTicket;
    try{
      const {books}=await api('/api/books');
      if(ticket!==refreshTicket||S.page!=='home'||$('#dialog').open||$('.project-manager details[open]'))return;
      if(JSON.stringify(books)===JSON.stringify(S.books))return;
      S.books=books;
      const filter=$('#projectFilter'),term=filter?.value,focused=filter===document.activeElement;
      render();
      const next=$('#projectFilter');
      if(next&&term){next.value=term;next.oninput();}
      if(next&&focused)next.focus();
    }catch(error){toast(error.message);}
  }
  window.addEventListener('focus',refreshBooks);
  return {home,bind,newBook,renameBook,copyFolder,refreshBooks};
})();
