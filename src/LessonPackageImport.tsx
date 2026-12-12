import {useState} from 'react';
export type ImportResult={classId:string;className:string;subjectId:string;subject:string;term:string;sessionId:string;projectId:string;imported:number;unchanged:number;preserved:number;weeks:number;created:boolean;restored:boolean};
export default function LessonPackageImport({ready,onImported}:{ready:boolean;onImported:(rows:ImportResult[])=>Promise<void>}){
 const [file,setFile]=useState<File|null>(null);
 const [busy,setBusy]=useState(false);
 const [message,setMessage]=useState('');
 const [results,setResults]=useState<ImportResult[]>([]);
 async function run(){
  if(!file||!ready||busy)return;
  setBusy(true);setMessage('');setResults([]);
  let committed=false;
  try{
   if(file.size>12*1024*1024)throw Error('Maximum file size is 12 MB.');
   const response=await fetch('/api/lessons/import-package',{method:'POST',headers:{'Content-Type':'application/octet-stream'},body:file,credentials:'same-origin',cache:'no-store'});
   const result=await response.json().catch(()=>null);
   if(!response.ok||!result?.ok||!Array.isArray(result.results))throw Error(result?.error??'Import failed (HTTP '+response.status+').');
   committed=true;setResults(result.results);
   await onImported(result.results);
   setMessage('Import complete. All lesson links saved.');
  }catch(e){setMessage(committed?'Import saved, but refreshing the view failed. Reload the studio to see the imported notes.':String(e instanceof Error?e.message:e))}
  finally{setBusy(false)}
 }
 return <section className="scheme-import" aria-label="Import lesson notes">
  <h2>Import Lesson Notes</h2><p>Upload a SOWA lesson package ZIP or lessons.json. The Studio matches class, subject, academic session and term, creates or restores a missing subject, and saves linked weeks and the scheme together. Existing edited lessons are protected.</p>
  <label>Lesson package <input type="file" accept=".zip,.json,application/zip,application/json" disabled={busy} onChange={e=>{setFile(e.target.files?.[0]??null);setMessage('');setResults([])}}/></label>
  <button type="button" disabled={!ready||busy||!file} onClick={()=>void run()}>{busy?'Importing…':'Import lesson notes'}</button>
  {!ready&&<p>Finish saving your current changes before importing.</p>}
  {message&&<p role="status">{message}</p>}
  {results.map(r=><p key={r.projectId}>{r.className} · {r.subject} · {r.term}: {r.imported} imported, {r.unchanged} unchanged, {r.preserved} existing non-imported notes preserved.</p>)}
 </section>
}
