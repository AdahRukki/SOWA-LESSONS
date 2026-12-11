import {useEffect,useState} from 'react';
type Doc={value:unknown;revision:number};
export function ReadOnlyLibrary(){
 const [docs,setDocs]=useState<Record<string,Doc>>({}),[error,setError]=useState(''),[loading,setLoading]=useState(true);
 useEffect(()=>{const controller=new AbortController();Promise.all(['curriculum','workspace'].map(async key=>{const r=await fetch('/api/documents/'+key,{credentials:'same-origin',cache:'no-store',signal:controller.signal});if(!r.ok)throw Error('Unable to load '+key);return [key,await r.json()] as const})).then(entries=>{setDocs(Object.fromEntries(entries));setLoading(false)}).catch(e=>{if(!controller.signal.aborted){setError(String(e));setLoading(false)}});return()=>controller.abort()},[]);
 return <main style={{padding:24,maxWidth:1000,margin:'auto'}}><h1>Academic library</h1><p>Read-only access. Contact an administrator to request changes.</p>{loading&&<p>Loading library…</p>}{error&&<p role="alert">{error} <button onClick={()=>location.reload()}>Retry</button></p>}{Object.entries(docs).map(([key,doc])=><details key={key}><summary>{key==='curriculum'?'Curriculum':'Lesson workspace'}</summary><pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere',maxHeight:500,overflow:'auto'}}>{JSON.stringify(doc.value,null,2)}</pre></details>)}</main>
}
