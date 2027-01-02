import {useMemo} from 'react';
import {PdfPages} from './OriginalPdf';
import {PDF_SELECTOR,hasImportedPdf,pdfAttrs} from './pdfImport';
export function PdfAwarePreview({html}:{html:string}){
 const parts=useMemo(()=>{
  if(!hasImportedPdf(html))return [{html}];
  const root=new DOMParser().parseFromString(html,'text/html');
  return Array.from(root.body.childNodes).map(node=>{
   if(node instanceof Element&&node.matches(PDF_SELECTOR)){
    try{return {pdf:pdfAttrs(node)}}catch{return {html:'<p>Imported PDF is unavailable.</p>'}}
   }
   if(node instanceof Element)return {html:node.outerHTML};
   const holder=root.createElement('span');holder.textContent=node.textContent||'';return {html:holder.innerHTML};
  });
 },[html]);
 return <>{parts.map((part,i)=>'pdf' in part&&part.pdf?<PdfPages key={i} data={part.pdf}/>:<div key={i} dangerouslySetInnerHTML={{__html:part.html??''}}/>)}</>;
}
