import {useState,type ChangeEvent} from 'react';
import {createScheme,type AcademicLibrary,type AcademicSubject,type Term} from './academic';
type Row={week:number;topic:string;subtopics:string};
type Props={library:AcademicLibrary;subject:AcademicSubject;term:Term;onChange:(next:AcademicLibrary)=>void;onImported:()=>void};
function cells(line:string,sep:string){const out:string[]=[];let cell='',quoted=false;for(let i=0;i<line.length;i++){const c=line[i];if(c==='"'){if(quoted&&line[i+1]==='"'){cell+='"';i++}else quoted=!quoted}else if(c===sep&&!quoted){out.push(cell.trim());cell=''}else cell+=c}out.push(cell.trim());return out}
export function extract(input:string):{rows:Row[];errors:string[]}{
 const lines=input.replace(/\r/g,'').split('\n');
 const rows:Row[]=[],errors:string[]=[];
 const first=lines.find(line=>line.trim())?.trim();
 if(!first)return {rows,errors:['No data supplied.']};
 const sep=first.includes('\t')?'\t':',';
 const weekly=/^week\s*\d+\s*[:–—-]/i.test(first);
 const header=/^"?week"?\s*[,\t]/i.test(first);
 let started=false;
 for(const [i,line] of lines.entries()){
  if(!line.trim())continue;
  if(!started&&header){started=true;continue}
  started=true;
  const match=weekly?line.trim().match(/^week\s*(\d+)\s*[:–—-]\s*(.*)$/i):null;
  if(weekly&&!match&&rows.length&&/^[-•*]\s+/.test(line.trim())){
   const prev=rows[rows.length-1];
   prev.subtopics=[prev.subtopics,line.trim().slice(1).trim()].filter(Boolean).join('; ');
   continue;
  }
  const v=weekly?(match?[match[1],...match[2].split('|')]:[]):cells(line,sep);
  const week=Number(v[0]);
  if(!Number.isInteger(week)||week<1||week>24){errors.push('Line '+(i+1)+': expected a week from 1 to 24.');continue}
  if(v.length>3||(!weekly&&(line.match(/"/g)?.length??0)%2)){errors.push('Line '+(i+1)+': check column separators and quotation marks.');continue}
  if(!v[1]?.trim()){errors.push('Line '+(i+1)+': topic is empty.');continue}
  rows.push({week,topic:v[1].trim(),subtopics:(v[2]||'').trim()});
 }
 if(!rows.length&&!errors.length)errors.push('Add at least one topic.');
 return {rows,errors};
}
export default function SchemeImport({library,subject,term,onChange,onImported}:Props){
 const [source,setSource]=useState('');const [rows,setRows]=useState<Row[]>([]);const [errors,setErrors]=useState<string[]>([]);const [message,setMessage]=useState('');
 const session=library.sessions.find(s=>s.active)??library.sessions[0];
 const existing=library.schemes.find(s=>s.sessionId===session?.id&&s.classId===subject.classId&&s.subjectId===subject.id&&s.term===term);
 function review(){const result=extract(source);setRows(result.rows);setErrors(result.errors);setMessage('')}
 async function file(e:ChangeEvent<HTMLInputElement>){const f=e.target.files?.[0];e.target.value='';if(!f)return;if(f.size>1024*1024){setMessage('File exceeds 1 MB.');return}if(!/\.(csv|tsv|txt)$/i.test(f.name)){setMessage('Only CSV, TSV and TXT are supported at present.');return}setSource(await f.text());setRows([]);setErrors([]);setMessage('File loaded. Review the extracted rows before saving.')}
 const invalid=rows.some(r=>!r.topic.trim()||!Number.isInteger(r.week)||r.week<1||r.week>24);
 const conflicts=existing?.weeks.filter(w=>w.topics.length&&rows.some(r=>r.week===w.number))??[];
 function save(){
  if(!session||!rows.length||errors.length||invalid||conflicts.length)return;
  const count=Math.max(...rows.map(r=>r.week));
  const fresh=createScheme(session.id,subject.classId,subject.id,term,count,library);
  const weeks=existing?existing.weeks.map(w=>({...w,topics:[...w.topics]})):fresh.weeks;
  if(existing){
   for(const w of fresh.weeks){
    if(!weeks.some(old=>old.number===w.number))weeks.push(w);
   }
   weeks.sort((a,b)=>a.number-b.number);
  }
  const scheme=existing?{...existing,updatedAt:fresh.updatedAt,weeks}:fresh;
  for(const row of rows){
   const week=weeks.find(w=>w.number===row.week)!;
   week.topics.push({id:crypto.randomUUID(),order:week.topics.length+1,title:row.topic.trim(),subtopics:row.subtopics.split(';').map(x=>x.trim()).filter(Boolean),learningObjectives:[],contentOutline:[],activities:[],resources:[]});
  }
  onChange({...library,schemes:existing?library.schemes.map(s=>s.id===existing.id?scheme:s):[...library.schemes,scheme]});
  onImported();
 }
 return <section className="scheme-import"><h3>Import scheme for {term}</h3><p>Paste one line per week, for example <strong>Week 1: Fractions | Halves; Quarters</strong>. You can also put each subtopic on a new line starting with a dash.</p><p>Or paste spreadsheet rows or upload CSV/TSV/TXT. Columns are <strong>Week, Topic, Subtopics</strong>. Use semicolons to separate subtopics. One row per topic.</p><input type="file" accept=".csv,.tsv,.txt,text/plain,text/csv" onChange={file}/><textarea aria-label="Scheme import source" rows={6} placeholder={'Week 1: Whole Numbers | Counting; Place value\nWeek 2: Number Patterns'} value={source} onChange={e=>{setSource(e.target.value);setRows([]);setErrors([])}}/><button type="button" onClick={review}>Preview import</button>{errors.length>0&&<div role="alert">{errors.map((e,i)=><p key={i}>{e}</p>)}</div>}{rows.length>0&&<><p>{rows.length} topics ready for review.</p><div className="session-table-wrap"><table className="session-table"><thead><tr><th>Week</th><th>Topic (editable)</th><th>Subtopics (semicolon-separated)</th></tr></thead><tbody>{rows.map((r,i)=><tr key={i}><td><input aria-label={'Week for row '+(i+1)} type="number" min={1} max={24} value={r.week} onChange={e=>setRows(old=>old.map((x,j)=>i===j?{...x,week:Number(e.target.value)}:x))}/></td><td><input aria-label={'Topic '+(i+1)} value={r.topic} onChange={e=>setRows(old=>old.map((x,j)=>i===j?{...x,topic:e.target.value}:x))}/></td><td><input aria-label={'Subtopics '+(i+1)} value={r.subtopics} onChange={e=>setRows(old=>old.map((x,j)=>i===j?{...x,subtopics:e.target.value}:x))}/></td></tr>)}</tbody></table></div><button type="button" disabled={!session||!!conflicts.length||!!errors.length||invalid} onClick={save}>Save reviewed scheme</button></>}{existing&&<p>Only empty weeks can be filled. Existing topics are preserved.</p>}{!!conflicts.length&&<p role="alert">Remove the rows for occupied weeks before saving. Weeks with topics include {conflicts.map(w=>w.number).join(', ')}.</p>}{!session&&<p role="alert">Create an academic session first.</p>}{message&&<p role="status">{message}</p>}<small>Word and PDF import require a separate extraction and review implementation; they are not supported by this importer yet.</small></section>
}
