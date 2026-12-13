import {useState} from 'react';
import {getClasses,validateAcademicLibrary,type AcademicLibrary,type SchemeWeek} from './academic';
import {BACKUP_FORMAT} from './academicBackupUtils';
import {PreviousDrafts,type CurriculumDraft} from './recovery';

type Difference={schemeId:string;label:string;current:SchemeWeek;draft:SchemeWeek};
type Review={base:AcademicLibrary;differences:Difference[];unmatched:number};
const serialize=(value:unknown)=>JSON.stringify(value,(_key,v)=>
 v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);

// Older downloads have no base revision. Only offer fully loaded, individually
// reviewed weeks that still have all their original links. Never replace a
// scheme, import the empty directory entries, or assume the draft is newer.
export function compareDraft(base:AcademicLibrary,download:CurriculumDraft):Review{
 const library=download?.library;
 if(base.catalogue||download?.format!==BACKUP_FORMAT||!download.updatedAt||validateAcademicLibrary(library).length)
  throw Error('Choose a curriculum draft downloaded from the save warning.');
 const schemes=new Map(base.schemes.map(s=>[s.id,s]));
 const classes=getClasses(base);
 const differences:Difference[]=[];
 let unmatched=0;
 for(const source of library.schemes){
  if(source.weekCount!==undefined||source.topicCount!==undefined)continue;
  const target=schemes.get(source.id);
  if(!target||source.classId!==target.classId||source.sessionId!==target.sessionId||
     source.subjectId!==target.subjectId||source.term!==target.term){
   unmatched+=source.weeks.length;continue;
  }
  const subject=base.subjects.find(s=>s.id===target.subjectId&&s.classId===target.classId);
  const cls=classes.find(c=>c.id===target.classId);
  for(const draft of source.weeks){
   const current=target.weeks.find(w=>w.id===draft.id&&w.number===draft.number);
   if(!current){unmatched++;continue}
   if(serialize(current.topics)===serialize(draft.topics)&&current.notes===draft.notes)continue;
   differences.push({schemeId:target.id,current,draft,
    label:[cls?.name,subject?.name,target.sessionId,target.term,'Week '+draft.number].join(' · ')});
  }
 }
 return {base,differences,unmatched};
}

function weekText(week:SchemeWeek){
 return [...week.topics.flatMap(t=>[t.title,...t.subtopics,...t.learningObjectives,...t.contentOutline,...t.activities,...t.resources]),
  week.notes].filter(Boolean).join('\n')||'No topics or notes';
}

export default function CurriculumDraftReview({library,onChange}:{library:AcademicLibrary;onChange:(v:AcademicLibrary)=>void}){
 const [review,setReview]=useState<Review|null>(null);
 const [message,setMessage]=useState('');
 function inspect(draft:CurriculumDraft){
  setReview(null);setMessage('');
  try{setReview(compareDraft(library,draft))}
  catch(err){setMessage(err instanceof Error?err.message:'Cannot read this draft.')}
 }
 function restore(item:Difference){
  if(review?.base!==library||!window.confirm('Replace the topics and notes for '+item.label+' with this draft?'))return;
  const now=new Date().toISOString();
  const next={...library,schemes:library.schemes.map(s=>s.id!==item.schemeId?s:{...s,updatedAt:now,
   weeks:s.weeks.map(w=>w.id!==item.current.id?w:{...w,topics:item.draft.topics,notes:item.draft.notes})})};
  onChange(next);
  setReview({...review,base:next,differences:review.differences.filter(d=>d!==item)});
  setMessage(item.label+' queued for saving. Check the save status above.');
 }
 return <section aria-label="Review curriculum draft">
  <h3>Recover a curriculum draft</h3>
  <p>Compare saved weeks with a draft from a paused save. Check both versions before restoring a week. Lesson bodies stay unchanged.</p>
  <PreviousDrafts filter={draft=>draft.format===BACKUP_FORMAT} action="Compare draft"
   onRestore={draft=>{if(draft.format===BACKUP_FORMAT)inspect(draft)}}/>
  <label>Open curriculum draft (.json)
   <input type="file" accept=".json,application/json" onChange={async e=>{
    const file=e.target.files?.[0];e.target.value='';
    if(!file)return;
    setReview(null);
    if(file.size>64*1024*1024){setMessage('Draft exceeds 64 MiB.');return}
    try{inspect(JSON.parse(await file.text()))}catch{setMessage('Cannot read this draft.')}
   }}/>
  </label>
  {review&&(review.base!==library?<p>The curriculum changed. Open the draft again to compare.</p>:<>
   <p>{review.differences.length} matching weeks with different topics or notes. {review.unmatched>0&&review.unmatched+' weeks skipped because their links differ.'}</p>
   {review.differences.map((item,i)=><details key={item.schemeId+'-'+i}>
    <summary>{item.label}</summary>
    <h4>Current curriculum</h4><p style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{weekText(item.current)}</p>
    <h4>Draft</h4><p style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{weekText(item.draft)}</p>
    <button type="button" onClick={()=>restore(item)}>Restore this week</button>
   </details>)}
   <button type="button" onClick={()=>setReview(null)}>Close comparison</button>
  </>)}
  <p role="status">{message}</p>
 </section>
}
