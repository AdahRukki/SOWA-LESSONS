import {invalidData, studioRequest} from './studioApi';
import {readServer,writeServer} from './serverStorage';
import {applyWorkspaceChanges,workspaceChanges,type WorkspaceChange} from '../shared/workspaceChanges.mjs';
const DB_NAME='sowa-lessons-offline';
const STORE='documents';
const VERSION=1;
export type StoredData<T>={projects:T[];selected:string;updatedAt:string};
export function openDB():Promise<IDBDatabase>{
 return new Promise((resolve,reject)=>{
  const request=indexedDB.open(DB_NAME,VERSION);
  let finished=false;
  const fail=()=>{finished=true;clearTimeout(timer);reject(Error('Cannot open storage on this device.'))};
  const timer=setTimeout(fail,3000);
  request.onblocked=fail;
  request.onerror=fail;
  request.onupgradeneeded=()=>{const db=request.result;if(!db.objectStoreNames.contains(STORE))db.createObjectStore(STORE)};
  request.onsuccess=()=>{
   const db=request.result;
   if(finished){db.close();return}
   clearTimeout(timer);db.onversionchange=()=>db.close();resolve(db);
  };
 });
}
export async function readLocalOffline<T>():Promise<StoredData<T>|undefined>{const db=await openDB();try{return await new Promise((resolve,reject)=>{const tx=db.transaction(STORE,'readonly');const request=tx.objectStore(STORE).get('workspace');request.onsuccess=()=>resolve(request.result as StoredData<T>|undefined);request.onerror=()=>reject(request.error)})}finally{db.close()}}
export async function writeLocalOffline<T>(value:StoredData<T>):Promise<void>{const db=await openDB();try{await new Promise<void>((resolve,reject)=>{const tx=db.transaction(STORE,'readwrite');tx.objectStore(STORE).put(value,'workspace');tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error)})}finally{db.close()}}
export async function requestPersistentStorage():Promise<boolean>{return !!(navigator.storage?.persist&&await navigator.storage.persist())}

// Baseline is only the last acknowledged LOCAL view. Never replace it with a stale full workspace.
let baseline:unknown[]|undefined;
let provisioned=false;
export function pendingChanges<T>(value:StoredData<T>){return workspaceChanges(baseline??[],value.projects)}

export function workspaceDraft<T>(value:StoredData<T>,submitted?:T[]|null){
 let changes=pendingChanges(value);
 // Undoing an edit while that edit is still in flight also needs a draft.
 if(!changes.length&&submitted)changes=workspaceChanges(submitted,value.projects);
 if(!changes.length)return null;
 const ids=new Set(changes.map(c=>c.projectId));
 const projects=value.projects.filter(p=>ids.has((p as {id:string}).id));
 return {format:'sowa-lessons-recovery-v1' as const,updatedAt:value.updatedAt,projects,changes};
}

export function validateWorkspace(value:StoredData<unknown>|null) {
 if(value===null)return; // Only a validated null/revision-zero envelope can create a new workspace.
 if(!value||!Array.isArray(value.projects)||typeof value.selected!=='string')throw invalidData(['Invalid workspace directory.']);
 const issues:string[]=[];
 const projectIds=new Set<string>();
 value.projects.forEach((p:any,i)=>{
  if(!p||typeof p.id!=='string'||!p.id||projectIds.has(p.id)||typeof p.name!=='string'||!Array.isArray(p.weeks)||
     [p.className,p.subject,p.term].some(x=>x!==undefined&&typeof x!=='string')||
     (p.schemeSnapshot!==undefined&&!Array.isArray(p.schemeSnapshot))){
   issues.push('Invalid or duplicate project at position '+(i+1));return;
  }
  projectIds.add(p.id);
  const weekIds=new Set<string>();
  p.weeks.forEach((w:any,j:number)=>{
   if(!w||typeof w.id!=='string'||!w.id||weekIds.has(w.id)||typeof w.title!=='string'||typeof w.content!=='string'||
      (w.revisions!==undefined&&(!Array.isArray(w.revisions)||w.revisions.some((r:any)=>typeof r?.content!=='string'||typeof r?.at!=='string')))){
    issues.push('Project '+(i+1)+', invalid or duplicate week at position '+(j+1));return;
   }
   weekIds.add(w.id);
  });
 });
 if(issues.length)throw invalidData(issues);
}

export async function readOffline<T>(signal?:AbortSignal):Promise<StoredData<T>>{
 const value=await readServer<StoredData<T>>('workspace',signal,validateWorkspace);
 signal?.throwIfAborted();
 return adoptWorkspace(value);
}
export function adoptWorkspace<T>(value:StoredData<T>|null):StoredData<T>{
 if(value===null){baseline=[];provisioned=false;return {projects:[],selected:'',updatedAt:new Date().toISOString()}}
 baseline=value.projects;provisioned=true;return value;
}
export async function patchStudio(path:string,body:unknown){
 await studioRequest(path,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)},45000,result=>{
  if(result?.ok!==true||!Number.isSafeInteger(result.revision)||result.revision<1)throw invalidData(['Invalid save acknowledgement.']);
 });
}
export async function writeOffline<T>(value:StoredData<T>):Promise<void>{
 if(!baseline)throw Error('Read workspace before saving');
 const changes=pendingChanges(value);if(!changes.length)return;
 if(!provisioned){await writeServer('workspace',value);provisioned=true}
 else await patchStudio('/api/workspace/changes',{changes});
 baseline=value.projects;
}

export async function restoreChanges(changes:WorkspaceChange[]){
 if(!baseline)throw Error('Read workspace before restoring a draft.');
 if(provisioned)return patchStudio('/api/workspace/changes',{changes});
 // A draft from a failed first save has no server row to PATCH.
 const applied=applyWorkspaceChanges({projects:[],selected:''},changes);
 if(!applied.ok||!applied.changed)throw invalidData(['Review this draft before trying to restore it.']);
 const first=applied.value as StoredData<{id:string}>;
 validateWorkspace(first);
 first.selected=first.projects[0]?.id??'';
 await writeOffline(first);
}
