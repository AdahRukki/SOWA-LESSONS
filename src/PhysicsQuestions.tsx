import {useEffect, useState} from 'react';
import {ArrowLeft, ChevronRight, Download, FileUp, Plus, Search, X} from 'lucide-react';
import {currentAccount} from './studioApi';
import './physicsQuestions.css';

type Topic = {id:string; name:string; question_count?:number};
type Meta = {topics:Topic[]; years:(string|number)[]; canImport:boolean};
type Item = {
  id:string; topic:string; subtopic:string; year:number|null; exam:string; candidate_type:string|null;
  type:string; question_number:number; content_origin:string; publication_status?:string; excerpt?:string;
};
type Part = {label:string; question:string; parts?:Part[]; marks?:number|null};
type Detail = Item & {
  question:string; parts?:Part[]; options?:{label:string;text:string}[];
  diagrams?:{data_url?:string;alt?:string}[]; marks_total?:number|null;
};
type Preview = {topics:Topic[]; questions:Detail[]; duplicates:{row:number;id:string}[]; errors:string[]; token:string|null};
type Receipt = {added:number; topicsAdded:number; skipped:number; total:number};
const api='/api/physics-bank/';
const plural=(n:number,s:string)=>n+' '+s+(n===1?'':'s');
function origin(q:Item){
  if(q.content_origin==='editorial_adaptation') return 'Adapted';
  if(q.content_origin==='original_practice_replacement'||q.content_origin==='original_practice')return 'Practice';
  return [q.exam,q.year,q.candidate_type].filter(Boolean).join(' · ');
}
async function request<T>(path:string,options:RequestInit):Promise<T>{
  const headers=new Headers(options.headers);
  const user=currentAccount();
  if(user)headers.set('X-Studio-Account',user);
  const r=await fetch(api+path,{...options,headers,credentials:'same-origin',cache:'no-store'});
  const result=await r.json().catch(()=>null);
  if(r.status===413)throw Error('Choose a smaller file. The limit is 4 MiB.');
  if(r.status===401||r.status===403)throw Error('Sign in again with the appropriate Studio account.');
  if(!r.ok||!result)throw Error(result?.error??'Could not load the question bank. Please try again.');
  return result;
}
function Parts({parts}:{parts:Part[]}){
  return <div className="pq-parts">{parts.map((p,i)=><div key={i}>
    <span>({p.label}) </span>{p.question}{p.marks!=null&&<small> [{plural(p.marks,'mark')}]</small>}
    {p.parts?.length?<Parts parts={p.parts}/>:null}
  </div>)}</div>;
}
function Question({q}:{q:Detail}){
  return <div className="pq-text">
    <small>{origin(q)} · {q.type}{q.marks_total!=null?' · '+plural(q.marks_total,'mark'):''}</small>
    {q.question&&<p>{q.question}</p>}
    {q.diagrams?.map((g,i)=>g.data_url?<img key={i} src={g.data_url} alt={g.alt||'Question diagram'}/>:<p key={i}>Diagram unavailable</p>)}
    {q.options?.map(o=><div key={o.label}>{o.label}. {o.text}</div>)}
    {q.parts?.length?<Parts parts={q.parts}/>:null}
    {q.publication_status==='teacher_approval_required'&&<p className="pq-warning">Teacher review required before use.</p>}
  </div>;
}

function ImportPanel({topics,onSaved,onClose}:{topics:Topic[];onSaved:(r:Receipt)=>void;onClose:()=>void}){
  const [mode,setMode]=useState<'file'|'topic'>('file');
  const [file,setFile]=useState<File|null>(null);
  const [name,setName]=useState('');
  const [preview,setPreview]=useState<Preview|null>(null);
  const [body,setBody]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  function reset(){setPreview(null);setError('');setBody('')}
  async function run(confirm:boolean){
    if(busy)return;
    setBusy(true);setError('');
    try{
      const headers=new Headers({'Content-Type':'application/json'});
      let payload=body;
      if(confirm){
        if(!preview?.token)return;
        headers.set('X-Physics-Preview',preview.token);
        const saved=await request<Receipt>('import/confirm',{method:'POST',headers,body:payload,signal:AbortSignal.timeout(60000)});
        onSaved(saved);
      }else{
        reset();
        if(mode==='topic')payload=JSON.stringify({topics:[{name}]});
        else{
          if(!file||!file.name.toLowerCase().endsWith('.json'))throw Error('Choose a JSON file.');
          if(file.size>4*1024*1024)throw Error('The file exceeds 4 MiB. Split it into smaller batches.');
          payload=(await file.text()).replace(/^\uFEFF/,'');
          try{JSON.parse(payload)}catch{throw Error('Invalid JSON. Check the commas and quotation marks in the file.')}
        }
        const plan=await request<Preview>('import/preview',{method:'POST',headers,body:payload,signal:AbortSignal.timeout(60000)});
        setBody(payload);setPreview(plan);
      }
    }catch(e){
      if(confirm)reset();
      setError(confirm && e instanceof Error && (e.name==='TimeoutError'||e.name==='TypeError')
        ?'Save could not be confirmed. Check the bank and preview again.':e instanceof Error?e.message:'Import failed.');
    }finally{setBusy(false)}
  }
  return <section className="pq-box pq-import" aria-label="Import questions">
    <div className="pq-row">
      <h2>Import questions</h2>
      <button aria-label="Close import" disabled={busy} onClick={onClose}><X size={17}/></button>
    </div>
    <div className="pq-actions">
      <button disabled={busy} aria-pressed={mode==='file'} onClick={()=>{reset();setMode('file')}}><FileUp size={16}/>Upload JSON</button>
      <button disabled={busy} aria-pressed={mode==='topic'} onClick={()=>{reset();setFile(null);setMode('topic')}}><Plus size={16}/>Add topic</button>
    </div>
    {mode==='file'?<>
      <p><a href={api+'template'} download><Download size={16}/>Download JSON template</a></p>
      <p>Replace the two sample questions and their topic. Each file can contain up to 500 questions and 100 topics, within 4 MiB.</p>
      <details><summary>Topic IDs and file format</summary>
        <p>Use an existing topic_id below, or add a new name and ID to topics. You can also use a topic name in the topic field instead of topic_id. Question IDs are optional.</p>
        <p>Use four or five options for objective questions. Theory questions can include nested parts and marks. Use practice for your own work. For source_transcription or editorial_adaptation, include year, candidate_type (school or private), question_number and exam (defaults to WAEC WASSCE).</p>
        <p>For a diagram, replace null with a base64 PNG or JPEG data URL up to 1 MB.</p>
        {topics.map(t=><p key={t.id}>{t.name} · <code>{t.id}</code></p>)}
      </details>
      <label>Question file<input type="file" accept=".json,application/json" disabled={busy}
        onChange={e=>{reset();setFile(e.target.files?.[0]??null)}}/></label>
    </>:<label>Topic name<input value={name} maxLength={110} placeholder="e.g. Rotational Motion"
      disabled={busy} onChange={e=>{reset();setName(e.target.value)}}/></label>}
    {error&&<p role="alert">{error}</p>}
    {!preview&&<button className="pq-primary" disabled={busy||(mode==='file'?!file:!name.trim())} onClick={()=>void run(false)}>
      {busy?'Checking…':'Preview import'}</button>}
    {preview&&<>
      <div className="pq-result" role="status">
        <strong>{plural(preview.questions.length,'new question')} · {plural(preview.topics.length,'new topic')} · {plural(preview.duplicates.length,'duplicate')}</strong>
        {preview.topics.map(t=><div key={t.id}>{t.name} · {t.id}</div>)}
        {preview.duplicates.length>0&&<details><summary>Duplicates will be skipped</summary>
          {preview.duplicates.map(d=><div key={d.row}>Question {d.row} matches {d.id}</div>)}</details>}
        {preview.errors.length>0?<div role="alert"><strong>Fix these errors and upload again. Nothing has been saved.</strong>
          {preview.errors.map((e,i)=><p key={i}>{e}</p>)}</div>:!preview.token&&<p>Everything is already in the bank.</p>}
        {preview.questions.map(q=><details key={q.id}><summary>{q.topic} · Q{q.question_number} · {q.question.slice(0,90)||q.type}</summary><Question q={q}/></details>)}
      </div>
      <div className="pq-actions">
        {preview.token&&<button className="pq-primary" disabled={busy} onClick={()=>void run(true)}>{busy?'Saving…':'Confirm import'}</button>}
        <button disabled={busy} onClick={reset}>Back</button>
      </div>
    </>}
  </section>;
}

export default function PhysicsQuestions(){
  const [meta,setMeta]=useState<Meta|null>(null);
  const [filters,setFilters]=useState({topic:'',type:'',year:'',search:''});
  const [offset,setOffset]=useState(0);
  const [items,setItems]=useState<Item[]>([]);
  const [total,setTotal]=useState(0);
  const [selected,setSelected]=useState('');
  const [detail,setDetail]=useState<Detail|null>(null);
  const [error,setError]=useState('');
  const [loading,setLoading]=useState(true);
  const [upload,setUpload]=useState(false);
  const [receipt,setReceipt]=useState<Receipt|null>(null);
  const [refresh,setRefresh]=useState(0);
  useEffect(()=>{
    const previousTitle=document.title;
    document.title='Question Bank | SOWA Lessons';
    return ()=>{document.title=previousTitle};
  },[]);
  useEffect(()=>{
    const c=new AbortController();
    request<Meta>('meta',{signal:c.signal}).then(setMeta).catch(e=>{if(!c.signal.aborted)setError(e.message)});
    return ()=>c.abort();
  },[refresh]);
  useEffect(()=>{
    const c=new AbortController();
    setLoading(true);setError('');
    const params=new URLSearchParams({...filters,offset:String(offset),limit:'25'});
    const timer=setTimeout(()=>{
      request<{items:Item[];total:number}>('questions?'+params,{signal:c.signal})
        .then(d=>{if(!c.signal.aborted){setItems(d.items);setTotal(d.total)}})
        .catch(e=>{if(!c.signal.aborted)setError(e.message)})
        .finally(()=>{if(!c.signal.aborted)setLoading(false)});
    },filters.search?200:0);
    return ()=>{c.abort();clearTimeout(timer)};
  },[filters,offset,refresh]);
  useEffect(()=>{
    setDetail(null);if(!selected)return;
    const c=new AbortController();
    request<Detail>('questions/'+encodeURIComponent(selected),{signal:c.signal})
      .then(q=>{if(!c.signal.aborted)setDetail(q)}).catch(e=>{if(!c.signal.aborted)setError(e.message)});
    return ()=>c.abort();
  },[selected,refresh]);
  function saved(r:Receipt){
    setReceipt(r);setUpload(false);setFilters({topic:'',type:'',year:'',search:''});setOffset(0);setRefresh(v=>v+1);
  }
  function change(field:keyof typeof filters,value:string){
    setFilters({...filters,[field]:value});setOffset(0);setReceipt(null);
  }
  return <main className="pq">
    <a href="/studio"><ArrowLeft size={16}/>Lesson workspace</a>
    <div className="pq-row">
      <div><h1>Question Bank</h1><small>Subject · Physics</small></div>
      {meta?.canImport&&!selected&&!upload&&<button className="pq-primary" onClick={()=>{setReceipt(null);setUpload(true)}}><FileUp size={17}/>Import questions</button>}
    </div>
    {error&&<div role="alert">{error} <button onClick={()=>{setError('');setRefresh(v=>v+1)}}>Retry</button></div>}
    {receipt&&<p role="status" className="pq-success">Added {plural(receipt.added,'question')} and {plural(receipt.topicsAdded,'topic')}. Skipped {plural(receipt.skipped,'duplicate')}. Bank total: {receipt.total}.</p>}
    {upload&&meta?.canImport?<ImportPanel topics={meta.topics} onSaved={saved} onClose={()=>setUpload(false)}/>:
      selected?<section className="pq-box">
        <button onClick={()=>{setSelected('');setError('')}}><ArrowLeft size={16}/>Question list</button>
        {detail?<><h2>{detail.topic} · Q{detail.question_number}</h2><Question q={detail}/></>:!error&&<p>Loading question…</p>}
      </section>:<>
      <div className="pq-filters pq-box">
        <label>Topic<select value={filters.topic} onChange={e=>change('topic',e.target.value)}><option value="">All topics</option>
          {meta?.topics.map(t=><option key={t.id} value={t.id}>{t.name} ({t.question_count})</option>)}</select></label>
        <label>Type<select value={filters.type} onChange={e=>change('type',e.target.value)}><option value="">All types</option>
          <option value="objective">Objective</option><option value="theory">Theory</option></select></label>
        <label>Year<select value={filters.year} onChange={e=>change('year',e.target.value)}><option value="">All years</option>
          {meta?.years.map(y=><option key={y} value={String(y)}>{y==='practice'?'Practice':y}</option>)}</select></label>
        <label><span><Search size={14}/> Search</span><input type="search" value={filters.search} onChange={e=>change('search',e.target.value)} placeholder="Search questions"/></label>
      </div>
      <p role="status">{loading?'Loading…':plural(total,'question')}</p>
      {!loading&&!error&&<div className="pq-list">
        {items.map(q=><button key={q.id} onClick={()=>setSelected(q.id)}><span>
          <small>{q.topic} · {origin(q)} · {q.type} · Q{q.question_number}</small>
          {q.excerpt}</span><ChevronRight size={18}/></button>)}
      </div>}
      {total>25&&<div className="pq-row"><button disabled={!offset||loading} onClick={()=>setOffset(offset-25)}>Previous</button>
        <span>{offset+1}–{Math.min(offset+25,total)} of {total}</span>
        <button disabled={offset+25>=total||loading} onClick={()=>setOffset(offset+25)}>Next</button></div>}
    </>}
  </main>;
}
