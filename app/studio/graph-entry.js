import {Graph, InternalEvent, UndoManager, Point} from '@maxgraph/core';
import '@maxgraph/core/css/common.css';

let instance=null;
const uuid=()=>crypto.randomUUID().replaceAll('-','');

export function mount({container,data,symbols,onChange,onOpen}){
 destroy();
 const graph=new Graph(container),manager=new UndoManager(100);
 const originals=new Map(data.nodes.map(n=>[n.entityId,n]));
 const edges=new Map(data.edges.map(e=>[e.id,e]));
 const entities=new Map(symbols.map(s=>[s.id,s]));
 const color=getComputedStyle(container);
 const accent=color.getPropertyValue('--accent').trim()||'#98c7af';
 const panel=color.getPropertyValue('--raised').trim()||'#292e38';
 const text=color.getPropertyValue('--text').trim()||'#dde0e8';
 InternalEvent.disableContextMenu(container);
 graph.setPanning(true);graph.setConnectable(false);graph.setAllowDanglingEdges(false);
 graph.setHtmlLabels(false);graph.isCellEditable=cell=>cell.isEdge();
 graph.setCellsDisconnectable(false);
 const vertexStyle={shape:'label',rounded:false,fillColor:panel,strokeColor:accent,strokeWidth:2,fontColor:text,fontSize:15,whiteSpace:'wrap',align:'left',spacingLeft:40,imageAlign:'left',imageWidth:24,imageHeight:24,spacing:8};
 const edgeStyle={strokeColor:accent,fontColor:text,fontSize:13,labelBackgroundColor:panel,rounded:true,endArrow:'classic'};
 Object.assign(graph.getStylesheet().getDefaultEdgeStyle(),edgeStyle);
 function vertex(id,x,y,width=150,height=58){return graph.insertVertex({id:'n:'+id,value:entities.get(id)?.title||'失效定义',position:[x,y],size:[width,height],style:{...vertexStyle,image:window.SkimanMedia.icon(entities.get(id)?.resourceType||({'人物':'character','地点':'place','势力':'faction','物品':'item_names'})[entities.get(id)?.kind]||'setting')}});}
 graph.batchUpdate(()=>{
  for(const n of data.nodes)vertex(n.entityId,n.x||0,n.y||0,n.width||150,n.height||58);
  for(const e of data.edges){const a=graph.getDataModel().getCell('n:'+e.from),b=graph.getDataModel().getCell('n:'+e.to);if(!a||!b)continue;
   const cell=graph.insertEdge({id:'e:'+e.id,value:e.label,source:a,target:b,style:{...edgeStyle,endArrow:e.directed===false?'none':'classic'}});
   const geo=cell.getGeometry().clone();if(e.points)geo.points=e.points.map(p=>new Point(p.x,p.y));if(e.offset)geo.offset=new Point(e.offset.x,e.offset.y);if(e.labelPosition){geo.x=e.labelPosition.x;geo.y=e.labelPosition.y;}graph.getDataModel().setGeometry(cell,geo);
  }
 });
 if(data.viewport){const v=data.viewport;graph.getView().scaleAndTranslate(v.scale||1,v.x||0,v.y||0);}
 const remember=(_sender,evt)=>manager.undoableEditHappened(evt.getProperty('edit'));
 graph.getDataModel().addListener(InternalEvent.UNDO,remember);graph.getView().addListener(InternalEvent.UNDO,remember);
 function snapshot(){
  const nodes=graph.getChildVertices(graph.getDefaultParent()).map(c=>{const id=c.getId().slice(2),g=c.getGeometry();return {...originals.get(id),entityId:id,x:g.x,y:g.y,width:g.width,height:g.height};});
  const resultEdges=graph.getChildEdges(graph.getDefaultParent()).filter(e=>e.getTerminal(true)&&e.getTerminal(false)).map(e=>{const g=e.getGeometry(),id=e.getId().replace(/^e:/,'');return {...edges.get(id),id,from:e.getTerminal(true).getId().slice(2),to:e.getTerminal(false).getId().slice(2),label:String(e.getValue()||'关系'),directed:e.getStyle().endArrow!=='none',points:g.points?.map(p=>({x:p.x,y:p.y}))||[],offset:g.offset?{x:g.offset.x,y:g.offset.y}:null,labelPosition:{x:g.x,y:g.y}};});
  const view=graph.getView();return {...data,nodes,edges:resultEdges,viewport:{scale:view.scale,x:view.translate.x,y:view.translate.y}};
 }
 const changed=()=>onChange(snapshot());
 graph.getDataModel().addListener(InternalEvent.CHANGE,changed);
 for(const event of [InternalEvent.SCALE,InternalEvent.TRANSLATE,InternalEvent.SCALE_AND_TRANSLATE])graph.getView().addListener(event,changed);
 graph.addListener(InternalEvent.DOUBLE_CLICK,(_sender,evt)=>{const c=evt.getProperty('cell');if(c?.isVertex())onOpen(c.getId().slice(2));});
 function key(e){if(e.isComposing||e.target.closest('input,textarea,[contenteditable=true]'))return;const mod=e.ctrlKey||e.metaKey;
  if(e.key==='Delete'||e.key==='Backspace'){e.preventDefault();graph.removeCells(graph.getSelectionCells(),true);}
  if(mod&&e.key.toLowerCase()==='z'){e.preventDefault();e.shiftKey?manager.redo():manager.undo();}
  if(mod&&e.key.toLowerCase()==='y'){e.preventDefault();manager.redo();}
 }
 container.addEventListener('keydown',key);
 instance={graph,manager,container,key,vertex,snapshot,entities};manager.clear();
}
export function destroy(){if(!instance)return;instance.container.removeEventListener('keydown',instance.key);instance.manager.clear();instance.graph.destroy();instance=null;}
export function addNode(id){if(!instance)return;const{graph,entities,vertex}=instance;if(!entities.has(id))return;if(graph.getDataModel().getCell('n:'+id))return;const n=graph.getChildVertices(graph.getDefaultParent()).length;graph.batchUpdate(()=>vertex(id,45+(n%3)*205,45+Math.floor(n/3)*125));}
export function addEdge(from,to,label,directed=true){if(!instance)return;const g=instance.graph;g.batchUpdate(()=>g.insertEdge({id:'e:'+uuid(),value:label,source:g.getDataModel().getCell('n:'+from),target:g.getDataModel().getCell('n:'+to),style:{endArrow:directed?'classic':'none'}}));}
export function zoomIn(){instance?.graph.zoomIn();}
export function zoomOut(){instance?.graph.zoomOut();}
export function fit(){instance?.graph.fit();}
export function undo(){instance?.manager.undo();}
export function redo(){instance?.manager.redo();}
export function remove(){if(instance)instance.graph.removeCells(instance.graph.getSelectionCells(),true);}
export function toggleConnect(){if(!instance)return false;const g=instance.graph;g.setConnectable(!g.isConnectable());return g.isConnectable();}
export function snapshot(){return instance?.snapshot();}
export function commit(){if(instance?.graph.isEditing())instance.graph.stopEditing(false);}
