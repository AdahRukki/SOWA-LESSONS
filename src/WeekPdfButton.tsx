import {useState} from 'react';
import type {Editor} from '@tiptap/core';
import {Download} from 'lucide-react';
import type {PrintableWeek,PageSettings} from './DocumentSettings';
import type {LessonDocument} from './paperLayout';
export function WeekPdfButton({project,week,editor,settings}:{project:LessonDocument;week:PrintableWeek;editor:Editor|null;settings:PageSettings}){
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 async function download(){
  if(busy)return;
  setBusy(true);setError('');
  try{const {downloadWeekPdf}=await import('./pdfExport');await downloadWeekPdf(project,{...week,content:editor?.getHTML()??week.content},project.weeks.findIndex(w=>w.id===week.id)+1,settings)}
  catch(e){setError(e instanceof Error?e.message:String(e))}finally{setBusy(false)}
 }
 return <><button className="desk-pdf" type="button" onClick={()=>void download()} disabled={busy}><Download size={16}/>{busy?'Preparing…':'Download PDF'}</button>{error&&<small role="alert">{error}</small>}</>;
}
