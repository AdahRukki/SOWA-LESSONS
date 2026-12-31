import {Extension,Mark,Node,mergeAttributes} from '@tiptap/core';
import type {Editor} from '@tiptap/core';
import {Plugin} from '@tiptap/pm/state';
import {DOMParser as ProseMirrorDOMParser} from '@tiptap/pm/model';
import {LessonMathNode} from './LessonMathNode';
import {mathSourceHTML,mathPlainTextHTML} from './lessonMath.mjs';
import {formatLessonHTML,headingRole,inheritedAlignment,structuredLessonText} from './lessonHeadingFormat.mjs';

export const fonts=['Georgia','Arial','Times New Roman','Calibri','Cambria','Verdana','Courier New'];
const safeColor=(v:string|null)=>v&&(/^(#[0-9a-f]{3,8}|rgba?\([\d., %]+\)|[a-z]+)$/i.test(v))?v:null;
const safeFont=(v:string|null)=>v&&fonts.includes(v.replace(/["']/g,''))?v.replace(/["']/g,''):null;
const size=(v:string|null)=>v&&/^\d+(\.\d+)?(pt|px)$/.test(v)&&parseFloat(v)>=6&&parseFloat(v)<=96?v:null;
const styleAttr=(css:string,read:(el:HTMLElement)=>string|null)=>({default:null,parseHTML:read,renderHTML:(attrs:Record<string,unknown>)=>({})});
export const UnderlineMark=Mark.create({name:'underline',parseHTML(){return [{tag:'u'},{style:'text-decoration',getAttrs:value=>String(value).includes('underline')?{}:false},{style:'text-decoration-line',getAttrs:value=>String(value).includes('underline')?{}:false}]},renderHTML(){return ['u',0]},addKeyboardShortcuts(){return {'Mod-u':()=>this.editor.commands.toggleMark(this.name)}}});
export const SubscriptMark=Mark.create({name:'subscript',excludes:'superscript',parseHTML(){return [{tag:'sub'},{style:'vertical-align=sub'}]},renderHTML(){return ['sub',0]}});
export const SuperscriptMark=Mark.create({name:'superscript',excludes:'subscript',parseHTML(){return [{tag:'sup'},{style:'vertical-align=super'}]},renderHTML(){return ['sup',0]}});
export const TextAppearance=Mark.create({
 name:'textAppearance',
 addAttributes(){return {
  fontFamily:{default:null,parseHTML:el=>safeFont(el.style.fontFamily),renderHTML:a=>a.fontFamily?{style:'font-family:'+a.fontFamily}:{}},
  fontSize:{default:null,parseHTML:el=>size(el.style.fontSize),renderHTML:a=>a.fontSize?{style:'font-size:'+a.fontSize}:{}},
  color:{default:null,parseHTML:el=>safeColor(el.style.color),renderHTML:a=>a.color?{style:'color:'+a.color}:{}},
  backgroundColor:{default:null,parseHTML:el=>safeColor(el.style.backgroundColor),renderHTML:a=>a.backgroundColor?{style:'background-color:'+a.backgroundColor}:{}}
 }},
 parseHTML(){return [{tag:'span[style]',getAttrs:dom=>{const s=(dom as HTMLElement).style;return s.fontFamily||s.fontSize||s.color||s.backgroundColor?{}:false}},{tag:'mark',getAttrs:()=>({backgroundColor:'#ffff00'})},{tag:'font',getAttrs:dom=>{const el=dom as HTMLElement;return {color:safeColor(el.getAttribute('color')),fontFamily:safeFont(el.getAttribute('face'))}}}]},
 renderHTML({HTMLAttributes}){return ['span',mergeAttributes(HTMLAttributes),0]}
});
const blockAttrs=['textAlign','lineHeight','indent'] as const;
export const ParagraphAppearance=Extension.create({
 name:'paragraphAppearance',
 addGlobalAttributes(){return [{types:['paragraph','heading'],attributes:{
  textAlign:{default:null,parseHTML:el=>{return inheritedAlignment(el)},renderHTML:a=>a.textAlign?{style:'text-align:'+a.textAlign}:{}},
  lineHeight:{default:null,parseHTML:el=>{const v=parseFloat(el.style.lineHeight);return Number.isFinite(v)&&v>=1&&v<=3&&!el.style.lineHeight.includes('px')?v:null},renderHTML:a=>a.lineHeight?{style:'line-height:'+a.lineHeight}:{}},
  indent:{default:0,parseHTML:el=>{const v=parseFloat(el.style.marginLeft);return Number.isFinite(v)?Math.max(0,Math.min(120,v)):0},renderHTML:a=>a.indent?{style:'margin-left:'+a.indent+'px'}:{}}
 }}]},
 addKeyboardShortcuts(){return {'Mod-Shift-l':()=>setBlock(this.editor,{textAlign:'left'}),'Mod-Shift-e':()=>setBlock(this.editor,{textAlign:'center'}),'Mod-Shift-r':()=>setBlock(this.editor,{textAlign:'right'}),'Mod-Shift-j':()=>setBlock(this.editor,{textAlign:'justify'})}}
});
// Heading roles are semantic defaults, independent of explicit textAlign.
// Reclassify on edits so a newly typed or renamed heading behaves consistently.
export const LessonHeadingAppearance=Extension.create({
 name:'lessonHeadingAppearance',
 addGlobalAttributes(){return [{types:['heading'],attributes:{
  lessonHeadingRole:{default:null,parseHTML:el=>headingRole(Number(el.tagName.slice(1)),el.textContent),renderHTML:a=>a.lessonHeadingRole?{'data-lesson-heading':a.lessonHeadingRole}:{}}
 }}]},
 addProseMirrorPlugins(){return [new Plugin({
  props:{
   transformPastedHTML:html=>mathSourceHTML(formatLessonHTML(html,'paste')),
   handlePaste(view,event){
    const clipboard=event.clipboardData;
    if(!clipboard||clipboard.getData('text/html'))return false;
    const plain=clipboard.getData('text/plain');
    const structured=structuredLessonText(plain);
    const html=structured?mathSourceHTML(structured):mathPlainTextHTML(plain);
    if(!html)return false;
    const dom=new DOMParser().parseFromString(html,'text/html').body;
    const slice=ProseMirrorDOMParser.fromSchema(view.state.schema).parseSlice(dom,{preserveWhitespace:true});
    view.dispatch(view.state.tr.replaceSelection(slice).scrollIntoView().setMeta('paste',true).setMeta('uiEvent','paste'));
    return true;
   }
  },
  appendTransaction(transactions,_oldState,newState){
   if(!transactions.some(t=>t.docChanged))return null;
   const tr=newState.tr;
   newState.doc.descendants((node,pos)=>{
    if(node.type.name!=='heading')return;
    const role=headingRole(Number(node.attrs.level),node.textContent);
    if(node.attrs.lessonHeadingRole!==role)tr.setNodeMarkup(pos,undefined,{...node.attrs,lessonHeadingRole:role},node.marks);
   });
   return tr.docChanged?tr:null;
  }
 })]}
});
export const CellAppearance=Extension.create({
 name:'cellAppearance',
 addGlobalAttributes(){return [{types:['tableCell','tableHeader'],attributes:{
  cellBackground:{default:null,parseHTML:el=>safeColor(el.style.backgroundColor),renderHTML:a=>a.cellBackground?{style:'background-color:'+a.cellBackground}:{}},
  cellVertical:{default:null,parseHTML:el=>['top','middle','bottom'].includes(el.style.verticalAlign)?el.style.verticalAlign:null,renderHTML:a=>a.cellVertical?{style:'vertical-align:'+a.cellVertical}:{}},
  cellBorder:{default:null,parseHTML:el=>el.style.borderStyle&&['solid','dashed','dotted','double','none'].includes(el.style.borderStyle)?el.style.borderStyle:null,renderHTML:a=>a.cellBorder?{style:'border-style:'+a.cellBorder}:{}},
  cellBorderWidth:{default:null,parseHTML:el=>{const n=parseFloat(el.style.borderWidth);return Number.isFinite(n)?Math.max(0,Math.min(6,n)):null},renderHTML:a=>a.cellBorderWidth!==null?{style:'border-width:'+a.cellBorderWidth+'px'}:{}},
  cellBorderColor:{default:null,parseHTML:el=>safeColor(el.style.borderColor),renderHTML:a=>a.cellBorderColor?{style:'border-color:'+a.cellBorderColor}:{}}
 }}]}
});
export function insertPageBreak(editor:Editor){
 return editor.chain().focus().insertContent([{type:'pageBreak'},{type:'paragraph'}]).run();
}
export const PageBreak=Node.create({name:'pageBreak',priority:1100,addKeyboardShortcuts(){return {'Mod-Enter':()=>insertPageBreak(this.editor)}},group:'block',atom:true,selectable:true,parseHTML(){return [{tag:'div[data-page-break]'},{tag:'div[style*="page-break-before: always"]'}]},renderHTML(){return ['div',{'data-page-break':'true',class:'manual-page-break',contenteditable:'false'}]}});
const LessonLink=Mark.create({name:'lessonLink',inclusive:false,addAttributes(){return {href:{default:null}}},parseHTML(){return [{tag:'a[href]',getAttrs:el=>/^(https?:\/\/|mailto:)/i.test((el as HTMLElement).getAttribute('href')||'')?{}:false}]},renderHTML({HTMLAttributes}){return ['a',{href:HTMLAttributes.href,rel:'noopener noreferrer'},0]}});
export const editorFormatting=[LessonMathNode,LessonLink,UnderlineMark,SubscriptMark,SuperscriptMark,TextAppearance,ParagraphAppearance,LessonHeadingAppearance,CellAppearance,PageBreak];
export function setBlock(editor:Editor,attrs:Record<string,unknown>){
 return editor.commands.command(({state,tr,dispatch})=>{
  const {from,to,$from}=state.selection;const positions=new Set<number>();
  if(from===to){for(let d=$from.depth;d>0;d--){const n=$from.node(d);if(n.type.name==='paragraph'||n.type.name==='heading'){positions.add($from.before(d));break}}}
  else state.doc.nodesBetween(from,to,(n,pos)=>{if(n.type.name==='paragraph'||n.type.name==='heading')positions.add(pos)});
  if(dispatch)positions.forEach(pos=>{const node=tr.doc.nodeAt(pos);if(node)tr.setNodeMarkup(pos,undefined,{...node.attrs,...attrs})});
  return positions.size>0;
 });
}
export function blockStyle(editor:Editor){const attrs=editor.isActive('heading')?editor.getAttributes('heading'):editor.getAttributes('paragraph');return Object.fromEntries(blockAttrs.map(key=>[key,attrs[key]??(key==='indent'?0:null)]))}
export {type Revision,addRevision} from './revisions';
export function textMatches(editor:Editor,query:string){
 const matches:{from:number;to:number}[]=[];if(!query)return matches;
 const needle=query.toLowerCase();
 editor.state.doc.descendants((node,pos)=>{if(!node.isTextblock)return;const value=node.textBetween(0,node.content.size,'','\ufffc').toLowerCase();let start=0;while(start<value.length){const i=value.indexOf(needle,start);if(i<0)break;matches.push({from:pos+1+i,to:pos+1+i+needle.length});start=i+needle.length}});
 return matches;
}

