import {EditorView,basicSetup} from 'codemirror';
import {Compartment,EditorState} from '@codemirror/state';
import {keymap,hoverTooltip,Decoration,ViewPlugin} from '@codemirror/view';
import {autocompletion,startCompletion,acceptCompletion,closeCompletion} from '@codemirror/autocomplete';
import {setDiagnostics} from '@codemirror/lint';
import {openSearchPanel} from '@codemirror/search';
import {undo, redo, undoDepth, redoDepth} from '@codemirror/commands';

/* 富文本渲染：源文件仍是 Markdown，编辑器把标记渲染成 Word 那样的观感。
 * 规则：选区碰到哪段格式，就显示那段格式的原始标记，方便直接改；离开后标记隐藏。 */
const markdownMode=new Compartment();
function richDecorations(rt){
  let cacheText=null,cacheList=[],cacheTree=null;
  function tokenList(text){if(cacheText!==text){cacheText=text;cacheTree=window.MidenMarkdown?.parse(text);cacheList=rt.tokens(text);const blocked=[];/* 围栏代码块与行内代码保持原文；中文正文里 4 个空格缩进的段落会被 Markdown 当成缩进代码块，仍按正文处理格式，与阅读模式一致。 */function skip(n){if(n.type==='inlineCode'){blocked.push([n.position.start.offset,n.position.end.offset]);}else if(n.type==='code'){const raw=text.slice(n.position.start.offset,n.position.end.offset);if(/^[ \t]*(?:```|~~~)/.test(raw))blocked.push([n.position.start.offset,n.position.end.offset]);}n.children?.forEach(skip);}if(cacheTree)skip(cacheTree);cacheList=cacheList.filter(t=>!blocked.some(([a,b])=>t.from>=a&&t.to<=b));}return cacheList;}
  function build(view){
    const list=tokenList(view.state.doc.toString());
    if(view.composing)return Decoration.none;
    const ranges=view.state.selection.ranges;
    const first=view.visibleRanges[0],last=view.visibleRanges[view.visibleRanges.length-1];
    const from=first?first.from:0,to=last?last.to:view.state.doc.length;
    const decos=[];
    for(const token of list){
      if(token.to<from-2000||token.from>to+2000)continue;
      const touched=ranges.some(r=>r.from<=token.to&&r.to>=token.from);
      if(!touched)for(const[s,e]of token.markers)decos.push(Decoration.replace({}).range(s,e));
      const cls={strong:'rt-strong',em:'rt-em',mark:'rt-mark',color:'rt-color',underline:'rt-underline',strike:'rt-strike',sup:'rt-sup',sub:'rt-sub'}[token.kind];
      const attributes=token.kind==='color'?{style:'color:'+token.attrs.color}:undefined;
      decos.push(Decoration.mark({class:cls,attributes}).range(token.content[0],token.content[1]));
    }
    const tree=cacheTree;
    function blocks(n){if(n.type==='heading'){
      const at=n.position.start.offset,line=view.state.doc.lineAt(at);decos.push(Decoration.line({class:'md-heading md-h'+n.depth}).range(line.from));
      const m=line.text.match(/^#{1,6} +/);if(m&&!ranges.some(r=>r.from<=line.to&&r.to>=line.from))decos.push(Decoration.replace({}).range(line.from,line.from+m[0].length));
    }n.children?.forEach(blocks);}if(tree)blocks(tree);
    return Decoration.set(decos.sort((a,b)=>a.from-b.from||a.to-b.to),true);
  }
  return ViewPlugin.fromClass(class{
    constructor(view){this.decorations=build(view);}
    update(update){if(update.docChanged||update.viewportChanged||update.selectionSet)this.decorations=build(update.view);}
  },{decorations:value=>value.decorations});
}

export function create({parent,doc,previous,onChange,onHistory,notes,completionNotes=notes,onDefinition,onReferences,onSave,richText=null,textTools=null,documentLinks=()=>[]}) {
  let view=null;
  function snap(selection,text){
    if(!richText||!richText.snapSelection)return {from:selection.from,to:selection.to};
    return richText.snapSelection(text,selection.from,selection.to);
  }
  function applyFormat(action,arg){
    if(!view||!richText)return false;
    const selection=view.state.selection.main,text=view.state.doc.toString();
    const span=snap(selection,text);
    const result=richText.apply(text,span.from,span.to,action,arg);
    if(!result)return false;
    view.dispatch({changes:{from:0,to:text.length,insert:result.text},selection:{anchor:result.from,head:result.to},userEvent:'input.format'});
    view.focus();
    return true;
  }
  function insertText(value){
    if(!view||!value)return false;
    const s=view.state.selection.main;
    view.dispatch({changes:{from:s.from,to:s.to,insert:value},selection:{anchor:s.from+value.length},userEvent:'input.symbol',scrollIntoView:true});
    view.focus();
    return true;
  }
  function indentLines(delta){
    if(!view||!textTools)return false;
    const selection=view.state.selection.main,text=view.state.doc.toString();
    const result=textTools.indentParagraphs(text,selection.from,selection.to,delta);
    if(!result)return false;
    view.dispatch({changes:{from:0,to:text.length,insert:result.text},selection:{anchor:result.from,head:result.to},userEvent:'input.indent',scrollIntoView:true});
    view.focus();
    return true;
  }
  function selectRange(from,to){
    if(!view)return;
    const max=view.state.doc.length;
    view.dispatch({selection:{anchor:Math.min(from,max),head:Math.min(to,max)},scrollIntoView:true});
  }
  function replaceMatches(matches,value){
    if(!view||!matches||!matches.length)return 0;
    view.dispatch({changes:matches.map(m=>({from:m.from,to:m.to,insert:value})),userEvent:'input.replace'});
    return matches.length;
  }
  const docText=()=>view?view.state.doc.toString():'';
  function undoText(){if(!view)return false;if(undoDepth(view.state)===0)return false;undo(view);view.focus();return true;}
  function redoText(){if(!view)return false;if(redoDepth(view.state)===0)return false;redo(view);view.focus();return true;}
  const canUndo=()=>Boolean(view)&&undoDepth(view.state)>0;
  const canRedo=()=>Boolean(view)&&redoDepth(view.state)>0;
  function matchAt(state,pos){const text=state.doc.toString();const terms=notes().flatMap(note=>[note.title,...note.aliases].map(term=>({note,term}))).sort((a,b)=>b.term.length-a.term.length);for(const{note,term}of terms){let from=Math.max(0,pos-term.length);while(from<=pos){if(text.slice(from,from+term.length)===term&&from<=pos&&from+term.length>=pos)return {note,term,from,to:from+term.length};from++;}}return null;}
  async function completion(context){
    const wiki=context.matchBefore(/\[\[[^\]\n]*/);if(wiki){const typed=wiki.text.slice(2);return {from:wiki.from+2,options:(await documentLinks(typed)).map(label=>({label,type:'text',apply:label+']]'}))};}
    const word=context.matchBefore(/[\u3400-\u9fffA-Za-z0-9_]{0,40}/);
    if(!word||(!context.explicit&&word.from===word.to))return null;
    for(let length=word.text.length;length>=(context.explicit?0:1);length--){
      const typed=length?word.text.slice(-length):'';
      const matches=completionNotes().filter(n=>[n.title,...n.aliases].some(t=>t.startsWith(typed)));
      if(matches.length)return {from:context.pos-length,options:matches.map(n=>({label:n.title,type:n.kind==='人物'?'class':n.kind==='规则'?'constant':'variable',detail:`${n.kind} · ${n.status} · ${n.source||n.doc||''}`,info:[n.aliases.length?'别名：'+n.aliases.join('、'):'',n.description||''].filter(Boolean).join('\n'),apply:n.title})),filter:false};
    }
    return null;
  }
  const bindings=[
    {key:'Mod-s',run:()=>{onSave();return true;}},
    {key:'Mod-z',run:undoText},
    {key:'Mod-Shift-z',run:redoText},
    {key:'Mod-y',run:redoText},
    {key:'Ctrl-Space',run:startCompletion},
    {key:'Tab',run:v=>!v.composing&&acceptCompletion(v)},
    {key:'Tab',run:()=>indentLines(1)},
    {key:'Shift-Tab',run:()=>indentLines(-1)},
    {key:'Mod-m',run:()=>indentLines(1)},
    {key:'Mod-Shift-m',run:()=>indentLines(-1)},
    {key:'Escape',run:closeCompletion},
    {key:'F12',run:v=>{const match=matchAt(v.state,v.state.selection.main.head);if(match)onDefinition(match.note.id,match.term);return Boolean(match);}},
    {key:'Shift-F12',run:v=>{const match=matchAt(v.state,v.state.selection.main.head);if(match)onReferences(match.note.title);return Boolean(match);}}
  ];
  if(richText)bindings.push(
    {key:'Mod-b',run:()=>applyFormat('bold')},
    {key:'Mod-i',run:()=>applyFormat('italic')},
    {key:'Mod-u',run:()=>applyFormat('underline')},
    {key:'Mod-Shift-x',run:()=>applyFormat('strike')},
    {key:'Mod-Shift-h',run:()=>applyFormat('mark')}
  );
  const shortcuts=keymap.of(bindings);
  const extensions=[shortcuts,basicSetup,EditorView.lineWrapping,autocompletion({override:[completion]}),
    EditorView.updateListener.of(update=>{if(update.docChanged)onChange(update.state.doc.toString());
      if(onHistory&&(update.docChanged||update.selectionSet))onHistory(undoDepth(update.state),redoDepth(update.state));}),
    hoverTooltip((view,pos)=>{const hit=matchAt(view.state,pos);if(!hit)return null;return {pos:hit.from,end:hit.to,above:true,create(){const dom=document.createElement('div');dom.className='entry-hover';dom.textContent=`${hit.note.title} · ${hit.note.kind} · ${hit.note.status}　F12 查看资料`;return {dom};}};})];
  if(richText)extensions.push(markdownMode.of(richDecorations(richText)));
  view=new EditorView({parent,state:previous||EditorState.create({doc,extensions})});
  view.setMarkdownMode=mode=>view.dispatch({effects:markdownMode.reconfigure(mode==='source'?[]:[richDecorations(richText)])});
  view.applyFormat=applyFormat;
  view.indentLines=indentLines;
  view.insertText=insertText;
  view.selectRange=selectRange;
  view.replaceMatches=replaceMatches;
  view.docText=docText;
  view.undoText=undoText;
  view.redoText=redoText;
  view.canUndo=canUndo;
  view.canRedo=canRedo;
  view.richTextEnabled=Boolean(richText);
  return view;
}
export {setDiagnostics,openSearchPanel,startCompletion};
