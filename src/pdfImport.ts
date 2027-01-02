import type {Editor} from '@tiptap/core';
import {Fragment,Slice} from '@tiptap/pm/model';
import {dropPoint} from '@tiptap/pm/transform';

export const PDF_SELECTOR='div[data-sowa-pdf]';
export const MAX_PDF_BYTES=8*1024*1024;
export const MAX_PDF_PAGES=80;
export type ImportedPdf={name:string;source:string;pages:number[]};
export const isPdfFile=(file:File)=>file.type==='application/pdf'||/\.pdf$/i.test(file.name);
export const hasImportedPdf=(html:string)=>html.includes('data-sowa-pdf');
export function pdfBytes(source:string):Uint8Array<ArrayBuffer>{
 if(!source||source.length>Math.ceil(MAX_PDF_BYTES/3)*4||!(/^[A-Za-z0-9+/]+={0,2}$/).test(source))throw Error('Invalid or oversized original PDF.');
 const binary=atob(source),bytes=new Uint8Array(binary.length);
 for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
 return bytes;
}
export function pdfAttrs(el:Element):ImportedPdf{
 const source=el.getAttribute('data-pdf-source')||'';
 const pages=JSON.parse(el.getAttribute('data-pdf-pages')||'[]') as unknown;
 if(!Array.isArray(pages)||!pages.length||pages.length>MAX_PDF_PAGES||pages.some(p=>!Number.isInteger(p)||p<0||p>=MAX_PDF_PAGES)||new Set(pages).size!==pages.length)throw Error('Invalid imported PDF page list.');
 return {name:el.getAttribute('data-pdf-name')||'Imported PDF',source,pages};
}
export async function readOriginalPdf(file:File):Promise<ImportedPdf>{
 if(!isPdfFile(file)||!file.size||file.size>MAX_PDF_BYTES)throw Error('Choose a PDF up to 8 MiB. The original is never compressed.');
 const bytes=new Uint8Array(await file.arrayBuffer());
 if(!new TextDecoder().decode(bytes.subarray(0,1024)).includes('%PDF-'))throw Error('This file is not a PDF.');
 const {PDFDocument}=await import('pdf-lib');
 const pdf=await PDFDocument.load(bytes);
 const count=pdf.getPageCount();
 if(!count||count>MAX_PDF_PAGES)throw Error('Import up to 80 pages per PDF.');
 let binary='';
 for(let i=0;i<bytes.length;i+=16384)binary+=String.fromCharCode(...bytes.subarray(i,i+16384));
 return {name:file.name,source:btoa(binary),pages:Array.from({length:count},(_,i)=>i)};
}
export async function insertOriginalPdf(editor:Editor,file:File,pos:number,stillCurrent=()=>true){
 if(!editor.isEditable||editor.isDestroyed)throw Error('This lesson is read-only.');
 const start=editor.state.doc;
 const data=await readOriginalPdf(file);
 if(!stillCurrent()||editor.isDestroyed||!editor.isEditable||editor.state.doc!==start)throw Error('The lesson changed during import. Try again.');
 // A bounded HTML payload leaves room for the existing notes and save envelope.
 if(new Blob([editor.getHTML(),data.source]).size>12*1024*1024)throw Error('This week would exceed the 12 MiB import budget. Nothing was changed.');
 const type=editor.schema.nodes.originalPdf;
 if(!type)throw Error('PDF import is unavailable in this editor.');
 const node=type.create(data);
 const slice=new Slice(Fragment.from(node),0,0);
 const resolved=start.resolve(pos);
 const boundary=resolved.depth>0?(resolved.parentOffset===0&&resolved.depth===1?resolved.before(1):resolved.after(1)):pos;
 const dest=dropPoint(start,boundary,slice);
 if(dest==null)throw Error('Drop the PDF between lesson paragraphs.');
 const empty=start.childCount===1&&start.firstChild?.type.name==='paragraph'&&!start.firstChild.content.size;
 const paragraph=editor.schema.nodes.paragraph.create();
 const withTrailing=Fragment.fromArray([node,paragraph]);
 editor.view.dispatch(empty?editor.state.tr.replaceWith(0,start.content.size,withTrailing):
   dest===start.content.size?editor.state.tr.insert(dest,withTrailing):editor.state.tr.replaceRange(dest,dest,slice));
 editor.view.focus();
 return data.pages.length;
}
export function downloadPdfBytes(bytes:Uint8Array<ArrayBuffer>,name:string){
 const url=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));
 const a=document.createElement('a');a.href=url;a.download=name.endsWith('.pdf')?name:name+'.pdf';a.click();
 setTimeout(()=>URL.revokeObjectURL(url),30000);
}
export async function selectedPdfBytes(data:ImportedPdf):Promise<Uint8Array<ArrayBuffer>>{
 const bytes=pdfBytes(data.source);
 const {PDFDocument}=await import('pdf-lib');
 const source=await PDFDocument.load(bytes);
 const count=source.getPageCount();
 if(data.pages.some(p=>p>=count))throw Error('Imported PDF page is missing.');
 if(data.pages.length===count&&data.pages.every((p,i)=>p===i))return bytes;
 const result=await PDFDocument.create();
 for(const page of await result.copyPages(source,data.pages))result.addPage(page);
 return new Uint8Array(await result.save());
}
