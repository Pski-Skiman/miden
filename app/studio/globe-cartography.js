'use strict';
// Geographic overlays are independent of the stable, coarse terrain-cell IDs.
const SkimanCartography=(()=>{
 const rad=Math.PI/180,clamp=x=>Math.max(-1,Math.min(1,x));
 const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0),unit=a=>{const n=Math.hypot(...a);return a.map(v=>v/n);};
 const vector=([lon,lat])=>[Math.sin(lon*rad)*Math.cos(lat*rad),Math.sin(lat*rad),Math.cos(lon*rad)*Math.cos(lat*rad)];
 function arc(a,b,t){const angle=Math.acos(clamp(dot(a,b)));if(angle<1e-8)return a;if(Math.PI-angle<1e-6){const axis=unit(Math.abs(a[1])<.8?[-a[2],0,a[0]]:[0,-a[2],a[1]]);return a.map((v,i)=>v*Math.cos(Math.PI*t)+axis[i]*Math.sin(Math.PI*t));}return a.map((v,i)=>(v*Math.sin((1-t)*angle)+b[i]*Math.sin(t*angle))/Math.sin(angle));}
 const angle=(a,b)=>Math.acos(clamp(dot(vector(a),vector(b))));
 function sample(points,closed=false){const out=[];for(let i=0;i<points.length-(closed?0:1);i++){const a=vector(points[i]),b=vector(points[(i+1)%points.length]),steps=Math.max(1,Math.ceil(Math.acos(clamp(dot(a,b)))/(2*rad)));for(let j=0;j<steps;j++)out.push(arc(a,b,j/steps));}if(!closed&&points.length)out.push(vector(points.at(-1)));return out;}
 function contains(points,[lon,lat]){const origin=points[0][0],unwrap=x=>origin+((x-origin+540)%360)-180;let yes=false;lon=unwrap(lon);for(let i=0,j=points.length-1;i<points.length;j=i++){const [x,y]=points[i],[xx,yy]=points[j],a=unwrap(x),b=unwrap(xx);if((y>lat)!==(yy>lat)&&lon<(b-a)*(lat-y)/(yy-y)+a)yes=!yes;}return yes;}
 const defaults=()=>({version:1,radiusKm:null,radiusBasis:'unset',regions:[],lines:[],layers:{political:true,rivers:true,roads:true,labels:true,grid:false,graticule:true,physical:true,biomes:false,development:false,transport:false}});
 function mount({root,canvas,getCells,terrain,getMap,rotate,project,radius,snapshot,emit,draw,activate,worldPoint,locate,symbols,nodes,onDefinition,onOpen,onEditMarker,startRegion,startLine}){
  const ctx=canvas.getContext('2d'),q=s=>root.querySelector(s),copy=x=>JSON.parse(JSON.stringify(x));
  const map=getMap();map.cartography={...defaults(),...map.cartography,layers:{...defaults().layers,...map.cartography?.layers}};
  const state=()=>getMap().cartography;
  const labelScale=()=>Math.min(1.8,Math.max(1,960/Math.max(1,canvas.clientWidth)));
  let draft=null,measurement=[],mode='rotate',selected='',occupied=[],drawnNames=new Set(),lineHits=[],markerHits=[],inspection=null,allLabels=false,labelCount=0;
  const panel=document.createElement('div');panel.className='cartography-controls';
  panel.innerHTML=`<div class="toolbar map-layers"><strong>图层</strong>${[['political','政区 / 国界'],['rivers','河流'],['roads','道路'],['labels','注记'],['grid','地块网格'],['graticule','经纬网'],['physical','特殊地形'],['biomes','生态群系'],['development','开发区'],['transport','魔法交通']].map(([k,n])=>`<label><input type="checkbox" data-map-layer="${k}"> ${n}</label>`).join('')}<button id="mapMeasure">两点测距</button></div><div class="toolbar"><select id="mapFeatureSelect" aria-label="选择国家或地理线"></select><button id="mapNewFeature">＋ 地理要素</button><button id="mapEditFeature">属性 / 重画</button><button id="mapLocateFeature">定位</button><button id="mapFeatureDefinition">查阅定义</button><button id="mapDeleteFeature">删除要素</button></div><div id="mapDrawing" hidden><span id="mapDrawingStatus"></span><button id="mapFinishFeature">完成绘制</button><button id="mapRemoveVertex">撤回一点</button><button id="mapCancelFeature">取消</button></div><div class="toolbar map-scale-config"><label>世界半径 <input id="mapRadiusKm" type="number" min="1" max="1000000" placeholder="未设定" aria-label="世界半径（公里）"> km</label><span id="mapScaleBasis" class="muted"></span><span id="mapDistance" role="status"></span></div>`;
  panel.querySelector('.map-layers').insertAdjacentHTML('beforeend','<button id="mapTerrainStyle">地形类型 / 配色</button>');
  const legend=document.createElement('details');legend.className='map-full-legend';legend.innerHTML='<summary>完整图例与当前配色</summary><div id="mapFullLegend"></div>';root.querySelector('.map-scroll').after(legend);
  root.querySelector('.map-scroll').before(panel);
  panel.querySelector('.map-layers').insertAdjacentHTML('beforeend','<label><input id="mapAllLabels" type="checkbox"> 近景级注记始终显示</label><span id="mapDetailLevel" class="muted"></span>');
  const stage=document.createElement('div');stage.className='map-stage';const scroll=root.querySelector('.map-scroll');scroll.before(stage);stage.append(scroll);
  const details=document.createElement('aside');details.className='map-selection';details.id='mapSelection';details.hidden=true;details.setAttribute('aria-label','地图选中资料');stage.append(details);
  const layerNames={political:'政区 / 国界',rivers:'河流',roads:'道路',physical:'特殊地形',biomes:'生态群系',development:'开发区',transport:'魔法交通'};
  const featureLayer=f=>f.layer||({region:'political',border:'political',river:'rivers',road:'roads'})[f.kind];
  const locked=f=>state().locks?.[typeof f==='string'?f:featureLayer(f)]===true;
  function canEdit(f){if(!locked(f))return true;toast('该地理图层已锁定，请先解锁');return false;}
  const lockPanel=document.createElement('div');lockPanel.className='toolbar map-layer-locks';
  lockPanel.innerHTML='<strong>编辑锁</strong>'+Object.entries(layerNames).map(([id,name])=>`<label><input type="checkbox" data-map-lock="${id}">锁定 ${name}</label>`).join('');
  panel.querySelector('.map-layers').after(lockPanel);
  const visible=f=>state().layers[featureLayer(f)]!==false;
  const features=()=>[...state().regions,...state().lines],find=()=>features().find(f=>f.id===selected);
  const terrainInfo=id=>state().terrainStyles?.[id]?[state().terrainStyles[id].label,state().terrainStyles[id].color]:terrain[id]||['未设计','#344352'];
  const terrainEntries=()=>Object.keys({...terrain,...state().terrainStyles}).filter(k=>!['floor','wall'].includes(k)).map(id=>[id,terrainInfo(id)]);
  function legendEntries(){return [...terrainEntries().map(([id,[name,color]])=>({name,color,symbol:'■'})),...state().regions.map(f=>({name:f.label+(f.status==='draft'?' · 范围草稿':' · 范围定稿'),color:f.color||'#f6b674',symbol:f.style==='dotted'?'┅':f.style==='dashed'||!f.style&&f.status==='draft'?'┄':'━'})),...state().lines.map(f=>({name:f.label+' · '+(f.category||({river:'河流',road:'道路',border:'界线'})[f.kind]),color:f.color||'#59c9ff',symbol:f.style==='dotted'?'┅':f.style==='dashed'?'┄':'━'})),...getMap().markers.map(m=>({name:m.label||'地点标记',color:m.color||'#ffd482',symbol:m.symbol||'●',icon:m.icon}))];}
  function sync(){
   for(const el of panel.querySelectorAll('[data-map-lock]'))el.checked=!!state().locks?.[el.dataset.mapLock];
   for(const el of panel.querySelectorAll('[data-map-layer]'))el.checked=state().layers[el.dataset.mapLayer];
   q('#mapFeatureSelect').innerHTML='<option value="">选择国家范围 / 河流 / 道路</option>'+features().map(f=>`<option value="${esc(f.id)}">${esc(f.category||({region:'范围',river:'河流',road:'道路',border:'国界'})[f.kind])} · ${esc(f.label)}${f.status==='draft'?'（草稿）':''}</option>`).join('');
   q('#mapFeatureSelect').value=selected;q('#mapRadiusKm').value=state().radiusKm??'';
   q('#mapScaleBasis').textContent=state().radiusKm==null?'半径未定，仅显示角距离':state().radiusBasis==='reference'?'地球尺度参考值，可修改；不是正式世界数值':state().radiusBasis==='volume-estimate'?'按地球体积75%估算，可修改':'按自定义世界半径计算';
   const tool=q('#mapTool'),value=tool.value;tool.innerHTML=terrainEntries().map(([id,[name]])=>`<option value="${esc(id)}">${esc(name)}</option>`).join('')+'<option value="erase">擦除</option>';tool.value=value||'plain';
   q('#mapFullLegend').innerHTML=legendEntries().map(e=>`<span><b style="color:${/^#[0-9a-f]{6}$/i.test(e.color)?e.color:'#e9e5d8'}">${SkimanMapSymbols.svg(e.icon)||esc(e.symbol)}</b> ${esc(e.name)}</span>`).join('');
   updateDistance();
   renderDetails();
  }
  const change=fn=>{snapshot();fn();sync();draw();emit();};
  panel.querySelectorAll('[data-map-layer]').forEach(el=>el.onchange=()=>change(()=>{state().layers[el.dataset.mapLayer]=el.checked;}));
  panel.querySelectorAll('[data-map-lock]').forEach(el=>el.onchange=()=>change(()=>{(state().locks||={})[el.dataset.mapLock]=el.checked;}));
  q('#mapFeatureSelect').onchange=e=>{selected=e.target.value;inspection=selected?{kind:'feature',id:selected}:null;renderDetails();draw();};
  q('#mapAllLabels').onchange=e=>{allLabels=e.target.checked;draw();};
  q('#mapRadiusKm').onchange=()=>{const raw=q('#mapRadiusKm').value,n=raw===''?null:Number(raw);if(n!==null&&(!Number.isFinite(n)||n<1||n>1e6)){sync();return toast('世界半径应为1至1000000公里');}change(()=>{state().radiusKm=n;state().radiusBasis=n===null?'unset':'custom';});updateDistance();};
  q('#mapTerrainStyle').onclick=()=>{
   const dialog=modal('编辑地形类型与配色',`<form id="terrainStyleForm"><label>类型<select id="terrainStyleType">${terrainEntries().map(([id,[name]])=>`<option value="${esc(id)}">${esc(name)}</option>`).join('')}<option value="__new__">＋ 新建地形类型</option></select></label><label>显示名称<input id="terrainStyleLabel" required maxlength="40"></label><label>颜色<input id="terrainStyleColor" type="color"></label><p>只改变本张地图的类型与图例，不伪造海拔或水深数值；已有地块身份保持。</p><button class="primary">保存类型与配色</button></form>`);
   const type=document.querySelector('#terrainStyleType'),name=document.querySelector('#terrainStyleLabel'),color=document.querySelector('#terrainStyleColor');type.value=q('#mapTool').value==='erase'?'plain':q('#mapTool').value;
   const fields=()=>{const info=type.value==='__new__'?['新地形','#73885c']:terrainInfo(type.value);name.value=info[0];color.value=info[1];};type.onchange=fields;fields();
   document.querySelector('#terrainStyleForm').onsubmit=e=>{e.preventDefault();const id=type.value==='__new__'?'custom_'+crypto.randomUUID().replaceAll('-','').slice(0,12):type.value;if(Object.keys(state().terrainStyles||{}).length>=64&&!state().terrainStyles?.[id])return toast('每张地图最多64项地形样式');change(()=>{(state().terrainStyles||={})[id]={label:name.value.trim(),color:color.value};});q('#mapTool').value=id;q('#mapTool').dispatchEvent(new Event('change'));dialog.close();};
  };
  function form(existing){
   if(existing&&!canEdit(existing))return;
   const f=existing||{kind:'river',label:'',status:'draft',entityId:'',color:'#59c9ff',style:'solid',width:2.5,points:[]};
   const dialog=modal(existing?'编辑地理要素':'新建地理要素',`<form id="cartographyForm"><label>类型<select id="featureKind">${[['region','国家 / 地区范围'],['river','河流（从上游到下游）'],['road','道路'],['border','独立国界线']].map(([v,n])=>`<option value="${v}" ${v===f.kind?'selected':''}>${n}</option>`).join('')}</select></label><label>名称<input id="featureLabel" required maxlength="80" value="${esc(f.label)}"></label><label>状态<select id="featureStatus"><option value="draft" ${f.status==='draft'?'selected':''}>草稿</option><option value="confirmed" ${f.status==='confirmed'?'selected':''}>定稿</option></select></label><label>关联定义<select id="featureEntity"><option value="">不关联</option>${symbols.map(s=>`<option value="${esc(s.id)}" ${s.id===f.entityId?'selected':''}>${esc(s.title)}</option>`).join('')}</select></label><label>范围颜色<input id="featureColor" type="color" value="${esc(f.color||'#dc9c65')}"></label><label>线宽<input id="featureWidth" type="number" min="0.5" max="10" step="0.5" value="${f.width||2.5}"></label><p>国家范围至少3点；线至少2点。绘制时按顺序点击球面，Shift拖动或按住中键可旋转后继续描点；Enter完成、Backspace撤回、Esc取消。</p><button class="primary">${existing?'保存属性':'开始在球面绘制'}</button>${existing?'<button id="featureRedraw" type="button">重新绘制位置</button>':''}</form>`);
   document.querySelector('#featureColor').closest('label').firstChild.textContent='要素颜色';document.querySelector('#featureWidth').closest('label').insertAdjacentHTML('afterend','<label>线型<select id="featureStyle"><option value="solid">实线</option><option value="dashed">虚线</option><option value="dotted">点线</option></select></label>');document.querySelector('#featureStyle').value=f.style||'solid';
   document.querySelector('#featureKind').onchange=e=>{document.querySelector('#featureColor').value=({river:'#59c9ff',road:'#ee9b68',border:'#f6b674',region:'#dc9c65'})[e.target.value];document.querySelector('#featureStyle').value=['region','border'].includes(e.target.value)&&document.querySelector('#featureStatus').value==='draft'?'dashed':'solid';};
   document.querySelector('#featureStatus').onchange=()=>{if(['region','border'].includes(document.querySelector('#featureKind').value))document.querySelector('#featureStyle').value=document.querySelector('#featureStatus').value==='draft'?'dashed':'solid';};
   document.querySelector('#featureWidth').closest('label').insertAdjacentHTML('afterend',`<label>所属图层<select id="featureLayer">${Object.entries(layerNames).map(([id,name])=>`<option value="${id}">${name}</option>`).join('')}</select></label><label>分类<input id="featureCategory" maxlength="40" value="${esc(f.category||'')}"></label><label>说明 / 成因 / 管理规则<textarea id="featureDescription" maxlength="4000">${esc(f.description||'')}</textarea></label><label><input id="featureFillOnly" type="checkbox" ${f.fillOnly?'checked':''}> 范围仅着色，边界由独立界线表示</label>`);document.querySelector('#featureLayer').value=featureLayer(f);
   const read=()=>({...copy(f),id:f.id||crypto.randomUUID(),kind:document.querySelector('#featureKind').value,layer:document.querySelector('#featureLayer').value,category:document.querySelector('#featureCategory').value.trim(),description:document.querySelector('#featureDescription').value,fillOnly:document.querySelector('#featureFillOnly').checked,label:document.querySelector('#featureLabel').value.trim(),status:document.querySelector('#featureStatus').value,entityId:document.querySelector('#featureEntity').value,color:document.querySelector('#featureColor').value,style:document.querySelector('#featureStyle').value,width:Number(document.querySelector('#featureWidth').value)});
   document.querySelector('#cartographyForm').onsubmit=e=>{e.preventDefault();const next=read();if(!next.label||!canEdit(next)||(existing&&!canEdit(existing)))return;
    if(!existing&&next.kind==='region'&&typeof startRegion==='function'){dialog.close();startRegion(next.label);return;}
    if(!existing&&next.kind!=='region'&&typeof startLine==='function'){dialog.close();startLine(next.kind,next.label,next);return;}
    if(existing&&next.points.length>=(next.kind==='region'?3:2)){change(()=>put(next));}else{if(existing)next.points=[];begin(next);}dialog.close();};
   if(existing)document.querySelector('#featureRedraw').onclick=()=>{const next=read();if(!next.label||!canEdit(next)||!canEdit(existing))return;next.points=[];begin(next);dialog.close();};
  }
  function put(next){state().regions=state().regions.filter(f=>f.id!==next.id);state().lines=state().lines.filter(f=>f.id!==next.id);(next.kind==='region'?state().regions:state().lines).push(next);selected=next.id;inspection={kind:'feature',id:next.id};}
  function begin(feature){if(!canEdit(feature))return;draft=feature;measurement=[];activate('feature');q('#mapDrawing').hidden=false;drawingStatus();canvas.focus();draw();}
  function drawingStatus(){if(draft)q('#mapDrawingStatus').textContent=`正在绘制 ${draft.label} · ${draft.points.length} 点 · Shift拖动可旋转继续`;} 
  function cancel(){draft=null;q('#mapDrawing').hidden=true;activate('rotate');draw();}
  function finish(){if(!draft||!canEdit(draft))return;const min=draft.kind==='region'?3:2;if(draft.points.length<min)return toast(`至少需要${min}个点`);const next=copy(draft);change(()=>put(next));cancel();}
  q('#mapNewFeature').onclick=()=>form();q('#mapEditFeature').onclick=()=>{const f=find();if(f)form(f);else toast('先选择地理要素');};
  q('#mapFinishFeature').onclick=finish;q('#mapCancelFeature').onclick=cancel;q('#mapRemoveVertex').onclick=()=>{draft?.points.pop();drawingStatus();draw();};
  function selectFeature(id){selected=id||'';inspection=selected?{kind:'feature',id:selected}:null;sync();renderDetails();draw();}
  function deleteSelected(){const f=find();if(!f)return false;if(!canEdit(f))return true;change(()=>{state().regions=state().regions.filter(x=>x!==f);state().lines=state().lines.filter(x=>x!==f);selected='';inspection=null;});return true;}
  function selectAt(lon,lat){
   const p=[Number(lon),Number(lat)];
   const region=state().regions.find(f=>visible(f)&&contains(f.points,p));
   if(region){selectFeature(region.id);return true;}
   let best=null,bestDistance=Infinity;
   for(const f of state().lines){
    if(!visible(f))continue;
    const pts=sample(f.points);
    for(let i=1;i<pts.length;i++){
     const [ax,ay]=pts[i-1],[bx,by]=pts[i];
     const dx=bx-ax,dy=by-ay,length=dx*dx+dy*dy;
     const k=length?Math.max(0,Math.min(1,((p[0]-ax)*dx+(p[1]-ay)*dy)/length)):0;
     const distance=Math.hypot(p[0]-(ax+dx*k),p[1]-(ay+dy*k));
     if(distance<bestDistance){bestDistance=distance;best=f;}
    }
   }
   const tolerance=Math.max(.9,6/Math.max(1,(getMap().camera?.zoom||1)));
   if(best&&bestDistance<tolerance){selectFeature(best.id);return true;}
   return false;
  }
  q('#mapDeleteFeature').onclick=()=>{if(!deleteSelected())toast('先选择地理要素');};
  q('#mapLocateFeature').onclick=()=>{const f=find();if(f){const p=f.points[Math.floor(f.points.length/2)];locate(...p);}else toast('先选择地理要素');};
  q('#mapFeatureDefinition').onclick=act(async()=>{const f=find();if(f?.entityId)await onDefinition(f.entityId);else toast('所选要素没有关联定义');});
  function measureAt(lon,lat){if(mode!=='measure')return false;measurement.push([Number(lon),Number(lat)]);while(measurement.length>2)measurement.shift();updateDistance();draw();return true;}
  q('#mapMeasure').onclick=()=>{measurement=[];activate('measure');q('#mapDistance').textContent='在球面点击起点与终点';draw();};
  function updateDistance(){if(measurement.length!==2)return;const a=angle(...measurement),length=state().radiusKm==null?`${(a/rad).toFixed(2)}°`:`约 ${(a*state().radiusKm).toLocaleString('zh-CN',{maximumFractionDigits:0})} km`;q('#mapDistance').textContent='球面最短距离：'+length+(state().radiusBasis==='reference'?'（参考尺度）':'');}
  function down(event){if(mode!=='feature'&&mode!=='measure')return false;const p=worldPoint(event);if(!p)return true;if(mode==='feature'&&draft){if(draft.points.length>=2000){toast('单个要素最多2000个点');return true;}draft.points.push(p);drawingStatus();}else if(mode==='measure'){if(measurement.length===2)measurement=[];measurement.push(p);updateDistance();}draw();return true;}
  function onMode(next){mode=next;q('#mapMeasure').classList.toggle('selected',next==='measure');if(next!=='feature'){draft=null;q('#mapDrawing').hidden=true;}renderDetails();}
  function key(event){if(event.key==='Escape'&&(draft||mode==='measure')){event.preventDefault();measurement=[];q('#mapDistance').textContent='';cancel();return true;}if(!draft)return false;if(event.key==='Enter'){event.preventDefault();finish();return true;}if(event.key==='Backspace'){event.preventDefault();draft.points.pop();drawingStatus();draw();return true;}return false;}
  function segments(points){const result=[];let line=[];for(let i=0;i<points.length;i++){const a=rotate(points[i]);if(i){const b=rotate(points[i-1]);if((a[2]>=0)!==(b[2]>=0)){const t=b[2]/(b[2]-a[2]),edge=project(b.map((v,j)=>v+(a[j]-v)*t));if(b[2]>=0){line.push(edge);result.push(line);line=[];}else line.push(edge);}}if(a[2]>=0)line.push(project(a));}if(line.length>1)result.push(line);return result;}
  const kindName=kind=>({region:'国家 / 地区范围',river:'河流',road:'道路',border:'独立界线',landmark:'地点 / 区域',city:'城市',capital:'首都',port:'港口',peak:'山峰',ruin:'遗迹'})[kind]||'地点';
  const coordinate=p=>`${Math.abs(p[1]).toFixed(2)}°${p[1]<0?'S':'N'} · ${Math.abs(p[0]).toFixed(2)}°${p[0]<0?'W':'E'}`;
  const cellPoint=c=>[Math.atan2(c.center[0],c.center[2])/rad,Math.asin(c.center[1])/rad];
  function chooseFeature(id){selected=id;inspection={kind:'feature',id};q('#mapFeatureSelect').value=id;renderDetails();draw();}
  function renderDetails(){
   let title='',body='',entity='',linkedMap='',markerCell=null,feature=null;
   if(inspection?.kind==='feature'){
    feature=features().find(f=>f.id===inspection.id);
    if(feature){title=feature.label;entity=feature.entityId;body=`<p>${esc(kindName(feature.kind))} · ${feature.status==='draft'?'草稿':'定稿'}</p>`;
     if(feature.kind!=='region'){const a=feature.points.slice(1).reduce((sum,p,i)=>sum+angle(feature.points[i],p),0);body+=`<p>沿绘制线：${state().radiusKm==null?(a/rad).toFixed(2)+'°':'约 '+Math.round(a*state().radiusKm).toLocaleString()+' km'}</p><p class="muted">按当前点列估算，不是旅行里程。</p>`;}
    }
   }else if(inspection){
    const c=getCells()[inspection.cell],marker=inspection.kind==='marker'?getMap().markers.find(m=>m.x===c?.x&&m.y===c?.y):null;
    if(c){const p=inspection.point||cellPoint(c);title=marker?.label||`地块 #${c.id}`;entity=marker?.entityId;linkedMap=marker?.mapId;markerCell=marker?c:null;
     body=`<p>${marker?esc(kindName(marker.kind||'landmark'))+' · ':''}${esc(terrainInfo(getMap().tiles[c.x+','+c.y])[0])}</p><p>${esc(coordinate(p))}${marker?'（地块中心）':''}</p>`;
     if(marker?.description)body+=`<p>${esc(marker.description)}</p>`;
     if(!['water','v2_seaice'].includes(getMap().tiles[c.x+','+c.y])){const regions=state().regions.filter(f=>visible(f)&&contains(f.points,p));if(regions.length)body+='<div class="map-selection-regions">'+regions.map(f=>`<button data-inspect-region="${esc(f.id)}">${esc(f.label)}${f.status==='draft'?'（草稿）':''}</button>`).join('')+'</div>';}
    }
   }
   if(feature?.description)body+=`<p>${esc(feature.description)}</p>`;
   details.hidden=!title||!['rotate','select'].includes(mode);if(!title){details.innerHTML='';return;}
   details.innerHTML=`<div class="map-selection-heading"><strong>${esc(title)}</strong><button id="mapCloseSelection" aria-label="收起地图资料">×</button></div>${body}<div class="toolbar">${feature?'<button id="mapInspectEdit">编辑要素</button>':''}${markerCell?'<button id="mapInspectMarker">编辑地点</button>':''}${entity?'<button id="mapInspectDefinition">查阅设定</button>':''}${linkedMap?'<button id="mapInspectLinkedMap">打开关联地图</button>':''}</div>`;
   details.querySelector('#mapCloseSelection').onclick=()=>{inspection=null;selected='';q('#mapFeatureSelect').value='';renderDetails();draw();};
   details.querySelectorAll('[data-inspect-region]').forEach(b=>b.onclick=()=>chooseFeature(b.dataset.inspectRegion));
   if(feature)details.querySelector('#mapInspectEdit').onclick=()=>form(feature);
   if(markerCell)details.querySelector('#mapInspectMarker').onclick=()=>onEditMarker(markerCell);
   if(entity)details.querySelector('#mapInspectDefinition').onclick=act(async()=>onDefinition(entity));
   if(linkedMap)details.querySelector('#mapInspectLinkedMap').onclick=act(async()=>{const node=nodes.find(n=>n.docId===linkedMap&&['world_map','local_map'].includes(n.resourceType));if(node)await onOpen(node.path);else toast('关联地图已失效');});
  }
  function inspect(event,c){
   const point=worldPoint(event);if(!point)return;const rect=canvas.getBoundingClientRect(),p=[(event.clientX-rect.left)*960/rect.width,(event.clientY-rect.top)*680/rect.height],tolerance=8*960/rect.width;
   const marker=markerHits.find(m=>Math.hypot(m.p[0]-p[0],m.p[1]-p[1])<tolerance+5);
   if(marker){selected='';inspection={kind:'marker',cell:marker.cell};}
   else{let nearest=null,best=tolerance;for(const hit of lineHits){if(hit.landOnly&&getMap().tiles[c.x+','+c.y]==='water')continue;for(const part of hit.parts)for(let i=1;i<part.length;i++){const a=part[i-1],b=part[i],dx=b[0]-a[0],dy=b[1]-a[1],t=Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/(dx*dx+dy*dy||1))),d=Math.hypot(p[0]-a[0]-t*dx,p[1]-a[1]-t*dy);if(d<best){best=d;nearest=hit.id;}}}
    if(nearest)return chooseFeature(nearest);selected='';inspection={kind:'cell',cell:c.id,point};
   }
   q('#mapFeatureSelect').value=selected;renderDetails();draw();
  }
  function showLabel(level){return allLabels||(getMap().camera?.zoom||1)>=({global:0,regional:1.4,local:2.1})[level];}
  function polygon(points){const rotated=sample(points,true).map(rotate),out=[];for(let i=0;i<rotated.length;i++){const a=rotated[i],b=rotated[(i+1)%rotated.length];if(a[2]>=0)out.push(project(a));if((a[2]>=0)!==(b[2]>=0)){const t=a[2]/(a[2]-b[2]);out.push(project(a.map((v,j)=>v+(b[j]-v)*t)));}}return out;}
  function path(points,closed=false){ctx.beginPath();points.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));if(closed)ctx.closePath();}
  /* 统一文字放置：带描边、居中排版；先做占位冲突检查，放不下就不画，避免压字。 */
  function placeText(text,b,color){
   if(occupied.some(a=>b.x<a.x+a.w+2&&b.x+b.w+2>a.x&&b.y<a.y+a.h+2&&b.y+b.h+2>a.y))return false;
   occupied.push(b);drawnNames.add(text);labelCount++;
   ctx.save();ctx.textAlign='center';ctx.textBaseline='middle';ctx.lineWidth=3;ctx.strokeStyle='#101923';
   const cx=b.x+b.w/2,cy=b.y+b.h/2;ctx.strokeText(text,cx,cy);ctx.fillStyle=color;ctx.fillText(text,cx,cy);ctx.restore();
   return true;
  }
  /* 点位名：一律在点位正上方居中；上方出画布才退到下方，都放不下就不画。 */
  function labelAbove(text,p,color='#f5f0df'){
   if(!state().layers.labels||p[2]<.05||drawnNames.has(text))return;
   const [x,y]=project(p),w=ctx.measureText(text).width+12,h=18*labelScale(),gap=11*labelScale();
   for(const dy of [-h-gap,gap]){
    const b={x:x-w/2,y:y+dy,w,h};
    if(b.x<6||b.x+w>954||b.y<4||b.y+h>612)continue;
    if(placeText(text,b,color))return;
   }
  }
  /* 区域名：落在范围中心；中心被占时只上下微调，不左右乱跳。 */
  function labelCenter(text,p,color='#f5f0df'){
   if(!state().layers.labels||p[2]<.05||drawnNames.has(text))return;
   const [x,y]=project(p),w=ctx.measureText(text).width+14,h=18*labelScale(),step=h*1.1;
   for(const dy of [0,-step,step,-step*2,step*2]){
    const b={x:x-w/2,y:y-h/2+dy,w,h};
    if(b.x<6||b.x+w>954||b.y<4||b.y+h>612)continue;
    if(placeText(text,b,color))return;
   }
  }
  function line(feature,temporary=false){
   const river=feature.kind==='river',parts=segments(sample(feature.points));if(!parts.length)return false;
   ctx.save();ctx.lineCap='round';ctx.lineJoin='round';ctx.setLineDash(feature.style==='dotted'?[1,5]:feature.style==='dashed'||!feature.style&&feature.kind==='border'&&feature.status==='draft'?[6,5]:[]);
   const color=temporary?'#ffe18a':feature.color||(river?'#59c9ff':feature.kind==='road'?'#ee9b68':'#f7d7ad'),base=(feature.width||2.5)*Math.min(1.8,Math.sqrt(getMap().camera?.zoom||1));
   // Finish the entire dark casing before the color pass, avoiding dark beads at joins.
   for(const points of parts)for(const casing of [true,false]){let distance=0;for(let i=1;i<points.length;i++){const width=base*(river ? .65+1.1*i/points.length : 1);ctx.lineDashOffset=-distance;path([points[i-1],points[i]]);ctx.strokeStyle=casing?'#152d3a':color;ctx.lineWidth=width+(casing?2:0);ctx.stroke();distance+=Math.hypot(points[i][0]-points[i-1][0],points[i][1]-points[i-1][1]);}}
    ctx.restore();if(!temporary){lineHits.push({id:feature.id,parts});if(feature.id===selected||showLabel(feature.kind==='road'?'local':'regional'))labelCenter(feature.label,rotate(vector(feature.points[Math.floor(feature.points.length/2)])),color);}return true;
  }
  function paintLayers(landPaths){
    occupied=[];drawnNames=new Set();lineHits=[];markerHits=[];labelCount=0;ctx.font=`${14*labelScale()}px "Microsoft YaHei",sans-serif`;let borders=0,rivers=0,roads=0;
   {
    // Explicit sea ranges must remain visible over water; land regions retain coastal clipping.
    const paintRegion=f=>{const points=polygon(f.points);if(points.length<3)return;
     path(points,true);ctx.globalAlpha=f.id===selected ? .32 : .19;ctx.fillStyle=f.color||'#dc9c65';ctx.fill();ctx.globalAlpha=1;ctx.lineWidth=(f.width||2)*(f.id===selected?1.4:1);ctx.strokeStyle=f.color||'#f6b674';ctx.setLineDash(f.style==='dotted'?[1,5]:f.style==='dashed'||!f.style&&f.status==='draft'?[7,5]:[]);if(!f.fillOnly)ctx.stroke();if(featureLayer(f)==='political')borders++;};
    ctx.save();for(const f of state().regions)if(visible(f)&&f.category==='海域范围')paintRegion(f);ctx.restore();
    ctx.save();ctx.beginPath();for(const ring of landPaths){ring.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));ctx.closePath();}ctx.clip();
    for(const f of state().regions)if(visible(f)&&f.category!=='海域范围')paintRegion(f);ctx.restore();
     for(const f of state().regions){if(!visible(f))continue;if(!f.fillOnly)lineHits.push({id:f.id,landOnly:f.category!=='海域范围',parts:segments(sample([...f.points,f.points[0]]))});const mean=f.points.map(vector).reduce((a,b)=>a.map((v,i)=>v+b[i]),[0,0,0]);labelCenter(f.label,rotate(Math.hypot(...mean)>1e-6?unit(mean):vector(f.points[0])));}
   }
   if(state().layers.graticule){ctx.save();ctx.strokeStyle='#b9d6df40';ctx.lineWidth=1;for(const lat of [-60,-30,0,30,60])for(const part of segments(sample(Array.from({length:73},(_,i)=>[-180+i*5,lat])))){path(part);ctx.stroke();}for(let lon=-180;lon<180;lon+=30)for(const part of segments(sample(Array.from({length:37},(_,i)=>[lon,-90+i*5])))){path(part);ctx.stroke();}ctx.restore();}
   for(const f of state().lines){if(!visible(f))continue;if(line(f)){if(f.kind==='river')rivers++;else if(f.kind==='road')roads++;else borders++;}}
   if(draft?.points.length){line(draft,true);for(const p of draft.points){const v=rotate(vector(p));if(v[2]<0)continue;const[x,y]=project(v);ctx.beginPath();ctx.arc(x,y,4,0,Math.PI*2);ctx.fillStyle='#ffe18a';ctx.fill();}}
   if(measurement.length===2)line({kind:'measure',points:measurement,width:2},true);
   for(const p of measurement){const v=rotate(vector(p));if(v[2]<0)continue;const[x,y]=project(v);ctx.beginPath();ctx.arc(x,y,5,0,Math.PI*2);ctx.fillStyle='#ffe18a';ctx.fill();}
   canvas.dataset.visibleRivers=rivers;canvas.dataset.visibleBorders=borders;canvas.dataset.visibleRoads=roads;
  }
   function paintMarkers(markers){for(const marker of markers){if(marker.layer&&state().layers[marker.layer]===false)continue;const c=getCells()[marker.y*getMap().width+marker.x];if(!c)continue;const p=rotate(c.center);if(p[2]<.03)continue;const[x,y]=project(p);if(x<0||x>960||y<0||y>608)continue;markerHits.push({cell:c.id,p:[x,y]});const active=inspection?.kind==='marker'&&inspection.cell===c.id;if(active){ctx.beginPath();ctx.arc(x,y,13*labelScale(),0,Math.PI*2);ctx.strokeStyle='#ffe5a3';ctx.lineWidth=2;ctx.stroke();}if(marker.layer&&state().layers[marker.layer]===false)continue;ctx.fillStyle=marker.color||'#ffd482';ctx.font=`${16*labelScale()}px "Microsoft YaHei",sans-serif`;ctx.textAlign='center';if(!SkimanMapSymbols.paint(ctx,marker.icon,x,y,22*labelScale(),marker.color||'#ffd482'))ctx.fillText(marker.symbol||'●',x,y+5);ctx.textAlign='left';ctx.font=`${14*labelScale()}px "Microsoft YaHei",sans-serif`;const level=marker.labelLevel||({city:'regional',port:'regional',peak:'local',ruin:'local'})[marker.kind]||'global';if(active||showLabel(level))labelAbove(marker.label||symbols.find(s=>s.id===marker.entityId)?.title||'地点',p);}canvas.dataset.visibleLabels=labelCount;canvas.dataset.visibleMarkers=markerHits.length;const zoom=getMap().camera?.zoom||1;q('#mapDetailLevel').textContent=allLabels?'注记：全部级别':zoom<1.4?'注记：世界概览':zoom<2.1?'注记：区域浏览':'注记：近景细节';}
  function paintLegend(){
   ctx.save();ctx.fillStyle='#101923ec';ctx.fillRect(0,608,960,72);ctx.font='12px "Microsoft YaHei",sans-serif';ctx.fillStyle='#e9e5d8';ctx.fillText('图例',16,629);
   const entries=terrainEntries().filter(([id])=>Object.values(getMap().tiles).includes(id)).slice(0,6).map(([id,info])=>info);let x=60;
   for(const [name,color]of entries){if(x>650)break;ctx.fillStyle=color;ctx.fillRect(x,619,12,12);ctx.fillStyle='#e9e5d8';ctx.fillText(name,x+17,630,110);x+=Math.min(ctx.measureText(name).width,110)+35;}
   ctx.fillStyle='#59c9ff';ctx.fillRect(60,648,24,3);ctx.fillStyle='#e9e5d8';ctx.fillText('河流',90,655);ctx.strokeStyle='#f6b674';ctx.setLineDash([5,3]);ctx.beginPath();ctx.moveTo(139,650);ctx.lineTo(163,650);ctx.stroke();ctx.setLineDash([]);ctx.fillText('国界 / 范围草稿',169,655);ctx.beginPath();ctx.moveTo(296,650);ctx.lineTo(320,650);ctx.stroke();ctx.fillText('已定界线',326,655);ctx.fillStyle='#ee9b68';ctx.fillRect(407,648,24,3);ctx.fillStyle='#e9e5d8';ctx.fillText('道路',437,655);ctx.beginPath();ctx.arc(499,650,3,0,Math.PI*2);ctx.fillStyle='#ffd482';ctx.fill();ctx.fillStyle='#e9e5d8';ctx.fillText('地点 / 区域注记',509,655);
   const degrees=[1,2,5,10,20].filter(d=>radius()*Math.sin(d*rad)<=105).at(-1)||1,length=radius()*Math.sin(degrees*rad);ctx.strokeStyle='#d8e3eb';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(790,646);ctx.lineTo(790+length,646);ctx.moveTo(790,642);ctx.lineTo(790,650);ctx.moveTo(790+length,642);ctx.lineTo(790+length,650);ctx.stroke();
   ctx.fillText(state().radiusKm==null?`${degrees}° · 半径未设定`:`≈${Math.round(state().radiusKm*degrees*rad)} km${state().radiusBasis==='reference'?'（参考）':''}`,781,634);ctx.fillText('视心局部比例 · 随缩放变化',758,668);
   const north=rotate([0,1,0]);ctx.fillText(Math.hypot(north[0],north[1])<.02?(north[2]>0?'北极位于视心':'南极位于视心'):'N ↑ 视心北向',16,25);ctx.fillText('正射球面 · 完整自定义图例见图下',16,45);ctx.restore();
  }
  function describe(point){const list=state().regions.filter(f=>featureLayer(f)==='political'&&contains(f.points,point)).map(f=>f.label+(f.status==='draft'?'（国界草稿）':''));return list.length?' · 区域：'+list.join(' / '):'';}
  function exportImage(){const entries=legendEntries(),out=document.createElement('canvas');out.width=960;out.height=680+35+Math.ceil(entries.length/3)*25;const c=out.getContext('2d');c.fillStyle='#101923';c.fillRect(0,0,out.width,out.height);c.drawImage(canvas,0,0);c.font='14px "Microsoft YaHei",sans-serif';c.fillStyle='#e9e5d8';c.fillText('完整图例（按本图当前类型、颜色与标识）',16,706);entries.forEach((e,i)=>{const x=16+i%3*316,y=735+Math.floor(i/3)*25;c.fillStyle=e.color;if(!SkimanMapSymbols.paint(c,e.icon,x+8,y-5,18,e.color))c.fillText(e.symbol,x,y);c.fillStyle='#e9e5d8';c.fillText(e.name,x+25,y,285);});return out.toDataURL('image/png');}
  sync();return {sync,down,onMode,key,inspect,paintLayers,paintMarkers,paintLegend,describe,terrainInfo,exportImage,selectFeature,deleteSelected,selectAt,measureAt,showGrid:()=>state().layers.grid,destroy(){draft=null;measurement=[];panel.remove();legend.remove();details.remove();}};
 }
 return {mount,vector,angle,sample,contains};
})();
if(typeof module!=='undefined')module.exports=SkimanCartography;
