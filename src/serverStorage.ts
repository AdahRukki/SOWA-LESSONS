type Key='curriculum'|'workspace';
const revisions=new Map<Key,number>();
async function request<T>(key:Key,options:RequestInit={}):Promise<T>{
 const controller=new AbortController();
 const timer=setTimeout(()=>controller.abort(),key==='workspace'?45000:15000);
 try{
  const response=await fetch('/api/documents/'+key,{...options,credentials:'same-origin',cache:'no-store',signal:controller.signal});
  if(!response.ok)throw new Error(response.status===409?'Another session changed this document. Export your changes before reloading.':'Server storage unavailable (HTTP '+response.status+')');
  return await response.json() as T;
 }finally{clearTimeout(timer)}
}
export async function readServer<T>(key:Key):Promise<T|null>{
 const result=await request<{value:T|null;revision:number}>(key);
 if(!Number.isSafeInteger(result.revision)||result.revision<0||(result.revision===0?result.value!==null:result.value==null))throw Error('Invalid server document or revision');
 revisions.set(key,result.revision);
 return result.value;
}
export async function writeServer<T>(key:Key,value:T):Promise<void>{
 const revision=revisions.get(key);
 if(revision===undefined)throw Error('Read server data before saving');
 const result=await request<{revision:number}>(key,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({value,revision})});
 if(!Number.isSafeInteger(result.revision)||result.revision<=revision)throw Error('Invalid save acknowledgement');
 revisions.set(key,result.revision);
}
