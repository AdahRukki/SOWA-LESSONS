import {readFile} from 'node:fs/promises';

const SEED_VERSION='curriculum-bootstrap-v2';
const norm=s=>s.toLowerCase().replace(/&/g,'and').replace(/\([^)]*\)/g,'').replace(/[^a-z0-9]/g,'');
export function approveLibrary(value,now=new Date().toISOString()){
 return {...value,schemes:value.schemes.map(s=>s.status==='approved'&&s.approvedAt?s:{...s,status:'approved',approvedAt:s.approvedAt??now})};
}
export function mergeBundledCurriculum(current,seed,repairs,now=new Date().toISOString()){
 if(!current)return {value:approveLibrary(seed,now),added:seed.schemes.length,corrected:0};
 if(current.version!==1||!Array.isArray(current.classes)||!Array.isArray(current.sessions)||!Array.isArray(current.subjects)||!Array.isArray(current.schemes))throw Error('Existing curriculum has an invalid shape; no records were replaced');
 let corrected=0,added=0;
 const classes=[...current.classes],sessions=[...current.sessions],subjects=[...current.subjects];
 for(const c of seed.classes)if(!classes.some(x=>x.id===c.id))classes.push(c);
 for(const s of seed.sessions)if(!sessions.some(x=>x.id===s.id))sessions.push({...s,active:!sessions.some(x=>x.active)&&s.active});
 const subjectIds=new Map();
 for(const s of seed.subjects){
  const existing=subjects.find(x=>x.id===s.id)||(subjects.find(x=>x.classId===s.classId&&norm(x.name)===norm(s.name)));
  if(existing){subjectIds.set(s.id,existing.id);continue}
  subjects.push(s);subjectIds.set(s.id,s.id);
 }
 const schemes=current.schemes.map(s=>{
  let changed=false;
  const weeks=s.weeks.map(w=>{
   let weekChanged=false;
   const topics=w.topics.map(t=>{
    const pair=repairs[t.id];
    if(!pair||t.title!==pair[0]||w.number!==pair[3])return t;
    changed=weekChanged=true;corrected++;return {...t,title:pair[1]};
   });
   return weekChanged?{...w,topics}:w;
  });
  return changed?{...s,weeks,updatedAt:now}:s;
 });
 const keys=new Set(schemes.map(s=>[s.sessionId,s.classId,s.subjectId,s.term].join('|')));
 for(const s of seed.schemes){
  const subjectId=subjectIds.get(s.subjectId);
  if(!subjectId)throw Error('Seed subject is missing');
  const key=[s.sessionId,s.classId,subjectId,s.term].join('|');
  if(keys.has(key)||schemes.some(x=>x.id===s.id))continue;
  schemes.push({...s,subjectId});keys.add(key);added++;
 }
 return {value:approveLibrary({...current,classes,sessions,subjects,schemes},now),added,corrected};
}
// One transaction, including a recoverable pre-migration snapshot. Never touch workspace lesson content.
export async function ensureBundledCurriculum(pool){
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  await client.query('SELECT pg_advisory_xact_lock($1)',[93821470]);
  const marker=await client.query('SELECT 1 FROM studio_documents WHERE key=$1',[SEED_VERSION]);
  if(marker.rowCount){await client.query('COMMIT');return {installed:false,added:0,corrected:0}}
  const seed=JSON.parse(await readFile(new URL('../dist/curriculum/initial-library.json',import.meta.url),'utf8'));
  const {repairs}=JSON.parse(await readFile(new URL('../src/curriculumTitleCorrections.json',import.meta.url),'utf8'));
  if(seed.version!==1||!Array.isArray(seed.classes)||!Array.isArray(seed.sessions)||!Array.isArray(seed.subjects)||!Array.isArray(seed.schemes)||seed.schemes.length!==470||Object.keys(repairs).length!==1892)throw Error('Invalid bundled curriculum; rebuild the application');
  const existing=await client.query("SELECT value,revision FROM studio_documents WHERE key='curriculum' FOR UPDATE");
  const current=existing.rows[0]?.value??null;
  const result=mergeBundledCurriculum(current,seed,repairs);
  if(current){
   await client.query("INSERT INTO studio_documents(key,value) VALUES('curriculum-before-bootstrap-v2',$1) ON CONFLICT DO NOTHING",[JSON.stringify(current)]);
   await client.query("UPDATE studio_documents SET value=$1,revision=revision+1,updated_at=now() WHERE key='curriculum'",[JSON.stringify(result.value)]);
  }else{
   await client.query("INSERT INTO studio_documents(key,value) VALUES('curriculum',$1)",[JSON.stringify(result.value)]);
  }
  await client.query('INSERT INTO studio_documents(key,value) VALUES($1,$2)',[SEED_VERSION,JSON.stringify({added:result.added,corrected:result.corrected,completedAt:new Date().toISOString()})]);
  await client.query('COMMIT');
  return {installed:!current,added:result.added,corrected:result.corrected};
 }catch(e){await client.query('ROLLBACK').catch(()=>undefined);throw e}finally{client.release()}
}
export async function installInitialCurriculum(pool){return (await ensureBundledCurriculum(pool)).installed}
