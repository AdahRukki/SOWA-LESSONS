import {curriculumChanges} from '../shared/curriculumChanges.mjs';
import type {AcademicLibrary} from './academic';
import {invalidData,studioRequest,StudioError} from './studioApi';

type Key='curriculum'|'workspace';
const revisions=new Map<Key,number>();
let curriculum:AcademicLibrary|undefined;
type Save={base:AcademicLibrary;next:AcademicLibrary;revision:number;body:string};
let unconfirmed:Save|undefined;
const readTimeout=45000;

export async function readServer<T>(key:Key, signal?:AbortSignal, validate?:(value:T|null)=>void,scope:'documents'|'catalogue'='documents',sameRevision=false):Promise<T|null>{
 return studioRequest('/api/'+scope+'/'+key,{signal},readTimeout,result=>{
  if(!result || !Number.isSafeInteger(result.revision)||result.revision<0||
     (result.revision===0 ? result.value!==null : result.value==null)) throw invalidData(['Invalid '+key+' document or revision.']);
  if(sameRevision&&revisions.get(key)!==result.revision)throw Error('The curriculum changed on the server. Reload before changing the scheme.');
  validate?.(result.value);
  // An invalid or superseded response must never advance the write baseline.
  signal?.throwIfAborted();
  if(key==='curriculum'){
   curriculum=result.value??undefined;
   unconfirmed=undefined;
  }
  revisions.set(key,result.revision);
  return result.value;
 });
}
export async function writeServer<T>(key:'workspace',value:T):Promise<void>{
 const revision=revisions.get(key);
 if(revision===undefined)throw Error('Read server data before saving');
 await studioRequest('/api/documents/'+key,{
  method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({value,revision})
 },45000,result=>{
  if(!Number.isSafeInteger(result?.revision)||result.revision<=revision)throw invalidData(['Invalid save acknowledgement.']);
  revisions.set(key,result.revision);
 });
}

// Saves are serialized by the editor. Resolve a lost acknowledgement before
// computing a newer edit's diff, even if the user typed while we were offline.
async function confirmSave(save:Save){
 for(let attempt=0;;attempt++){
  try{
   await studioRequest('/api/documents/curriculum',{
    method:'PATCH',headers:{'Content-Type':'application/json'},body:save.body
   },60000,result=>{
    if(curriculum!==save.base||revisions.get('curriculum')!==save.revision||result?.revision!==save.revision+1)
     throw new StudioError('invalid','The server did not confirm this version. Keep your draft and retry.');
    revisions.set('curriculum',result.revision);
    curriculum=save.next;
    unconfirmed=undefined;
   });
   return;
  }catch(e){
   if(curriculum!==save.base)throw e;
   if(e instanceof StudioError&&(e.kind==='timeout'||e.kind==='network')){
    unconfirmed=save;
    if(attempt===0)continue;
   }
   throw e;
  }
 }
}

export async function writeCurriculum(next:AcademicLibrary):Promise<void>{
 if(unconfirmed)await confirmSave(unconfirmed);
 const base=curriculum,revision=revisions.get('curriculum');
 if(!base||!revision)throw Error('Read server data before saving');
 const changes=curriculumChanges(base,next);
 if(!Object.keys(changes).length)return;
 await confirmSave({base,next,revision,body:JSON.stringify({revision,changes})});
}
