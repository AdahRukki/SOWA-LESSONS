import {useState,type ChangeEvent} from 'react';
import {installStaging,reviewStaging} from './curriculumStaging';
import type {AcademicLibrary} from './academic';

type Props={library:AcademicLibrary;onChange:(next:AcademicLibrary)=>void;initialClassId?:string;initialSubject?:string};
export default function CurriculumInstaller({library,onChange}:Props){
 const [message,setMessage]=useState(''),[errors,setErrors]=useState<string[]>([]),[busy,setBusy]=useState(false);
 async function load(e:ChangeEvent<HTMLInputElement>){
  const file=e.target.files?.[0];e.target.value='';if(!file)return;
  setBusy(true);setErrors([]);setMessage('');
  try{
   if(file.size>20000000)throw Error('File too large');
   const session=library.sessions.find(s=>s.active)??library.sessions[0];
   if(!session)throw Error('Create an academic session first.');
   const data=JSON.parse(await file.text());
   const reviewed=reviewStaging(data,library);
   if(reviewed.errors.length)throw Error(reviewed.errors.join('; '));
   const result=installStaging(library,reviewed.candidates,reviewed.candidates.map((_,i)=>i),session.id);
   if(result.installed)onChange(result.library);
   setErrors(reviewed.candidates.filter(c=>c.problems.length).map(c=>c.classId+' / '+c.subjectName+' / '+c.term+': '+c.problems.join('; ')));
   setMessage('Added '+result.installed+' schemes; skipped '+result.skipped+' duplicate or invalid schemes. Existing records were preserved.');
  }catch(e){setErrors([String(e)])}finally{setBusy(false)}
 }
 return <section className="class-management curriculum-installer"><h2>Import additional curriculum</h2><p>The complete bundled library is available automatically. Upload an additional JSON scheme only when needed. Valid schemes are added directly, with no approval step; existing schemes are never replaced.</p><label>Choose a JSON file <input type="file" accept=".json,application/json" disabled={busy} onChange={load}/></label>{busy&&<p role="status">Checking curriculum…</p>}{message&&<p role="status">{message}</p>}{errors.length>0&&<details open><summary>Import notices ({errors.length})</summary>{errors.map((e,i)=><p key={i}>{e}</p>)}</details>}</section>;
}
