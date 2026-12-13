import {fromMarkdown} from 'mdast-util-from-markdown';
import {gfm} from 'micromark-extension-gfm';
import {gfmFromMarkdown} from 'mdast-util-gfm';
import {decodeString} from 'micromark-util-decode-string';

// 阅读视图由 Markdown 生成。可选中的文本节点保留对应原文的 UTF-16 位置，供批注回指。
const maps=new WeakMap();
export function parse(text){
  const front=text.match(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/);
  return fromMarkdown(front?front[0].replace(/[^\r\n]/g,' ')+text.slice(front[0].length):text,{extensions:[gfm()],mdastExtensions:[gfmFromMarkdown()]});
}
export function decodedMap(raw,offset){
  let value='',starts=[],ends=[];
  for(let i=0;i<raw.length;){
    const m=raw.slice(i).match(/^(?:\\[!"#$%&'()*+,\-./:;<=>?@[\]\\^_`{|}~]|&(?:#[xX][\da-fA-F]+|#\d+|[a-zA-Z][a-zA-Z\d]+);|\r\n)/);
    const part=m?m[0]:raw[i],out=part==='\r\n'?'\n':decodeString(part);
    for(let j=0;j<out.length;j++){starts.push(offset+i);ends.push(offset+i+part.length);}
    value+=out;i+=part.length;
  }
  return {value,starts,ends};
}
export function selection(root,sel=window.getSelection()){
  if(!sel?.rangeCount||sel.isCollapsed)throw Error('先在阅读区选择文字');
  const r=sel.getRangeAt(0);if(!root.contains(r.commonAncestorContainer))throw Error('请在当前文档内选择');
  // 先用选区找出渲染后的文本节点，再查源位置映射。转义、实体和标记会改变可见文本长度。
  const leaves=[];const walk=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
  while(walk.nextNode()){const n=walk.currentNode;if(r.intersectsNode(n)&&n.length)leaves.push(n);}
  const used=leaves.filter(n=>!(n===r.startContainer&&r.startOffset===n.length)&&!(n===r.endContainer&&r.endOffset===0));
  if(!used.length||used.some(n=>!maps.has(n)))throw Error('该选区包含图表、代码或复杂结构，请切到源码选择');
  const first=used[0],last=used.at(-1),a=first===r.startContainer?r.startOffset:0,b=last===r.endContainer?r.endOffset:last.length;
  const start=maps.get(first).starts[a],end=maps.get(last).ends[b-1];
  if(start==null||end==null||end<=start)throw Error('无法准确定位，请切到源码选择');
  return {start,end,quote:root._markdownText.slice(start,end),displayQuote:r.toString()};
}
export function headings(text){const out=[],seen=new Map();function visit(n){if(n.type==='heading'){const label=plain(n),slug=label.toLowerCase().replace(/[^\p{L}\p{N}_\-\s]/gu,'').trim().replace(/\s+/g,'-'),count=seen.get(slug)||0;seen.set(slug,count+1);out.push({label,id:slug+(count?'-'+count:''),from:n.position.start.offset,depth:n.depth});}n.children?.forEach(visit);}visit(parse(text));return out;}
const plain=n=>n.value??n.children?.map(plain).join('')??'';
export function links(text){const out=[];function visit(n){if(n.type==='link')out.push(n.url);if(n.type==='text')for(const m of n.value.matchAll(/\[\[([^\]\n]+)\]\]/g))out.push(m[1].split('|')[0]);n.children?.forEach(visit);}visit(parse(text));return out;}
export function render(root,text,options={}){
  root.replaceChildren();root.classList.add('markdown-document');root._markdownText=text;
  const tree=parse(text),hs=headings(text);let hi=0;const definitions=new Map();
  function collect(n){if(n.type==='definition')definitions.set(n.identifier,n);n.children?.forEach(collect);}collect(tree);
  function el(tag,parent){const e=document.createElement(tag);parent.append(e);return e;}
  function leaf(parent,value,map){
    if(map&&value===map.value&&options.annotations?.length){let at=0;while(at<value.length){const marked=options.annotations.some(a=>a.start<map.ends[at]&&a.end>map.starts[at]);let end=at+1;while(end<value.length&&options.annotations.some(a=>a.start<map.ends[end]&&a.end>map.starts[end])===marked)end++;const host=marked?el('mark',parent):parent,t=document.createTextNode(value.slice(at,end));host.append(t);maps.set(t,{value:t.data,starts:map.starts.slice(at,end),ends:map.ends.slice(at,end)});at=end;}return;}
    const t=document.createTextNode(value);parent.append(t);if(map&&value===map.value)maps.set(t,map);return t;
  }
  /* 中文正文里以 4 个半角空格缩进的段落会被 Markdown 当成缩进代码块，整段套上代码背景。
     这里按普通段落显示原文行，并逐字符保留原文偏移，阅读态批注选区仍能定位。 */
  function indentedLeaf(parent,raw,offset){
    const chars=[],starts=[],ends=[];
    for(let i=0;i<raw.length;i++){
      const ch=raw[i];
      if(i===raw.length-1&&(ch==='\n'||ch==='\r'))continue;
      if(ch===' '||ch==='\t'){let j=i;while(j<raw.length&&(raw[j]===' '||raw[j]==='\t'))j++;if(j>=raw.length||raw[j]==='\n'||raw[j]==='\r'){i=j-1;continue;}}
      chars.push(ch);starts.push(offset+i);ends.push(offset+i+1);
    }
    const t=document.createTextNode(chars.join(''));parent.append(t);
    maps.set(t,{value:t.data,starts,ends});return t;
  }
  function anchor(parent,url,label){const a=el('a',parent);a.href='#';a.dataset.mdLink=url;a.title=url;a.onmouseenter=async()=>{if(options.onPreview&&!/^[a-z]+:/i.test(url)){try{const preview=await options.onPreview(url);if(a.isConnected)a.title=preview;}catch(e){a.title=e.message;}}};a.onclick=e=>{e.preventDefault();if(/^https?:\/\//i.test(url)){window.open(url,'_blank','noopener,noreferrer');return;}options.onLink?.(url);};return a;}
  function children(n,parent){let target=parent,stack=[];for(const c of n.children||[]){
    if(c.type==='html'){
      const open=c.value.match(/^<(mark|u|sup|sub|span)(?:\s+style="color:(#[\da-fA-F]{6})")?\s*>$/),close=c.value.match(/^<\/(mark|u|sup|sub|span)>$/);
      if(open){stack.push(target);target=el(open[1],target);if(open[2])target.style.color=open[2];continue;}
      if(close&&target.tagName.toLowerCase()===close[1]&&stack.length){target=stack.pop();continue;}
    }
    node(c,target);
  }}
  function node(n,parent){
    const from=n.position?.start.offset,to=n.position?.end.offset;
    if(n.type==='text'){
      const map=decodedMap(text.slice(from,to),from);let at=0;
      for(const m of n.value.matchAll(/\[\[([^\]\n]+)\]\]/g)){
        const add=(v,a,b,p)=>leaf(p,v,map.value===n.value?{value:v,starts:map.starts.slice(a,b),ends:map.ends.slice(a,b)}:null);
        add(n.value.slice(at,m.index),at,m.index,parent);const [url,label]=m[1].split('|'),display=label||url;
        const a=anchor(parent,url,display),start=m.index+2+(label?url.length+1:0);add(display,start,start+display.length,a);at=m.index+m[0].length;
      }
      const value=n.value.slice(at);leaf(parent,value,map.value===n.value?{value,starts:map.starts.slice(at),ends:map.ends.slice(at)}:null);return;
    }
    if(n.type==='definition')return;
    if(n.type==='code'&&!n.lang&&!/^[ \t]*(?:```|~~~)/.test(text.slice(from,to))&&/[\u3400-\u9fff]/.test(n.value)){
      const p=el('p',parent);p.className='md-indented';indentedLeaf(p,text.slice(from,to),from);return;
    }
    if(n.type==='code'){const box=el('div',parent),pre=el('pre',box);leaf(el('code',pre),n.value);if(n.lang==='mermaid'){box.className='md-diagram';const draw=el('button',box);draw.textContent='显示图表';draw.onclick=async()=>{draw.disabled=true;try{if(/%%\{|^\s*---/m.test(n.value))throw Error('不支持文档内配置指令');if(!/^\s*(?:%%[^\n]*\n\s*)*(?:flowchart|graph|sequenceDiagram|stateDiagram(?:-v2)?|timeline)\b/.test(n.value))throw Error('当前支持流程、时序、状态和时间线图');if(/(?:https?:|data:|file:|javascript:|url\s*\()/i.test(n.value))throw Error('图块不允许外部资源，请使用普通图片入口');const lib=await import('./mermaid.js');await lib.draw(box,n.value);}catch(e){draw.disabled=false;draw.textContent='图表错误：'+e.message;}};const copy=el('button',box);copy.textContent='复制图表源码';copy.onclick=()=>navigator.clipboard.writeText(n.value).catch(()=>{copy.textContent='请在源码中选择复制';});if(options.diagrams!==false)draw.click();}return;}
    if(n.type==='inlineCode'){leaf(el('code',parent),n.value);return;}
    if(n.type==='html'){leaf(parent,n.value);return;}
    if(n.type==='image'||n.type==='imageReference'){
      const url=n.url||definitions.get(n.identifier)?.url,button=el('button',parent);button.textContent='加载图片：'+(n.alt||url||'断开的图片');button.onclick=()=>{const src=options.imageURL?.(url);if(!src){button.textContent='图片路径不可用';return;}const img=document.createElement('img');img.alt=n.alt||'';img.src=src;img.referrerPolicy='no-referrer';button.replaceWith(img);};return;
    }
    if(n.type==='link'||n.type==='linkReference'){const url=n.url||definitions.get(n.identifier)?.url;if(!url){children(n,parent);return;}children(n,anchor(parent,url));return;}
    if(n.type==='break'){el('br',parent);return;}
    if(n.type==='thematicBreak'){el('hr',parent);return;}
    const tags={root:null,paragraph:'p',strong:'strong',emphasis:'em',delete:'del',blockquote:'blockquote',list:n.ordered?'ol':'ul',listItem:'li',heading:'h'+n.depth,table:'table',tableRow:'tr',tableCell:'td'};
    const target=tags[n.type]?el(tags[n.type],parent):parent;
    if(n.type==='heading')target.id=hs[hi++].id;
    if(n.type==='list'&&n.ordered&&n.start)target.start=n.start;
    if(n.type==='table')for(const row of n.children)row.children.forEach((cell,i)=>cell.align=n.align?.[i]);
    if(n.type==='tableCell'&&n.align)target.style.textAlign=n.align;
    if(n.type==='listItem'&&n.checked!=null){target.classList.add('md-task');const check=el('input',target);check.type='checkbox';check.checked=n.checked;check.disabled=!options.onTask;check.onchange=()=>{const m=text.slice(from,to).match(/\[[ xX]\]/);if(m)options.onTask(from+m.index+1,check.checked);};}
    children(n,target);
  }
  node(tree,root);return hs;
}
