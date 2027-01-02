import {preferences} from './preferences';
import {subjectSearchMatches} from '../shared/ss3Subjects.mjs';
import {useState} from 'react';
import {Download} from 'lucide-react';
import {getClasses,TERMS,type AcademicLibrary,type ClassId,type Term} from './academic';
import {subjectClassGroups,subjectKey,type ClassExportProject} from './classExportSelection';
import {prepareGroups} from './catalogue';
import {missingSchemeMessage} from './exportScheme';
import {DEFAULT_SETTINGS} from './DocumentSettings';

type Props={library:AcademicLibrary;projects:ClassExportProject[];term:Term;onTerm:(term:Term)=>void;storageReady:boolean;onOpen:(classId:ClassId,subjectId:string,term:Term)=>void};
export default function SubjectWorkspace({library,projects,term,onTerm,storageReady,onOpen}:Props){
 const classes=getClasses(library).filter(c=>c.active);
 const stages=[...new Set(classes.map(c=>c.stage))];
 const [stage,setStage]=useState(()=>preferences.getItem('sowa-subject-stage')||'Junior Secondary');
 const [key,setKey]=useState(()=>preferences.getItem('sowa-subject-key')||'');
 const [query,setQuery]=useState('');
 const [selection,setSelection]=useState<string[]|null>(null);
 const [guide,setGuide]=useState(true);
 const [includeSchemes,setIncludeSchemes]=useState(true);
 const [busy,setBusy]=useState(false);
 const [message,setMessage]=useState('');
 const [error,setError]=useState(false);
 const session=library.sessions.find(s=>s.active)??library.sessions[0];
 const stageClasses=classes.filter(c=>!stage||c.stage===stage);
 const subjects=library.subjects.filter(s=>s.active&&stageClasses.some(c=>c.id===s.classId));
 const catalog=[...new Map(subjects.map(s=>[subjectKey(s.name),s.name])).entries()].sort((a,b)=>a[1].localeCompare(b[1]));
 const subject=catalog.find(([id])=>id===key);
 const groups=subject&&session?subjectClassGroups(library,projects,key,session.id,term,stage||undefined):[];
 const available=groups.filter(g=>g.projects.length);
 const selected=available.filter(g=>selection===null||selection.includes(g.id));
 function reset(){setSelection(null);setMessage('');setError(false)}
 function choose(id:string){setKey(id);preferences.setItem('sowa-subject-key',id);reset()}
 async function download(format:'pdf'|'word'){
  if(!subject||!session||!selected.length||busy||!storageReady)return;
  setBusy(true);setMessage('');setError(false);
  try{const prepared=await prepareGroups(selected,setMessage,includeSchemes?library:undefined);
   const notice=includeSchemes?missingSchemeMessage(prepared):'';
   if(format==='pdf'){const {downloadClassPdf}=await import('./pdfExport');await downloadClassPdf({className:subject[1],session:session.label,term,subjects:prepared,groupBy:'class'},{...DEFAULT_SETTINGS,showGuide:guide},includeSchemes,setMessage);setMessage('PDF downloaded.'+notice);return}
   const {downloadClassDocx}=await import('./docxExport');const result=await downloadClassDocx({className:subject[1],session:session.label,term,subjects:prepared,groupBy:'class'},{...DEFAULT_SETTINGS,showGuide:guide},includeSchemes,setMessage);setMessage('Word document generated. '+result.warnings.join(' ')+notice)}
  catch(e){setError(true);setMessage('Download failed: '+(e instanceof Error?e.message:String(e)))}finally{setBusy(false)}
 }
 return <section className="class-group">
 <div className="academic-intro"><span className="studio-eyebrow">SUBJECT WORKSPACE</span><h1>{subject?subject[1]:'Browse by subject'}</h1><p>{session?.label??'No academic session'} · Choose a subject, then open its lesson notes for any class.</p></div>
 <div className="class-export-fields"><label>School level<select value={stage} disabled={busy} onChange={e=>{setStage(e.target.value);preferences.setItem('sowa-subject-stage',e.target.value);choose('')}}><option value="">All levels</option>{stages.map(s=><option key={s}>{s}</option>)}</select></label><label>Term<select value={term} disabled={busy} onChange={e=>{onTerm(e.target.value as Term);reset()}}>{TERMS.map(t=><option key={t}>{t}</option>)}</select></label></div>
 {subject?<><button type="button" className="academic-back" onClick={()=>choose('')}>← All subjects</button><div className="class-card-grid">{groups.map(g=>{const matches=subjects.filter(s=>s.classId===g.id&&subjectKey(s.name)===key);return <div key={g.id} className="class-export-panel"><h2>{g.name}</h2><p>{storageReady?g.projects.reduce((n,p)=>n+(p.weekCount??p.weeks.length),0)+' saved weeks':'Lesson notes unavailable'}</p>{matches.map(s=><button type="button" className="class-export-launch" key={s.id} disabled={!storageReady||busy} onClick={()=>onOpen(s.classId,s.id,term)}>Open {matches.length>1?s.name:'lesson notes'}</button>)}</div>})}</div>
 {storageReady&&<section className="class-export-panel"><div className="class-export-body"><h2>Download {subject[1]} lesson notes</h2><p>Combine selected classes in one document, with separate class headings, weekly notes, separate class contents pages and continuous page numbers.</p><fieldset disabled={busy}><legend>Classes</legend><div className="class-export-select"><button type="button" onClick={()=>setSelection(null)}>Select all available</button><button type="button" onClick={()=>setSelection([])}>Clear selection</button><span>{selected.length} selected</span></div><div className="class-export-subjects">{groups.map(g=><label key={g.id} className={!g.projects.length?'class-export-unavailable':''}><input type="checkbox" disabled={!g.projects.length} checked={selected.some(x=>x.id===g.id)} onChange={e=>{const checked=e.target.checked;setSelection(prev=>{const ids=prev??available.map(x=>x.id);return checked?[...ids.filter(id=>id!==g.id),g.id]:ids.filter(id=>id!==g.id)})}}/><span><strong>{g.name}</strong><small>{g.projects.length?g.projects.reduce((n,p)=>n+(p.weekCount??p.weeks.length),0)+' saved weeks':'No saved notes'}</small></span></label>)}</div></fieldset><label className="class-export-check"><input type="checkbox" checked={guide} disabled={busy} onChange={e=>setGuide(e.target.checked)}/> Include teacher guides</label><label className="class-export-check"><input type="checkbox" checked={includeSchemes} disabled={busy} onChange={e=>setIncludeSchemes(e.target.checked)}/> Include schemes of work before lesson notes</label><button type="button" className="class-export-launch" disabled={busy||!storageReady||!selected.length} onClick={()=>void download('pdf')}><Download size={18}/>{busy?'Creating document…':'Download PDF'}</button> <button type="button" className="secondary-download" disabled={busy||!storageReady||!selected.length} onClick={()=>void download('word')}><Download size={18}/>{busy?'Creating document…':'Download Word (.docx)'}</button>{message&&<p role={error?'alert':'status'}>{message}</p>}</div></section>}</>:<><label className="studio-class-search">Find a subject<input type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search subjects…"/></label><div className="class-card-grid">{catalog.filter(([id])=>subjectSearchMatches(id,query)).map(([id,name])=><button type="button" className="academic-class-card" key={id} onClick={()=>choose(id)}><span>{name}</span><small>{new Set(subjects.filter(s=>subjectKey(s.name)===id).map(s=>s.classId)).size} classes</small></button>)}</div>{!catalog.length&&<p>No active subjects at this school level.</p>}</>}
 </section>
}
