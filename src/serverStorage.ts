import {invalidData,studioRequest} from './studioApi';

type Key='curriculum'|'workspace';
const revisions=new Map<Key,number>();
const timeout = (key:Key) => key==='workspace' ? 45000 : 15000;

export async function readServer<T>(key:Key, signal?:AbortSignal, validate?:(value:T|null)=>void,scope:'documents'|'catalogue'='documents',sameRevision=false):Promise<T|null>{
 return studioRequest('/api/'+scope+'/'+key,{signal},timeout(key),result=>{
  if(!result || !Number.isSafeInteger(result.revision)||result.revision<0||
     (result.revision===0 ? result.value!==null : result.value==null)) throw invalidData(['Invalid '+key+' document or revision.']);
  if(sameRevision&&revisions.get(key)!==result.revision)throw Error('The curriculum changed on the server. Reload before changing the scheme.');
  validate?.(result.value);
  // An invalid or superseded response must never advance the write baseline.
  signal?.throwIfAborted();
  revisions.set(key,result.revision);
  return result.value;
 });
}
export async function writeServer<T>(key:Key,value:T):Promise<void>{
 const revision=revisions.get(key);
 if(revision===undefined)throw Error('Read server data before saving');
 await studioRequest('/api/documents/'+key,{
  method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({value,revision})
 },timeout(key),result=>{
  if(!Number.isSafeInteger(result?.revision)||result.revision<=revision)throw invalidData(['Invalid save acknowledgement.']);
  revisions.set(key,result.revision);
 });
}
