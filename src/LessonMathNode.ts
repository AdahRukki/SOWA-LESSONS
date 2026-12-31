import {Node} from '@tiptap/core';
import {fillMathElement,sourceText,parseMath} from './lessonMath.mjs';

export const LessonMathNode=Node.create({
 name:'lessonMath',
 group:'inline',
 inline:true,
 atom:true,
 selectable:true,
 addAttributes(){return {
  tex:{default:'',parseHTML:el=>el.getAttribute('data-lesson-math')??'',renderHTML:a=>({'data-lesson-math':a.tex})},
  display:{default:false,parseHTML:el=>el.getAttribute('data-math-display')==='true',renderHTML:a=>({'data-math-display':String(a.display)})}
 }},
 parseHTML(){return [{tag:'span[data-lesson-math]'}]},
 renderText({node}){return sourceText(node.attrs.tex,node.attrs.display)},
 renderHTML({node,HTMLAttributes}){return ['span',HTMLAttributes,sourceText(node.attrs.tex,node.attrs.display)]},
 addNodeView(){return ({node,editor,getPos})=>{
  let current=node;
  const dom=document.createElement('span');
  dom.contentEditable='false';
  dom.tabIndex=0;
  let dialog:HTMLDialogElement|null=null;
  function close(){dialog?.close();dialog?.remove();dialog=null}
  function paint(){
   const {tex,display}=current.attrs;
   dom.setAttribute('data-lesson-math',tex);dom.setAttribute('data-math-display',String(display));
   fillMathElement(dom,tex,display);
   dom.setAttribute('aria-label',sourceText(tex,display));
   dom.title=editor.isEditable?'Click to edit maths':sourceText(tex,display);
  }
  function open(event?:Event){
   if(!editor.isEditable||dialog)return;
   event?.preventDefault();event?.stopPropagation();
   const box=document.createElement('dialog');dialog=box;box.className='lesson-math-dialog';
   const label=document.createElement('label');label.textContent='Edit mathematical expression (LaTeX)';
   const input=document.createElement('textarea');input.value=current.attrs.tex;input.rows=7;input.spellcheck=false;label.append(input);
   const displayLabel=document.createElement('label');const display=document.createElement('input');display.type='checkbox';display.checked=current.attrs.display;displayLabel.append(display,' Display on its own line');
   const status=document.createElement('p');status.setAttribute('role','status');
   const actions=document.createElement('div');const cancel=document.createElement('button');cancel.textContent='Cancel';cancel.type='button';const save=document.createElement('button');save.textContent='Apply';save.type='button';actions.append(cancel,save);
   box.append(label,displayLabel,status,actions);document.body.append(box);
   cancel.onclick=()=>close();box.addEventListener('cancel',e=>{e.preventDefault();close()});
   save.onclick=()=>{
    if(!input.value.trim()){status.textContent='Enter a mathematical expression.';return}
    try{parseMath(input.value)}catch{status.textContent='This expression uses unsupported or incomplete LaTeX. Correct it before applying.';return}
    const pos=typeof getPos==='function'?getPos():undefined;
    if(typeof pos!=='number'||editor.isDestroyed){close();return}
    const active=editor.state.doc.nodeAt(pos);
    if(active?.type.name!=='lessonMath'){close();return}
    editor.view.dispatch(editor.state.tr.setNodeMarkup(pos,undefined,{...active.attrs,tex:input.value,display:display.checked},active.marks));
    close();editor.commands.focus();
   };
   box.showModal();input.focus();
  }
  dom.addEventListener('click',open);
  dom.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){open(e)}});
  paint();
  return {dom,update(updated){if(updated.type!==current.type)return false;current=updated;paint();return true},stopEvent:event=>event.type==='click'||event.type==='keydown'&&['Enter',' '].includes((event as KeyboardEvent).key),ignoreMutation:()=>true,destroy(){close()}};
 }}
});
