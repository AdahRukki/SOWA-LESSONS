import {readFile, readdir, writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {join, dirname} from 'node:path';
import {createHash} from 'node:crypto';
import {planPrimaryNotes} from '../server/primaryLessonPlan.mjs';
import {checkImportSize, jsonBytes} from '../server/importLimits.mjs';

const root=dirname(dirname(fileURLToPath(import.meta.url)));
const args=process.argv.slice(2);
const opt=name=>args.find(a=>a.startsWith('--'+name+'='))?.slice(name.length+3);
const apply=args.includes('--apply');
if(!opt('session'))throw Error('Specify --session=SESSION. Default mode is read-only.');
if(args.some(a=>!/^--(?:apply|session=.+|confirm-database=.+|expect-state=[a-f0-9]{64}|backup=.+)$/.test(a)))throw Error('Unknown option');
if(!process.env.DATABASE_URL)throw Error('DATABASE_URL is required');
if(apply&&(!opt('confirm-database')||!opt('expect-state')||!opt('backup')))throw Error('Apply requires database name, state hash and a new backup path.');
const dir=join(root,'src/primaryNotes');
const sources=[];
for(const file of (await readdir(dir)).filter(f=>f.endsWith('.json')).sort()){
 const source=JSON.parse(await readFile(join(dir,file),'utf8'));
 const figs=JSON.parse(await readFile(join(root,'public/primary-figures',file),'utf8'));
 for(const term of source.terms)for(const week of term.weeks){
  const images=new Set();
  for(let n=week.number;n<=(week.endNumber??week.number);n++){
   const image=figs[term.term]?.[String(n)];if(image)images.add(image);
  }
  week.html += [...images].join('');
 }
 sources.push(source);
}
const {default:pg}=await import('pg');
const pool=new pg.Pool({connectionString:process.env.DATABASE_URL,max:1,connectionTimeoutMillis:5000});
let client;
try{
 client=await pool.connect();
 await client.query(apply?'BEGIN':'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
 await client.query("SET LOCAL lock_timeout = '5s'");
 const db=(await client.query('SELECT current_database() AS name')).rows[0].name;
 if(apply&&db!==opt('confirm-database'))throw Error('Database name confirmation does not match.');
 const sql="SELECT key,value,revision FROM studio_documents WHERE key IN ('curriculum','workspace') ORDER BY key";
 const rows=(await client.query(sql+(apply?' FOR UPDATE':''))).rows;
 const c=rows.find(r=>r.key==='curriculum'),w=rows.find(r=>r.key==='workspace');
 if(!c||!w)throw Error('Both documents must already exist.');
 const hash=createHash('sha256').update(JSON.stringify([opt('session'),rows,sources])).digest('hex');
 const plan=planPrimaryNotes(c.value,w.value,sources,opt('session'));
 const counts={};for(const r of plan.results)counts[r.status]=(counts[r.status]??0)+1;
 const report={mode:apply?'apply':'dry-run',database:db,stateHash:hash,sourceEntries:plan.results.length,
  expandedWeeks:sources.reduce((n,s)=>n+s.terms.reduce((m,t)=>m+t.weeks.reduce((k,x)=>k+(x.endNumber??x.number)-x.number+1,0),0),0),
  counts,issues:plan.results.filter(r=>r.status==='conflict'||r.status==='failed')};
 for(const key of ['curriculum','workspace'])checkImportSize(key,jsonBytes(plan[key]));
 if(!apply){await client.query('ROLLBACK');console.log(JSON.stringify(report,null,2));}
 else{
  if(hash!==opt('expect-state'))throw Error('Database or source changed since dry run.');
  if(report.issues.length)throw Error('Resolve reported conflicts before applying.');
  await writeFile(opt('backup'),JSON.stringify(rows),{flag:'wx',mode:0o600});
  if(plan.changed)for(const row of rows){
   if(JSON.stringify(row.value)===JSON.stringify(plan[row.key]))continue;
   const r=await client.query('UPDATE studio_documents SET value=$2,revision=revision+1,updated_at=now() WHERE key=$1 AND revision=$3 RETURNING revision',[row.key,JSON.stringify(plan[row.key]),row.revision]);
   if(r.rowCount!==1)throw Error('Revision changed; rolling back.');
  }
  await client.query('COMMIT');console.log(JSON.stringify(report,null,2));
 }
}catch(e){if(client)await client.query('ROLLBACK').catch(()=>{});console.error(e.message);process.exitCode=1}
finally{client?.release();await pool.end()}
