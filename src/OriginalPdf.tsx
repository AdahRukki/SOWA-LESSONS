import {Node,mergeAttributes} from '@tiptap/core';
import {NodeViewWrapper,ReactNodeViewRenderer,type NodeViewProps} from '@tiptap/react';
import {useEffect,useRef,useState} from 'react';
import {downloadPdfBytes,pdfAttrs,pdfBytes,selectedPdfBytes,type ImportedPdf} from './pdfImport';
import {openPdf,renderPdfPage} from './pdfRender';
import './originalPdf.css';

type PdfDoc=Awaited<ReturnType<typeof openPdf>>;
function PagePreview({doc,index}:{doc:PdfDoc;index:number}){
 const host=useRef<HTMLDivElement>(null);
 const [error,setError]=useState('');
 useEffect(()=>{
  let alive=true,started=false;
  const target=host.current;
  if(!target)return;
  const render=async()=>{
   if(started)return;started=true;
   try{
    const page=await doc.getPage(index+1);
    const view=page.getViewport({scale:1});
    if(alive)target.style.aspectRatio=view.width+'/'+view.height;
    const canvas=await renderPdfPage(doc,index,Math.min(216,Math.max(120,96*window.devicePixelRatio)));
    if(alive){canvas.setAttribute('aria-label','Original PDF page '+(index+1));target.replaceChildren(canvas)}
   }catch(e){if(alive)setError(e instanceof Error?e.message:'Preview unavailable.')}
  };
  const observer=new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting)){observer.disconnect();void render()}},{rootMargin:'500px'});
  observer.observe(target);
  return()=>{alive=false;observer.disconnect()};
 },[doc,index]);
 return <><div ref={host} className="original-pdf-preview" aria-label={'PDF page '+(index+1)}>Loading page…</div>{error&&<p role="alert">{error}</p>}</>;
}
export function PdfPages({data,onChange}:{data:ImportedPdf;onChange?:(pages:number[])=>void}){
 const [doc,setDoc]=useState<PdfDoc|null>(null),[error,setError]=useState('');
 useEffect(()=>{
  let cancelled=false,active:PdfDoc|undefined;setDoc(null);setError('');
  void openPdf(data.source).then(pdf=>{if(cancelled){void pdf.destroy();return}active=pdf;setDoc(pdf)}).catch(e=>{if(!cancelled)setError(String(e.message||e))});
  return()=>{cancelled=true;if(active)void active.destroy()};
 },[data.source]);
 function change(index:number,step:number){
  const pages=[...data.pages],other=index+step;
  if(other<0||other>=pages.length)return;
  [pages[index],pages[other]]=[pages[other],pages[index]];onChange?.(pages);
 }
 function open(){
  try{const url=URL.createObjectURL(new Blob([pdfBytes(data.source)],{type:'application/pdf'}));const a=document.createElement('a');a.href=url;a.target='_blank';a.rel='noopener';a.click();setTimeout(()=>URL.revokeObjectURL(url),60000)}
  catch(e){setError(String(e))}
 }
 return <div className="original-pdf-block">
  <div className="original-pdf-tools"><strong>{data.name} · {data.pages.length} page(s)</strong>
   <button type="button" onClick={open}>Open original</button>
   <button type="button" onClick={()=>void selectedPdfBytes(data).then(bytes=>downloadPdfBytes(bytes,data.name)).catch(e=>setError(String(e)))}>Download pages</button>
  </div>
  {error&&<p role="alert">{error}</p>}
  {doc&&data.pages.map((index,i)=><div className="original-pdf-page" key={index}>
   {onChange&&<div className="original-pdf-tools"><span>Page {index+1}</span><button type="button" disabled={i===0} onClick={()=>change(i,-1)}>Move up</button><button type="button" disabled={i===data.pages.length-1} onClick={()=>change(i,1)}>Move down</button><button type="button" disabled={data.pages.length===1} onClick={()=>onChange(data.pages.filter(p=>p!==index))}>Remove page</button></div>}
   <PagePreview doc={doc} index={index}/>
  </div>)}
  {!doc&&!error&&<p>Opening original PDF…</p>}
 </div>;
}
function PdfNodeView({node,editor,updateAttributes,deleteNode}:NodeViewProps){
 const data=node.attrs as ImportedPdf;
 return <NodeViewWrapper className="original-pdf-node" contentEditable={false}>
  <PdfPages data={data} onChange={editor.isEditable?pages=>updateAttributes({pages}):undefined}/>
  {editor.isEditable&&<button type="button" onClick={()=>{deleteNode();editor.commands.focus()}}>Remove PDF</button>}
 </NodeViewWrapper>;
}
export const OriginalPdf=Node.create({
 name:'originalPdf',group:'block',atom:true,selectable:true,isolating:true,
 addAttributes(){return {
  name:{default:'Imported PDF',parseHTML:el=>el.getAttribute('data-pdf-name'),renderHTML:a=>({'data-pdf-name':a.name})},
  source:{default:'',parseHTML:el=>el.getAttribute('data-pdf-source'),renderHTML:a=>({'data-pdf-source':a.source})},
  pages:{default:[],parseHTML:el=>pdfAttrs(el).pages,renderHTML:a=>({'data-pdf-pages':JSON.stringify(a.pages)})},
 }},
 parseHTML(){return [{tag:'div[data-sowa-pdf]',getAttrs:el=>{try{pdfAttrs(el as Element);return {}}catch{return false}}}]},
 renderHTML({HTMLAttributes}){return ['div',mergeAttributes(HTMLAttributes,{'data-sowa-pdf':'true'}),'Imported PDF — open in the lesson editor']},
 addNodeView(){return ReactNodeViewRenderer(PdfNodeView,{stopEvent:({event})=>event.target instanceof Element&&!!event.target.closest('button')})}
});
