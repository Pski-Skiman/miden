'use strict';
const byId=id=>document.getElementById(id),sample=byId('sample');
const folder='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" shape-rendering="crispEdges"><path fill="#514538" d="M1 3h6v1h8v10H1z"/><path fill="#ddba78" d="M2 4h4v2h8v7H2z"/><path fill="#f1d8a0" d="M2 6h12v1H2z"/><path fill="#aa824c" d="M2 12h12v1H2z"/></svg>';
document.documentElement.style.setProperty('--folder',`url('data:image/svg+xml,${encodeURIComponent(folder)}')`);
const icons=[['文件夹',null],['章节','chapter'],['人物','character'],['地点','compass'],['地图','map'],['关系','link'],['规则','rule'],['批注','quill']];
byId('iconGrid').innerHTML=icons.map(([name,asset])=>`<section class="icon-spec"><b>${name}</b><div>${[16,24,32].map(size=>asset?`<img src="${(window.SkimanLibrary?.icons?.[asset])||'assets/ui/'+asset+'.png'}" alt="${name} ${size}px" style="width:${size}px;height:${size}px">`:`<span class="folder-icon" style="--icon-size:${size}px" role="img" aria-label="文件夹 ${size}px"></span>`).join('')}</div><small>16 / 24 / 32 px</small><button>✓ 已采用</button><button>◇ 候选</button><button disabled>× 禁用</button></section>`).join('');
byId('theme').onchange=e=>sample.dataset.theme=e.target.value;
byId('iconSize').onchange=e=>sample.style.setProperty('--icon-size',e.target.value+'px');
byId('surface').onchange=e=>{byId('home').hidden=e.target.value!=='home';byId('writing').hidden=e.target.value!=='writing';};
byId('focus').onclick=()=>sample.classList.toggle('focus');
byId('referenceToggle').onclick=()=>sample.classList.toggle('no-reference');
byId('resume').onclick=()=>{byId('surface').value='writing';byId('surface').dispatchEvent(new Event('change'));};
let timer=null,deadline=0,remaining=25*60;
function paintTime(){byId('timer').textContent=String(Math.floor(remaining/60)).padStart(2,'0')+':'+String(remaining%60).padStart(2,'0');}
function stop(){clearInterval(timer);timer=null;byId('timerToggle').textContent='开始计时';}
byId('timerToggle').onclick=()=>{if(timer){remaining=Math.max(0,Math.ceil((deadline-Date.now())/1000));stop();paintTime();return;}deadline=Date.now()+remaining*1000;byId('timerToggle').textContent='暂停';timer=setInterval(()=>{remaining=Math.max(0,Math.ceil((deadline-Date.now())/1000));paintTime();if(!remaining){stop();byId('timerStatus').textContent='这一段时间完成了。休息一下，再继续。';}},250);};
byId('timerReset').onclick=()=>{stop();remaining=byId('timerShort').checked?3:25*60;paintTime();byId('timerStatus').textContent='计时器仅在样板页运行，默认安静。';};
byId('timerShort').onchange=()=>byId('timerReset').click();
