import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {createRequire} from 'node:module';
import {planLessonImport,readLessonPackage} from '../server/lessonPackageImport.mjs';
const args=process.argv.slice(2);
const apply=args.includes('--apply');
const appDir=resolve(process.env.SOWA_APP_DIR||'/var/www/sowa-lessons');
if(args.some(a=>a!=='--apply'&&a!=='--dry-run')||args.includes('--apply')&&args.includes('--dry-run'))throw Error('Use --dry-run or --apply.');
if(!process.env.DATABASE_URL)throw Error('Load the existing SOWA Lessons database environment first.');
const require=createRequire(join(appDir,'package.json'));
const {Pool}=require('pg');
const batch=readLessonPackage(await readFile(new URL('../lesson-packages/ss3-christian-religious-studies-second-term.json',import.meta.url)));
const pool=new Pool({connectionString:process.env.DATABASE_URL,connectionTimeoutMillis:5000,max:1});
let client;
try{
 client=await pool.connect();
 await client.query('BEGIN');
 await client.query("SET LOCAL lock_timeout = '5s'");
 await client.query("SET LOCAL statement_timeout = '30s'");
 const {rows}=await client.query("SELECT key,value,revision FROM studio_documents WHERE key IN ('curriculum','workspace') ORDER BY key FOR UPDATE");
 const cr=rows.find(r=>r.key==='curriculum'),wr=rows.find(r=>r.key==='workspace');
 if(!cr||!wr)throw Error('Existing curriculum and workspace are required; nothing changed.');
 const result=planLessonImport(cr.value,wr.value,batch);
 const target=result.results[0];
 if(result.results.length!==1||target.classId!=='ss-3'||target.subject.toLowerCase()!=='christian religious studies'||target.term!=='Second Term'||target.sessionId!==batch.sessionId||target.weeks!==11)throw Error('Unexpected import destination.');
 const changes=[['curriculum',cr.value,result.curriculum],['workspace',wr.value,result.workspace]];
 if(changes.some(([, , next])=>Buffer.byteLength(JSON.stringify(next))>19*1024*1024))throw Error('Import exceeds the importer safety size limit; nothing changed.');
 console.log(JSON.stringify({mode:apply?'APPLY':'DRY RUN',results:result.results},null,2));
 if(!apply){await client.query('ROLLBACK');console.log('Dry run successful. Database unchanged.');}
 else{
  const dir=resolve(process.env.SOWA_IMPORT_BACKUP_DIR||'/root/backups/sowa-lesson-imports');
  await mkdir(dir,{recursive:true,mode:0o700});
  const backup=join(dir,'ss3-christian-religious-studies-'+new Date().toISOString().replace(/[:.]/g,'-')+'.json');
  await writeFile(backup,JSON.stringify({createdAt:new Date().toISOString(),rows},null,2),{mode:0o600,flag:'wx'});
  for(const [key,previous,next] of changes){
   if(JSON.stringify(previous)===JSON.stringify(next))continue;
   const update=await client.query('UPDATE studio_documents SET value=$2,revision=revision+1,updated_at=now() WHERE key=$1',[key,JSON.stringify(next)]);
   if(update.rowCount!==1)throw Error('Unexpected update count for '+key);
  }
  const {rows:after}=await client.query("SELECT key,value FROM studio_documents WHERE key IN ('curriculum','workspace')");
  const checked=planLessonImport(after.find(r=>r.key==='curriculum').value,after.find(r=>r.key==='workspace').value,batch);
  if(checked.results[0].unchanged!==11||checked.results[0].imported!==0)throw Error('Post-write verification failed.');
  await client.query('COMMIT');
  console.log('Verified 11 linked lessons. Database committed. Backup: '+backup);
 }
}catch(error){
 if(client)await client.query('ROLLBACK').catch(()=>{});
 console.error(error.message);process.exitCode=1;
}finally{
 if(client)client.release();
 await pool.end();
}
