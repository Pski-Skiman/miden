'use strict';
// One HTMLAudio owner per local origin. Waiting windows take over when it closes.
window.SkimanMedia = (() => {
 const KEY='skiman-music-v1', tracks=SkimanLibrary.tracks;
 let state, audio=null, owner=false, blocked=false, failed='', release, lastWrite=0, appliedSeek='', playTicket=0, player;
 const read=()=>{
  let saved={};try{saved=JSON.parse(localStorage.getItem(KEY)||'{}');}catch(_){}
  return {track:0,playing:true,autoplay:true,volume:.12,mode:'order',position:0,seek:'',group:'bgm',...saved,
   track:Number.isInteger(saved.track)&&tracks[saved.track]?saved.track:0,
   volume:Number.isFinite(saved.volume)?Math.min(1,Math.max(0,saved.volume)):.12};
 };
 function write(patch){state={...read(),...patch};localStorage.setItem(KEY,JSON.stringify(state));apply();render();}
 function keepPosition(){if(audio&&audio.readyState){
  const latest=read();
  // A remote command can arrive before its storage event. Never overwrite its seek.
  if(latest.track!==Number(audio.dataset.track)||latest.seek!==appliedSeek)return;
  state={...latest,position:audio.currentTime};localStorage.setItem(KEY,JSON.stringify(state));
 }}
 const inGroup=(track,group)=>!!track&&(group==='all'||(group==='disc'?track.group==='唱片':track.group!=='唱片'));
 function next(direction=1){
  const list=tracks.map((_,i)=>i).filter(i=>inGroup(tracks[i],state.group)),current=list.indexOf(state.track);
  const offset=state.mode==='shuffle'&&direction>0?1+Math.floor(Math.random()*(list.length-1)):direction;
  if(!list.length)return;
  const track=list[(current+offset+list.length)%list.length];
  write({track,position:0,seek:crypto.randomUUID(),playing:true});
 }
 async function apply(){
  if(!owner)return;
  audio.volume=state.volume;
  const changed=Number(audio.dataset.track)!==state.track;
  if(changed&&tracks[state.track]){audio.dataset.track=String(state.track);audio.src=tracks[state.track].src;failed='';}
  if(changed||appliedSeek!==state.seek){
   appliedSeek=state.seek;audio.dataset.targetTime=String(state.position||0);
   if(audio.readyState)audio.currentTime=Math.min(+audio.dataset.targetTime,audio.duration||Infinity);
  }
  const ticket=++playTicket;
  if(!state.playing){audio.pause();blocked=false;return;}
  if(!audio.paused&&!changed)return;
  try{await audio.play();if(ticket===playTicket){blocked=false;failed='';render();}}
  catch(error){if(ticket!==playTicket||error.name==='AbortError')return;
   blocked=error.name==='NotAllowedError';failed=blocked?'浏览器需要点击播放':'音频未能播放，请重试或换曲';render();}
 }
 const time=value=>{const n=Math.max(0,Math.floor(value||0));return Math.floor(n/60)+':'+String(n%60).padStart(2,'0');};
 function render(){
  if(!state)return;
  const q=id=>document.getElementById(id),track=tracks[state.track];
  // 默认资产包不含音频：没有曲目时收起播放器，界面保持静音且不报错。
  if(!track){const badge=document.getElementById('musicBadge');if(badge)badge.textContent='无音频';const summary=document.getElementById('musicSummary');if(summary)summary.hidden=true;return;}
  q('musicTitle').textContent=track.title;q('musicArtist').textContent=track.artist+' · '+track.group;
  q('musicBadge').textContent=blocked?'点击播放':state.playing?track.title:'音乐已暂停';
  q('musicToggle').textContent=state.playing&&!blocked?'暂停':'播放';
  q('musicSummary').title=failed||(state.playing?'正在播放：':'已暂停：')+track.title;
  q('musicVolume').value=state.volume;q('musicVolumeValue').textContent=Math.round(state.volume*100)+'%';
  q('musicAutoplay').checked=state.autoplay;q('musicMode').textContent={order:'顺序循环',one:'单曲循环',shuffle:'随机播放'}[state.mode];
  q('musicGroup').value=state.group;
  q('musicStatus').textContent=failed||(owner?'本窗口播放 · 关闭后自动接续':'另一窗口播放 · 此处也可控制');
  q('musicPlayer').dataset.owner=String(owner);q('musicPlayer').dataset.playing=String(!!audio&&!audio.paused);
  for(const b of document.querySelectorAll('[data-music-track]')){b.hidden=!inGroup(tracks[+b.dataset.musicTrack],state.group);b.classList.toggle('current',+b.dataset.musicTrack===state.track);b.setAttribute('aria-pressed',String(+b.dataset.musicTrack===state.track));}
  renderTime();
 }
 function renderTime(){
  if(!player?.open)return;
  const q=id=>document.getElementById(id);
  const position=owner&&audio?.readyState?audio.currentTime:state.position,duration=owner&&Number.isFinite(audio?.duration)?audio.duration:Number(q('musicSeek').max)||0;
  if(owner&&audio?.readyState)q('musicSeek').max=String(duration);
  // Followers use the current track's duration published by its owner.
  if(!owner)q('musicSeek').max=String(state.duration||0);
  if(document.activeElement!==q('musicSeek'))q('musicSeek').value=position||0;
  q('musicSeek').disabled=!(Number(q('musicSeek').max)>0);
  q('musicTime').textContent=time(position)+' / '+time(Number(q('musicSeek').max));
 }
 async function becomeOwner(fresh){
  owner=true;state=read();audio=document.createElement('audio');audio.id='backgroundMusic';audio.preload='metadata';audio.dataset.track='-1';
  audio.muted=new URLSearchParams(location.search).get('testAudio')==='1';document.body.append(audio);
  audio.onloadedmetadata=()=>{const latest=read();if(latest.track!==Number(audio.dataset.track)||latest.seek!==appliedSeek){state=latest;apply();return;}audio.currentTime=Math.min(+audio.dataset.targetTime||0,audio.duration);state={...latest,duration:audio.duration};localStorage.setItem(KEY,JSON.stringify(state));render();};
  audio.ontimeupdate=()=>{renderTime();if(Date.now()-lastWrite>2000){keepPosition();lastWrite=Date.now();}};
  audio.onplay=render;audio.onpause=()=>{keepPosition();render();};
  audio.onended=()=>state.mode==='one'?write({position:0,seek:crypto.randomUUID(),playing:true}):next();
  audio.onerror=()=>{failed='音频文件未能载入，请换曲或查看素材来源';render();};
  if(fresh)write({playing:state.autoplay,position:state.position||0});else{apply();render();}
  await new Promise(resolve=>{release=resolve;});
 }
 function init(){
  if(player)return;
  // 以资产包索引判断新图是否可用。旧包保留原导航与封面，避免新增路径产生破图。
  const nav={home:'library_shelf',write:'feather',library:'index_cards',templates:'draft_paper',tools:'toolbox',stats:'chart_bars',settings:'gear'};
  for(const el of document.querySelectorAll('.global-nav nav [data-page] img,.brand img')){
    const key=nav[el.closest('[data-page]')?.dataset.page]||'lamp';
    if(SkimanLibrary.icons[key])el.src=SkimanLibrary.icons[key];
  }
  const root=document.documentElement;
  for(const phase of ['day','night']){
    const src=SkimanLibrary.icons['lakeside_'+phase];
    if(src)root.style.setProperty('--lake-'+phase,`url("${src}")`);
  }
  if(SkimanLibrary.icons.lakeside_day&&SkimanLibrary.icons.lakeside_night)root.classList.add('illustrated');

  state=read();
  const ui=player=document.createElement('details');ui.id='musicPlayer';ui.className='music-player';
  ui.innerHTML=`<summary id="musicSummary" aria-label="打开音乐播放器"><img src="assets/ui/record.png" alt=""><span id="musicBadge">音乐</span></summary><section class="music-popup" aria-label="音乐播放器"><header><img class="music-art" src="assets/ui/player.png" alt=""><div><strong id="musicTitle"></strong><small id="musicArtist"></small></div><button id="musicClose" aria-label="收起播放器">×</button></header><div class="music-controls"><button id="musicPrev" aria-label="上一曲">上一曲</button><button id="musicToggle">播放</button><button id="musicNext" aria-label="下一曲">下一曲</button><button id="musicMode">顺序循环</button></div><label class="sr-only" for="musicSeek">播放进度</label><input id="musicSeek" type="range" min="0" max="0" step="1" value="0"><div class="music-time" id="musicTime"></div><div class="music-volume"><label for="musicVolume">音乐音量</label><input id="musicVolume" type="range" min="0" max="1" step=".01"><output id="musicVolumeValue"></output></div><label class="music-auto"><input id="musicAutoplay" type="checkbox">启动时自动播放</label><label class="sr-only" for="musicGroup">音乐范围</label><select id="musicGroup"><option value="bgm">游戏背景 · 生存与创造</option><option value="disc">音乐唱片</option><option value="all">全部音乐</option></select><div class="music-tracks">${tracks.map((t,i)=>`<button data-music-track="${i}"><img src="assets/ui/record.png" alt=""><span>${t.title}</span><small>${t.group}</small></button>`).join('')}</div><small id="musicStatus"></small><a class="music-credits" href="assets/CREDITS.txt" target="_blank" rel="noopener">素材来源与说明 ↗</a></section>`;
  document.querySelector('.top-actions').prepend(ui);
  ui.ontoggle=()=>{if(ui.open)render();};
  const q=id=>document.getElementById(id);
  q('musicClose').onclick=()=>{ui.open=false;};
  q('musicToggle').onclick=()=>write({playing:blocked||!state.playing});
  q('musicPrev').onclick=()=>next(-1);q('musicNext').onclick=()=>next();
  q('musicMode').onclick=()=>write({mode:{order:'one',one:'shuffle',shuffle:'order'}[state.mode]});
  q('musicVolume').oninput=e=>write({volume:+e.target.value});
  q('musicSeek').onchange=e=>write({position:+e.target.value,seek:crypto.randomUUID()});
  q('musicAutoplay').onchange=e=>write({autoplay:e.target.checked});
  q('musicGroup').onchange=e=>{const group=e.target.value,track=inGroup(tracks[state.track],group)?state.track:tracks.findIndex(t=>inGroup(t,group));write({group,track,...(track!==state.track?{position:0,seek:crypto.randomUUID()}: {})});};
  for(const b of ui.querySelectorAll('[data-music-track]'))b.onclick=()=>write({track:+b.dataset.musicTrack,position:0,seek:crypto.randomUUID(),playing:true});
  document.addEventListener('pointerdown',e=>{if(ui.open&&!ui.contains(e.target))ui.open=false;});
  document.addEventListener('keydown',e=>{if(e.key==='Escape')ui.open=false;});
  window.addEventListener('storage',e=>{if(e.key===KEY){const next=read(),changed=['track','playing','volume','mode','autoplay','group','seek'].some(k=>next[k]!==state[k]);state=next;if(changed){apply();render();}else renderTime();}});
  window.addEventListener('pagehide',()=>{keepPosition();audio?.pause();release?.();});
  render();
  navigator.locks.request('skiman-background-music',{ifAvailable:true},lock=>lock?becomeOwner(true):undefined).then(()=>{
   if(!owner)navigator.locks.request('skiman-background-music',()=>becomeOwner(false));
  }).catch(error=>{failed='播放器未能取得窗口协调锁：'+error.message;render();});
 }
 // 音效使用独立的单声道播放通道。轻提示不能截断保存提示，快速换页也不排队。
 const cues={
  save:[1200,2],confirm:[900,2],bell:[1200,2],error:[3000,3],
  page:[1250,1],toggle:[500,1],open:[900,1],click:[350,1]
 };
 const lastPlayed=new Map();
 let effectAudio=null,activePriority=0,lastStart=-Infinity;
 function effectVolume(volume){
  if(effectAudio)effectAudio.volume=Math.min(.5,Math.max(0,Number(volume)||0));
 }
 function stopEffects(){
  effectAudio?.pause();
  activePriority=0;
 }
 function effect(kind,volume,preview=false){
  if(!Object.hasOwn(cues,kind)||document.hidden||!(Number(volume)>0))return;
  const [cooldown,priority]=cues[kind],now=performance.now();
  if(!preview){
   if(now-(lastPlayed.get(kind)??-Infinity)<cooldown)return;
   const busy=effectAudio&&!effectAudio.paused&&!effectAudio.ended;
   if(priority<=activePriority&&(busy||now-lastStart<450))return;
   lastPlayed.set(kind,now);
  }
  const sound=effectAudio||(effectAudio=new Audio());
  sound.pause();
  sound.src='assets/audio/'+kind+'.ogg';
  effectVolume(volume);
  sound.muted=new URLSearchParams(location.search).get('testAudio')==='1';
  activePriority=preview?3:priority;
  lastStart=now;
  sound.play().catch(error=>{
   if(preview&&error.name!=='AbortError')toast('无法播放试听，请检查音效文件。');
  });
 }
 window.addEventListener('pagehide',stopEffects);
 // Terrain patterns only decorate the drawn path; persisted map geometry is unchanged.
 const terrainTiles=new Map();
 function terrainTile(kind,icon){
  if(!terrainTiles.has(kind))terrainTiles.set(kind,new Promise(resolve=>{
   const image=new Image();image.onload=()=>{
    const tile=document.createElement('canvas');tile.width=tile.height=32;
    const c=tile.getContext('2d');c.imageSmoothingEnabled=false;c.drawImage(image,0,0,16,16,0,0,32,32);
    if(kind==='plain'){c.globalCompositeOperation='multiply';c.fillStyle='#83ac54';c.fillRect(0,0,32,32);}
    resolve(tile);
   };image.onerror=()=>{console.warn('可选地形纹理未载入',icon);resolve(null);};image.src=SkimanLibrary.icons[icon];
  }));
  return terrainTiles.get(kind);
 }
 function terrainBrush(ctx,redraw){
  const patterns={};let disposed=false;
  for(const [kind,icon]of Object.entries(SkimanLibrary.terrain)){
   terrainTile(kind,icon).then(tile=>{if(disposed||!tile)return;patterns[kind]=ctx.createPattern(tile,'repeat');redraw();});
  }
  return {fill(kind){if(patterns[kind]){ctx.save();ctx.globalAlpha=.28;ctx.imageSmoothingEnabled=false;ctx.fillStyle=patterns[kind];ctx.fill();ctx.restore();}},destroy(){disposed=true;}};
 }
 // 目录和新建窗口使用同一套类型标识。优先保持资产包的旧键可用。
 const art={
  chapter:'chapter_page',scene:'scene_board',outline:'feather',synopsis:'manuscript',
  character:'portrait',place:'location',item:'gem',relationships:'connections',
  world_map:'atlas',local_map:'atlas',note:'note_pin',markdown:'chapter_page',setting:'journal',
  template:'draft_paper',worldbook:'library_shelf',rulebook:'scroll_case',
  skill_tree:'branch_tree',tech_tree:'branch_tree',progress_tree:'branch_tree',timeline:'timeline',
  economy:'chart_bars',calculator:'abacus',state_ledger:'manuscript',
  faction:'clan_flag',camp:'clan_flag',nation:'clan_flag',race:'portrait',profession:'portrait',skill:'scroll_case',
  folder:'folder_closed',folderOpen:'folder_open'
 };
 const legacy={chapter:'chapter',outline:'quill',character:'character',person_names:'tag',item_names:'gem',relationships:'link',world_map:'map',local_map:'map',place:'compass',calculator:'chart',folder:'sprout',folderOpen:'sprout',setting:'rule',worldbook:'book',faction:'lantern'};
 const icon=kind=>SkimanLibrary.icons[art[kind]||(kind?.endsWith('_names')?'index_cards':kind)]||SkimanLibrary.icons[legacy[kind]]||SkimanLibrary.icons.book;
 return {init,effect,stopEffects,effectVolume,terrainBrush,icon,inspect:()=>({owner,state:{...state},blocked,failed,currentTime:audio?.currentTime||0,duration:audio?.duration||0,paused:audio?.paused??true})};
})();
