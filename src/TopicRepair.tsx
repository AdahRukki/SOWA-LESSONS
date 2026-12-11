import {useMemo,useState} from 'react';
import type {AcademicLibrary} from './academic';
import {applyTopicRepairs,findTopicRepairs,type RepairCandidate} from './topicRepair';

export default function TopicRepair({library,onChange}:{library:AcademicLibrary;onChange:(next:AcademicLibrary)=>void}){
 const [open,setOpen]=useState(false),[search,setSearch]=useState(''),[onlyConfirmed,setOnlyConfirmed]=useState(true),[limit,setLimit]=useState(25);
 const [edits,setEdits]=useState<Record<string,string>>({}),[notice,setNotice]=useState('');
 const rows=useMemo(()=>findTopicRepairs(library),[library]);
 const known=rows.filter(r=>r.confirmed);
 const key=(r:RepairCandidate)=>JSON.stringify([r.schemeId,r.weekId,r.topicId,r.before]);
 const filtered=rows.filter(r=>(!onlyConfirmed||r.confirmed)&&[r.className,r.subject,r.term,r.before,r.session].join(' ').toLowerCase().includes(search.toLowerCase().trim()));
 function apply(items:RepairCandidate[],manual=false){
  const repairs=items.map(r=>({...r,after:manual?(edits[key(r)]??r.after):r.after})).filter(r=>r.after.trim()&&r.after.trim()!==r.before);
  if(!repairs.length)return;
  if(!window.confirm('Update '+repairs.length+' scheme topic title(s)? Affected schemes return to Draft. Existing lesson notes will not change.'))return;
  const result=applyTopicRepairs(library,repairs);
  if(result.count)onChange(result.library);
  setNotice(result.count+' topic titles updated. Check the server save status before leaving.');
 }
 return <section className="topic-repair-panel">
  <h2>Repair incomplete topic titles</h2>
  <p>{known.length} confirmed corrections · {rows.length-known.length} possible issues requiring review. Only scheme titles are edited; existing lesson notes and topic content are preserved.</p>
  <div className="topic-repair-actions"><button type="button" onClick={()=>setOpen(v=>!v)}>{open?'Hide topic review':'Review topic titles'}</button><button type="button" disabled={!known.length} onClick={()=>apply(known)}>Apply all confirmed corrections ({known.length})</button></div>
  {notice&&<p role="status">{notice}</p>}
  {open&&<><label>Find class, subject, term or topic <input type="search" value={search} onChange={e=>{setSearch(e.target.value);setLimit(25)}}/></label><label className="topic-repair-check"><input type="checkbox" checked={onlyConfirmed} onChange={e=>{setOnlyConfirmed(e.target.checked);setLimit(25)}}/> Show confirmed corrections only</label><p>{filtered.length} matching titles</p>
  {filtered.slice(0,limit).map(r=><article className="topic-repair-row" key={key(r)}><strong>{r.className} · {r.subject} · {r.term} · Week {r.week}</strong><small>{r.session} · {r.confirmed?'Confirmed from retained source text':'Needs manual verification'} · {r.notes}</small><p>Current title: {r.before}</p><label>Corrected title<textarea rows={2} value={edits[key(r)]??r.after} onChange={e=>setEdits(v=>({...v,[key(r)]:e.target.value}))}/></label><details><summary>Inspect retained source text</summary><pre>{r.source||'No source content retained. Consult the original curriculum.'}</pre></details><button type="button" disabled={!(edits[key(r)]??r.after).trim()||(edits[key(r)]??r.after).trim()===r.before} onClick={()=>apply([r],true)}>Apply title correction</button></article>)}
  {filtered.length>limit&&<button type="button" onClick={()=>setLimit(v=>v+25)}>Show 25 more</button>}</>}
 </section>
}
