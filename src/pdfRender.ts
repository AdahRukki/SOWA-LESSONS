import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {pdfBytes,type ImportedPdf} from './pdfImport';
// Bundle font and character-map assets locally; no third-party network lookup.
const cmaps=import.meta.glob<string>('../node_modules/pdfjs-dist/cmaps/*.bcmap',{eager:true,query:'?url',import:'default'});
const fonts=import.meta.glob<string>('../node_modules/pdfjs-dist/standard_fonts/*.{pfb,ttf}',{eager:true,query:'?url',import:'default'});
async function asset(url:string|undefined){
 if(!url)throw Error('Missing PDF font or character-map asset.');
 const response=await fetch(url);
 if(!response.ok)throw Error('Could not load PDF rendering asset.');
 return new Uint8Array(await response.arrayBuffer());
}
class CMapReader {
 async fetch({name}:{name:string}){return {cMapData:await asset(cmaps['../node_modules/pdfjs-dist/cmaps/'+name+'.bcmap']),isCompressed:true}}
}
class StandardFontReader {
 async fetch({filename}:{filename:string}){return asset(fonts['../node_modules/pdfjs-dist/standard_fonts/'+filename])}
}
export async function openPdf(source:string){
 const pdfjs=await import('pdfjs-dist');
 pdfjs.GlobalWorkerOptions.workerSrc=workerUrl;
 return pdfjs.getDocument({data:pdfBytes(source),isEvalSupported:false,enableXfa:false,useWorkerFetch:false,CMapReaderFactory:CMapReader,StandardFontDataFactory:StandardFontReader}).promise;
}
export async function renderPdfPage(doc:Awaited<ReturnType<typeof openPdf>>,index:number,dpi:number){
 const page=await doc.getPage(index+1);
 const view=page.getViewport({scale:dpi/72});
 if(view.width*view.height>35_000_000)throw Error('This PDF page is too large to render at the requested resolution. Open the original PDF instead.');
 const canvas=document.createElement('canvas');canvas.width=Math.ceil(view.width);canvas.height=Math.ceil(view.height);
 const ctx=canvas.getContext('2d');
 if(!ctx)throw Error('PDF preview could not be rendered.');
 await page.render({canvasContext:ctx,viewport:view,background:'#fff'}).promise;
 return canvas;
}
export async function wordPdfImages(data:ImportedPdf){
 const doc=await openPdf(data.source);
 try{
  const result:{data:Uint8Array;ratio:number}[]=[];
  for(const page of data.pages){
   const canvas=await renderPdfPage(doc,page,300);
   const blob=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(value=>value?resolve(value):reject(Error('Could not encode original PDF page.')),'image/png'));
   result.push({data:new Uint8Array(await blob.arrayBuffer()),ratio:canvas.width/canvas.height});
   canvas.width=0;canvas.height=0;
  }
  return result;
 }finally{await doc.destroy()}
}
