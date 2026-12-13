'use strict';
// Stable dual-icosphere topology: changing vertex order requires a file migration.
// Geometry is implemented here; optional vanilla textures decorate the rendered paths.
const SkimanGlobe=(()=>{
 const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);
 const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
 const unit=a=>{const n=Math.hypot(...a);return a.map(x=>x/n);};
 const sum=(a,b)=>a.map((v,i)=>v+b[i]);
 const copy=x=>JSON.parse(JSON.stringify(x));
 const meshes=new Map();
 const dimensions=level=>({width:2**(level+2),height:Math.ceil((10*4**level+2)/2**(level+2)),count:10*4**level+2});
 function mesh(level=3){
  if(!Number.isInteger(level)||level<3||level>6)throw Error('网格细度应为3至6级');
  if(meshes.has(level))return meshes.get(level);
  const t=(1+Math.sqrt(5))/2;
  const vertices=[[-1,t,0],[1,t,0],[-1,-t,0],[1,-t,0],[0,-1,t],[0,1,t],[0,-1,-t],[0,1,-t],[t,0,-1],[t,0,1],[-t,0,-1],[-t,0,1]].map(unit);
  let faces=[[0,11,5],[0,5,1],[0,1,7],[0,7,10],[0,10,11],[1,5,9],[5,11,4],[11,10,2],[10,7,6],[7,1,8],[3,9,4],[3,4,2],[3,2,6],[3,6,8],[3,8,9],[4,9,5],[2,4,11],[6,2,10],[8,6,7],[9,8,1]];
  for(let depth=0;depth<level;depth++){
   const cache=new Map();
   function mid(a,b){const key=[Math.min(a,b),Math.max(a,b)].join(',');if(!cache.has(key)){cache.set(key,vertices.length);vertices.push(unit(sum(vertices[a],vertices[b])));}return cache.get(key);}
   faces=faces.flatMap(([a,b,c])=>{const ab=mid(a,b),bc=mid(b,c),ca=mid(c,a);return [[a,ab,ca],[b,bc,ab],[c,ca,bc],[ab,bc,ca]];});
  }
  const corners=faces.map(f=>unit(f.reduce((a,i)=>sum(a,vertices[i]),[0,0,0])));
  const adjacent=vertices.map(()=>[]),neighbors=vertices.map(()=>new Set());
  faces.forEach((f,i)=>f.forEach(v=>{adjacent[v].push(i);f.filter(n=>n!==v).forEach(n=>neighbors[v].add(n));}));
  const width=dimensions(level).width,result=vertices.map((center,id)=>{
   const east=unit(cross(Math.abs(center[1])>.9?[1,0,0]:[0,1,0],center)),north=cross(center,east);
   const polygon=adjacent[id].map(i=>corners[i]).sort((a,b)=>Math.atan2(dot(a,north),dot(a,east))-Math.atan2(dot(b,north),dot(b,east)));
   return {id,center,polygon,neighbors:[...neighbors[id]],x:id%width,y:Math.floor(id/width)};
  });
  meshes.set(level,result);return result;
 }
 // Exact 3-D nearest-neighbor lookup. Topology neighbors alone can stop at a local maximum.
 const indexes=new WeakMap();
 function nearest(cells,p,start=0){
  if(!indexes.has(cells)){const build=(ids,depth)=>{if(!ids.length)return null;const axis=depth%3;ids.sort((a,b)=>cells[a].center[axis]-cells[b].center[axis]);const mid=ids.length>>1;return {id:ids[mid],axis,left:build(ids.slice(0,mid),depth+1),right:build(ids.slice(mid+1),depth+1)};};indexes.set(cells,build(cells.map(c=>c.id),0));}
  let id=start,best=cells[id].center.reduce((s,v,i)=>s+(v-p[i])**2,0);
  const visit=node=>{if(!node)return;const c=cells[node.id],d=c.center.reduce((s,v,i)=>s+(v-p[i])**2,0);if(d<best){best=d;id=c.id;}const delta=p[node.axis]-c.center[node.axis],near=delta<0?node.left:node.right,far=delta<0?node.right:node.left;visit(near);if(delta*delta<=best)visit(far);};visit(indexes.get(cells));return cells[id];
 }
 function refine(data,level){
  if(level<=data.subdivision)throw Error('只支持增加细度；降低细度可能丢失作者细节');
  const source=mesh(data.subdivision),target=mesh(level),next=copy(data),size=dimensions(level);next.subdivision=level;next.width=size.width;next.height=size.height;next.tiles={};
  for(const c of target){const old=nearest(source,c.center),value=data.tiles[old.x+','+old.y];if(value!==undefined)next.tiles[c.x+','+c.y]=value;}
  // Existing vertices are a stable prefix at every subdivision: marker centers remain exact.
  next.markers=data.markers.map(m=>{const id=m.y*data.width+m.x;return {...m,x:id%size.width,y:Math.floor(id/size.width)};});return next;
 }
 function mount({root,data,symbols,nodes,onChange,onDefinition,onOpen,terrain}){
  let map=copy(data),camera={yaw:0,pitch:0,zoom:1,...map.camera},mode='rotate',tool='plain',selected=null,undo=[],redo=[],gesture=null;
  let cells=mesh(map.subdivision);
  let projection=map.projection==='flat'?'flat':'globe';
  let flat=Object.assign({lon:0,lat:0,zoom:1},map.flatCamera||{});
  const PIXEL_SCALE=2; // 内部坐标 960×680，缓冲 1920×1360，CSS 铺满不糊
  const q=s=>root.querySelector(s),key=c=>c.x+','+c.y;
  const terrainOptions=Object.entries(terrain).filter(([k])=>!['wall','floor'].includes(k)).map(([k,[n]])=>`<option value="${k}">${n}</option>`).join('');
  root.innerHTML=`<div class="map-editor">
   <nav class="map-menubar" aria-label="地图菜单">
    <details class="map-menu"><summary>文件</summary><div class="map-menu-list">
      <button type="button" data-click="save">保存<span>Ctrl+S</span></button>
      <button type="button" data-click="exportMapPNG">导出当前视图…</button>
      <button type="button" data-click="refreshFromDisk">刷新外部修改</button>
    </div></details>
    <details class="map-menu"><summary>编辑</summary><div class="map-menu-list">
      <button type="button" data-click="mapUndo">撤销<span>Ctrl+Z</span></button>
      <button type="button" data-click="mapRedo">重做<span>Ctrl+Y</span></button>
      <button type="button" data-click="mapDeleteFeature">删除选中要素<span>Delete</span></button>
      <button type="button" data-click="mapNewFeature">新建地理要素…</button>
    </div></details>
    <details class="map-menu"><summary>视图</summary><div class="map-menu-list">
      <button type="button" data-click="mapGlobeView">球体视图</button>
      <button type="button" data-click="mapFlatView">投影视图</button>
      <button type="button" data-click="mapZoomIn">放大</button>
      <button type="button" data-click="mapZoomOut">缩小</button>
      <button type="button" data-click="globeReset">重置视角</button>
      <button type="button" data-click="globeGoTo">经纬度定位…</button>
      <button type="button" data-click="mapMeasure">两点测距</button>
    </div></details>
    <details class="map-menu"><summary>图层</summary><div class="map-menu-list">
      <button type="button" data-click="mapTerrainStyle">地形类型 / 配色…</button>
      <button type="button" data-click="dockLayers">打开图层面板</button>
      <button type="button" data-click="allLabelsToggle">近景注记：切换</button>
    </div></details>
    <details class="map-menu"><summary>地图</summary><div class="map-menu-list">
      <button type="button" data-click="globeGenerate">生成地形…</button>
      <button type="button" data-click="globeRefine">加密地块（按右栏细度）</button>
      <button type="button" data-click="dockResolution">地块细度…</button>
      <button type="button" data-click="flatFeatureDraw">画区域 / 线</button>
    </div></details>
    <details class="map-menu"><summary>帮助</summary><div class="map-menu-list">
      <button type="button" data-click="mapShortcuts">快捷键与操作…</button>
    </div></details>
    <span class="map-menubar-spacer"></span>
    <button type="button" id="mapToggleTree" title="显示 / 隐藏资源树">资源树</button>
    <span class="map-menubar-hint" id="mapMenubarHint">拖动画布平移 · 滚轮缩放</span>
   </nav>
   <aside class="map-rail" aria-label="地图工具">
    <button type="button" id="mapRotate" class="selected" title="旋转 / 平移（V）">✥<span>视图</span></button>
    <button type="button" id="mapSelect" title="选择地块（S）">◇<span>选择</span></button>
    <button type="button" id="mapPaint" title="画地形（B）">▣<span>地形</span></button>
    <button type="button" id="mapMark" title="地点 / 势力标记（M）">◉<span>标记</span></button>
    <button type="button" id="flatFeatureDraw" title="画区域 / 线（R）" hidden>◌<span>区域</span></button>
    <hr>
    <button type="button" id="mapUndo" title="撤销（Ctrl+Z）">↶</button>
    <button type="button" id="mapRedo" title="重做（Ctrl+Y）">↷</button>
    <button type="button" id="mapZoomIn" title="放大">＋</button>
    <button type="button" id="mapZoomOut" title="缩小">－</button>
   </aside>
   <section class="map-main">
    <div class="map-options toolbar">
     <span class="map-opt-group" id="mapViewSwitch"><strong>视图</strong><button type="button" id="mapGlobeView" class="selected" title="球体">球体</button><button type="button" id="mapFlatView" title="投影">投影</button></span>
     <span class="map-opt-group" id="mapProjGroup" hidden><strong>投影</strong><select id="flatProjection"><option value="winkel3">温克尔三重</option><option value="robinson">罗宾逊</option><option value="mollweide">莫尔韦德（等积）</option><option value="miller">米勒</option><option value="eckert4">艾克特 IV</option><option value="kavrayskiy7">卡夫拉伊斯基 VII</option><option value="equirect">等距圆柱</option><option value="mercator">墨卡托</option><option value="equal">Equal Earth</option></select></span>
     <span class="map-opt-group" id="mapPaintGroup"><strong>地形</strong><select id="mapTool">${terrainOptions}<option value="erase">擦除</option></select><label class="map-inline">笔刷 <select id="globeBrush"><option value="0">单格</option><option value="1">一圈</option><option value="2">两圈</option><option value="4">四圈</option></select></label></span>
     <span class="map-opt-group" id="mapFeatureGroup" hidden><strong>要素</strong><select id="flatFeatureKind"><option value="region">区域（国界/版图）</option><option value="border">国界线</option><option value="river">河流</option><option value="road">道路</option></select><button type="button" id="flatFeatureFinish">完成</button><button type="button" id="flatFeatureCancel">取消</button><button type="button" id="flatFeatureDelete">删除选中</button></span>
     <span class="map-opt-spacer"></span>
     <button type="button" id="globeReset" title="回到默认视角">重置视角</button>
     <button type="button" id="exportMapPNG" title="导出当前视图">导出图片</button>
      <button type="button" id="mapDockToggle" class="map-dock-toggle" aria-controls="mapDock" aria-expanded="false">图层与设置</button>
    </div>
    <div class="map-stage">
     <div class="map-scroll"><canvas id="mapCanvas" aria-label="世界地图画布" tabindex="0" style="display:block;width:100%;height:auto;touch-action:none;margin:auto" width="960" height="680"></canvas></div>
     <div id="mapCoordinate" class="map-statusbar" aria-live="polite">选择一块地表查看地形、经纬度和地点。</div>
    </div>
   </section>
    <aside class="map-dock" id="mapDock" aria-label="地图设置">
     <button type="button" id="mapDockClose" class="map-dock-close">关闭设置</button>
    <details open><summary>图层与注记</summary><div class="map-dock-body" id="mapDockLayers"></div></details>
    <details><summary>地形与配色</summary><div class="map-dock-body" id="mapDockTerrain"></div></details>
    <details><summary>地形生成</summary><div class="map-dock-body">
      <label class="map-inline">细度 <select id="globeResolution">${[3,4,5,6].map(n=>`<option value="${n}">${dimensions(n).count.toLocaleString()}格</option>`).join('')}</select></label>
      <button type="button" id="globeRefine">加密现有地图</button>
      <span id="globeCellCount" class="muted"></span>
      <label class="map-inline">种子 <input id="globeSeed" value="世界草案" maxlength="80"></label>
      <button type="button" id="globeGenerate">生成地形…</button>

    </div></details>
    <details><summary>比例与定位</summary><div class="map-dock-body">
      <button type="button" id="globeGoTo">经纬度定位</button>
      <p class="muted">世界半径在「图层与注记」里设置。</p>
    </div></details>
   </aside>
  </div>`;
  const canvas=q('#mapCanvas'),ctx=canvas.getContext('2d');
  canvas.width=960*PIXEL_SCALE;canvas.height=680*PIXEL_SCALE;canvas.style.aspectRatio='960 / 680';
  q('#mapTool').value=tool;

  function resolutionInfo(){q('#globeResolution').value=map.subdivision;q('#globeCellCount').textContent=`当前 ${cells.length.toLocaleString()}格 · 概览简化显示，放大4×可编辑全部细格`;}

  q('#flatProjection').onchange=e=>{flat.projection=e.target.value;flatCache={key:'',types:new Map()};draw();emit();};
  q('#flatFeatureDraw').onclick=()=>{
    const kind=q('#flatFeatureKind').value;
    if(kind==='region'){startRegionCells();return;}
    flatDraft={kind,points:[]};setMode('flatFeature');q('#mapCoordinate').textContent=(projection==='flat'?'投影模式：':'球面模式：')+'点击加点，完成后点「完成」或双击画布结束。';
  };
  const featureKind=q('#flatFeatureKind');
  if(featureKind){const syncDrawLabel=()=>{const span=q('#flatFeatureDraw span');if(span)span.textContent=featureKind.value==='region'?'框选区域':'画线';q('#flatFeatureDraw').title=featureKind.value==='region'?'框选地块组成区域':'点击加点画河流/道路/国界线';};featureKind.onchange=syncDrawLabel;syncDrawLabel();}
  q('#flatFeatureFinish').onclick=()=>{if(regionMode){finishRegionCells();return;}finishFlatDraft();};
  q('#flatFeatureDelete').onclick=()=>{if(!cart.deleteSelected())return toast('先点选区域或线，再删除');draw();};
  q('#flatFeatureCancel').onclick=()=>{if(regionMode){stopRegionCells();setMode('rotate');return;}flatDraft=null;setMode('rotate');draw();};
  canvas.addEventListener('dblclick',()=>{if(regionMode){finishRegionCells();return;}if(flatDraft)finishFlatDraft();});
  resolutionInfo();
  q('#globeRefine').onclick=act(async()=>{const level=Number(q('#globeResolution').value);if(level<=map.subdivision)return toast('请选择更高的地块细度');q('#globeRefine').disabled=true;await new Promise(resolve=>requestAnimationFrame(()=>setTimeout(resolve,0)));try{const next=refine(map,level);snapshot();map=next;cells=mesh(level);resolutionInfo();cart.sync();draw();emit();toast('地块已加密，原地形作为细格底稿；保存后生效，可撤销');}finally{q('#globeRefine').disabled=false;}});
  q('#globeGoTo').onclick=()=>{const d=modal('经纬度定位',`<form id="globeGoToForm"><label>经度（东正西负）<input id="globeLongitude" type="number" min="-180" max="180" step="any" value="${(-camera.yaw*180/Math.PI).toFixed(2)}" required></label><label>纬度（北正南负）<input id="globeLatitude" type="number" min="-90" max="90" step="any" value="${(camera.pitch*180/Math.PI).toFixed(2)}" required></label><button class="primary">定位并放大</button></form>`);document.querySelector('#globeGoToForm').onsubmit=e=>{e.preventDefault();snapshot();camera.yaw=-Number(document.querySelector('#globeLongitude').value)*Math.PI/180;camera.pitch=Number(document.querySelector('#globeLatitude').value)*Math.PI/180;camera.zoom=Math.max(6,camera.zoom);draw();emit();d.close();};};
  const brush=SkimanMedia.terrainBrush(ctx,()=>{if(canvas.isConnected)draw();});
    window.SkimanTerrainTextures?.onReady(()=>{if(canvas.isConnected)draw();});
  const radius=()=>318*camera.zoom;
  function rotate(p){const [x,y,z]=p,cy=Math.cos(camera.yaw),sy=Math.sin(camera.yaw),cp=Math.cos(camera.pitch),sp=Math.sin(camera.pitch);const a=x*cy+z*sy,b=z*cy-x*sy;return [a,y*cp-b*sp,y*sp+b*cp];}
  function project(p){return [480+p[0]*radius(),340-p[1]*radius()];}
  /* ---------- 平面投影视图（d3-geo：等距圆柱 / 自然地球 / Equal Earth） ---------- */
  const FLAT={x0:8,y0:6,w:944,h:598};
  const cstate=()=>map.cartography||{};
  const projectionKinds=[['winkel3','温克尔三重（Winkel Tripel）'],['robinson','罗宾逊（Robinson）'],['mollweide','莫尔韦德（Mollweide·等积）'],['miller','米勒（Miller）'],['eckert4','艾克特 IV（Eckert IV）'],['kavrayskiy7','卡夫拉伊斯基 VII'],['equirect','等距圆柱（Plate Carrée）'],['mercator','墨卡托（Mercator）'],['equal','Equal Earth（等积）']];
  let mapRev=0;                      // 地形/要素变化计数，用于几何缓存
  let flatCache={key:'',types:new Map()};
  function flatKind(){return projectionKinds.some(([id])=>id===flat.projection)?flat.projection:'winkel3';}
  function cellLL(v){return [Math.atan2(v[0],v[2])*180/Math.PI,Math.asin(Math.max(-1,Math.min(1,v[1])))*180/Math.PI];}
  function flatProjection(){
    const kind=flatKind();
    const factory=({
      winkel3:()=>d3.geoWinkel3(),robinson:()=>d3.geoRobinson(),mollweide:()=>d3.geoMollweide(),
      miller:()=>d3.geoMiller(),eckert4:()=>d3.geoEckert4(),kavrayskiy7:()=>d3.geoKavrayskiy7(),
      equirect:()=>d3.geoEquirectangular(),mercator:()=>d3.geoMercator(),equal:()=>d3.geoEqualEarth(),
    })[kind]||(()=>d3.geoEquirectangular());
    const proj=factory();
    if(typeof proj.clipAngle==='function'&&!proj.clipAngle())proj.clipAngle(null);
    proj.fitExtent([[FLAT.x0+8,FLAT.y0+8],[FLAT.x0+FLAT.w-8,FLAT.y0+FLAT.h-8]],{type:'Sphere'});
    proj.center([flat.lon,flat.lat]);
    return proj;
  }
  function flatTransform(){return {cx:FLAT.x0+FLAT.w/2,cy:FLAT.y0+FLAT.h/2,zoom:flat.zoom};}
  function flatScreen(proj,point){const p=proj(point);if(!p)return null;const {cx,cy,zoom}=flatTransform();return [cx+(p[0]-cx)*zoom,cy+(p[1]-cy)*zoom];}
  function flatLevel(){
    if(flat.zoom>=5)return map.subdivision;
    if(flat.zoom>=2.6)return Math.min(map.subdivision,5);
    return Math.min(map.subdivision,4);
  }
  function flatGeometries(){
    const level=flatLevel();
    const cacheKey=`${level}:${mapRev}:${Object.keys(map.tiles||{}).length}`;
    if(flatCache.key===cacheKey)return flatCache.types;
    const types=new Map();
    const meshCells=mesh(level);
    for(const c of meshCells){
      const type=map.tiles[key(cells[c.id])];if(type===undefined)continue;
      const ring=c.polygon.map(v=>cellLL(v));
      if(d3.geoArea({type:'Polygon',coordinates:[ring]})>Math.PI*2)ring.reverse();
      ring.push(ring[0]);
      let lonMin=Infinity,lonMax=-Infinity,latMin=Infinity,latMax=-Infinity;
      for(const v of ring){if(v[0]<lonMin)lonMin=v[0];if(v[0]>lonMax)lonMax=v[0];if(v[1]<latMin)latMin=v[1];if(v[1]>latMax)latMax=v[1];}
      if(!types.has(type))types.set(type,[]);
      types.get(type).push({ring,lonMin,lonMax,latMin,latMax});
    }
    flatCache={key:cacheKey,types};
    return types;
  }
  function flatPoint(event){
    const rect=canvas.getBoundingClientRect();
    const x=(event.clientX-rect.left)*960/rect.width,y=(event.clientY-rect.top)*680/rect.height;
    if(x<FLAT.x0||x>FLAT.x0+FLAT.w||y<FLAT.y0||y>FLAT.y0+FLAT.h)return null;
    const proj=flatProjection(),{cx,cy,zoom}=flatTransform();
    const ll=proj.invert([cx+(x-cx)/zoom,cy+(y-cy)/zoom]);
    if(!ll||!Number.isFinite(ll[0])||!Number.isFinite(ll[1]))return null;
    return [((ll[0]+540)%360+360)%360-180,Math.max(-90,Math.min(90,ll[1]))];
  }
  function flatGeo(feature){return feature;}
  let flatDraft=null;
  function flatStyle(kind){return ({river:['#59c9ff',[],1.6],road:['#ee9b68',[],1.6],border:['#f6b674',[7,5],1.6],region:['#dc9c65',[7,5],2]})[kind]||['#f6b674',[],1.5];}
  function paintFlat(){
    const t0=performance.now();
    ctx.clearRect(0,0,960,680);ctx.fillStyle='#101923';ctx.fillRect(0,0,960,680);
    ctx.fillStyle='#0d1620';ctx.fillRect(FLAT.x0,FLAT.y0,FLAT.w,FLAT.h);
    const proj=flatProjection(),path=d3.geoPath(proj,ctx),{cx,cy,zoom}=flatTransform();
    const geoStart=performance.now();const geoData=flatGeometries();const geoMs=performance.now()-geoStart;
    ctx.save();ctx.beginPath();ctx.rect(FLAT.x0,FLAT.y0,FLAT.w,FLAT.h);ctx.clip();
    ctx.translate(cx,cy);ctx.scale(zoom,zoom);ctx.translate(-cx,-cy);
    ctx.beginPath();path({type:'Sphere'});ctx.fillStyle='#0f2333';ctx.fill();
    // 逐格手投路径：细胞很小，直接投影顶点比走 d3 的流式重采样快几十倍
    let rendered=0;const timing={brush:0,terrain:0};const terrainStart=performance.now();
    const span=lon=>{let mn=Infinity,mx=-Infinity;for(const p of lon){if(p<mn)mn=p;if(p>mx)mx=p;}return mx-mn;};
    const halfLon=200/flat.zoom,halfLat=100/flat.zoom;
    const visible=(b)=>{const d=((b.lonMin-flat.lon+540)%360+360)%360-180;return d<halfLon&&d>-halfLon&&b.latMax>flat.lat-halfLat&&b.latMin<flat.lat+halfLat;};
    for(const [type,polys]of geoData){
      ctx.beginPath();
      for(const item of polys){
        if(!visible(item))continue;
        path({type:'Polygon',coordinates:[item.ring]});
        rendered++;
      }
      if(polys.length){/* 计数含被剔除的格 */}
      const style=terrain[type]||terrain.water;ctx.fillStyle=style?.[1]||cart.terrainInfo(type)[1];ctx.fill();
      const waterStyle=style;const texture=style[2]&&camera.zoom>=2.2?window.SkimanTerrainTextures?.pattern(ctx,style[2],Math.max(1,Math.min(8,(radius()*0.04)))):null;
      if(texture){ctx.save();ctx.globalAlpha=.5;ctx.fillStyle=texture;ctx.fill();ctx.restore();}
      if(texture){ctx.fillStyle=texture;ctx.fill();}else{const brushStart=performance.now();brush.fill(type);timing.brush+=performance.now()-brushStart;}
    }
    timing.terrain=performance.now()-terrainStart;
    if(cart.showGrid()&&geoData.size){
      ctx.beginPath();
      for(const [,polys]of geoData)for(const item of polys){if(!visible(item))continue;path({type:'Polygon',coordinates:[item.ring]});}
      ctx.strokeStyle='#b6d4d22e';ctx.lineWidth=.5/zoom;ctx.stroke();
    }
    if(cstate().layers.graticule){ctx.beginPath();path(d3.geoGraticule10());ctx.strokeStyle='#b9d6df40';ctx.lineWidth=1/zoom;ctx.stroke();}
    for(const f of (cstate().regions||[])){
      if(cstate().layers[(f.layer||'political')]===false)continue;
      if(!f.points||f.points.length<3)continue;
      ctx.beginPath();path({type:'Polygon',coordinates:[[...f.points,f.points[0]]]});
      ctx.globalAlpha=.19;ctx.fillStyle=f.color||'#dc9c65';ctx.fill();ctx.globalAlpha=1;
      ctx.lineWidth=(f.width||2)/zoom;ctx.strokeStyle=f.color||'#f6b674';
      ctx.setLineDash(f.style==='dotted'?[1,5]:f.style==='dashed'||!f.style&&f.status==='draft'?[7,5]:[]);
      if(!f.fillOnly)ctx.stroke();ctx.setLineDash([]);
    }
    for(const f of (cstate().lines||[])){
      if(cstate().layers[(f.layer||'rivers')]===false)continue;
      if(!f.points||f.points.length<2)continue;
      const [color,dash,width]=flatStyle(f.kind);
      ctx.beginPath();path({type:'LineString',coordinates:f.points});
      ctx.lineWidth=(f.color?width:width)/zoom;ctx.strokeStyle=f.color||color;
      ctx.setLineDash(f.style==='dashed'?[7,5]:dash);ctx.stroke();ctx.setLineDash([]);
    }
    if(flatDraft&&flatDraft.points.length){
      const [color,dash]=flatStyle(flatDraft.kind);
      ctx.beginPath();
      if(flatDraft.kind==='region'&&flatDraft.points.length>2)path({type:'Polygon',coordinates:[[...flatDraft.points,flatDraft.points[0]]]});
      else path({type:'LineString',coordinates:flatDraft.points});
      ctx.strokeStyle=color;ctx.lineWidth=2/zoom;ctx.setLineDash(dash);ctx.stroke();ctx.setLineDash([]);
    }
    ctx.restore();
    // 标记与草稿顶点用屏幕坐标（不受缩放影响）
    let visibleMarkers=0;
    paintRegionCells();
   for(const marker of map.markers){
      if(marker.layer&&cstate().layers[marker.layer]===false)continue;
      const c=cells[marker.y*map.width+marker.x];if(!c)continue;
      const p=flatScreen(proj,cellLL(c.center));if(!p)continue;
      visibleMarkers++;ctx.fillStyle=marker.color||'#ffd482';ctx.textAlign='center';
      if(!SkimanMapSymbols.paint(ctx,marker.icon,p[0],p[1],22,marker.color||'#ffd482'))ctx.fillText(marker.symbol||'●',p[0],p[1]+5);
      ctx.textAlign='left';ctx.font='12px "Microsoft YaHei",sans-serif';ctx.fillStyle='#ffe6b3';ctx.fillText(marker.label||'',p[0]-10,p[1]-14);
    }
    if(flatDraft){for(const pt of flatDraft.points){const p=flatScreen(proj,pt);if(!p)continue;ctx.beginPath();ctx.arc(p[0],p[1],4,0,Math.PI*2);ctx.fillStyle='#ffe18a';ctx.fill();}}
    if(selected!==null&&cells[selected]){const p=flatScreen(proj,cellLL(cells[selected].center));if(p){ctx.strokeStyle='#ffe5a3';ctx.lineWidth=2;ctx.strokeRect(p[0]-9,p[1]-9,18,18);}}
    canvas.dataset.visibleMarkers=visibleMarkers;canvas.dataset.renderedCells=rendered;
    canvas.dataset.renderLevel=flatLevel();canvas.dataset.frameMs=(performance.now()-t0).toFixed(1);canvas.dataset.geoMs=geoMs.toFixed(1);canvas.dataset.terrainMs=timing.terrain.toFixed(1);canvas.dataset.brushMs=timing.brush.toFixed(1);
    canvas.dataset.selectedCell=selected===null?'':String(selected);
    paintFlatLegend(proj);
  }
  function paintFlatLegend(proj){
    ctx.save();ctx.fillStyle='#101923';ctx.fillRect(0,610,960,70);ctx.strokeStyle='#2a3742';ctx.beginPath();ctx.moveTo(0,610);ctx.lineTo(960,610);ctx.stroke();
    ctx.font='12px "Microsoft YaHei",sans-serif';ctx.textAlign='left';
    ctx.fillStyle='#9fb6c8';
    ctx.fillText(`投影 · ${(projectionKinds.find(([id])=>id===flatKind())||[,'温克尔三重'])[1]}（可编辑）`,16,629);
    ctx.fillStyle='#e9e5d8';
    // 地形图例（第二行）
    const used=[...new Set(Object.values(map.tiles))].filter(Boolean).slice(0,6);let x=16;
    for(const id of used){if(x>620)break;const [name,color]=cart.terrainInfo(id);ctx.fillStyle=color;ctx.fillRect(x,641,12,12);ctx.fillStyle='#e9e5d8';ctx.fillText(name,x+16,651,84);x+=Math.min(ctx.measureText(name).width,84)+28;}
    // 要素图例（第三行）
    ctx.fillStyle='#59c9ff';ctx.fillRect(16,663,20,3);ctx.fillStyle='#e9e5d8';ctx.fillText('河流',42,670);
    ctx.strokeStyle='#f6b674';ctx.setLineDash([5,3]);ctx.beginPath();ctx.moveTo(96,666);ctx.lineTo(118,666);ctx.stroke();ctx.setLineDash([]);ctx.fillText('国界 / 区域',124,670);
    ctx.fillStyle='#ee9b68';ctx.fillRect(216,663,20,3);ctx.fillStyle='#e9e5d8';ctx.fillText('道路',242,670);
    ctx.beginPath();ctx.arc(300,666,3,0,Math.PI*2);ctx.fillStyle='#ffd482';ctx.fill();ctx.fillStyle='#e9e5d8';ctx.fillText('地点标记',310,670);
    // 比例尺（右侧）
    const perDeg=FLAT.w/360*flat.zoom,degrees=[1,2,5,10,20,30].filter(d=>d*perDeg<=120).at(-1)||1,length=degrees*perDeg;
    const km=cstate().radiusKm==null?null:Math.round(cstate().radiusKm*degrees*Math.PI/180);
    ctx.textAlign='right';ctx.fillStyle='#9fb6c8';
    ctx.fillText(km==null?`${degrees}° · 半径未设定`:`≈${km} km`,944,629);
    ctx.fillText(`中心 ${flat.lon.toFixed(1)}° / ${flat.lat.toFixed(1)}° · 缩放 ${flat.zoom.toFixed(1)}×`,944,651);
    ctx.strokeStyle='#d8e3eb';ctx.lineWidth=2;ctx.textAlign='left';
    ctx.beginPath();ctx.moveTo(824,666);ctx.lineTo(824+length,666);ctx.moveTo(824,662);ctx.lineTo(824,670);ctx.moveTo(824+length,662);ctx.lineTo(824+length,670);ctx.stroke();
    ctx.font='11px "Microsoft YaHei",sans-serif';ctx.fillStyle='#9fb6c8';ctx.textAlign='right';
    ctx.fillText('比例随缩放变化',944,674);
    ctx.textAlign='left';ctx.restore();
  }

  function cameraState(){return {yaw:camera.yaw,pitch:camera.pitch,zoom:camera.zoom};}
  function emit(){map.camera=cameraState();map.projection=projection;map.flatCamera={lon:flat.lon,lat:flat.lat,zoom:flat.zoom,projection:flat.projection||'winkel3'};onChange(copy(map));}
  function snapshot(){map.camera=cameraState();undo.push(copy(map));if(undo.length>30)undo.shift();redo=[];probe();}
  function probe(){canvas.dataset.undoDepth=undo.length;canvas.dataset.redoDepth=redo.length;canvas.dataset.tiles=Object.keys(map.tiles||{}).length;}
  function restore(value){map=value;cells=mesh(map.subdivision);mapRev++;flatCache={key:'',types:new Map()};projection=map.projection==='flat'?'flat':'globe';flat=Object.assign({lon:0,lat:0,zoom:1},map.flatCamera||{});if(selected>=cells.length)selected=null;camera={yaw:0,pitch:0,zoom:1,...map.camera};resolutionInfo();cart.sync();draw();describe();probe();emit();}
  function clip(poly){const out=[];for(let i=0;i<poly.length;i++){const a=poly[i],b=poly[(i+1)%poly.length];if(a[2]>=0)out.push(a);if((a[2]>=0)!==(b[2]>=0)){const t=a[2]/(a[2]-b[2]);out.push(a.map((v,j)=>v+(b[j]-v)*t));}}return out;}
  let frame=0;
  function draw(){if(!frame)frame=requestAnimationFrame(()=>{frame=0;if(canvas.isConnected){paintFrame();probe();}});}
  function beginFrame(){ctx.setTransform(PIXEL_SCALE,0,0,PIXEL_SCALE,0,0);}
  function paintFrame(){beginFrame();if(projection==='flat'){paintFlat();return;}paintGlobe();}
  function paintDraftSphere(){if(!flatDraft?.points?.length)return;const pts=flatDraft.points.map(([lon,lat])=>project(rotate([Math.sin(lon*Math.PI/180)*Math.cos(lat*Math.PI/180),Math.sin(lat*Math.PI/180),Math.cos(lon*Math.PI/180)*Math.cos(lat*Math.PI/180)])));ctx.save();ctx.lineWidth=2.4;ctx.strokeStyle='#ffe18a';ctx.setLineDash([7,5]);ctx.beginPath();pts.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));ctx.stroke();ctx.setLineDash([]);for(const [x,y] of pts){ctx.beginPath();ctx.arc(x,y,3.5,0,Math.PI*2);ctx.fillStyle='#ffe18a';ctx.fill();}ctx.restore();}
  function paintGlobe(){
   const started=performance.now();
   ctx.clearRect(0,0,960,680);ctx.fillStyle='#101923';ctx.fillRect(0,0,960,680);
   const halo=ctx.createRadialGradient(480,340,radius()*.95,480,340,radius()*1.09);halo.addColorStop(0,'#5ba0bd55');halo.addColorStop(1,'#5ba0bd00');ctx.fillStyle=halo;ctx.beginPath();ctx.arc(480,340,radius()*1.09,0,Math.PI*2);ctx.fill();
   ctx.save();ctx.beginPath();ctx.arc(480,340,radius(),0,Math.PI*2);ctx.clip();ctx.fillStyle='#263748';ctx.fillRect(0,0,960,680);
   const displayLevel=Math.min(map.subdivision,camera.zoom<2?4:camera.zoom<4?5:6),displayCells=mesh(displayLevel);
   const groups=new Map(),landPaths=[],grid=[],margin=2.5/2**displayLevel,r=radius();let selectedPath=null,rendered=0;
   // Nested vertices share exact centers. Overview sampling only changes display; hit/paint/save use all fine cells.
   for(const c of displayCells){const p=rotate(c.center);if(p[2]<-margin)continue;const [x,y]=project(p),padding=r*margin;if(x+padding<0||x-padding>960||y+padding<0||y-padding>608)continue;const poly=clip(c.polygon.map(rotate));if(poly.length<3)continue;const points=poly.map(project),type=map.tiles[key(cells[c.id])];if(!groups.has(type))groups.set(type,[]);groups.get(type).push(points);rendered++;if(type&&!['water','v2_seaice'].includes(type))landPaths.push(points);if(cart.showGrid()&&displayLevel===map.subdivision)grid.push(points);}
   if(selected!==null&&cells[selected]){const poly=clip(cells[selected].polygon.map(rotate));if(poly.length>=3)selectedPath=poly.map(project);}
   const trace=polys=>{ctx.beginPath();for(const points of polys){points.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));ctx.closePath();}};
   // Batch disjoint cells by terrain: one color/pattern fill per type rather than per cell.
  for(const [type,polys]of groups){trace(polys);const style=terrain[type]||terrain.water;ctx.fillStyle=style?.[1]||cart.terrainInfo(type)[1];ctx.fill();const texture=style[2]&&camera.zoom>=2.2?window.SkimanTerrainTextures?.pattern(ctx,style[2],Math.max(1,Math.min(8,(radius()*0.04)))):null;if(texture){ctx.save();ctx.globalAlpha=.5;ctx.fillStyle=texture;ctx.fill();ctx.restore();}}
   const shade=ctx.createRadialGradient(480,340,0,480,340,r);shade.addColorStop(0,'#00000000');shade.addColorStop(.7,'#0000000a');shade.addColorStop(1,'#0000005c');ctx.fillStyle=shade;ctx.fillRect(0,0,960,608);
   if(grid.length){trace(grid);ctx.strokeStyle='#b6d4d22e';ctx.lineWidth=.5;ctx.stroke();}if(selectedPath){trace([selectedPath]);ctx.strokeStyle='#ffe5a3';ctx.lineWidth=2.5;ctx.stroke();}
   cart.paintLayers(landPaths);cart.paintMarkers(map.markers);paintRegionCells();paintDraftSphere();
   ctx.restore();ctx.strokeStyle='#8ecadd88';ctx.lineWidth=1.2;ctx.beginPath();ctx.arc(480,340,radius(),0,2*Math.PI);ctx.stroke();
   cart.paintLegend();
   canvas.dataset.selectedCell=selected===null?'':String(selected);
   canvas.dataset.cellCount=cells.length;canvas.dataset.renderLevel=displayLevel;canvas.dataset.renderedCells=rendered;canvas.dataset.frameMs=(performance.now()-started).toFixed(1);
  }
  function hit(event){if(projection==='flat'){const p=flatPoint(event);if(!p)return null;const lon=p[0]*Math.PI/180,lat=p[1]*Math.PI/180;return nearest(cells,[Math.sin(lon)*Math.cos(lat),Math.sin(lat),Math.cos(lon)*Math.cos(lat)],selected??0);}const p=worldPoint(event);if(!p)return null;const lon=p[0]*Math.PI/180,lat=p[1]*Math.PI/180;return nearest(cells,[Math.sin(lon)*Math.cos(lat),Math.sin(lat),Math.cos(lon)*Math.cos(lat)],selected??0);}
  function inspectFlat(c){
    const [lon,lat]=cellLL(c.center);const type=cart.terrainInfo(map.tiles[key(c)])[0];
    const marker=map.markers.find(m=>m.x===c.x&&m.y===c.y);
    q('#mapCoordinate').textContent=`地块 #${c.id} · 纬度 ${lat.toFixed(1)}° / 经度 ${lon.toFixed(1)}° · ${type}${marker?' · '+(marker.label||'地点标记'):''}${cart.describe([lon,lat])}`;
  }
  function finishFlatDraft(){
    if(!flatDraft||!flatDraft.points.length)return toast('先在投影图上点几个点');
    const need=flatDraft.kind==='region'?3:2;
    if(flatDraft.points.length<need)return toast(`至少需要 ${need} 个点`);
    const draft=flatDraft;flatDraft=null;
    const d=modal('保存地理要素',`<form id="flatFeatureForm"><label>名称<input id="flatFeatureLabel" required maxlength="40" placeholder="例如：北岸边界" value="${esc(draft.label||'')}"></label><p class="muted">${draft.kind==='region'?'区域':'线'} · ${draft.points.length} 个点</p><button class="primary">保存</button></form>`);
    document.querySelector('#flatFeatureForm').onsubmit=ev=>{ev.preventDefault();const label=document.querySelector('#flatFeatureLabel').value.trim();if(!label)return;
      snapshot();const base={id:crypto.randomUUID(),label,status:draft.status||'draft',entityId:draft.entityId||'',category:draft.category||'',description:draft.description||'',points:draft.points,color:draft.color||(draft.kind==='region'?'#dc9c65':(draft.kind==='river'?'#59c9ff':draft.kind==='road'?'#ee9b68':'#f6b674')),style:draft.style||(draft.kind==='region'||draft.kind==='border'?'dashed':'solid'),width:draft.width||(draft.kind==='region'?2:1.6)};
      const feature=draft.kind==='region'?{...base,kind:'region',layer:'political',category:'国家范围',fillOnly:false}:{...base,kind:draft.kind,layer:draft.kind==='river'?'rivers':draft.kind==='road'?'roads':'political',category:''};
      if(cstate().locks?.[feature.layer])return toast('该地理图层已锁定，请先解锁');
      (draft.kind==='region'?cstate().regions:cstate().lines).push(feature);
      d.close();cart.sync();cart.selectFeature(feature.id);draw();emit();toast('已加入地理要素');};
  }
  /* ---------- 区域框选（球体 / 投影通用）：按地块选，不再反算经纬度 ---------- */
  let regionMode=false,regionCells=new Set(),regionPaint=null,pendingRegionLabel='';
  function regionHint(){
    const el=q('#mapCoordinate');
    if(el)el.textContent=`区域框选：已选 ${regionCells.size} 格 · 点地块添加 / Shift+点移除 · 拖动连选 · Enter 或双击完成 · Esc 取消`;
  }
  function startLineDraft(kind,label,meta){meta=meta||{};flatDraft={kind:kind||'river',label:label||'',points:[],status:meta.status||'draft',entityId:meta.entityId||'',color:meta.color||'',style:meta.style||'solid',width:meta.width||2.5,category:meta.category||'',description:meta.description||'',fillOnly:false};setMode('flatFeature');q('#mapCoordinate').textContent=(projection==='flat'?'投影模式：':'球面模式：')+'点击加点，完成后点「完成」或双击画布结束。';draw();}

  function startRegionCells(label){
    pendingRegionLabel=label||'';regionMode=true;regionCells.clear();flatDraft=null;setMode('select');regionHint();draw();
    toast('区域框选：点选地块，Shift 点击可去掉，Enter 完成');
  }
  function stopRegionCells(){regionMode=false;regionCells.clear();regionPaint=null;const el=q('#mapCoordinate');if(el)el.textContent='已取消选择 · 可继续编辑地图（R 可重新框选）';draw();}
  function toggleRegionCell(c,remove){
    if(!c)return;
    if(remove)regionCells.delete(c.id);else regionCells.add(c.id);
    regionHint();draw();
  }
  function regionBoundaryRing(){
    if(!regionCells.size)return [];
    const vkey=v=>v.map(n=>Math.round(n*1e6)).join(',');
    const edgeKey=(a,b)=>[vkey(a),vkey(b)].sort().join('|');
    const edges=new Map();
    for(const id of regionCells){
      const poly=cells[id]?.polygon;if(!poly)continue;
      for(let i=0;i<poly.length;i++){
        const a=poly[i],b=poly[(i+1)%poly.length];
        const k=edgeKey(a,b);
        if(!edges.has(k))edges.set(k,{a,b,count:0});
        edges.get(k).count++;
      }
    }
    const boundary=[...edges.values()].filter(edge=>edge.count===1);
    if(boundary.length<3)return [];
    const adj=new Map();
    for(const edge of boundary){
      const ka=vkey(edge.a),kb=vkey(edge.b);
      if(!adj.has(ka))adj.set(ka,[]);
      if(!adj.has(kb))adj.set(kb,[]);
      adj.get(ka).push({other:kb,point:edge.a});
      adj.get(kb).push({other:ka,point:edge.b});
    }
    const startKey=vkey(boundary[0].a);
    const ring=[];let current=startKey,previous=null,guard=0;
    while(guard++<boundary.length*2+8){
      const step=(adj.get(current)||[]).find(entry=>entry.other!==previous);
      if(!step)break;
      ring.push(step.point);
      previous=current;current=step.other;
      if(current===startKey)break;
    }
    const latlon=ring.map(cellLL);
    if(latlon.length<3)return [];
    try{
      const closed=latlon.concat([latlon[0]]);
      if(d3.geoArea({type:'Polygon',coordinates:[closed]})>Math.PI*2)latlon.reverse();  // 顺时针会被当成“补集”
    }catch(_){}
    return latlon;
  }
  function finishRegionCells(){
    if(!regionMode)return;
    if(regionCells.size<3)return toast('至少选 3 个地块');
    const ring=regionBoundaryRing();
    if(ring.length<3)return toast('无法从所选地块生成边界，先把地块连成一片');
    const d=modal('保存区域（国家 / 地区范围）',`<form id="regionCellsForm"><label>名称<input id="regionCellsLabel" required maxlength="40" placeholder="例如：北岸地区" value="${esc(pendingRegionLabel)}"></label><p class="muted">已选 ${regionCells.size} 格，边界 ${ring.length} 个点。</p><button class="primary">保存区域</button></form>`);
    document.querySelector('#regionCellsForm').onsubmit=event=>{
      event.preventDefault();
      const label=document.querySelector('#regionCellsLabel').value.trim();
      if(!label)return;
      if(cstate().locks?.political)return toast('政区图层已锁定，请先解锁');
      snapshot();
      const feature={id:crypto.randomUUID(),label,kind:'region',layer:'political',category:'国家范围',status:'draft',fillOnly:false,color:'#dc9c65',points:ring};
      cstate().regions.push(feature);pendingRegionLabel='';
      d.close();stopRegionCells();cart.sync();cart.selectFeature(feature.id);draw();emit();toast('已加入区域：'+label);
    };
  }
  function paintRegionCells(){
    if(!regionMode||!regionCells.size)return;
    const proj=projection==='flat'?flatProjection():null;
    for(const id of regionCells){
      const cell=cells[id];if(!cell)continue;
      const pts=cell.polygon.map(v=>projection==='flat'?flatScreen(proj,cellLL(v)):project(rotate(v)));
      if(pts.some(point=>!point))continue;
      ctx.beginPath();
      pts.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));
      ctx.closePath();
      ctx.fillStyle='rgba(255,220,140,.42)';ctx.fill();
      ctx.strokeStyle='#ffe0a0';ctx.lineWidth=1;ctx.stroke();
    }
  }

  function describe(){if(selected===null)return;const c=cells[selected],lat=Math.asin(c.center[1])*180/Math.PI,lon=Math.atan2(c.center[0],c.center[2])*180/Math.PI,marker=map.markers.find(m=>m.x===c.x&&m.y===c.y);q('#mapCoordinate').textContent=`地块 #${c.id} · 纬度 ${lat.toFixed(1)}° / 经度 ${lon.toFixed(1)}° · ${cart.terrainInfo(map.tiles[key(c)])[0]} · ${c.neighbors.length}个相邻地块${marker?' · '+(marker.label||'地点标记'):''}${cart.describe([lon,lat])}`;}
  function select(c){selected=c.id;canvas.dataset.selectedCell=String(selected);describe();}
  function paint(c){mapRev++;const visited=new Set([c.id]);let front=[c.id];for(let ring=0;ring<Number(q('#globeBrush').value);ring++){const next=[];for(const id of front)for(const n of cells[id].neighbors)if(!visited.has(n)){visited.add(n);next.push(n);}front=next;}for(const id of visited){const k=key(cells[id]);if(tool==='erase')delete map.tiles[k];else map.tiles[k]=tool;}select(c);draw();}
  canvas.onpointerdown=e=>{
   if(projection==='flat'){
    if(e.button!==0)return;
    if(regionMode){const c=hit(e);if(c){toggleRegionCell(c,e.shiftKey);gesture={regionPaint:true,changed:false,lastX:e.clientX,lastY:e.clientY};canvas.setPointerCapture(e.pointerId);}return;}
    if(mode==='flatFeature'){const p=flatPoint(e);if(!p)return;flatDraft=flatDraft||{kind:q('#flatFeatureKind').value,points:[]};flatDraft.points.push(p);draw();return;}
    if(mode==='measure'){const p=flatPoint(e);if(p&&cart.measureAt(p[0],p[1]))draw();return;}
    if(mode==='rotate'){gesture={flatPan:true,x:e.clientX,y:e.clientY,lon:flat.lon,lat:flat.lat,changed:false};canvas.setPointerCapture(e.pointerId);return;}
    const c=hit(e);canvas.focus({preventScroll:true});canvas.dataset.flatHit=c?String(c.id):'null';if(!c)return;select(c);draw();
    if(mode==='marker'){markerDialog(c);return;}
    if(mode==='select'){const p=flatPoint(e);if(p&&cart.selectAt(p[0],p[1])){draw();return;}inspectFlat(c);return;}
    if(mode==='paint'){snapshot();gesture={flatPaint:true,cell:c,lastX:e.clientX,lastY:e.clientY};paint(c);gesture.changed=true;canvas.setPointerCapture(e.pointerId);}
    return;
   }
   if(regionMode&&e.button===0){const c=hit(e);if(c){toggleRegionCell(c,e.shiftKey);gesture={regionPaint:true,changed:false,lastX:e.clientX,lastY:e.clientY};canvas.setPointerCapture(e.pointerId);}return;}
   if(mode==='flatFeature'&&e.button===0){const ll=worldPoint(e);if(!ll)return;flatDraft=flatDraft||{kind:q('#flatFeatureKind').value,points:[]};flatDraft.points.push(ll);canvas.focus({preventScroll:true});draw();return;}
   const orbit=e.button===1||(e.button===0&&e.shiftKey&&mode==='feature');if(e.button!==0&&!orbit)return;if(orbit){e.preventDefault();gesture={x:e.clientX,y:e.clientY,yaw:camera.yaw,pitch:camera.pitch,changed:false,orbit:true};canvas.setPointerCapture(e.pointerId);return;}if(cart.down(e))return;const c=hit(e);if(!c)return;if(mode!=='rotate'){select(c);draw();}if(mode==='marker'){markerDialog(c);return;}if(mode==='select'){cart.inspect(e,c);return;}if(mode==='paint')snapshot();gesture={x:e.clientX,y:e.clientY,yaw:camera.yaw,pitch:camera.pitch,changed:false,cell:c,lastX:e.clientX,lastY:e.clientY};canvas.setPointerCapture(e.pointerId);if(mode==='paint'){paint(c);gesture.changed=true;}};
  canvas.onpointermove=e=>{if(!gesture)return;
   if(gesture.regionPaint){const steps=Math.max(1,Math.ceil(Math.hypot(e.clientX-gesture.lastX,e.clientY-gesture.lastY)/4));for(let i=1;i<=steps;i++){const c=hit({clientX:gesture.lastX+(e.clientX-gesture.lastX)*i/steps,clientY:gesture.lastY+(e.clientY-gesture.lastY)*i/steps});if(c&&!regionCells.has(c.id)){regionCells.add(c.id);}}gesture.lastX=e.clientX;gesture.lastY=e.clientY;regionHint();draw();return;}
   if(gesture.flatPan){const rect=canvas.getBoundingClientRect(),{cx,cy,zoom}=flatTransform(),proj=flatProjection();const px=c=>[(c.x-rect.left)*960/rect.width,(c.y-rect.top)*680/rect.height];const [ax,ay]=px(gesture),[bx,by]=px(e);const a=proj.invert([cx+(ax-cx)/zoom,cy+(ay-cy)/zoom]),b=proj.invert([cx+(bx-cx)/zoom,cy+(by-cy)/zoom]);if(a&&b){flat.lon=((gesture.lon+(a[0]-b[0])+540)%360+360)%360-180;flat.lat=Math.max(-88,Math.min(88,gesture.lat+(a[1]-b[1])));gesture.changed=true;draw();}return;}
   if(gesture.flatPaint){const steps=Math.max(1,Math.ceil(Math.hypot(e.clientX-gesture.lastX,e.clientY-gesture.lastY)/3));for(let i=1;i<=steps;i++){const c=hit({clientX:gesture.lastX+(e.clientX-gesture.lastX)*i/steps,clientY:gesture.lastY+(e.clientY-gesture.lastY)*i/steps});if(c)paint(c);}gesture.lastX=e.clientX;gesture.lastY=e.clientY;return;}if(mode==='rotate'||gesture.orbit){if(Math.hypot(e.clientX-gesture.x,e.clientY-gesture.y)<3&&!gesture.changed)return;if(!gesture.changed)cameraState();const scale=960/canvas.getBoundingClientRect().width/Math.max(1,camera.zoom);camera.yaw=((gesture.yaw+(e.clientX-gesture.x)*.006*scale+Math.PI)%(Math.PI*2)+Math.PI*2)%(Math.PI*2)-Math.PI;camera.pitch=Math.max(-Math.PI/2,Math.min(Math.PI/2,gesture.pitch+(e.clientY-gesture.y)*.006*scale));gesture.changed=true;draw();}else if(mode==='paint'){const steps=Math.max(1,Math.ceil(Math.hypot(e.clientX-gesture.lastX,e.clientY-gesture.lastY)/3));for(let i=1;i<=steps;i++){const c=hit({clientX:gesture.lastX+(e.clientX-gesture.lastX)*i/steps,clientY:gesture.lastY+(e.clientY-gesture.lastY)*i/steps});if(c)paint(c);}gesture.lastX=e.clientX;gesture.lastY=e.clientY;}};
  canvas.onpointerup=canvas.onpointercancel=e=>{if(!gesture)return;
   if(gesture.regionPaint){gesture=null;regionHint();return;}
   if(gesture.flatPan||gesture.flatPaint){const changed=gesture.changed;gesture=null;if(changed)emit();return;}if(gesture.changed)emit();else{if(!gesture.orbit&&e.type==='pointerup'){select(gesture.cell);cart.inspect(e,gesture.cell);draw();}}gesture=null;};
  function closeMenus(){for(const m of root.querySelectorAll('.map-menu[open]'))m.open=false;}
  root.querySelectorAll('.map-menu').forEach(m=>{
    m.querySelector('summary').addEventListener('click',event=>{
      event.preventDefault();          // details 自己也会 toggle，不拦截就会「开了又关」
      const wasOpen=m.open;
      closeMenus();
      m.open=!wasOpen;
    });
  });
  document.addEventListener('pointerdown',e=>{if(!e.target.closest('.map-menu'))closeMenus();},true);
   const dockToggle=q('#mapDockToggle'),dock=q('#mapDock');
   function setDock(open,restoreFocus=false){
     dock.closest('.map-editor').classList.toggle('map-dock-open',open);
     dockToggle.setAttribute('aria-expanded',String(open));
     if(restoreFocus)dockToggle.focus();
   }
   function showDockSection(index){
     const section=dock.querySelectorAll('details')[index];
     section.open=true;
     setDock(true);
     section.querySelector('summary').focus({preventScroll:true});
     section.scrollIntoView({block:'nearest'});
   }
   dockToggle.onclick=()=>{
     if(dockToggle.getAttribute('aria-expanded')==='true')setDock(false,true);
     else showDockSection(0);
   };
   q('#mapDockClose').onclick=()=>setDock(false,true);
   dock.addEventListener('keydown',event=>{
     if(event.key==='Escape'&&dockToggle.getClientRects().length){setDock(false,true);event.stopPropagation();}
   });
   document.addEventListener('keydown',event=>{
    if(event.key==='Escape'){
       if(event.target instanceof Node&&dock.contains(event.target))return;
      closeMenus();
      if(typeof regionMode!=='undefined'&&regionMode){stopRegionCells();setMode('rotate');}
    } else if(event.key==='Enter'&&typeof regionMode!=='undefined'&&regionMode){
      event.preventDefault();finishRegionCells();
    }
  },true);
  const menuCommands={
    save:()=>q('#save')?.click(),
    exportMapPNG:()=>q('#exportMapPNG')?.click(),
    refreshFromDisk:()=>toast('刷新外部修改请在左侧资源管理器右键「刷新外部修改」'),
    mapShortcuts:()=>modal('地图快捷键与操作',`<ul class="map-shortcuts">
      <li><kbd>V</kbd> 视图（球体旋转 / 投影平移）</li><li><kbd>S</kbd> 选择地块</li><li><kbd>B</kbd> 画地形</li>
      <li><kbd>M</kbd> 地点 / 势力标记</li><li><kbd>R</kbd> 画区域 / 线</li>
      <li><kbd>Ctrl+Z</kbd> 撤销　<kbd>Ctrl+Y</kbd> 重做</li>
      <li><kbd>滚轮</kbd> 缩放　<kbd>Shift+拖动</kbd> 球体平移</li>
      <li>投影模式下：点几下加顶点，<kbd>Enter</kbd> 或双击结束，<kbd>Esc</kbd> 取消</li></ul>`),
     dockLayers:()=>showDockSection(0),
     dockResolution:()=>showDockSection(2),
    allLabelsToggle:()=>{const el=q('#mapAllLabels');if(el){el.checked=!el.checked;el.dispatchEvent(new Event('change'));}},
    refreshFromDisk:()=>toast('刷新外部修改请在左侧资源管理器右键「刷新外部修改」'),
  };
  q('#mapToggleTree').onclick=()=>{
    const workspace=root.closest('.novel-workspace');
    if(workspace)workspace.classList.toggle('tree-overlay');
  };
  root.querySelectorAll('[data-click]').forEach(btn=>btn.onclick=()=>{
    const id=btn.dataset.click;closeMenus();
    if(menuCommands[id]){menuCommands[id]();return;}
    const el=q('#'+id);
    if(el){el.click();return;}
    toast('该命令在当前视图不可用');
  });
  function setMode(value){mode=value;cart.onMode(value==='flatFeature'?'select':value);for(const [id,m]of [['mapRotate','rotate'],['mapSelect','select'],['mapPaint','paint'],['mapMark','marker'],['flatFeatureDraw','flatFeature']])q('#'+id).classList.toggle('selected',m===mode);canvas.style.cursor=mode==='rotate'?'grab':'crosshair';}
  for(const [id,m]of [['mapRotate','rotate'],['mapSelect','select'],['mapPaint','paint'],['mapMark','marker']])q('#'+id).onclick=()=>setMode(m);
  q('#mapTool').onchange=e=>{tool=e.target.value;setMode('paint');};
  root.addEventListener('keydown',e=>{
    if((e.key==='Delete'||e.key==='Backspace')&&!['INPUT','TEXTAREA','SELECT'].includes(e.target.tagName)&&!flatDraft&&!regionMode&&cart.deleteSelected()){e.preventDefault();draw();return;}
    if(e.target!==canvas||e.ctrlKey||e.metaKey||e.altKey)return;
    const map={v:'rotate',s:'select',b:'paint',m:'marker'};
    const key=e.key.toLowerCase();
    if(map[key]){e.preventDefault();setMode(map[key]);if(map[key]==='paint')q('#mapTool').focus({preventScroll:true});}
  });
  function zoom(delta){
    if(projection==='flat'){const value=Math.max(1,Math.min(12,flat.zoom*(1+delta)));if(Math.abs(value-flat.zoom)<1e-6)return;flat.zoom=value;draw();emit();return;}
    const value=Math.max(.6,Math.min(16,camera.zoom+delta));if(value===camera.zoom)return;camera.zoom=value;draw();emit();}
  canvas.addEventListener('wheel',e=>{e.preventDefault();zoom((e.deltaY>0?-.12:.12)*Math.max(1,camera.zoom));},{passive:false});
  q('#mapZoomIn').onclick=()=>zoom(.2*Math.max(1,camera.zoom/3));q('#mapZoomOut').onclick=()=>zoom(-.2*Math.max(1,camera.zoom/3));
  q('#globeReset').onclick=()=>{
    if(projection==='flat'){flat={lon:0,lat:0,zoom:1};draw();emit();return;}
    camera={yaw:0,pitch:0,zoom:1};map.camera=cameraState();draw();emit();};
  function setProjection(next){
    const pick=q('#flatProjection');if(pick)pick.value=flatKind();
    projection=next;
    q('#mapGlobeView').classList.toggle('selected',next==='globe');
    q('#mapFlatView').classList.toggle('selected',next==='flat');
    const railLabel=q('#mapRotate span');if(railLabel)railLabel.textContent=next==='flat'?'平移':'视图';
    q('#mapCompare')?.setAttribute('hidden','');
    const featureGroup=q('#mapFeatureGroup'),projGroup=q('#mapProjGroup'),drawBtn=q('#flatFeatureDraw');
    if(featureGroup)featureGroup.hidden=false;
    if(projGroup)projGroup.hidden=next!=='flat';
    if(drawBtn)drawBtn.hidden=false;
    flatDraft=null;draw();emit();
  }
  q('#mapGlobeView').onclick=()=>setProjection('globe');
  q('#mapFlatView').onclick=()=>setProjection('flat');
  q('#mapRotate').title='拖动画布平移投影视图';
  canvas.onkeydown=e=>{
   if(regionMode){
    if(e.key==='Enter'){e.preventDefault();finishRegionCells();return;}
    if(e.key==='Escape'){e.preventDefault();stopRegionCells();setMode('rotate');return;}
   }
   if(flatDraft&&e.key==='Enter'){e.preventDefault();finishFlatDraft();return;}
   if(flatDraft&&e.key==='Escape'){e.preventDefault();flatDraft=null;setMode('rotate');draw();return;}
   if(projection==='flat'){
    if(e.key==='Enter'&&flatDraft){e.preventDefault();finishFlatDraft();return;}
    if(e.key==='Escape'&&flatDraft){e.preventDefault();flatDraft=null;draw();return;}
    if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)){e.preventDefault();const step=360/((FLAT.w/360)*flat.zoom)/6;if(e.key==='ArrowLeft')flat.lon-=step*6;if(e.key==='ArrowRight')flat.lon+=step*6;if(e.key==='ArrowUp')flat.lat=Math.min(88,flat.lat+step*3);if(e.key==='ArrowDown')flat.lat=Math.max(-88,flat.lat-step*3);flat.lon=((flat.lon+540)%360+360)%360-180;draw();emit();return;}
   }
   if((e.key==='Delete'||e.key==='Backspace')&&!flatDraft&&!regionMode&&cart.deleteSelected()){e.preventDefault();draw();return;}
   if(cart.key(e))return;if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key))return;e.preventDefault();if(e.key==='ArrowLeft')camera.yaw-=.12;if(e.key==='ArrowRight')camera.yaw+=.12;if(e.key==='ArrowUp')camera.pitch=Math.min(Math.PI/2,camera.pitch+.12);if(e.key==='ArrowDown')camera.pitch=Math.max(-Math.PI/2,camera.pitch-.12);camera.yaw=Math.atan2(Math.sin(camera.yaw),Math.cos(camera.yaw));map.camera=cameraState();draw();emit();};
  q('#mapUndo').onclick=()=>{if(!undo.length)return;map.camera=cameraState();redo.push(copy(map));restore(undo.pop());};q('#mapRedo').onclick=()=>{if(!redo.length)return;map.camera=cameraState();undo.push(copy(map));restore(redo.pop());};
  q('#exportMapPNG').onclick=()=>{cancelAnimationFrame(frame);frame=0;paintFrame();
    const a=document.createElement('a');
    if(projection==='flat'){a.download='投影世界地图.png';a.href=canvas.toDataURL('image/png');}
    else {a.download='球形世界地图.png';a.href=cart.exportImage();}
    a.click();};
  q('#globeGenerate').onclick=()=>{if(!confirm('替换当前地形？地点与地理图层会保留，此操作可以撤销。'))return;snapshot();let seed=2166136261;for(const c of q('#globeSeed').value)seed=Math.imul(seed^c.charCodeAt(0),16777619);const phase=(seed>>>0)/4294967296*6.28;mapRev++;map.tiles={};for(const c of cells){const [x,y,z]=c.center,h=Math.sin(3*x+phase)+.75*Math.sin(4*z-phase)+.4*Math.cos(7*x+5*y+phase),wet=Math.cos(5*y+4*z+phase);map.tiles[key(c)]=h<.12?'water':Math.abs(y)>.84?'snow':h>1.35?'mountain':wet<-.4?'desert':wet>.3?'forest':'plain';}map.draftSeed=q('#globeSeed').value;draw();describe();emit();};
  function worldPoint(event){const rect=canvas.getBoundingClientRect(),py=(event.clientY-rect.top)*680/rect.height;if(py>=608)return null;const a=((event.clientX-rect.left)*960/rect.width-480)/radius(),v=-(py-340)/radius(),d=a*a+v*v;if(d>1)return null;const z=Math.sqrt(1-d),cp=Math.cos(camera.pitch),sp=Math.sin(camera.pitch),cy=Math.cos(camera.yaw),sy=Math.sin(camera.yaw),y=v*cp+z*sp,b=z*cp-v*sp,x=a*cy-b*sy,worldZ=b*cy+a*sy;return[Math.atan2(x,worldZ)*180/Math.PI,Math.asin(Math.max(-1,Math.min(1,y)))*180/Math.PI];}
  const cart=SkimanCartography.mount({root,canvas,getCells:()=>cells,terrain,getMap:()=>map,rotate,project,radius,snapshot,emit,draw,activate:setMode,worldPoint,locate(lon,lat){snapshot();if(projection==='flat'){flat.lon=lon;flat.lat=lat;flat.zoom=Math.max(flat.zoom,3);}else{camera.yaw=-lon*Math.PI/180;camera.pitch=lat*Math.PI/180;}draw();emit();},symbols,nodes,onDefinition,onOpen,startRegion:label=>startRegionCells(label),startLine:(kind,label,meta)=>startLineDraft(kind,label,meta),onEditMarker:markerDialog});
  // 把 cartography 自带的图层/图例面板收进右侧栏，画布上方不再堆工具栏
  (()=>{
    const dock=q('#mapDock');if(!dock)return;
    const host=q('#mapDockLayers')||dock;
    for(const el of root.querySelectorAll('.cartography-controls, .map-full-legend')) host.append(el);
    const first=dock.querySelector('details');if(first)first.open=true;
  })();
  function markerDialog(c){
   const existing=map.markers.find(m=>m.x===c.x&&m.y===c.y),maps=nodes.filter(n=>['world_map','local_map'].includes(n.resourceType));
   const d=modal('编辑球面地点',`<form id="mapMarkerForm"><p>地块 #${c.id}</p><label>标签<input id="mapMarkerLabel" value="${esc(existing?.label||'')}"></label><label>关联实体<select id="mapMarkerEntity"><option value="">不关联实体</option>${symbols.map(s=>`<option value="${esc(s.id)}" ${s.id===existing?.entityId?'selected':''}>${esc(s.title)}</option>`).join('')}</select></label><label>关联地图<select id="mapMarkerLink"><option value="">不关联地图</option>${maps.map(n=>`<option value="${esc(n.docId)}" ${n.docId===existing?.mapId?'selected':''}>${esc(n.path)}</option>`).join('')}</select></label><div class="toolbar"><button class="primary">保存标记</button>${existing?'<button type="button" id="removeMapMarker">删除标记</button>':''}${existing?.mapId?'<button type="button" id="openLinkedMap">打开关联地图</button>':''}${existing?.entityId?'<button type="button" id="openMarkerEntity">查阅定义</button>':''}</div></form>`);
   const markerStyle=SkimanMapSymbols.form(document.querySelector('#mapMarkerForm'),existing);
   document.querySelector('#mapMarkerForm').onsubmit=e=>{e.preventDefault();snapshot();const marker={...existing,...markerStyle.read(),id:existing?.id||crypto.randomUUID(),kind:document.querySelector('#mapMarkerKind').value,symbol:document.querySelector('#mapMarkerSymbol').value,color:document.querySelector('#mapMarkerColor').value,x:c.x,y:c.y,label:document.querySelector('#mapMarkerLabel').value,entityId:document.querySelector('#mapMarkerEntity').value,mapId:document.querySelector('#mapMarkerLink').value};if(marker.icon===null)delete marker.icon;marker.description=document.querySelector('#mapMarkerDescription').value;const level=document.querySelector('#mapMarkerLabelLevel').value;if(level==='auto')delete marker.labelLevel;else marker.labelLevel=level;map.markers=map.markers.filter(m=>m!==existing);map.markers.push(marker);cart.sync();draw();describe();emit();d.close();};
   if(existing){document.querySelector('#removeMapMarker').onclick=()=>{snapshot();map.markers=map.markers.filter(m=>m!==existing);cart.sync();draw();describe();emit();d.close();};}
   if(existing?.mapId)document.querySelector('#openLinkedMap').onclick=act(async()=>{const n=maps.find(n=>n.docId===existing.mapId);if(!n)return toast('关联地图已失效');d.close();await onOpen(n.path);});
   if(existing?.entityId)document.querySelector('#openMarkerEntity').onclick=act(async()=>{d.close();await onDefinition(existing.entityId);});
  }
  setProjection(projection);draw();setMode('rotate');
  return {destroy(){cancelAnimationFrame(frame);cart.destroy();brush.destroy();}};
 }
 return {mesh,mount,dimensions,nearest,refine};
})();
if(typeof module!=='undefined')module.exports=SkimanGlobe;
