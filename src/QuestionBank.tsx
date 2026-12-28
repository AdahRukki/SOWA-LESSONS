import {useEffect,useState,type ChangeEvent} from 'react';
import {previewQuestions,readQuestions,saveQuestions,approveQuestion,type Question,type Preview} from './questionBank';
import './questionBank.css';
export default function QuestionBank(){
 const [source,setSource]=useState(''),[preview,setPreview]=useState<Preview|null>(null);
 const [bank,setBank]=useState<Question[]>([]),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);
 const [subject,setSubject]=useState(''),[year,setYear]=useState(''),[topic,setTopic]=useState(new URLSearchParams(location.search).get('topic')??''),[status,setStatus]=useState('');
 async function refresh(){setBank(await readQuestions())}
 useEffect(()=>{refresh().catch(e=>setMessage('Storage error: '+String(e)))},[]);
 async function file(e:ChangeEvent<HTMLInputElement>){const f=e.target.files?.[0];e.target.value='';if(!f)return;
  if(f.size>10*1024*1024){setMessage('File must be 10 MB or smaller.');return}
  try{setSource(await f.text());setPreview(null);setMessage('File loaded. Preview it before saving.')}catch(err){setMessage(String(err))}
 }
 async function importDrafts(){if(!preview?.questions.length)return;setBusy(true);
  try{const result=await saveQuestions(preview.questions);await refresh();setPreview(null);setSource('');setMessage(result.added+' drafts saved. '+result.duplicates+' duplicates skipped.')}
  catch(e){setMessage('Import failed: '+String(e))}finally{setBusy(false)}
 }
 async function approve(id:string){setBusy(true);try{await approveQuestion(id);await refresh();setMessage('Question approved.')}catch(e){setMessage(String(e))}finally{setBusy(false)}}
 function backup(){const blob=new Blob([JSON.stringify(bank,null,2)],{type:'application/json'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='sowa-question-bank.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
 const subjects=[...new Set(bank.map(q=>q.subject))].sort();
 const years=[...new Set(bank.map(q=>q.year))].sort((a,b)=>b-a);
 const filtered=bank.filter(q=>(!year||String(q.year)===year)&&(!subject||q.subject===subject)&&(!status||q.status===status)&&(!topic||[q.topic,q.text,q.subject].some(s=>s.toLowerCase().includes(topic.toLowerCase()))));
 function card(q:Question,review:boolean){return <article className="qb-card" key={q.id}>
  <small>{q.subject} · {q.year} · Question {q.number} · {q.status}</small><p>{q.text}</p>
  <ol type="A">{q.options.map(o=><li key={o.label}>{o.text}</li>)}</ol>
  {q.imageUrl&&<a href={q.imageUrl} target="_blank" rel="noreferrer">View source image</a>}
  <div><a href={q.sourceUrl} target="_blank" rel="noreferrer">Source</a> {q.topic&&<span> · {q.topic}</span>}</div>
  {review&&q.status==='draft'&&<button disabled={busy} onClick={()=>approve(q.id)}>Approve question</button>}
 </article>}
 return <main className="qb"><header><a href="/studio">← SOWA workspace</a><h1>WAEC Question Bank</h1><p>Import authorised question data, review drafts and organise practice questions.</p></header>
 <section><h2>Import questions</h2><p>Upload JSON, CSV or TSV, or paste the data. Include subject, year, number, text, options and sourceUrl. Optional fields are topic and imageUrl. CSV uses A, B, C, D and E columns for options.</p>
 <input type="file" accept=".json,.csv,.tsv,.txt" onChange={file} disabled={busy}/>
 <textarea aria-label="Question data" rows={7} value={source} onChange={e=>{setSource(e.target.value);setPreview(null)}} placeholder={'subject,year,number,text,A,B,C,D,sourceUrl,topic'}/>
 <button disabled={!source.trim()||busy} onClick={()=>{setPreview(previewQuestions(source));setMessage('')}}>Preview import</button>
 {preview&&<><p>{preview.questions.length} valid questions. {preview.errors.length} issues.</p>
 {preview.errors.length>0&&<details open><summary>Import issues</summary>{preview.errors.slice(0,100).map((e,i)=><p key={i}>{e}</p>)}</details>}
 {preview.questions.slice(0,10).map(q=>card(q,false))}
 {preview.questions.length>10&&<p>Showing the first 10 of {preview.questions.length}.</p>}
 <button disabled={!preview.questions.length||busy} onClick={importDrafts}>Save valid questions as drafts</button></>}
 </section>
 {message&&<p role="status">{message}</p>}
 <section><h2>Question library</h2><p>{bank.length} total · {bank.filter(q=>q.status==='approved').length} approved</p>
 <div className="qb-filters"><label>Subject <select value={subject} onChange={e=>setSubject(e.target.value)}><option value="">All subjects</option>{subjects.map(s=><option key={s}>{s}</option>)}</select></label>
 <label>Year <select value={year} onChange={e=>setYear(e.target.value)}><option value="">All years</option>{years.map(y=><option key={y} value={y}>{y}</option>)}</select></label>
 <label>Topic or search <input value={topic} onChange={e=>setTopic(e.target.value)}/></label>
 <label>Status <select value={status} onChange={e=>setStatus(e.target.value)}><option value="">All</option><option value="draft">Draft</option><option value="approved">Approved</option></select></label>
 <button onClick={backup}>Export backup</button></div>
 <p>{filtered.length} matching questions. Showing up to 100.</p>
 {filtered.slice(0,100).map(q=>card(q,true))}
 </section><small>Questions are stored on this device in the current browser. Export a backup before clearing browser data.</small>
 </main>
}

