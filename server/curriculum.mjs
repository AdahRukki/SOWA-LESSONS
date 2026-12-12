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
// Correct only headings still identical to the original imported title.
// No lesson body, teacher explanation, image or custom heading is rewritten.
const escapeHtml=value=>value.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
export function repairLinkedLessonTitles(workspace,before,after){
 if(!workspace||!Array.isArray(workspace.projects)||!before)return {value:workspace,changed:0};
 const oldSchemes=new Map(before.schemes.map(s=>[s.id,s]));
 const newSchemes=new Map(after.schemes.map(s=>[s.id,s]));
 let changed=0;
 const projects=workspace.projects.map(project=>{
  const oldScheme=oldSchemes.get(project.sourceSchemeId),newScheme=newSchemes.get(project.sourceSchemeId);
  if(!oldScheme||!newScheme)return project;
  const updates=new Map();
  const weeks=project.weeks.map((week,index)=>{
   const a=oldScheme.weeks.find(w=>w.id===week.sourceWeekId),b=newScheme.weeks.find(w=>w.id===week.sourceWeekId);
   if(!a||!b||a.topics.length!==1||b.topics.length!==1||a.topics[0].id!==b.topics[0].id)return week;
   const from=a.topics[0].title,to=b.topics[0].title;
   if(from===to)return week;
   updates.set(index+1,{from,to});
   let content=week.content;
   if(typeof content==='string'){
    const oldHeading='<h2>'+escapeHtml(from)+'</h2>';
    const replacement='<h2>'+escapeHtml(to)+'</h2>';
    if(content.split(oldHeading).length===2)content=content.replace(oldHeading,replacement);
   }
   const title=week.title===from?to:week.title;
   if(content===week.content&&title===week.title)return week;
   changed++;return {...week,title,content};
  });
  let snapshot=project.schemeSnapshot;
  if(Array.isArray(snapshot))snapshot=snapshot.map(row=>{
   const pair=updates.get(row.week);
   if(pair&&row.topic===pair.from){changed++;return {...row,topic:pair.to}}return row;
  });
  return updates.size?{...project,weeks,schemeSnapshot:snapshot}:project;
 });
 return {value:changed?{...workspace,projects}:workspace,changed};
}

// One transaction, including recoverable pre-migration snapshots.
export async function ensureBundledCurriculum(pool,readBundle=readFile){
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  await client.query('SELECT pg_advisory_xact_lock($1)',[93821470]);
  const marker=await client.query('SELECT 1 FROM studio_documents WHERE key=$1',[SEED_VERSION]);
  if(marker.rowCount){await client.query('COMMIT');return {installed:false,added:0,corrected:0}}
  const seed=JSON.parse(await readBundle(new URL('../dist/curriculum/initial-library.json',import.meta.url),'utf8'));
  const {repairs}=JSON.parse(await readBundle(new URL('../src/curriculumTitleCorrections.json',import.meta.url),'utf8'));
  if(seed.version!==1||!Array.isArray(seed.classes)||!Array.isArray(seed.sessions)||!Array.isArray(seed.subjects)||!Array.isArray(seed.schemes)||seed.schemes.length!==470||Object.keys(repairs).length!==1940)throw Error('Invalid bundled curriculum; rebuild the application');
  const existing=await client.query("SELECT value,revision FROM studio_documents WHERE key='curriculum' FOR UPDATE");
  const current=existing.rows[0]?.value??null;
  const result=mergeBundledCurriculum(current,seed,repairs);
  if(current){
   await client.query("INSERT INTO studio_documents(key,value) VALUES('curriculum-before-bootstrap-v2',$1) ON CONFLICT DO NOTHING",[JSON.stringify(current)]);
   await client.query("UPDATE studio_documents SET value=$1,revision=revision+1,updated_at=now() WHERE key='curriculum'",[JSON.stringify(result.value)]);
  }else{
   await client.query("INSERT INTO studio_documents(key,value) VALUES('curriculum',$1)",[JSON.stringify(result.value)]);
  }
  let linkedTitleChanges=0;
  if(current&&result.corrected){
   const workspace=await client.query("SELECT value FROM studio_documents WHERE key='workspace' FOR UPDATE");
   const original=workspace.rows[0]?.value;
   const fixed=repairLinkedLessonTitles(original,current,result.value);
   if(fixed.changed){
    await client.query("INSERT INTO studio_documents(key,value) VALUES('workspace-before-curriculum-bootstrap-v2',$1) ON CONFLICT DO NOTHING",[JSON.stringify(original)]);
    await client.query("UPDATE studio_documents SET value=$1,revision=revision+1,updated_at=now() WHERE key='workspace'",[JSON.stringify(fixed.value)]);
    linkedTitleChanges=fixed.changed;
   }
  }
  await client.query('INSERT INTO studio_documents(key,value) VALUES($1,$2)',[SEED_VERSION,JSON.stringify({added:result.added,corrected:result.corrected,linkedTitleChanges,completedAt:new Date().toISOString()})]);
  await client.query('COMMIT');
  return {installed:!current,added:result.added,corrected:result.corrected,linkedTitleChanges};
 }catch(e){await client.query('ROLLBACK').catch(()=>undefined);throw e}finally{client.release()}
}
export async function installInitialCurriculum(pool){return (await ensureBundledCurriculum(pool)).installed}
