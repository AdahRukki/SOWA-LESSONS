import {useEffect,useState} from 'react';
type Meta={topics:{id:string;name:string}[];years:(string|number)[]};
type Item={id:string;topic:string;subtopic:string;year:number|null;candidate_type:string|null;type:string;question_number:number;content_origin:string;publication_status?:string};
type Part={label:string;question:string;parts?:Part[]};
type Detail=Item&{question:string;parts:Part[];options?:({label:string;text:string}|string)[]|Record<string,string>;diagrams?:{data_url?:string;alt?:string}[];marks_total?:number|null};
async function get<T>(path:string,signal:AbortSignal):Promise<T>{const r=await fetch('/api/physics-bank/'+path,{signal,credentials:'same-origin'});if(!r.ok)throw Error('Unable to load questions ('+r.status+')');return r.json()}
function Parts({parts}:{parts:Part[]}){return <ol>{parts.map((p,i)=><li key={i}><strong>({p.label}) </strong>{p.question}{p.parts&&<Parts parts={p.parts}/>}</li>)}</ol>}
export default function PhysicsQuestions(){
 const [meta,setMeta]=useState<Meta|null>(null),[topic,setTopic]=useState(''),[type,setType]=useState(''),[year,setYear]=useState(''),[search,setSearch]=useState(''),[offset,setOffset]=useState(0);
 const [items,setItems]=useState<Item[]>([]),[total,setTotal]=useState(0),[selected,setSelected]=useState(''),[detail,setDetail]=useState<Detail|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(false);
 useEffect(()=>{const c=new AbortController();get<Meta>('meta',c.signal).then(setMeta).catch(e=>{if(!c.signal.aborted)setError(String(e))});return()=>c.abort()},[]);
 useEffect(()=>{const c=new AbortController();setLoading(true);setError('');const p=new URLSearchParams({topic,type,year,search,offset:String(offset),limit:'25'});get<{items:Item[];total:number}>('questions?'+p,c.signal).then(d=>{setItems(d.items);setTotal(d.total)}).catch(e=>{if(!c.signal.aborted)setError(String(e))}).finally(()=>{if(!c.signal.aborted)setLoading(false)});return()=>c.abort()},[topic,type,year,search,offset]);
 useEffect(()=>{setDetail(null);if(!selected)return;const c=new AbortController();get<Detail>('questions/'+encodeURIComponent(selected),c.signal).then(setDetail).catch(e=>{if(!c.signal.aborted)setError(String(e))});return()=>c.abort()},[selected]);
 const change=(setter:(v:string)=>void,v:string)=>{setter(v);setOffset(0);setSelected('')};
 const label=(q:Item)=>q.content_origin==='original_practice_replacement'?'Original practice':q.content_origin==='editorial_adaptation'?'Adapted question':'Source question';
 return <main style={{maxWidth:1100,margin:'auto',padding:20,color:'#18334a'}}><a href="/studio">← Lesson workspace</a><h1>Physics Questions</h1>
 <div style={{display:'flex',gap:10,flexWrap:'wrap',marginBottom:20}}>
 <label>Topic <select value={topic} onChange={e=>change(setTopic,e.target.value)}><option value="">All topics</option>{meta?.topics.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
 <label>Type <select value={type} onChange={e=>change(setType,e.target.value)}><option value="">All types</option><option value="objective">Objective</option><option value="theory">Theory</option></select></label>
 <label>Year <select value={year} onChange={e=>change(setYear,e.target.value)}><option value="">All years</option>{meta?.years.map(y=><option key={y} value={String(y)}>{y==='practice'?'Practice':y}</option>)}</select></label>
 <label>Search <input value={search} onChange={e=>change(setSearch,e.target.value)} placeholder="Search questions"/></label></div>
 {error&&<p role="alert">{error}</p>}
 {selected?<section><button onClick={()=>setSelected('')}>← Question list</button>{!detail?<p>Loading question…</p>:<><h2>{detail.topic} · Q{detail.question_number}</h2><p>{label(detail)} · {detail.year??'Practice'} · {detail.type}</p><p>{detail.question}</p>{detail.options&&<ol type="A">{Object.entries(detail.options).map(([k,v])=><li key={k}>{typeof v==='string'?v:v.label+'. '+v.text}</li>)}</ol>}{detail.parts&&<Parts parts={detail.parts}/>} {detail.diagrams?.map((g,i)=>g.data_url?<img key={i} src={g.data_url} alt={g.alt??'Question diagram'} style={{maxWidth:'100%',maxHeight:500}}/>:<p key={i}>Diagram unavailable</p>)}</>}</section>:<><p>{loading?'Loading…':total+' questions'}</p><ul style={{padding:0,listStyle:'none'}}>{items.map(q=><li key={q.id} style={{borderBottom:'1px solid #ccd7df',padding:'12px 0'}}><button onClick={()=>setSelected(q.id)}>{q.topic} · Q{q.question_number}</button> <span>{q.year??'Practice'} · {q.type} · {label(q)}</span></li>)}</ul><button disabled={offset===0} onClick={()=>setOffset(Math.max(0,offset-25))}>Previous</button> <button disabled={offset+25>=total} onClick={()=>setOffset(offset+25)}>Next</button></>}
 </main>
}
