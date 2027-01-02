import {useMemo,useState} from 'react';
import {Download} from 'lucide-react';
import {TERMS,type AcademicLibrary,type ClassId,type Term} from './academic';
import {classExportGroups,type ClassExportProject} from './classExportSelection';
import {DEFAULT_SETTINGS} from './DocumentSettings';
import {prepareGroups} from './catalogue';
import {missingSchemeMessage} from './exportScheme';

type Props={library:AcademicLibrary;classId:ClassId;className:string;projects:ClassExportProject[];initialTerm:Term;storageReady:boolean};
export default function ClassLessonExport({library,classId,className,projects,initialTerm,storageReady}:Props){
 const [open,setOpen]=useState(false);
 const [sessionId,setSessionId]=useState(()=>library.sessions.find(s=>s.active)?.id??library.sessions[0]?.id??'');
 const [term,setTerm]=useState<Term>(initialTerm);
 const [selection,setSelection]=useState<string[]|null>(null);
 const [includeGuide,setIncludeGuide]=useState(true);
 const [includeSchemes,setIncludeSchemes]=useState(true);
 const [busy,setBusy]=useState(false);
 const [message,setMessage]=useState('');
 const [error,setError]=useState(false);
 const groups=useMemo(()=>classExportGroups(library,projects,classId,className,sessionId,term),[library,projects,classId,className,sessionId,term]);
 const available=groups.filter(g=>g.projects.length);
 const selected=available.filter(g=>selection===null||selection.includes(g.id));
 const missing=groups.length-available.length;
 const weeks=selected.reduce((sum,g)=>sum+g.projects.reduce((n,p)=>n+(p.weekCount??p.weeks.length),0),0);
 function toggle(id:string,checked:boolean){setSelection(previous=>{const ids=previous??available.map(g=>g.id);return checked?[...ids.filter(x=>x!==id),id]:ids.filter(x=>x!==id)});setMessage('')}
 async function download(format:'pdf'|'word'){
  const session=library.sessions.find(s=>s.id===sessionId);
  if(!storageReady||!session||!selected.length||busy)return;
  setBusy(true);setMessage('');setError(false);
  try{
   const prepared=await prepareGroups(selected,setMessage,includeSchemes?library:undefined);
   const notice=includeSchemes?missingSchemeMessage(prepared):'';
   if(format==='pdf'){const {downloadClassPdf}=await import('./pdfExport');await downloadClassPdf({className,session:session.label,term,subjects:prepared}, {...DEFAULT_SETTINGS,showGuide:includeGuide,showTOC:true},includeSchemes,setMessage);setMessage('PDF downloaded.'+notice);return}
   const {downloadClassDocx}=await import('./docxExport');const result=await downloadClassDocx({className,session:session.label,term,subjects:prepared}, {...DEFAULT_SETTINGS,showGuide:includeGuide,showTOC:true},includeSchemes,setMessage);
   setMessage('Word file generated. '+result.warnings.join(' ')+notice);
  }catch(e){setError(true);setMessage('Download failed: '+(e instanceof Error?e.message:String(e)))}finally{setBusy(false)}
 }
 return <section className="class-export-panel">
 <button type="button" className="class-export-launch" disabled={!storageReady} aria-expanded={open} onClick={()=>setOpen(v=>!v)}><Download size={18}/> {open?'Close class export':'Download class lesson notes'}</button>
 {open&&<div className="class-export-body">
 <h2>Export {className} lesson notes</h2><p>Choose the subjects to combine into one document. Includes a cover, separate contents pages for each subject and continuous page numbers.</p>
 <fieldset disabled={busy}><legend>Academic period</legend><div className="class-export-fields"><label>Session<select value={sessionId} onChange={e=>{setSessionId(e.target.value);setSelection(null);setMessage('')}}>{library.sessions.map(s=><option key={s.id} value={s.id}>{s.label}</option>)}</select></label><label>Term<select value={term} onChange={e=>{setTerm(e.target.value as Term);setSelection(null);setMessage('')}}>{TERMS.map(t=><option key={t}>{t}</option>)}</select></label></div></fieldset>
 <fieldset disabled={busy}><legend>Subjects</legend><div className="class-export-select"><button type="button" onClick={()=>{setSelection(null);setMessage('')}}>Select all available</button><button type="button" onClick={()=>{setSelection([]);setMessage('')}}>Clear selection</button><span>{selected.length} selected · {weeks} saved weeks</span></div>
 <div className="class-export-subjects">{groups.map(group=><label key={group.id} className={!group.projects.length?'class-export-unavailable':''}><input type="checkbox" checked={selected.some(g=>g.id===group.id)} disabled={!group.projects.length} onChange={e=>toggle(group.id,e.target.checked)}/><span><strong>{group.name}</strong><small>{group.projects.length?group.projects.reduce((n,p)=>n+(p.weekCount??p.weeks.length),0)+' weeks'+(group.projects.length>1?' across '+group.projects.length+' projects':''):'No saved lesson notes'}</small></span></label>)}</div>
 {!available.length&&<p>No saved, classified lesson projects for this class and period. Create or migrate lesson notes first.</p>}
 {missing>0&&<p className="class-export-hint">{missing} subject(s) without saved notes cannot be included.</p>}</fieldset>
 <fieldset disabled={busy}><legend>Document options</legend><label className="class-export-check"><input type="checkbox" checked={includeGuide} onChange={e=>setIncludeGuide(e.target.checked)}/> Include teacher's guides</label><label className="class-export-check"><input type="checkbox" checked={includeSchemes} onChange={e=>setIncludeSchemes(e.target.checked)}/> Include schemes of work before lesson notes</label></fieldset>
 <p className="class-export-hint">Exports saved lesson content as written, including unfinished notes. PDF contents include page numbers.</p>
 <button type="button" className="class-export-launch" disabled={busy||!storageReady||!selected.length} onClick={()=>void download('pdf')}><Download size={18}/>{busy?'Creating document…':'Download PDF'}</button> <button type="button" className="secondary-download" disabled={busy||!storageReady||!selected.length} onClick={()=>void download('word')}><Download size={18}/>{busy?'Creating document…':'Download combined Word (.docx)'}</button>
 {message&&<p role={error?'alert':'status'}>{message}</p>}
 </div>}
 </section>;
}
