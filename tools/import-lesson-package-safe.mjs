import {readFile,writeFile,mkdir,stat} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {planLessonImport,readLessonPackage} from '../server/lessonPackageImport.mjs';

const MiB=1024*1024;
const args=process.argv.slice(2);
const mode=args.shift();
const packagePath=args.shift();
if(!['--inspect','--dry-run','--apply'].includes(mode)||!packagePath)throw Error('Usage: node import-lesson-package-safe.mjs --inspect|--dry-run|--apply PACKAGE [--expect-curriculum=N --expect-workspace=N --expect-plan=HASH --confirmed-request-limit-mib=N]');
const opts=Object.create(null);
for(const a of args){const m=/^--(expect-curriculum|expect-workspace|expect-plan|confirmed-request-limit-mib)=(.+)$/.exec(a);if(!m||opts[m[1]]!==undefined)throw Error('Invalid or duplicate option: '+a);opts[m[1]]=m[2]}
const apply=mode==='--apply', inspect=mode==='--inspect';
const expect=(name)=>{const x=opts[name];if(!/^\d+$/.test(x??'')||!Number.isSafeInteger(Number(x)))throw Error('Required valid --'+name+'=N');return Number(x)};
if(apply){expect('expect-curriculum');expect('expect-workspace');if(!/^[a-f0-9]{64}$/.test(opts['expect-plan']??''))throw Error('Apply requires the plan hash from a successful dry run.');}
if(!process.env.DATABASE_URL)throw Error('Load the existing SOWA Lessons database environment first.');
const appDir=resolve(process.env.SOWA_APP_DIR||'/var/www/sowa-lessons');
const source=await readFile(join(appDir,'server/index.mjs'),'utf8');
const limits=[...source.matchAll(/express\.json\(\s*\{\s*limit\s*:\s*['"](\d+)\s*mb['"]/gi)].map(m=>Number(m[1]));
const sourceLimit=limits.length===1?limits[0]:null;
const confirmed=opts['confirmed-request-limit-mib']===undefined?null:expect('confirmed-request-limit-mib');
if(confirmed!==null&&(confirmed<1||confirmed>48))throw Error('Confirmed request capacity must be 1–48 MiB.');
// Confirmed means the operator checked the running backend AND reverse proxy.
// Never infer a running process's configuration from the on-disk file alone.
const effective=sourceLimit===null?null:Math.min(sourceLimit,confirmed??20);
const cap=effective===null?null:Math.max(0,Math.min(44,effective>=48?44:effective-1))*MiB;
const bytes=x=>Buffer.byteLength(JSON.stringify(x));
const mib=n=>Number((n/MiB).toFixed(3));
const norm=s=>String(s??'').toLowerCase().replace(/&/g,' and ').replace(/[^a-z0-9]+/g,' ').trim();
const require=createRequire(join(appDir,'package.json'));
const {Pool}=require('pg');
const batch=readLessonPackage(await readFile(resolve(packagePath)));
const packageHash=createHash('sha256').update(JSON.stringify(batch)).digest('hex');
const pool=new Pool({connectionString:process.env.DATABASE_URL,connectionTimeoutMillis:5000,max:1});
let client;
try{
 client=await pool.connect();
 await client.query(apply?'BEGIN':'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
 await client.query("SET LOCAL lock_timeout = '5s'");
 await client.query("SET LOCAL statement_timeout = '30s'");
 const {rows}=await client.query("SELECT key,value,revision,updated_at FROM studio_documents WHERE key IN ('curriculum','workspace') ORDER BY key"+(apply?' FOR UPDATE':''));
 const cr=rows.find(r=>r.key==='curriculum'),wr=rows.find(r=>r.key==='workspace');
 if(!cr||!wr)throw Error('Existing curriculum and workspace required; nothing changed.');
 const revision={curriculum:cr.revision,workspace:wr.revision};
 const matches=batch.projects.map(rec=>{
  const subjects=cr.value.subjects.filter(s=>s.classId===rec.classId&&norm(s.name)===norm(rec.subject));
  const ids=new Set(subjects.map(s=>s.id));
  const schemes=cr.value.schemes.filter(s=>s.classId===rec.classId&&ids.has(s.subjectId)&&s.sessionId===batch.sessionId&&s.term===rec.term);
  const schemeIds=new Set(schemes.map(s=>s.id));
  const projects=wr.value.projects.filter(p=>p.sessionId===batch.sessionId&&p.term===rec.term&&(schemeIds.has(p.sourceSchemeId)||(p.classId===rec.classId&&(ids.has(p.subjectId)||norm(p.subject)===norm(rec.subject)))));
  return {classId:rec.classId,subject:rec.subject,term:rec.term,subjects:subjects.map(s=>({id:s.id,active:s.active})),schemes:schemes.map(s=>({id:s.id,status:s.status,weeks:s.weeks.length})),projects:projects.map(p=>({id:p.id,weeks:p.weeks.length,nonemptyWeeks:p.weeks.filter(w=>String(w.content??'').replace(/<[^>]*>/g,'').trim()||/<img\b/i.test(w.content??'')).length}))};
 });
 const top=wr.value.projects.map(p=>{
  let images=0,imageBytes=0;
  for(const w of p.weeks??[])for(const m of String(w.content??'').matchAll(/data:image\/[^;]+;base64,([A-Za-z0-9+/=]+)/g)){images++;imageBytes+=m[0].length;}
  return {class:p.className??p.classId,subject:p.subject,term:p.term,sizeMiB:mib(bytes(p)),embeddedImages:images,embeddedImageTextMiB:mib(imageBytes)};
 }).sort((a,b)=>b.sizeMiB-a.sizeMiB).slice(0,10);
 console.log(JSON.stringify({mode,revision,documents:rows.map(r=>({key:r.key,revision:r.revision,updatedAt:r.updated_at,sizeMiB:mib(bytes(r.value))})),sourceRequestLimitMiB:sourceLimit,confirmedRunningRequestLimitMiB:confirmed,importCapacityMiB:cap===null?null:cap/MiB,targets:matches,largestProjects:top},null,2));
 if(inspect){await client.query('ROLLBACK');console.log('Inspection complete. No database changes.');}
 else{
  if(apply&&(revision.curriculum!==expect('expect-curriculum')||revision.workspace!==expect('expect-workspace')))throw Error('REVISION CHANGED: review new database state and dry run again. Nothing written.');
  const result=planLessonImport(cr.value,wr.value,batch);
  const changes=[['curriculum',cr,result.curriculum],['workspace',wr,result.workspace]];
  const sizes=changes.map(([key,previous,next])=>({key,beforeMiB:mib(bytes(previous.value)),afterMiB:mib(bytes(next)),increaseBytes:bytes(next)-bytes(previous.value)}));
  const planHash=createHash('sha256').update(JSON.stringify({revision,packageHash,cap,sourceLimit,confirmed})).digest('hex');
  console.log(JSON.stringify({results:result.results,projectedSizes:sizes,planHash},null,2));
  if(cap===null||changes.some(([, , next])=>bytes(next)>cap))throw Error('Projected documents exceed verified safe capacity. Confirm the running backend and proxy request limits or increase them safely. Nothing written.');
  if(!apply){await client.query('ROLLBACK');console.log('DRY RUN PASSED. Database unchanged. Apply only after reviewing revisions, target and sizes.');}
  else{
   if(planHash!==opts['expect-plan'])throw Error('Plan hash mismatch: dry run again. Nothing written.');
   const dir=resolve(process.env.SOWA_IMPORT_BACKUP_DIR||'/root/backups/sowa-lesson-imports');
   await mkdir(dir,{recursive:true,mode:0o700});
   const backup=join(dir,'lesson-import-'+new Date().toISOString().replace(/[:.]/g,'-')+'.json');
   await writeFile(backup,JSON.stringify({createdAt:new Date().toISOString(),rows}),{mode:0o600,flag:'wx'});
   if((await stat(backup)).size===0)throw Error('Backup is empty.');
   for(const [key,previous,next] of changes){
    if(JSON.stringify(previous.value)===JSON.stringify(next))continue;
    const update=await client.query('UPDATE studio_documents SET value=$2,revision=revision+1,updated_at=now() WHERE key=$1 AND revision=$3',[key,JSON.stringify(next),previous.revision]);
    if(update.rowCount!==1)throw Error('Revision conflict: '+key);
   }
   const {rows:after}=await client.query("SELECT key,value,revision FROM studio_documents WHERE key IN ('curriculum','workspace')");
   const checked=planLessonImport(after.find(r=>r.key==='curriculum').value,after.find(r=>r.key==='workspace').value,batch);
   if(checked.results.length!==batch.projects.length||checked.results.some((r,i)=>r.imported!==0||r.unchanged!==batch.projects[i].weeks.length||r.created||r.restored))throw Error('Post-write verification failed.');
   await client.query('COMMIT');
   console.log(JSON.stringify({committed:true,verified:checked.results,revisions:Object.fromEntries(after.map(r=>[r.key,r.revision])),backup},null,2));
  }
 }
}catch(error){if(client)await client.query('ROLLBACK').catch(()=>{});console.error(error.message);process.exitCode=1;}
finally{if(client)client.release();await pool.end();}
