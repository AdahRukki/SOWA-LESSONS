import {useEffect,useRef,useState} from 'react';
import {openDB,type workspaceDraft} from './offlineStorage';
import type {AcademicLibrary} from './academic';
import {currentAccount} from './studioApi';

export type WeekDraft = {
  format:'sowa-week-v1'; projectId:string; weekId:string; updatedAt:string;
  original:string; content:string;
};
export type CurriculumDraft = {format:'sowa-academic-library-v1';library:AcademicLibrary;updatedAt:string};
export type ProjectDraft = NonNullable<ReturnType<typeof workspaceDraft>>;
export type Recovery = WeekDraft | CurriculumDraft | ProjectDraft;
type Stored = {key:string;value:Recovery;legacy?:boolean};
const sessionTab = crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-');
function prefix() {
  const owner = currentAccount();
  if (!owner) throw Error('Sign in to access drafts.');
  return 'studio-draft/' + encodeURIComponent(owner) + '/';
}
async function transaction<T>(mode:IDBTransactionMode, run:(store:IDBObjectStore)=>()=>T):Promise<T> {
  const db = await openDB();
  try {
    return await new Promise<T>((resolve,reject)=>{
      const tx = db.transaction('documents',mode);
      const result = run(tx.objectStore('documents'));
      tx.oncomplete=()=>resolve(result());
      tx.onerror=tx.onabort=()=>reject(tx.error);
    });
  } finally { db.close(); }
}
export function readDrafts():Promise<Stored[]> {
  const start=prefix();
  return transaction('readonly',store=>{
    const items:Stored[]=[];
    function scan(from:string,legacy=false){
      const cursor=store.openCursor(IDBKeyRange.bound(from,from+'\uffff'));
      cursor.onsuccess=()=>{
        const entry=cursor.result;
        if(!entry)return;
        if(typeof entry.key==='string'&&!entry.key.startsWith(start+sessionTab+'/')&&
           typeof entry.value?.updatedAt==='string'){
          items.push({key:entry.key,value:entry.value,legacy});
        }
        entry.continue();
      };
    }
    scan(start);
    // The previous admin-only writer did not record owners. Keep these records
    // separate and download-only, with no automatic adoption or resubmission.
    if(currentAccount()?.startsWith('admin/'))scan('pending-workspace-',true);
    return ()=>items.sort((a,b)=>b.value.updatedAt.localeCompare(a.value.updatedAt));
  });
}
async function persist(key:string,value:Recovery|null) {
  await transaction('readwrite',store=>{
    if(value)store.put(value,key);else store.delete(key);
    return ()=>undefined;
  });
}

// Serialize writes for this tab, coalesce obsolete snapshots and remove only
// this tab's draft after the latest edit has been acknowledged or discarded.
export function useDraft(slot:string, draft:Recovery|null) {
  const queue = useRef(Promise.resolve());
  const version = useRef(0);
  const [result,setResult]=useState<{draft:Recovery|null;status:'stored'|'failed'}>();
  useEffect(()=>{
    if(!draft && !version.current)return;
    const key = prefix()+sessionTab+'/'+slot;
    const n = ++version.current;
    let active=true;
    queue.current=queue.current.then(async()=>{
      if (n!==version.current) return;
      try {
        await persist(key,draft);
        if(active)setResult({draft,status:'stored'});
      }catch{
        if(active)setResult({draft,status:'failed'});
      }
    });
    return ()=>{active=false;};
  },[draft,slot]);
  return !draft ? null : result?.draft===draft ? result.status : 'pending';
}

export function downloadJson(value:unknown,name='sowa-recovery-drafts.json') {
  const url=URL.createObjectURL(new Blob([JSON.stringify(value)],{type:'application/json'}));
  const a=document.createElement('a');a.href=url;a.download=name;a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}

export function DraftWarning({state,draft}:{state:ReturnType<typeof useDraft>;draft:Recovery|null}){
  if(state!=='failed'||!draft)return null;
  return <div role="alert" className="studio-recovery problem">
    <p>Could not save a copy on this device. Keep this tab open until the server confirms your save.</p>
    <button onClick={()=>downloadJson(draft)}>Download current draft</button>
  </div>;
}

export function PreviousDrafts({onRestore,filter,canRestore,action='Open draft'}:{
  onRestore?:(draft:Recovery)=>void; filter?:(draft:Recovery)=>boolean;
  canRestore?:(draft:Recovery)=>boolean; action?:string;
}) {
  const [items,setItems]=useState<Stored[]>([]);
  const [failed,setFailed]=useState(false);
  useEffect(()=>{
    let active=true;
    readDrafts().then(value=>{if(active)setItems(value);}).catch(()=>{if(active)setFailed(true);});
    return ()=>{active=false;};
  },[]);
  const visible=items.filter(({value})=>!filter||filter(value));
  if(failed)return <p role="alert">Could not check for previous drafts on this device.</p>;
  if(!visible.length)return null;
  return <details className="studio-recovery">
    <summary>Recovery drafts on this device ({visible.length})</summary>
    {visible.map(({key,value,legacy})=><div key={key} className="recovery-actions">
      <span>{legacy?'Earlier admin draft · owner unknown':value.format==='sowa-week-v1'?'Lesson week':value.format==='sowa-academic-library-v1'?'Curriculum':'Lesson notes'} · {new Date(value.updatedAt).toLocaleString()}</span>
      <button type="button" onClick={()=>downloadJson(value)}>Download draft</button>
      {onRestore && !legacy && (!canRestore||canRestore(value)) && <button type="button" onClick={()=>onRestore(value)}>{action}</button>}
    </div>)}
  </details>;
}
