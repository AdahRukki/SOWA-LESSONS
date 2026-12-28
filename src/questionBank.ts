export type Option = {label:string;text:string};
export type Question = {id:string;subject:string;year:number;number:number;text:string;options:Option[];imageUrl:string;sourceUrl:string;topic:string;status:'draft'|'approved';fingerprint:string};
export type Preview = {questions:Question[];errors:string[]};
const norm=(s:string)=>s.toLowerCase().replace(/\s+/g,' ').trim();
function webUrl(v:unknown):string {
 if(typeof v!=='string'||!v.trim())return '';
 try{const u=new URL(v.trim());return ['https:','http:'].includes(u.protocol)?u.href:''}catch{return ''}
}
function parseCsv(input:string):string[][] {
 const rows:string[][]=[];let row:string[]=[],cell='',quoted=false;
 const sep=input.split('\n')[0].includes('\t')?'\t':',';
 for(let i=0;i<input.length;i++){const c=input[i];
  if(c==='"'){if(quoted&&input[i+1]==='"'){cell+='"';i++}else quoted=!quoted}
  else if(!quoted&&c===sep){row.push(cell);cell=''}
  else if(!quoted&&(c==='\n'||c==='\r')){if(c==='\r'&&input[i+1]==='\n')i++;row.push(cell);if(row.some(x=>x.trim()))rows.push(row);row=[];cell=''}
  else cell+=c;
 }
 if(quoted)throw Error('Unclosed quoted field.');
 row.push(cell);if(row.some(x=>x.trim()))rows.push(row);return rows;
}
export function previewQuestions(input:string):Preview{
 const questions:Question[]=[],errors:string[]=[];
 try{
  const raw=input.trim().replace(/^\uFEFF/,'');if(!raw)return {questions,errors:['Provide a JSON, CSV or TSV file.']};
  let records:unknown;
  if(raw.startsWith('[')||raw.startsWith('{')){const parsed=JSON.parse(raw);records=Array.isArray(parsed)?parsed:parsed.questions}
  else {const [headers,...rows]=parseCsv(raw);if(!headers)throw Error('Empty file.');
   const keys=headers.map(h=>norm(h).replace(/[^a-z0-9]/g,''));
   records=rows.map(row=>Object.fromEntries(keys.map((k,i)=>[k,row[i]??''])));
  }
  if(!Array.isArray(records))throw Error('JSON must contain an array of questions.');
  if(records.length>10000)throw Error('Import at most 10,000 questions per batch.');
  const seen=new Set<string>();
  records.forEach((item:unknown,i:number)=>{
   if(!item||typeof item!=='object'){errors.push('Row '+(i+1)+': invalid record.');return}
   const r=item as Record<string,unknown>;
   const str=(v:unknown)=>typeof v==='string'?v.trim():'';
   const subject=str(r.subject),text=str(r.text??r.question),topic=str(r.topic);
   const year=Number(r.year),number=Number(r.number??r.questionNumber??r.questionnumber);
   const sourceUrl=webUrl(r.sourceUrl??r.sourceurl),imageUrl=webUrl(r.imageUrl??r.imageurl);
   let options:Option[]=[];
   if(Array.isArray(r.options))options=r.options.map((v:unknown,j:number)=>typeof v==='string'?{label:String.fromCharCode(65+j),text:v.trim()}:v&&typeof v==='object'?{label:str((v as Record<string,unknown>).label).toUpperCase(),text:str((v as Record<string,unknown>).text)}:{label:'',text:''});
   else if(r.options&&typeof r.options==='object')options=Object.entries(r.options).map(([label,v])=>({label:label.toUpperCase(),text:str(v)}));
   else options=['A','B','C','D','E'].map(label=>({label,text:str(r[label]??r[label.toLowerCase()])})).filter(o=>o.text);
   const prefix='Row '+(i+1)+': ';
   if(!subject||!text||!Number.isInteger(year)||year<1900||year>2100||!Number.isInteger(number)||number<1){errors.push(prefix+'subject, year, number and question are required.');return}
   if(options.length<2||options.length>5||options.some((o,j)=>!o.text||o.label!==String.fromCharCode(65+j))){errors.push(prefix+'provide 2–5 consecutive options starting with A.');return}
   if(!sourceUrl||((r.imageUrl||r.imageurl)&&!imageUrl)){errors.push(prefix+'valid HTTP(S) source URL and image URL if supplied are required.');return}
   const fingerprint=JSON.stringify([norm(subject),norm(text),options.map(o=>norm(o.text)),imageUrl]);
   if(seen.has(fingerprint)){errors.push(prefix+'duplicate in this batch.');return}seen.add(fingerprint);
   questions.push({id:crypto.randomUUID(),subject,year,number,text,options,imageUrl,sourceUrl,topic,status:'draft',fingerprint});
  });
 }catch(e){errors.push(e instanceof Error?e.message:String(e))}
 return {questions,errors};
}
function openBank():Promise<IDBDatabase>{return new Promise((resolve,reject)=>{
 const req=indexedDB.open('sowa-waec-bank',1);
 req.onupgradeneeded=()=>{const s=req.result.createObjectStore('questions',{keyPath:'id'});s.createIndex('fingerprint','fingerprint',{unique:true})};
 req.onsuccess=()=>{req.result.onversionchange=()=>req.result.close();resolve(req.result)};
 req.onerror=()=>reject(req.error);req.onblocked=()=>reject(Error('Close other SOWA tabs and retry.'));
})}
export async function readQuestions():Promise<Question[]>{
 const db=await openBank();try{return await new Promise((resolve,reject)=>{const tx=db.transaction('questions','readonly');const req=tx.objectStore('questions').getAll();let data:Question[]=[];req.onsuccess=()=>{data=req.result};tx.oncomplete=()=>resolve(data);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error)})}finally{db.close()}
}
export async function saveQuestions(items:Question[]):Promise<{added:number;duplicates:number}>{
 const db=await openBank();try{return await new Promise((resolve,reject)=>{
  const tx=db.transaction('questions','readwrite'),store=tx.objectStore('questions');let added=0,duplicates=0;
  function next(i:number){if(i>=items.length)return;const item=items[i],req=store.index('fingerprint').getKey(item.fingerprint);
   req.onsuccess=()=>{if(req.result!==undefined){duplicates++;next(i+1)}else{const put=store.add(item);put.onsuccess=()=>{added++;next(i+1)}}};
  }
  next(0);tx.oncomplete=()=>resolve({added,duplicates});tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);
 })}finally{db.close()}
}
export async function approveQuestion(id:string):Promise<void>{
 const db=await openBank();try{await new Promise<void>((resolve,reject)=>{
  const tx=db.transaction('questions','readwrite'),s=tx.objectStore('questions'),r=s.get(id);
  r.onsuccess=()=>{if(!r.result){tx.abort();return}s.put({...r.result,status:'approved'})};
  tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error??Error('Question not found.'));
 })}finally{db.close()}
}

