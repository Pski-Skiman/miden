'use strict';
// Canvas and native tables are sufficient for small author-drawn reference maps and data sheets.
const SkimanResourceViews=(()=>{
 const terrain={
 water:['水域','#38688a','water',.5],
 plain:['平原','#7fa24f','meadow_grass',.7],
 forest:['森林','#4f7a44','moss_ground',.55],
 jungle:['热带雨林','#2f8f5a','jungle_floor',.32],
 conifer:['针叶林','#3f6b63','pine_floor',.32],
 mountain:['山地','#8a8172','stone',.55],
 desert:['沙漠','#d2b26a','sand',.5],
 snow:['雪原','#eef5f7','snow',.45],
 ice:['冰川 / 浮冰','#a8dcec','ice',.45],
 volcanic:['火山 / 下界','#7a3b32','ash_rock',.55],
 swamp:['沼泽','#5a6b45','mud',.45],
 v2_sea:['海洋','#38688a','water',.5],
 v2_seaice:['海冰','#cfe9f2','ice',.45],
 v2_snowfield:['雪原','#eef5f7','snow',.45],
 v2_taiga:['针叶林','#3f6b63','pine_floor',.32],
 v2_steppe:['草原','#93a24f','steppe_grass',.6],
 v2_hills:['丘陵','#6f8a52','hill_grass',.6],
 v2_jungle:['热带雨林','#2f8f5a','jungle_floor',.32],
 v2_plateau:['高原','#9a8f7c','plateau_stone',.5],
 v2_volcanic:['火山 / 下界','#7a3b32','ash_rock',.55],
 v2_beach:['海滩','#d9c58a','sand',.5],
 v2_rift:['裂谷','#78687a','gravel',.5],
 v2_gorge:['峡谷','#9d815d','gravel',.5],
 v2_karst:['岩溶','#91a58a','moss_ground',.45],
 road:['道路','#927658','trail_top',.6],
 floor:['地面','#8c8475','coarse_soil',.5],
 wall:['墙体','#514c52','deep_rock',.5]};
 const copy=value=>JSON.parse(JSON.stringify(value));
 function openMapWindow(scope,path,title,projectRoot){
  const root=String(projectRoot||scope.root||scope.book).replaceAll('\\','/').toLowerCase();
  const name='miden-map-'+encodeURIComponent(JSON.stringify([root,path.replaceAll('\\','/').toLowerCase()]));
  const opened=window.open('',name,'width=1500,height=1000');
  if(!opened)throw Error('浏览器阻止了地图窗口。允许本站打开窗口后再试。');
  if(opened.location.href==='about:blank'){
   opened.location.replace('map-window.html?'+new URLSearchParams({...scope,path,title}));
  }
  opened.focus();
  return {opened:true};
 }
 function mountMap({root,data,symbols,nodes,onChange,onDefinition,onOpen}){
  // 球面图与网格图使用不同绘制逻辑，编辑结果经同一回调交给文档缓冲。
  if(data.layout==='sphere')return SkimanGlobe.mount({root,data,symbols,nodes,onChange,onDefinition,onOpen,terrain});
  let map=copy(data),zoom=map.zoom||1,tool='plain',mode='paint',undo=[],redo=[],stroke=null,last='',changed=false;
  const radius=18,margin=25,hex=map.layout==='hex',centers=[];
  root.innerHTML=`<div class="map-editor local-map-editor"><div class="toolbar"><select id="mapTool" aria-label="绘制地形">${Object.entries(terrain).filter(([k])=>hex?!['floor','wall'].includes(k):true).map(([k,[n]])=>`<option value="${k}">${n}</option>`).join('')}<option value="erase">擦除</option></select><button id="mapPaint" class="selected">画地形</button><button id="mapMark">地点 / 势力标记</button><button id="mapZoomIn">＋</button><button id="mapZoomOut">－</button><button id="mapUndo">撤销</button><button id="mapRedo">重做</button><button id="exportMapPNG">导出图片</button></div><details class="map-help"><summary>绘图说明</summary><p>${hex?'全球六边形示意图':'局部方格示意图'}。空白表示未设计。拖动涂地形，标记可关联实体与另一张地图。</p></details><div class="map-scroll" tabindex="0" aria-label="地图绘图区域"><canvas id="mapCanvas" aria-label="${hex?'全球地图':'局部地图'}"></canvas></div><div id="mapCoordinate" class="file-status">${map.width} × ${map.height} 格</div></div>`;
  const canvas=$('#mapCanvas'),ctx=canvas.getContext('2d');
  const brush=SkimanMedia.terrainBrush(ctx,()=>{if(canvas.isConnected)draw();});
    window.SkimanTerrainTextures?.onReady(()=>{if(canvas.isConnected)draw();});
  $('#mapTool').value=tool;
  for(let y=0;y<map.height;y++)for(let x=0;x<map.width;x++)centers.push({x,y,cx:margin+(hex?Math.sqrt(3)*radius*(x+(y%2)/2):radius*2*x)+radius,cy:margin+(hex?1.5*radius*y:radius*2*y)+radius});
  canvas.width=Math.ceil(Math.max(...centers.map(c=>c.cx))+radius+margin);canvas.height=Math.ceil(Math.max(...centers.map(c=>c.cy))+radius+margin);
  function emit(){onChange(copy(map));}
  function snapshot(){undo.push(copy(map));if(undo.length>30)undo.shift();redo=[];}
  function draw(){
   zoom=map.zoom||1;
   canvas.style.width=canvas.width*zoom+'px';canvas.style.height=canvas.height*zoom+'px';
   ctx.clearRect(0,0,canvas.width,canvas.height);ctx.lineWidth=.7;ctx.font='11px "Microsoft YaHei",sans-serif';
   const trace=(c)=>{if(hex){for(let k=0;k<6;k++){const a=(60*k-30)*Math.PI/180;const x=c.cx+radius*Math.cos(a),y=c.cy+radius*Math.sin(a);k?ctx.lineTo(x,y):ctx.moveTo(x,y);}ctx.closePath();}else ctx.rect(c.cx-radius,c.cy-radius,2*radius,2*radius);};
   const groups=new Map();
   for(const c of centers){const kind=map.tiles[c.x+','+c.y]||'water';if(!groups.has(kind))groups.set(kind,[]);groups.get(kind).push(c);}
   for(const [kind,list] of groups){
     const style=terrain[kind]||terrain.water;
     ctx.beginPath();for(const c of list)trace(c);
     ctx.fillStyle=style[1]||'#262d35';ctx.fill();
     const texture=style[2]?window.SkimanTerrainTextures?.pattern(ctx,style[2],Math.max(1,Math.min(6,(radius*2)/16))):null;
     if(texture){ctx.save();ctx.globalAlpha=.5;ctx.fillStyle=texture;ctx.fill();ctx.restore();}
   }
   ctx.beginPath();for(const c of centers)trace(c);ctx.strokeStyle='#747e8555';ctx.stroke();
   for(const m of map.markers){const c=centers.find(c=>c.x===m.x&&c.y===m.y);if(!c)continue;if(!SkimanMapSymbols.paint(ctx,m.icon,c.cx,c.cy,22,m.color||'#ffdb9c')){ctx.fillStyle=m.color||'#ffdb9c';ctx.font='16px "Microsoft YaHei",sans-serif';ctx.textAlign='center';ctx.fillText(m.symbol||'●',c.cx,c.cy+5);ctx.textAlign='left';}ctx.font='11px "Microsoft YaHei",sans-serif';const label=symbols.find(s=>s.id===m.entityId)?.title||m.label||'标记';ctx.fillStyle='#fff';ctx.strokeStyle='#17191e';ctx.lineWidth=3;ctx.strokeText(label,c.cx+8,c.cy-3);ctx.fillText(label,c.cx+8,c.cy-3);}
  }
  function hit(e){const rect=canvas.getBoundingClientRect(),x=(e.clientX-rect.left)*canvas.width/rect.width,y=(e.clientY-rect.top)*canvas.height/rect.height;let best=null,distance=Infinity;for(const c of centers){const d=(c.cx-x)**2+(c.cy-y)**2;if(d<distance){distance=d;best=c;}}if(!best)return null;
   // Test the drawn cell boundary: a radius threshold includes blank margins
   // around hexagons and excludes the corners of square cells.
   const dx=Math.abs(best.cx-x),dy=Math.abs(best.cy-y);
   return (hex?dx<=Math.sqrt(3)*radius/2&&dy<=radius&&dx+Math.sqrt(3)*dy<=Math.sqrt(3)*radius:dx<=radius&&dy<=radius)?best:null;}
  function paint(c){const key=c.x+','+c.y;if(key===last)return;last=key;if(tool==='erase')delete map.tiles[key];else map.tiles[key]=tool;changed=true;draw();$('#mapCoordinate').textContent=`坐标 ${c.x}, ${c.y} · ${terrain[map.tiles[key]]?.[0]||'未设计'}`;}
  canvas.onpointerdown=e=>{const c=hit(e);if(!c)return;if(mode==='marker'){markerDialog(c);return;}stroke=copy(map);last='';changed=false;canvas.setPointerCapture(e.pointerId);paint(c);};
  canvas.onpointermove=e=>{const c=hit(e);if(stroke&&c)paint(c);};
  canvas.onpointerup=canvas.onpointercancel=()=>{if(stroke&&changed){undo.push(stroke);if(undo.length>30)undo.shift();redo=[];emit();}stroke=null;};
  $('#mapTool').onchange=e=>tool=e.target.value;
  $('#mapPaint').onclick=()=>{mode='paint';$('#mapPaint').classList.add('selected');$('#mapMark').classList.remove('selected');};
  $('#mapMark').onclick=()=>{mode='marker';$('#mapMark').classList.add('selected');$('#mapPaint').classList.remove('selected');};
  function changeZoom(delta){const next=Math.max(.4,Math.min(3,zoom+delta));if(next===zoom)return;snapshot();map.zoom=next;draw();emit();}
  $('#mapZoomIn').onclick=()=>changeZoom(.2);$('#mapZoomOut').onclick=()=>changeZoom(-.2);
  $('#mapUndo').onclick=()=>{if(!undo.length)return;redo.push(copy(map));map=undo.pop();draw();emit();};$('#mapRedo').onclick=()=>{if(!redo.length)return;undo.push(copy(map));map=redo.pop();draw();emit();};
  $('#exportMapPNG').onclick=()=>{const a=document.createElement('a');a.download='地图.png';a.href=canvas.toDataURL('image/png');a.click();};
  function markerDialog(c){const existing=map.markers.find(m=>m.x===c.x&&m.y===c.y),maps=nodes.filter(n=>['world_map','local_map'].includes(n.resourceType));const d=modal('编辑地图标记',`<form id="mapMarkerForm"><p>坐标 ${c.x}, ${c.y}</p><label>标签<input id="mapMarkerLabel" value="${esc(existing?.label||'')}"></label><label>关联人物 / 地点 / 国家 / 派系<select id="mapMarkerEntity"><option value="">不关联实体</option>${symbols.map(s=>`<option value="${esc(s.id)}" ${s.id===existing?.entityId?'selected':''}>${esc(s.title+' · '+s.kind)}</option>`).join('')}</select></label><label>关联地图<select id="mapMarkerLink"><option value="">不关联地图</option>${maps.map(n=>`<option value="${esc(n.docId)}" ${n.docId===existing?.mapId?'selected':''}>${esc(n.path)}</option>`).join('')}</select></label><div class="toolbar"><button class="primary">保存标记</button>${existing?'<button type="button" id="removeMapMarker">删除标记</button>':''}${existing?.mapId?'<button type="button" id="openLinkedMap">打开关联地图</button>':''}${existing?.entityId?'<button type="button" id="openMarkerEntity">查阅定义</button>':''}</div></form>`);
   const markerStyle=SkimanMapSymbols.form($('#mapMarkerForm'),existing);
   $('#mapMarkerForm').onsubmit=e=>{e.preventDefault();snapshot();const marker={...existing,...markerStyle.read(),id:existing?.id||crypto.randomUUID(),x:c.x,y:c.y,label:$('#mapMarkerLabel').value,entityId:$('#mapMarkerEntity').value,mapId:$('#mapMarkerLink').value};if(marker.icon===null)delete marker.icon;if(marker.labelLevel===null)delete marker.labelLevel;map.markers=map.markers.filter(m=>m!==existing);map.markers.push(marker);draw();emit();d.close();};
   if($('#removeMapMarker'))$('#removeMapMarker').onclick=()=>{snapshot();map.markers=map.markers.filter(m=>m!==existing);draw();emit();d.close();};
   if($('#openLinkedMap'))$('#openLinkedMap').onclick=act(async()=>{const target=maps.find(n=>n.docId===existing.mapId);if(!target)return toast('关联地图已失效');d.close();await onOpen(target.path);});
   if($('#openMarkerEntity'))$('#openMarkerEntity').onclick=act(async()=>{d.close();await onDefinition(existing.entityId);});
  }
  draw();
  return {destroy(){brush.destroy();}};
 }
 function mountTable({root,data,onChange}){
  let table=copy(data),undo=[],redo=[],filter='',sortColumn='',sortDirection=1;
  const emit=()=>onChange(copy(table));
  function checkpoint(){undo.push(copy(table));if(undo.length>30)undo.shift();redo=[];}
  function draw(){root.innerHTML=`<div class="sheet-editor"><div class="toolbar"><button id="addTableRow" class="primary">＋ 行</button><button id="addTableColumn">＋ 列</button><button id="tableUndo">撤销</button><button id="tableRedo">重做</button><button id="exportTableCSV">导出 CSV</button><button id="tableConversion">币种换算</button><input id="tableFilter" aria-label="筛选表格" placeholder="筛选行" value="${esc(filter)}"><select id="tableSort" aria-label="表格排序"><option value="">原始顺序</option>${table.columns.map(c=>`<option value="${esc(c.key)}" ${sortColumn===c.key?'selected':''}>${esc(c.label)}</option>`).join('')}</select><button id="tableDirection">${sortDirection===1?'升序':'降序'}</button></div><p class="muted">未知数值请留空，零值填 0。</p><div class="catalog-table"><table><thead><tr>${table.columns.map((c,i)=>`<th><input data-column="${i}" value="${esc(c.label)}" aria-label="列标题 ${esc(c.label)}"></th>`).join('')}<th>操作</th></tr></thead><tbody>${table.rows.map((r,i)=>({r,i})).filter(({r})=>!filter||table.columns.some(c=>String(r[c.key]??'').toLowerCase().includes(filter.toLowerCase()))).sort((a,b)=>{if(!sortColumn)return a.i-b.i;const col=table.columns.find(c=>c.key===sortColumn),x=a.r[sortColumn],y=b.r[sortColumn];if(x===''||x==null)return y===''||y==null?0:1;if(y===''||y==null)return -1;return sortDirection*(col.type==='number'?Number(x)-Number(y):String(x).localeCompare(String(y),'zh-Hans-CN',{numeric:true}));}).map(({r,i})=>`<tr>${table.columns.map((c,j)=>`<td><input data-cell="${i}:${j}" ${c.type==='number'?'type="number" step="any"':''} value="${esc(r[c.key]??'')}" aria-label="第${i+1}行 ${esc(c.label)}"></td>`).join('')}<td><button data-delete-row="${i}">删除</button></td></tr>`).join('')}</tbody></table></div></div>`;
   $('#tableFilter').oninput=e=>{filter=e.target.value;const cursor=e.target.selectionStart;draw();$('#tableFilter').focus();$('#tableFilter').setSelectionRange(cursor,cursor);};$('#tableSort').onchange=e=>{sortColumn=e.target.value;draw();};$('#tableDirection').onclick=()=>{sortDirection*=-1;draw();};
   $$('[data-cell]').forEach(el=>{el.onfocus=()=>el.dataset.checkpoint='';el.oninput=()=>{const[i,j]=el.dataset.cell.split(':').map(Number),c=table.columns[j];if(!el.dataset.checkpoint){checkpoint();el.dataset.checkpoint='1';}if(c.type==='number'&&(el.validity.badInput||el.value!==''&&!Number.isFinite(Number(el.value)))){el.setCustomValidity('请输入有效数字，未知时留空');el.reportValidity();return;}el.setCustomValidity('');table.rows[i][c.key]=c.type==='number'&&el.value!==''?Number(el.value):el.value;emit();};});
   $$('[data-column]').forEach(el=>el.oninput=()=>{checkpoint();table.columns[+el.dataset.column].label=el.value;emit();});
   $$('[data-delete-row]').forEach(el=>el.onclick=()=>{checkpoint();table.rows.splice(+el.dataset.deleteRow,1);draw();emit();});
   $('#addTableRow').onclick=()=>{checkpoint();table.rows.push(Object.fromEntries(table.columns.map(c=>[c.key,''])));draw();emit();};
   $('#addTableColumn').onclick=()=>{const d=modal('添加表格列','<form id="columnForm"><label>列名称<input id="columnLabel" required></label><label>数据类型<select id="columnType"><option value="text">文字</option><option value="number">数字</option></select></label><button class="primary">添加列</button></form>');$('#columnForm').onsubmit=e=>{e.preventDefault();checkpoint();table.columns.push({key:'c'+crypto.randomUUID().replaceAll('-',''),label:$('#columnLabel').value,type:$('#columnType').value});draw();emit();d.close();};};
   $('#tableUndo').onclick=()=>{if(undo.length){redo.push(copy(table));table=undo.pop();draw();emit();}};$('#tableRedo').onclick=()=>{if(redo.length){undo.push(copy(table));table=redo.pop();draw();emit();}};
   $('#exportTableCSV').onclick=()=>{const cell=v=>'"'+String(v??'').replaceAll('"','""')+'"';download('经济体系.csv','\ufeff'+[table.columns.map(c=>cell(c.label)).join(','),...table.rows.map(r=>table.columns.map(c=>cell(r[c.key])).join(','))].join('\r\n'),'text/csv');};
   $('#tableConversion').onclick=()=>{const currencies=table.rows.filter(r=>['币种','货币'].includes(r.kind)&&typeof r.rate==='number'&&r.rate>0);if(currencies.length<2)return toast('先填写至少两种币种及其相对于同一基准的正倍率');const options=currencies.map((r,i)=>`<option value="${i}">${esc(r.name+' · '+r.status)}</option>`).join('');modal('按表中倍率换算',`<label>金额<input id="exchangeAmount" type="number" value="1" step="any"></label><label>原币种<select id="exchangeFrom">${options}</select></label><label>目标币种<select id="exchangeTo">${options}</select></label><p id="exchangeResult"></p><small>按表中倍率换算。</small>`);$('#exchangeTo').selectedIndex=1;const calc=()=>{const amount=Number($('#exchangeAmount').value),from=currencies[+$('#exchangeFrom').value],to=currencies[+$('#exchangeTo').value];$('#exchangeResult').textContent=Number.isFinite(amount)?`${amount} ${from.name} ≈ ${Number((amount*from.rate/to.rate).toPrecision(10))} ${to.name}`:'请输入有效金额';};for(const id of ['exchangeAmount','exchangeFrom','exchangeTo'])$('#'+id).oninput=calc;calc();};
  }
  draw();
 }
 return {mountMap,mountTable,openMapWindow};
})();
