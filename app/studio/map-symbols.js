'use strict';
// Original code-native map pictograms. One catalog feeds picker, canvas and exported legends.
const SkimanMapSymbols=(()=>{
 const rows=[
 ['house','房屋','建筑','city','⌂','M3 11 12 3 21 11 M5 10V21H19V10 M10 21V14H14V21'],
 ['village','村庄','建筑','city','⌂','M1 10 6 5 11 10 M3 9V17H9V9 M12 13 17 8 23 13 M14 12V21H21V12 M6 17V13'],
 ['town','城镇','建筑','city','▦','M2 21V9H8V21 M8 21V3H15V21 M15 21V12H22V21 M4 12H6 M4 15H6 M10 7H13 M10 11H13 M10 15H13 M17 15H20 M1 21H23'],
 ['castle','城堡','建筑','capital','♜','M3 21V4H6V8H9V4H15V8H18V4H21V21Z M9 21V15Q12 10 15 15V21'],
 ['tower','高塔','建筑','landmark','♜','M7 21 8 7H16L17 21 M6 7 12 2 18 7Z M10 11H14 M10 15H14 M5 21H19'],
 ['temple','神殿','建筑','landmark','⊓','M2 8 12 2 22 8Z M4 10V19 M9 10V19 M15 10V19 M20 10V19 M2 21H22 M1 19H23'],
 ['tent','营地','建筑','landmark','△','M2 21 12 3 22 21Z M8 21 12 12 16 21 M12 3V1'],
 ['bridge','桥梁','建筑','landmark','∩','M2 13H22 M3 9V20 M21 9V20 M4 13Q12 2 20 13 M7 10V13 M12 8V13 M17 10V13 M1 22Q5 19 9 22T17 22T23 22'],
 ['port','港口','建筑','port','⚓','M12 3V20 M9 7H15 M4 12V15Q4 21 12 21Q20 21 20 15V12 M1 15 4 12 7 15 M17 15 20 12 23 15 M10 3A2 2 0 1 0 14 3A2 2 0 1 0 10 3'],
 ['tree','阔叶树','植被','landmark','♣','M10 21V14Q3 17 3 11Q0 6 6 5Q7 0 12 3Q18 0 19 5Q25 8 20 12Q20 17 14 14V21 M7 21H17'],
 ['pine','针叶树','植被','landmark','♠','M12 2 5 10H8L3 16H10V22H14V16H21L16 10H19Z'],
 ['giant_tree','精灵巨树','植被','landmark','♣','M8 22 10 14Q4 17 3 12Q0 12 2 7Q2 3 7 4Q10-1 14 3Q20 0 21 6Q25 10 21 12Q22 17 15 14L17 22 M5 22Q11 19 12 11 M19 22Q13 19 12 11 M7 9 12 12 17 8'],
 ['forest','森林','植被','landmark','♠','M7 3 2 10H4L1 16H6V21H9V16H13L10 10H12Z M17 5 13 11H15L12 17H17V22H20V17H23L20 11H22Z'],
 ['dead_tree','枯树','植被','landmark','ψ','M12 22V3 M12 11 5 6V2 M12 15 19 9V4 M5 6 2 7 M19 9 23 7 M12 19 7 15'],
 ['rock','岩石','岩矿','landmark','◆','M2 17 6 7 14 4 21 12 22 20H5Z M6 7 11 14 5 20 M14 4 11 14 21 12'],
 ['boulders','巨石群','岩矿','landmark','◆','M2 11 5 3 11 5 13 12H2Z M12 21 10 13 17 8 23 15 21 22Z M2 22 1 17 6 14 10 19 8 22Z'],
 ['crystal','水晶','岩矿','landmark','◇','M9 18V5L13 1 17 5V18L13 23Z M13 1V23 M9 5 13 8 17 5 M9 14 4 9 1 12 5 20 10 21 M17 13 21 8 24 12 20 21 16 21'],
 ['mine','矿山','岩矿','landmark','⚒','M3 21V13A9 9 0 0 1 21 13V21 M7 21V13A5 5 0 0 1 17 13V21 M1 21H23 M5 6 8 9 M12 4V8 M19 6 16 9'],
 ['mountain','山峰','山地','peak','▲','M1 22 9 5 14 14 17 9 23 22Z M6 11 9 13 11 9 M15 13 18 15 20 14'],
 ['snow_peak','雪山','山地','peak','▲','M1 22 12 2 23 22Z M7 11 10 13 12 9 15 13 18 11 M4 22H20'],
 ['volcano','火山','山地','peak','▲','M1 22 8 10Q12 13 16 10L23 22Z M9 17 11 14 13 18 15 16 M9 7 7 3 M12 7V1 M15 7 18 3'],
 ['plateau','高原','山地','landmark','▱','M1 21 5 8H19L23 21 M5 8 8 5H16L19 8 M7 12V17 M17 12V17 M3 21H21'],
 ['cave','洞穴','山地','landmark','∩','M1 21 5 9 10 3 17 5 23 21Z M7 21V15Q12 8 17 15V21 M10 21V17H14V21'],
 ['canyon','峡谷','山地','landmark','⋁','M1 3H8L10 9 8 15 11 22 M23 3H16L14 9 17 15 14 22 M2 8 5 10 M19 9 22 7 M2 16H5 M19 17H22'],
 ['rift','裂谷','山地','landmark','ϟ','M3 2 9 7 6 12 11 17 9 22 M21 2 15 7 18 12 13 17 15 22 M1 2H5 M19 2H23'],
 ['lake','湖泊','水域','landmark','≈','M3 7Q8 1 15 4Q23 4 21 12Q25 19 16 21Q7 24 3 18Q0 14 3 7Z M5 12Q8 10 11 12T18 12 M7 17Q11 15 15 17'],
 ['river','河流','水域','landmark','≈','M7 1Q20 4 12 9Q4 13 13 16Q22 20 15 23 M3 1Q15 5 7 9Q0 14 9 18Q16 21 10 23'],
 ['spring','泉水','水域','landmark','♨','M12 2Q3 11 7 15Q12 19 17 15Q21 11 12 2Z M2 21Q7 17 12 21T23 21'],
 ['waterfall','瀑布','水域','landmark','≋','M2 3H19V17 M8 4V16 M12 4V18 M16 4V16 M2 20Q6 17 10 20T18 20T23 20 M1 23H23'],
 ['swamp','沼泽','水域','landmark','≋','M1 19Q5 16 9 19T17 19T23 19 M2 23H22 M7 17V5 M7 10 3 7 M7 13 11 9 M17 16V2 M17 7 21 4'],
 ['well','水井','水域','landmark','⊙','M5 11V5 M19 11V5 M2 6 12 1 22 6Z M12 6V13 M8 13H16 M3 16Q12 11 21 16V21Q12 25 3 21Z M3 16Q12 21 21 16'],
 ['ruins','遗迹','奇观','ruin','◆','M3 22V9L8 7V22 M16 22V4L21 2V22 M2 12H9 M15 7H22 M1 22H23 M7 5 11 7 14 3'],
 ['gate','传送阵','奇观','landmark','◇','M6 21V9A6 6 0 0 1 18 9V21 M2 21H22 M9 18V10A3 3 0 0 1 15 10V18 M2 8 4 6 2 4 0 6Z M21 12 23 10 21 8 19 10Z'],
 ['shrine','祭坛','奇观','landmark','✧','M3 22V18H21V22 M6 18V14H18V18 M9 14V10H15V14 M12 1 14 5 18 6 14 7 12 11 10 7 6 6 10 5Z'],
 ['danger','危险区域','奇观','landmark','!','M12 2 23 22H1Z M12 8V15 M12 18V19']
 ];
 const catalog=rows.map(([id,label,group,kind,symbol,path])=>({id,label,group,kind,symbol,path})),byId=new Map(catalog.map(i=>[i.id,i])),paths=new Map();
 function svg(id){const i=byId.get(id);return i?`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${i.path}" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>`:'';}
 function paint(ctx,id,x,y,size,color){const i=byId.get(id);if(!i)return false;if(!paths.has(id))paths.set(id,new Path2D(i.path));ctx.save();ctx.translate(x-size/2,y-size/2);ctx.scale(size/24,size/24);ctx.lineCap='round';ctx.lineJoin='round';ctx.strokeStyle='#10202c';ctx.lineWidth=3.7;ctx.stroke(paths.get(id));ctx.strokeStyle=color;ctx.lineWidth=1.8;ctx.stroke(paths.get(id));ctx.restore();return true;}
 function form(form,existing={}){
  existing=existing||{};const q=s=>form.querySelector(s);
  if(!q('#mapMarkerKind'))q('#mapMarkerEntity').closest('label').insertAdjacentHTML('beforebegin',`<label>标记类型<select id="mapMarkerKind">${[['landmark','地点 / 区域'],['city','城市'],['capital','首都'],['port','港口'],['peak','山峰'],['ruin','遗迹']].map(([v,n])=>`<option value="${v}">${n}</option>`).join('')}</select></label><label>自定义符号<input id="mapMarkerSymbol" maxlength="4"></label><label>标记颜色<input id="mapMarkerColor" type="color"></label><label>地点说明<textarea id="mapMarkerDescription" maxlength="4000"></textarea></label><label>注记层级<select id="mapMarkerLabelLevel"><option value="auto">按地点类型</option><option value="global">世界概览即显示</option><option value="regional">区域缩放后显示</option><option value="local">近景才显示</option></select></label>`);
  q('#mapMarkerKind').value=existing.kind||'landmark';q('#mapMarkerSymbol').value=existing.symbol||'●';q('#mapMarkerColor').value=existing.color||'#ffd482';q('#mapMarkerDescription').value=existing.description||'';q('#mapMarkerLabelLevel').value=existing.labelLevel||'auto';
  let icon=byId.has(existing.icon)?existing.icon:'';
  const picker=document.createElement('details');picker.className='map-icon-picker';picker.open=true;
  picker.innerHTML=`<summary>地图图标库 · ${catalog.length}种</summary><label>分类<select id="mapIconGroup"><option value="">全部</option>${[...new Set(catalog.map(i=>i.group))].map(g=>`<option>${g}</option>`).join('')}</select></label><div class="map-icon-grid">${catalog.map(i=>`<button type="button" data-map-icon="${i.id}" title="${i.label}">${svg(i.id)}<span>${i.label}</span></button>`).join('')}</div><div class="toolbar"><span id="mapIconSelection" role="status"></span><button type="button" id="mapIconCustom">使用自定义符号</button></div>`;
  q('#mapMarkerSymbol').closest('label').after(picker);
  function sync(){for(const b of picker.querySelectorAll('[data-map-icon]')){b.setAttribute('aria-pressed',String(b.dataset.mapIcon===icon));b.hidden=!!q('#mapIconGroup').value&&byId.get(b.dataset.mapIcon).group!==q('#mapIconGroup').value;}picker.style.color=q('#mapMarkerColor').value;q('#mapIconSelection').textContent=icon?'已选：'+byId.get(icon).label:'使用自定义符号';}
  picker.querySelectorAll('[data-map-icon]').forEach(b=>b.onclick=()=>{const i=byId.get(b.dataset.mapIcon);icon=i.id;q('#mapMarkerSymbol').value=i.symbol;q('#mapMarkerKind').value=i.kind;sync();});
  q('#mapIconGroup').onchange=sync;q('#mapIconCustom').onclick=()=>{icon='';sync();q('#mapMarkerSymbol').focus();};q('#mapMarkerSymbol').oninput=()=>{icon='';sync();};q('#mapMarkerColor').addEventListener('input',sync);
  q('#mapMarkerKind').onchange=e=>{if(!icon)q('#mapMarkerSymbol').value=({landmark:'●',city:'○',capital:'★',port:'⚓',peak:'▲',ruin:'◆'})[e.target.value];sync();};sync();
  return {read(){return {kind:q('#mapMarkerKind').value,symbol:q('#mapMarkerSymbol').value,color:q('#mapMarkerColor').value,description:q('#mapMarkerDescription').value,labelLevel:q('#mapMarkerLabelLevel').value==='auto'?null:q('#mapMarkerLabelLevel').value,icon:icon||null};}};
 }
 return {catalog,get:id=>byId.get(id),svg,paint,form};
})();
if(typeof module!=='undefined')module.exports=SkimanMapSymbols;
