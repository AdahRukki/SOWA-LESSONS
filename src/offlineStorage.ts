import {readServer,writeServer} from './serverStorage';
import {workspaceChanges,type WorkspaceChange} from '../shared/workspaceChanges.mjs';
const DB_NAME='sowa-lessons-offline';
const STORE='documents';
const VERSION=1;
export type StoredData<T>={projects:T[];selected:string;updatedAt:string};
function openDB():Promise<IDBDatabase>{return new Promise((resolve,reject)=>{const request=indexedDB.open(DB_NAME,VERSION);request.onupgradeneeded=()=>{const db=request.result;if(!db.objectStoreNames.contains(STORE))db.createObjectStore(STORE)};request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error)})}
export async function readLocalOffline<T>():Promise<StoredData<T>|undefined>{const db=await openDB();try{return await new Promise((resolve,reject)=>{const tx=db.transaction(STORE,'readonly');const request=tx.objectStore(STORE).get('workspace');request.onsuccess=()=>resolve(request.result as StoredData<T>|undefined);request.onerror=()=>reject(request.error)})}finally{db.close()}}
export async function writeLocalOffline<T>(value:StoredData<T>):Promise<void>{const db=await openDB();try{await new Promise<void>((resolve,reject)=>{const tx=db.transaction(STORE,'readwrite');tx.objectStore(STORE).put(value,'workspace');tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error)})}finally{db.close()}}
export async function requestPersistentStorage():Promise<boolean>{return !!(navigator.storage?.persist&&await navigator.storage.persist())}

// Baseline is only the last acknowledged LOCAL view. Never replace it with a stale full workspace.
let baseline:unknown[]|undefined;
let provisioned=false;
let pendingKey:string|undefined;
const recoveryPrefix='pending-workspace-';
function draftKey(){return pendingKey??(pendingKey=recoveryPrefix+crypto.randomUUID())}
async function storeDraft(value:unknown){const db=await openDB();try{await new Promise<void>((resolve,reject)=>{const tx=db.transaction(STORE,'readwrite');tx.objectStore(STORE).put(value,draftKey());tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error)})}finally{db.close()}}
async function clearDraft(){if(!pendingKey)return;const db=await openDB();try{await new Promise<void>((resolve,reject)=>{const tx=db.transaction(STORE,'readwrite');tx.objectStore(STORE).delete(pendingKey!);tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error)})}finally{db.close()}}
export function pendingChanges<T>(value:StoredData<T>){return workspaceChanges(baseline??[],value.projects)}
export async function saveRecoveryDraft<T>(value:StoredData<T>){
 const changes=pendingChanges(value);if(!changes.length)return;
 const ids=new Set(changes.map(c=>c.projectId));
 const projects=value.projects.filter(p=>ids.has((p as {id:string}).id));
 await storeDraft({format:'sowa-lessons-recovery-v1',updatedAt:value.updatedAt,projects,changes});
}
export async function readRecoveryDrafts():Promise<unknown[]>{
 const db=await openDB();try{return await new Promise((resolve,reject)=>{const items:unknown[]=[];const req=db.transaction(STORE,'readonly').objectStore(STORE).openCursor();req.onerror=()=>reject(req.error);req.onsuccess=()=>{const c=req.result;if(!c){resolve(items);return}if(typeof c.key==='string'&&c.key.startsWith(recoveryPrefix))items.push(c.value);c.continue()}})}finally{db.close()}
}
export async function readOffline<T>():Promise<StoredData<T>>{
 const value=await readServer<StoredData<T>>('workspace');
 if(value===null){baseline=[];provisioned=false;return {projects:[],selected:'',updatedAt:new Date().toISOString()}}
 if(!value||!Array.isArray(value.projects)||typeof value.selected!=='string')throw Error('Invalid server workspace');
 baseline=value.projects;provisioned=true;return value;
}
async function patchChanges(changes:WorkspaceChange[]){
 const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),45000);
 try{
  const response=await fetch('/api/workspace/changes',{method:'PATCH',headers:{'Content-Type':'application/json'},credentials:'same-origin',cache:'no-store',signal:controller.signal,body:JSON.stringify({changes})});
  if(!response.ok){const details=await response.json().catch(()=>null);throw Error(details?.error??(response.status===409?'This lesson changed in another session. Export your draft before reloading.':'Workspace save failed (HTTP '+response.status+')'))}
  const result=await response.json();if(result?.ok!==true||!Number.isSafeInteger(result.revision))throw Error('Invalid save acknowledgement');
 }finally{clearTimeout(timer)}
}
export async function writeOffline<T>(value:StoredData<T>):Promise<void>{
 if(!baseline)throw Error('Read workspace before saving');
 const changes=pendingChanges(value);if(!changes.length)return;
 // Browser storage is a safety net, never a prerequisite for a server save.
 await saveRecoveryDraft(value).catch(()=>undefined);
 if(!provisioned){await writeServer('workspace',value);provisioned=true}
 else await patchChanges(changes);
 baseline=value.projects;await clearDraft().catch(()=>undefined);
}
