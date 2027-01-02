import {useDetail,DetailNotice} from './useDetail';
import {readHistory} from './catalogue';
import {useEffect,useState,useRef} from 'react';
import type {Editor} from '@tiptap/core';
import {AlignLeft,AlignCenter,AlignRight,AlignJustify,Undo2,Redo2,ImagePlus,Table2,Link2} from 'lucide-react';
import {insertOriginalPdf} from './pdfImport';
import {blockStyle,fonts,insertPageBreak,setBlock,textMatches,type Revision} from './EditorFormatting';

type Props={projectId?:string;editor:Editor|null;weekId?:string;revisions:Revision[];onCheckpoint?:(html:string)=>void;onImage:()=>void};
const marks=['bold','italic','underline','strike','subscript','superscript','textAppearance'];
const symbols='± × ÷ ≠ ≈ ≤ ≥ ∞ √ ∑ ∫ ∆ ∠ ° ² ³ ½ ¼ ¾ ₀ ₁ ₂ ₃ ₄ ₅ ₆ ₇ ₈ ₉ α β γ δ θ λ μ π σ Ω → ⇌ ₦ ə ʃ θ ð ŋ æ ʊ ɪ ɔ ˈ'.split(' ');
export default function EditorToolbar({projectId,editor,weekId,revisions,onCheckpoint,onImage}:Props){
 const [,refresh]=useState(0);
 const [panel,setPanel]=useState<'table'|'symbols'|'find'|'history'|'equation'|'link'|null>(null);
 const history=useDetail(panel==='history'&&projectId&&weekId&&revisions.some(r=>r.deferredRevision)?
   JSON.stringify([projectId,weekId]):null,signal=>readHistory(projectId!,weekId!,signal));
 const available=revisions.flatMap(r=>r.deferredRevision?history.data?.filter(item=>item.at===r.at)??[]:[r]);
 const [group,setGroup]=useState('Home');
 const [rows,setRows]=useState(3),[cols,setCols]=useState(3);
 const [query,setQuery]=useState(''),[replacement,setReplacement]=useState('');
 const [link,setLink]=useState('');
 const panelInput=useRef<HTMLInputElement>(null);
 const pdfInput=useRef<HTMLInputElement>(null);
 const current=useRef({editor,weekId});current.current={editor,weekId};
 const [equation,setEquation]=useState('');
 const [message,setMessage]=useState(''),[spell,setSpell]=useState(true);
 const painter=useRef<{marks:{name:string;attrs:Record<string,unknown>}[];block:Record<string,unknown>}|null>(null);
 useEffect(()=>{if(!editor)return;const update=()=>refresh(v=>v+1);editor.on('transaction',update);return()=>{editor.off('transaction',update)}},[editor]);
 useEffect(()=>{setMessage('');painter.current=null;setPanel(null)},[weekId]);
 useEffect(()=>{
  if(!editor)return;
  const shortcut=(event:KeyboardEvent)=>{
   if(!(event.ctrlKey||event.metaKey)||event.altKey)return;
   const key=event.key.toLowerCase();
   if(key!=='k'&&key!=='h')return;
   event.preventDefault();
   if(key==='k'){setGroup('Insert');setLink(editor.getAttributes('lessonLink').href||'');setPanel('link')}
   else{setGroup('Review');setPanel('find')}
  };
  editor.view.dom.addEventListener('keydown',shortcut);
  return ()=>editor.view.dom.removeEventListener('keydown',shortcut);
 },[editor]);
 useEffect(()=>{if(panel==='link'||panel==='find')panelInput.current?.focus()},[panel]);
 if(!editor)return null;
 const e=editor;
 const appearance=e.getAttributes('textAppearance');
 const block=blockStyle(e);
 const button=(label:React.ReactNode,title:string,action:()=>unknown,active=false,disabled=false)=><button type="button" className={'tool '+(active?'on':'')} title={title} aria-label={title} aria-pressed={active} disabled={disabled} onMouseDown={event=>event.preventDefault()} onClick={()=>{action()}}>{label}</button>;
 const toggle=(name:string)=>e.chain().focus().toggleMark(name).run();
 const style=(attrs:Record<string,unknown>)=>e.chain().focus().setMark('textAppearance',{...appearance,...attrs}).run();
 const changeBlock=(attrs:Record<string,unknown>)=>{e.commands.focus();setBlock(e,attrs)};
 const open=(v:typeof panel)=>setPanel(old=>old===v?null:v);
 const cell=(key:string,value:unknown)=>e.chain().focus().setCellAttribute(key,value).run();
 const clear=()=>{e.chain().focus().unsetAllMarks().run();setBlock(e,{textAlign:null,lineHeight:null,indent:0})};
 function copyFormat(){painter.current={marks:marks.filter(name=>e.isActive(name)).map(name=>({name,attrs:e.getAttributes(name)})),block:blockStyle(e)};setMessage('Formatting copied. Select text, then press Apply formatting.')}
 function pasteFormat(){const copy=painter.current;if(!copy)return;clear();for(const m of copy.marks)e.commands.setMark(m.name,m.attrs);setBlock(e,copy.block);setMessage('Formatting applied.')}
 function findNext(){const hits=textMatches(e,query);if(!hits.length){setMessage('No matches found.');return}const next=hits.find(h=>h.from>=e.state.selection.to)??hits[0];e.chain().focus().setTextSelection(next).run();setMessage(hits.length+' match(es).')}
 function replaceAll(){const hits=textMatches(e,query);if(!hits.length){setMessage('No matches found.');return}e.commands.command(({tr,dispatch})=>{if(dispatch)for(const h of [...hits].reverse()){if(replacement)tr.insertText(replacement,h.from,h.to);else tr.delete(h.from,h.to)}return true});setMessage(hits.length+' match(es) replaced.')}
 function insertText(value:string){if(!value)return;e.commands.command(({tr,dispatch})=>{if(dispatch)tr.insertText(value);return true});e.commands.focus()}
 function crop(){
  const name=e.isActive('image')?'image':e.isActive('figure')?'figure':null;
  if(!name){setMessage('Select an image first.');return}
  const attrs=e.getAttributes(name),source=String(attrs.src??'');
  if(!/^data:image\//i.test(source)){setMessage('Crop supports embedded images only.');return}
  const raw=window.prompt('Crop percentages: left, top, right, bottom (0–90 each).','0,0,0,0');if(raw===null)return;
  const v=raw.split(',').map(x=>Number(x.trim()));
  if(v.length!==4||v.some(x=>!Number.isFinite(x)||x<0||x>90)||v[0]+v[2]>=100||v[1]+v[3]>=100){setMessage('Invalid crop. Opposite edges must total less than 100%.');return}
  const [left,top,right,bottom]=v;const selectedFrom=e.state.selection.from;
  const img=new Image();img.onload=()=>{if(e.isDestroyed||e.state.selection.from!==selectedFrom||!e.isActive(name)||e.getAttributes(name).src!==source){setMessage('Image selection changed. Select it and try again.');return}
   const x=Math.round(img.width*left/100),y=Math.round(img.height*top/100),w=Math.max(1,Math.round(img.width*(100-left-right)/100)),h=Math.max(1,Math.round(img.height*(100-top-bottom)/100));
   const canvas=document.createElement('canvas');const scale=Math.min(1,1600/Math.max(w,h));canvas.width=Math.max(1,Math.round(w*scale));canvas.height=Math.max(1,Math.round(h*scale));const ctx=canvas.getContext('2d');if(!ctx){setMessage('Canvas unavailable.');return}
   ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,x,y,w,h,0,0,canvas.width,canvas.height);e.chain().focus().updateAttributes(name,{src:canvas.toDataURL('image/jpeg',.9)}).run();setMessage('Image cropped. Undo to restore original.');
  };img.onerror=()=>setMessage('Image could not be opened.');img.src=source;
 }
 const inTable=e.isActive('table');
 const heading=e.isActive('heading')?String(e.getAttributes('heading').level):'0';
 return <div className="rich-editor-toolbar" aria-label="Lesson formatting">
 <div className="desk-tools" role="toolbar" aria-label="Writing tools">
 <select aria-label="Tool group" value={group} onChange={ev=>{setGroup(ev.target.value);setPanel(null);setMessage('')}}>{['Home','Text style','Paragraph','Insert','Review'].map(item=><option key={item}>{item}</option>)}</select>
 {group==='Home'&&<> {button(<Undo2 size={16}/>,'Undo',()=>e.chain().focus().undo().run(),false,!e.can().undo())}{button(<Redo2 size={16}/>,'Redo',()=>e.chain().focus().redo().run(),false,!e.can().redo())}
 <label className="rich-select">Style<select aria-label="Paragraph style" value={heading} onChange={event=>{const n=Number(event.target.value);if(n===0)e.chain().focus().setParagraph().run();else e.chain().focus().setHeading({level:n as 1|2|3|4}).run()}}><option value="0">Normal</option>{[1,2,3,4].map(n=><option key={n} value={n}>Heading {n}</option>)}</select></label>
 {button(<b>B</b>,'Bold',()=>toggle('bold'),e.isActive('bold'))}{button(<i>I</i>,'Italic',()=>toggle('italic'),e.isActive('italic'))}{button(<u>U</u>,'Underline (Ctrl+U)',()=>toggle('underline'),e.isActive('underline'))} </>}
 {group==='Text style'&&<>
 <label className="rich-select">Font<select aria-label="Selected text font" value={appearance.fontFamily||''} onChange={event=>style({fontFamily:event.target.value||null})}><option value="">Default</option>{fonts.map(f=><option key={f}>{f}</option>)}</select></label>
 <label className="rich-select">Size<select aria-label="Selected text size" value={appearance.fontSize||''} onChange={event=>style({fontSize:event.target.value||null})}><option value="">Default</option>{[8,9,10,11,12,14,16,18,20,24,28,32,36,48].map(n=><option key={n} value={n+'pt'}>{n} pt</option>)}</select></label>
{button(<s>S</s>,'Strikethrough',()=>toggle('strike'),e.isActive('strike'))}{button('x²','Superscript',()=>toggle('superscript'),e.isActive('superscript'))}{button('x₂','Subscript',()=>toggle('subscript'),e.isActive('subscript'))}
 <label className="rich-color" title="Text colour">A<input aria-label="Text colour" type="color" defaultValue="#000000" onChange={event=>style({color:event.target.value})}/></label><label className="rich-color" title="Highlight">Highlight<input aria-label="Text highlight" type="color" defaultValue="#ffff00" onChange={event=>style({backgroundColor:event.target.value})}/></label>{button('Clear','Clear formatting',clear)}{button('No highlight','Remove highlight',()=>style({backgroundColor:null}))}
 </>}
 {group==='Paragraph'&&<>
 {([{value:'left',icon:AlignLeft},{value:'center',icon:AlignCenter},{value:'right',icon:AlignRight},{value:'justify',icon:AlignJustify}]).map(({value,icon:Icon})=><span key={value}>{button(<Icon size={17}/>,'Align '+value,()=>changeBlock({textAlign:value}),block.textAlign===value)}</span>)}
 {button('• List','Bullet list',()=>e.chain().focus().toggleBulletList().run(),e.isActive('bulletList'))}{button('1. List','Numbered list',()=>e.chain().focus().toggleOrderedList().run(),e.isActive('orderedList'))}
 {button('← Indent','Decrease indentation',()=>e.isActive('listItem')?e.chain().focus().liftListItem('listItem').run():changeBlock({indent:Math.max(0,Number(block.indent)-24)}))}{button('Indent →','Increase indentation',()=>e.isActive('listItem')?e.chain().focus().sinkListItem('listItem').run():changeBlock({indent:Math.min(120,Number(block.indent)+24)}))}
 <label className="rich-select">Spacing<select aria-label="Paragraph line spacing" value={String(block.lineHeight??'')} onChange={event=>changeBlock({lineHeight:event.target.value?Number(event.target.value):null})}><option value="">Default</option>{[1,1.15,1.3,1.5,2,2.5,3].map(n=><option key={n}>{n}</option>)}</select></label>
 {button('Copy style','Copy formatting',copyFormat)}{button('Apply style','Apply copied formatting',pasteFormat,false,!painter.current)}
 </>}
 {group==='Insert'&&<>
 {button(<ImagePlus size={16}/>,'Insert image',onImage)}{button('Import PDF','Import original PDF',()=>pdfInput.current?.click(),false,!e.isEditable)}
  <input ref={pdfInput} type="file" hidden accept=".pdf,application/pdf" onChange={event=>{
   const file=event.target.files?.[0];event.target.value='';if(!file)return;
   const selected=weekId;setMessage('Importing original PDF…');
   void insertOriginalPdf(e,file,e.state.selection.from,()=>current.current.editor===e&&current.current.weekId===selected).then(n=>{if(current.current.editor===e&&current.current.weekId===selected)setMessage(n+' original PDF page(s) imported.')}).catch(err=>{if(current.current.editor===e&&current.current.weekId===selected)setMessage(String(err.message||err))});
  }}/>{button('Crop','Crop selected image',crop,false,!(e.isActive('image')||e.isActive('figure')))}
 {button(<><Table2 size={16}/> Table</>,'Table tools',()=>open('table'),panel==='table')}{button('—','Insert horizontal line',()=>e.chain().focus().setHorizontalRule().run())}{button('Page break','Insert page break',()=>insertPageBreak(e))}
 {button('Σ Equation','Equation input',()=>open('equation'),panel==='equation')}{button('Ω Symbols','Insert symbols',()=>open('symbols'),panel==='symbols')}{button(<><Link2 size={16}/> Link</>,'Insert or edit link',()=>{setLink(e.getAttributes('lessonLink').href||'');open('link')})}</>}
 {group==='Review'&&<>{button('Find','Find and replace',()=>open('find'),panel==='find')}{onCheckpoint&&button('History','Saved revision history',()=>open('history'),panel==='history')}
 {button('Spell check','Toggle browser spelling',()=>{e.view.dom.setAttribute('spellcheck',String(!spell));setSpell(!spell)},spell)}</>}
 </div>
 {panel==='table'&&<div className="rich-toolbar-panel"><label>Rows<input type="number" min="1" max="30" value={rows} onChange={event=>setRows(Math.max(1,Math.min(30,Number(event.target.value)||1)))}/></label><label>Columns<input type="number" min="1" max="12" value={cols} onChange={event=>setCols(Math.max(1,Math.min(12,Number(event.target.value)||1)))}/></label>{button('Insert table','Insert table',()=>e.chain().focus().insertTable({rows,cols,withHeaderRow:true}).run())}
 {button('+ Row above','Add row above',()=>e.chain().focus().addRowBefore().run(),false,!inTable)}{button('+ Row below','Add row below',()=>e.chain().focus().addRowAfter().run(),false,!inTable)}{button('− Row','Delete row',()=>e.chain().focus().deleteRow().run(),false,!inTable)}
 {button('+ Column left','Add column before',()=>e.chain().focus().addColumnBefore().run(),false,!inTable)}{button('+ Column right','Add column after',()=>e.chain().focus().addColumnAfter().run(),false,!inTable)}{button('− Column','Delete column',()=>e.chain().focus().deleteColumn().run(),false,!inTable)}
 {button('Merge cells','Merge selected cells',()=>e.chain().focus().mergeCells().run(),false,!e.can().mergeCells())}{button('Split cell','Split cell',()=>e.chain().focus().splitCell().run(),false,!e.can().splitCell())}{button('Header row','Toggle header row',()=>e.chain().focus().toggleHeaderRow().run(),false,!inTable)}{button('Delete table','Delete table',()=>{if(window.confirm('Delete this entire table?'))e.chain().focus().deleteTable().run()},false,!inTable)}
 <label>Cell fill<input type="color" disabled={!inTable} defaultValue="#ffffff" onChange={event=>cell('cellBackground',event.target.value)}/></label><label>Vertical<select disabled={!inTable} onChange={event=>cell('cellVertical',event.target.value)}><option value="top">Top</option><option value="middle">Middle</option><option value="bottom">Bottom</option></select></label>
 <label>Border<select disabled={!inTable} onChange={event=>cell('cellBorder',event.target.value)}>{['solid','dashed','dotted','double','none'].map(x=><option key={x}>{x}</option>)}</select></label><label>Width<select disabled={!inTable} onChange={event=>cell('cellBorderWidth',Number(event.target.value))}>{[0,1,2,3,4,5,6].map(n=><option key={n}>{n}</option>)}</select></label><label>Border colour<input type="color" disabled={!inTable} defaultValue="#555555" onChange={event=>cell('cellBorderColor',event.target.value)}/></label></div>}
 {panel==='symbols'&&<div className="rich-toolbar-panel">{symbols.map((s,i)=><span key={i}>{button(s,'Insert '+s,()=>insertText(s))}</span>)}</div>}
 {panel==='equation'&&<div className="rich-toolbar-panel"><label>Equation<input value={equation} onChange={event=>setEquation(event.target.value)} placeholder="e.g. v = u + at"/></label>{['√','∑','∫','π','θ','²','³','₁','₂','⁄','×','÷','±','→'].map(s=><span key={s}>{button(s,'Add '+s,()=>setEquation(v=>v+s))}</span>)}{button('Insert equation','Insert editable equation text',()=>{insertText(equation);setEquation('')})}<small>Editable Unicode maths; use subscript and superscript for scientific notation.</small></div>}
 {panel==='link'&&<form className="rich-toolbar-panel" onSubmit={event=>{
   event.preventDefault();const href=link.trim();
   if(!/^(https?:\/\/|mailto:)/i.test(href)){setMessage('Enter a web address beginning with https:// or an email link beginning with mailto:.');return}
   if(e.state.selection.empty&&!e.isActive('lessonLink'))e.chain().focus().insertContent({type:'text',text:href,marks:[{type:'lessonLink',attrs:{href}}]}).run();
   else e.chain().focus().extendMarkRange('lessonLink').setMark('lessonLink',{href}).run();
   setPanel(null);setMessage('');
 }}><label>Link address<input ref={panelInput} value={link} onChange={ev=>setLink(ev.target.value)} placeholder="https://"/></label><button type="submit">Apply link</button>{button('Remove link','Remove link',()=>{e.chain().focus().extendMarkRange('lessonLink').unsetMark('lessonLink').run();setPanel(null)},false,!e.isActive('lessonLink'))}</form>}
 {panel==='find'&&<div className="rich-toolbar-panel"><input ref={panelInput} aria-label="Find text" placeholder="Find text" value={query} onChange={event=>setQuery(event.target.value)}/><input aria-label="Replace with" placeholder="Replace with" value={replacement} onChange={event=>setReplacement(event.target.value)}/>{button('Find next','Find next',findNext,false,!query)}{button('Replace','Replace selected match',()=>{const hit=textMatches(e,query).find(h=>h.from===e.state.selection.from&&h.to===e.state.selection.to);if(!hit){findNext();return}e.commands.command(({tr,dispatch})=>{if(dispatch)tr.insertText(replacement,hit.from,hit.to);return true});findNext()},false,!query)}{button('Replace all','Replace all',()=>{if(window.confirm('Replace all matches in this week?'))replaceAll()},false,!query)}<small>Current week · case insensitive.</small></div>}
 {panel==='history'&&<div className="rich-toolbar-panel">{button('Save version','Save revision',()=>{const html=e.getHTML();if(html.length>80000){setMessage('This lesson is too large for an embedded version. Use the project backup.');return}onCheckpoint?.(html);setMessage('Version queued for server save.')})}<DetailNotice label="history" request={history}/>{available.map((r,i)=><span key={r.at+i}>{button(new Date(r.at).toLocaleString(),'Restore version '+new Date(r.at).toLocaleString(),()=>{if(window.confirm('Restore this version? Save a checkpoint first if needed.'))e.commands.setContent(r.content,true)})}</span>)}<small>Up to three recent versions for text-sized lessons.</small></div>}
 {message&&<small role="status">{message}</small>}
 </div>;
}
