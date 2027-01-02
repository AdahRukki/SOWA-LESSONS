import {useEffect,useRef,useState,type DragEvent} from 'react';
import type {Editor} from '@tiptap/react';
import {Fragment,Slice,type Node as PMNode} from '@tiptap/pm/model';
import {NodeSelection} from '@tiptap/pm/state';
import {dropPoint} from '@tiptap/pm/transform';
import {isPdfFile,insertOriginalPdf} from './pdfImport';

const MAX_IMAGE_BYTES=1000000;
const MAX_BATCH=5;
const allowed=new Set(['image/png','image/jpeg','image/gif','image/webp','image/bmp','image/avif']);
const dragType='application/x-sowa-lesson-image';
type Move={editor:Editor;key:string;doc:PMNode;pos:number;node:PMNode};
function readImage(file:File):Promise<string>{
 return new Promise((resolve,reject)=>{
  const reader=new FileReader();
  reader.onerror=()=>reject(Error('Could not read '+file.name));
  reader.onload=()=>typeof reader.result==='string'?resolve(reader.result):reject(Error('Could not read '+file.name));
  reader.readAsDataURL(file);
 });
}
function fileDrag(dt:DataTransfer){return Array.from(dt.types).includes('Files')||dt.files.length>0}
function imageAt(editor:Editor,target:EventTarget|null){
 if(!(target instanceof Element))return;
 const element=target.closest('figure[data-sowa-figure]')??target.closest('img');
 if(!element||!editor.view.dom.contains(element))return;
 // The DOM position may be inside a figure or just after a leaf node.
 try{
  const position=editor.view.posAtDOM(element,0);
  for(const pos of [position,position-1]){
   if(pos<0||pos>=editor.state.doc.content.size)continue;
   const node=editor.state.doc.nodeAt(pos);
   if(node&&['image','figure'].includes(node.type.name)&&editor.view.nodeDOM(pos)===element)return {pos,node};
  }
  const resolved=editor.state.doc.resolve(position);
  for(let d=resolved.depth;d>0;d--){
   const node=resolved.node(d);
   if(['image','figure'].includes(node.type.name))return {pos:resolved.before(d),node};
  }
 }catch{/* Not a draggable editor node. */}
}
export function useImageDrop(editor:Editor|null,key:string,position:(x:number,y:number)=>number|undefined){
 const source=useRef<Move|null>(null),generation=useRef(0);
 const [over,setOver]=useState(false),[notice,setNotice]=useState('');
 useEffect(()=>{generation.current++;source.current=null;setOver(false);setNotice('');return()=>{generation.current++;source.current=null}},[editor,key]);
 function onDragStart(event:DragEvent<HTMLDivElement>){
  if(!editor?.isEditable||editor.isDestroyed)return;
  const found=imageAt(editor,event.target);
  if(!found)return;
  source.current={editor,key,doc:editor.state.doc,...found};
  event.stopPropagation(); // We own this image move; avoid a second ProseMirror drop.
  event.dataTransfer.setData(dragType,'image');
  event.dataTransfer.effectAllowed='move';
  setNotice('');
 }
 function onDragOver(event:DragEvent<HTMLDivElement>){
  if(!editor?.isEditable||editor.isDestroyed)return false;
  const internal=source.current?.editor===editor&&source.current.key===key;
  if(!internal&&!fileDrag(event.dataTransfer))return false;
  event.preventDefault();event.stopPropagation();
  event.dataTransfer.dropEffect=internal?'move':'copy';
  setOver(true);
  if(internal)position(event.clientX,event.clientY);
  return true;
 }
 function onDragEnd(){source.current=null;setOver(false)}
 function onDragLeave(event:DragEvent<HTMLDivElement>){
  if(!(event.relatedTarget instanceof Node)||!event.currentTarget.contains(event.relatedTarget))setOver(false);
 }
 function onDrop(event:DragEvent<HTMLDivElement>){
  const move=source.current;
  const files=Array.from(event.dataTransfer.files);
  const isFile=fileDrag(event.dataTransfer);
  if(!move&&!isFile)return;
  event.preventDefault();event.stopPropagation();onDragEnd();
  if(!editor?.isEditable||editor.isDestroyed)return;
  const pos=position(event.clientX,event.clientY);
  if(pos===undefined){setNotice('Drop inside the lesson text area.');return}
  if(move){
   if(move.editor!==editor||move.key!==key||move.doc!==editor.state.doc){setNotice('The lesson changed during the drag. Try moving the image again.');return}
   const end=move.pos+move.node.nodeSize;
   if(pos>=move.pos&&pos<=end)return;
   try{
    const slice=new Slice(Fragment.from(move.node),0,0);
    const tr=editor.state.tr.delete(move.pos,end);
    const mapped=tr.mapping.map(pos);
    const dest=dropPoint(tr.doc,mapped,slice);
    if(dest==null){setNotice('Drop between lesson paragraphs.');return}
    tr.replaceRange(dest,dest,slice);
    // A transaction is dispatched only after both deletion and insertion succeed.
    const inserted=tr.doc.nodeAt(dest);
    if(inserted?.eq(move.node))tr.setSelection(NodeSelection.create(tr.doc,dest));
    editor.view.dispatch(tr);
    editor.view.focus();setNotice('Image moved.');
   }catch{setNotice('Could not move the image. The original is unchanged.')}
   return;
  }
  if(!files.length)return;
  if(files.some(isPdfFile)){
   if(files.length!==1){setNotice('Drop one PDF at a time, separately from images.');return}
   const token=generation.current;
   setNotice('Importing original PDF…');
   void insertOriginalPdf(editor,files[0],pos,()=>token===generation.current).then(count=>{
    if(token===generation.current)setNotice(count+' original PDF page(s) imported without compression.');
   }).catch(e=>{if(token===generation.current)setNotice(e instanceof Error?e.message:String(e))});
   return;
  }
  if(files.length>MAX_BATCH||files.some(file=>!allowed.has(file.type)||file.size===0||file.size>=MAX_IMAGE_BYTES)){
   setNotice('Drop up to five PNG, JPEG, GIF, WebP, BMP or AVIF images, each smaller than 1 MB.');return;
  }
  const start=editor.state.doc,token=generation.current;
  setNotice('Adding images…');
  void Promise.all(files.map(async file=>({src:await readImage(file),alt:file.name}))).then(images=>{
   if(token!==generation.current||editor.isDestroyed||!editor.isEditable)return;
   if(editor.state.doc!==start){setNotice('The lesson changed while reading images. Drop them again.');return}
   const type=editor.schema.nodes.image;
   if(!type)throw Error('Image extension unavailable');
   const nodes=images.map(attrs=>type.create(attrs));
   const slice=new Slice(Fragment.fromArray(nodes),0,0);
   const dest=dropPoint(editor.state.doc,pos,slice);
   if(dest===null){setNotice('Drop between lesson paragraphs.');return}
   const tr=editor.state.tr.replaceRange(dest,dest,slice);
   editor.view.dispatch(tr);
   editor.view.focus();setNotice(images.length===1?'Image added.':images.length+' images added.');
  }).catch(()=>{if(token===generation.current)setNotice('Could not add images. Try again.')});
 }
 return {over,notice,dismiss:()=>setNotice(''),onDragStart,onDragOver,onDragEnd,onDragLeave,onDrop};
}
