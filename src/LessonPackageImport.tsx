import {currentAccount} from './studioApi';
import {useState} from 'react';
import type {Term} from './academic';

export type ImportResult={classId:string;className:string;subjectId:string;subject:string;term:Term;sessionId:string;projectId:string;imported:number;unchanged:number;preserved:number;weeks:number;created:boolean;restored:boolean};
type Props={ready:boolean;onImported:(rows:ImportResult[])=>Promise<void>;onOpen:(id:string)=>void;onBusy:(busy:boolean)=>void};

export default function LessonPackageImport({ready,onImported,onOpen,onBusy}:Props){
 const [file,setFile]=useState<File|null>(null);
 const [busy,setBusy]=useState<'ss3'|'upload'|null>(null);
 const [message,setMessage]=useState('');
 const [results,setResults]=useState<ImportResult[]>([]);
 async function run(mode:'ss3'|'upload'){
  if(!ready||busy)return;
  const builtIn=mode==='ss3';
  if(!builtIn&&!file)return;
  onBusy(true);setBusy(mode);setMessage('');setResults([]);
  let committed=false;
  try{
   if(!builtIn&&file&&file.size>12*1024*1024)throw Error('Maximum file size is 12 MiB.');
   const headers=new Headers();
   const identity=currentAccount();
   if(identity)headers.set('X-Studio-Account',identity);
   if(!builtIn)headers.set('Content-Type','application/octet-stream');
   const response=await fetch(builtIn?'/api/lessons/import-ss3':'/api/lessons/import-package',{
    method:'POST',credentials:'same-origin',cache:'no-store',
    headers,body:builtIn?undefined:file,signal:AbortSignal.timeout(90000)
   });
   const result=await response.json().catch(()=>null);
   if(!response.ok||!result?.ok||!Array.isArray(result.results))throw Error(result?.error??'Import failed (HTTP '+response.status+').');
   committed=true;
   await onImported(result.results);
   setResults(result.results);
   setMessage(result.changed?.length===0?'All lessons are already installed.':'Import complete. Choose a subject to open its notes.');
  }catch(e){setMessage(committed?'Import saved. Reload the Studio to see the updated notes.':String(e instanceof Error?e.message:e))}
  finally{setBusy(null);onBusy(false)}
 }
 return <section className="scheme-import" aria-label="Import lesson notes">
  <h2>Import Lesson Notes</h2>
  <h3>SS3 · Second Term · 2026/2027</h3>
  <p>Install Agricultural Science, Civic Education and Christian Religious Studies (CRS) as separate subjects. Each includes 11 lessons and a mock examination in Week 12. Existing edits are protected.</p>
  <button type="button" disabled={!ready||!!busy} onClick={()=>void run('ss3')}>{busy==='ss3'?'Installing…':'Install SS3 lessons'}</button>
  <h3>Upload a lesson package</h3>
  <label>Lesson ZIP or JSON <input type="file" accept=".zip,.json,application/zip,application/json" disabled={!!busy} onChange={e=>{setFile(e.target.files?.[0]??null);setMessage('');setResults([])}}/></label>
  <button type="button" disabled={!ready||!!busy||!file} onClick={()=>void run('upload')}>{busy==='upload'?'Importing…':'Import lesson notes'}</button>
  {!ready&&<p>Finish saving your current changes before importing.</p>}
  {message&&<p role="status">{message}</p>}
  {results.map(r=><div key={r.projectId}>
   <p>{r.className} · {r.term} · {r.imported} imported, {r.unchanged} unchanged, {r.preserved} edits preserved</p>
   <button type="button" disabled={!ready||!!busy} onClick={()=>onOpen(r.projectId)}>Open {r.subject}</button>
  </div>)}
 </section>
}
