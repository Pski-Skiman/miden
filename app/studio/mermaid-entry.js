import mermaid from 'mermaid';
import DOMPurify from 'dompurify';
let sequence=0;
export async function draw(box,code){
  mermaid.initialize({startOnLoad:false,securityLevel:'strict',theme:document.documentElement.dataset.theme==='light'?'default':'dark',suppressErrorRendering:true,flowchart:{htmlLabels:false}});
  const {svg}=await mermaid.render('midenDiagram'+(++sequence),code);
  if(!box.isConnected)return;
  const output=document.createElement('div');output.className='md-svg';output.innerHTML=DOMPurify.sanitize(svg,{USE_PROFILES:{svg:true,svgFilters:true},FORBID_TAGS:['foreignObject','a','image']});
  box.querySelector('.md-svg')?.remove();box.append(output);
  const button=box.querySelector('button');button.disabled=false;button.textContent='切换图表 / 源码';const pre=box.querySelector('pre');pre.hidden=true;
  button.onclick=()=>{pre.hidden=!pre.hidden;output.hidden=!output.hidden;};
}
