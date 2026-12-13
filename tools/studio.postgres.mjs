// Disposable local database only. Each run creates and removes its own schema.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createServer} from 'node:net';
import {randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import pg from 'pg';
import {createAdmin} from '../server/auth.mjs';

async function freePort(){
 const server=createServer().listen(0,'127.0.0.1');
 await once(server,'listening');
 const port=server.address().port;
 await new Promise(resolve=>server.close(resolve));
 return port;
}
async function until(condition){
 for(let i=0;i<200;i++){
  if(await condition())return;
  await delay(30);
 }
 assert.fail('Timed out waiting for test server or request timing');
}

test('PostgreSQL, authentication, read diagnostics and safe recovery',async t=>{
 const url=new URL(process.env.TEST_DATABASE_URL);
 assert.equal(url.hostname,'127.0.0.1');
 assert.equal(url.pathname,'/sowa_test');
 assert.equal(url.search,'');
 const schema='test_'+randomUUID().replaceAll('-','');
 const db=new pg.Pool({connectionString:url.href});
 await db.query('CREATE SCHEMA '+schema);
 t.after(async()=>{await db.query('DROP SCHEMA '+schema+' CASCADE');await db.end()});
 url.searchParams.set('options','-c search_path='+schema);
 const pool=new pg.Pool({connectionString:url.href});
 assert.equal((await pool.query('select current_schema()')).rows[0].current_schema,schema);
 const port=await freePort();
 const origin='http://127.0.0.1:'+port;
 const server=spawn(process.execPath,['server/index.mjs'],{env:{...process.env,
  DATABASE_URL:url.href,STUDIO_ORIGIN:origin,PORT:String(port)},stdio:['ignore','pipe','pipe']});
 let logs='';
 server.stdout.on('data',data=>{logs+=data});
 server.stderr.on('data',data=>{logs+=data});
 t.after(async()=>{
  if(server.exitCode===null&&server.signalCode===null){const closed=once(server,'exit');server.kill();await closed}
  await pool.end();
 });
 const ask=(path,{cookie='',method='GET',headers={},body,signal}={})=>fetch(origin+'/api/'+path,{
  signal,method,headers:{origin,cookie,'Content-Type':'application/json',...headers},
  body:body===undefined?undefined:JSON.stringify(body)
 });
 const entries=()=>logs.split('\n').filter(line=>line.startsWith('{"event":"studio.request"')).map(line=>JSON.parse(line));
 await until(async()=>{try{return (await ask('me')).status===401}catch{return false}});
 const password=randomUUID();
 for(const role of ['admin','editor','teacher'])await createAdmin(pool,role+'-test',password,role);
 async function signIn(role){
  const response=await ask('login',{method:'POST',body:{username:role+'-test',password}});
  assert.equal(response.status,200);
  return response.headers.get('set-cookie').split(';')[0];
 }
 const [admin,editor,teacher]=await Promise.all(['admin','editor','teacher'].map(signIn));
 await t.test('twenty successful sign-ins on one address retain access',async()=>{
  await Promise.all(Array.from({length:20},()=>signIn('teacher')));
  const r=await ask('me',{cookie:teacher});
  assert.equal(r.status,200);
  assert.equal((await r.json()).role,'teacher');
  assert.match(r.headers.get('server-timing'),/sessionWait;dur=.*sessionQuery;dur=/);
 });
 await t.test('traced reads return the original schema and a distinct unprovisioned workspace',async()=>{
  const id=randomUUID();
  const r=await ask('documents/curriculum',{cookie:admin,headers:{'X-Request-Id':id,'Accept-Encoding':'identity'}});
  assert.equal(r.status,200);
  assert.equal(r.headers.get('x-request-id'),id);
  assert.match(r.headers.get('server-timing'),/documentWait;dur=.*documentQuery;dur=/);
  const {value,revision}=await r.json();
  assert.equal(value.schemes.length,470);
  assert.equal(revision,1);
  await until(()=>entries().some(e=>e.requestId===id));
  const trace=entries().find(e=>e.requestId===id);
  assert.equal(trace.bytes,Number(r.headers.get('content-length')));
  assert.equal(trace.outcome,'completed');
  assert.ok(trace.documentPid>0&&trace.documentQueryMs>=0&&trace.sessionWaitMs>=0);
  assert.match(trace.asset,/^index-[\w-]+\.js$/);
  t.diagnostic('Local curriculum read: '+trace.bytes+' bytes, '+trace.durationMs+' ms in Node');
  assert.equal(r.headers.get('content-encoding'),null);
  const compressed=await ask('documents/curriculum',{cookie:admin,headers:{'Accept-Encoding':'gzip'}});
  assert.equal(compressed.headers.get('content-encoding'),'gzip');
  assert.match(compressed.headers.get('vary'),/Accept-Encoding/i);
  assert.deepEqual(await compressed.json(),{value,revision});
  const compressedId=compressed.headers.get('x-request-id');
  await until(()=>entries().some(e=>e.requestId===compressedId));
  const gzip=entries().find(e=>e.requestId===compressedId);
  assert.equal(gzip.rawBytes,trace.bytes);
  assert.ok(gzip.bytes>0&&gzip.bytes<trace.bytes/2);
  t.diagnostic('Local gzip response: '+gzip.bytes+' bytes, '+gzip.durationMs+' ms in Node');
  const fresh=await ask('documents/workspace',{cookie:editor,headers:{'X-Request-Id':'do-not-echo'}});
  assert.deepEqual(await fresh.json(),{value:null,revision:0});
  assert.notEqual(fresh.headers.get('x-request-id'),'do-not-echo');
 });
 const week={id:'one',title:'Biology',content:'private-example-lesson'};
 const workspace={selected:'sample',projects:[{id:'sample',name:'Sample',weeks:[week]}]};
 const path='lessons/sample/weeks/one';
 const change={method:'PATCH',body:{previousContent:week.content,content:'new text'}};
 await t.test('teacher writes and account switching are blocked, retry does not duplicate a revision',async()=>{
  const initial={method:'PUT',body:{value:workspace,revision:0}};
  assert.equal((await ask('documents/workspace',{...initial,cookie:editor})).status,403);
  assert.equal((await ask('documents/workspace',{...initial,cookie:admin})).status,200);
  assert.equal((await ask(path,{...change,cookie:teacher})).status,403);
  assert.equal((await ask(path,{...change,cookie:admin,headers:{'X-Studio-Account':'admin/other'}})).status,403);
  for(let i=0;i<2;i++){
   assert.deepEqual(await (await ask(path,{...change,cookie:editor})).json(),{ok:true,revision:2});
  }
  assert.equal((await ask(path,{...change,cookie:admin,body:{...change.body,content:'stale'}})).status,409);
  const latest=await (await ask('documents/workspace',{cookie:teacher})).json();
  assert.equal(latest.revision,2);
  assert.equal(latest.value.projects[0].weeks[0].content,'new text');
 });
 await t.test('dashboard uses versioned directories without lesson bodies, images, topics or revision history',async()=>{
  for(const endpoint of ['catalogue/curriculum','catalogue/workspace','lessons/sample','lessons/sample/weeks/one','schemes/missing']){
   assert.equal((await ask(endpoint)).status,401);
  }
  const response=await ask('catalogue/curriculum',{cookie:teacher,headers:{'Accept-Encoding':'identity'}});
  assert.equal(response.status,200);
  const body=await response.text();
  const directory=JSON.parse(body).value;
  assert.equal(directory.schemes.length,470);
  assert.equal(directory.schemes.reduce((n,s)=>n+s.weekCount,0),6068);
  assert.doesNotMatch(body,/"topics"|"weeks"|"contentOutline"|"notes"/);
  const header=directory.schemes[0];
  const scheme=await (await ask('schemes/'+encodeURIComponent(header.id),{cookie:teacher})).json();
  assert.equal(scheme.value.id,header.id);
  assert.equal(scheme.value.weeks.length,header.weekCount);
  assert.equal(scheme.value.weeks.reduce((n,w)=>n+w.topics.length,0),header.topicCount);
  const before=await (await ask('catalogue/workspace',{cookie:editor})).json();
  assert.equal(before.value.projects[0].weekCount,1);
  const image='data:image/png;base64,'+'a'.repeat(700000);
  const history=[{at:'2026-12-01',content:'old version'}];
  const other={id:'two',title:'Other lesson',content:'<img src="'+image+'">',illustrations:[{src:image}]};
  const saved={...workspace.projects[0],schemeSnapshot:[{week:1,topic:'Cells',content:'scope only'}],
   weeks:[{...week,content:'Saved HTML',revisions:history},other]};
  const full={...workspace,projects:[saved,{id:'second',name:'Other project',weeks:[{...week,content:'another subject'}]}]};
  const put=async value=>ask('documents/workspace',{cookie:admin,method:'PUT',body:{revision:2,value}});
  assert.equal((await put(before.value)).status,400);
  assert.equal((await put(full)).status,200);
  const r=await ask('catalogue/workspace',{cookie:teacher});
  const text=await r.text();
  const updated=JSON.parse(text);
  assert.equal(updated.revision,3);
  assert.equal(updated.value.projects[0].weekCount,2);
  assert.doesNotMatch(text,/Saved HTML|scope only|base64|revision[s]|another subject|old version|Other lesson/);
  assert.ok(Buffer.byteLength(text)<1000);
  t.diagnostic('Dashboard directories, uncompressed: curriculum '+Buffer.byteLength(body)+' B, example workspace '+Buffer.byteLength(text)+' B vs '+Buffer.byteLength(JSON.stringify(full))+' B full');
  const index=await (await ask('lessons/sample',{cookie:teacher})).json();
  assert.equal(index.value.weeks[1].title,'Other lesson');
  assert.doesNotMatch(JSON.stringify(index),/Saved HTML|base64|old version|another subject/);
  const detail=await (await ask(path,{cookie:editor})).json();
  assert.equal(detail.value.content,'Saved HTML');
  assert.doesNotMatch(JSON.stringify(detail),/base64|old version|another subject/);
  const printable=await (await ask('lessons/sample/export',{cookie:admin})).json();
  assert.equal(printable.value.weeks[1].content,other.content);
  assert.equal(printable.value.weeks[1].illustrations,undefined);
  assert.equal(printable.value.weeks[0].revisions,undefined);
  assert.deepEqual((await (await ask(path+'/history',{cookie:admin})).json()).value.revisions,history);
  assert.equal((await ask('lessons/sample/weeks/not-found',{cookie:teacher})).status,404);
  const write=async (changes,cookie=admin)=>ask('workspace/changes',{cookie,method:'PATCH',body:{changes}});
  const edit={kind:'week',projectId:'sample',weekId:'one',before:detail.value,
   after:{...detail.value,content:'edited',revisions:[{at:'2026-12-02',content:'Saved HTML'},...detail.value.revisions]}};
  assert.equal((await write([edit],editor)).status,403);
  assert.equal((await write([edit])).status,200);
  assert.equal((await write([edit])).status,200);
  assert.equal((await write([{...edit,after:{...edit.after,content:'stale'}}])).status,409);
  const original={...index.value,weeks:[edit.after,index.value.weeks[1]]};
  const reordered={...original,weeks:[...original.weeks].reverse()};
  const structural={kind:'project',projectId:'sample',before:original,after:reordered};
  assert.equal((await write([structural])).status,200);
  const final=await (await ask('lessons/sample/full',{cookie:admin})).json();
  assert.equal(final.revision,5);
  assert.deepEqual(final.value.weeks[0],other);
  assert.deepEqual(final.value.weeks[1].revisions,[edit.after.revisions[0],...history]);
  assert.doesNotMatch(JSON.stringify(final),/deferredWeek|deferredRevision/);
  const tampered={...reordered,weeks:[{...reordered.weeks[0],deferredWeek:'invalid'},edit.after]};
  assert.equal((await write([{...structural,before:reordered,after:tampered}])).status,409);
 });
 await t.test('one curriculum patch survives lost replies and stale tabs cannot replace it',async()=>{
  const doc='documents/curriculum';
  const {value,revision}=await (await ask(doc,{cookie:admin})).json();
  const subject=value.subjects[0];
  const changed={...subject,name:'Saved subject'};
  const body={revision,changes:{subjects:{put:[changed],remove:[]}}};
  const send=(body,cookie=admin)=>ask(doc,{cookie,method:'PATCH',body});
  assert.equal((await send(body,teacher)).status,403);
  assert.equal((await send(body,editor)).status,403);
  assert.equal((await send({revision,changes:{schemes:{put:[{...value.schemes[0],weekCount:1,weeks:[]}],remove:[]}}})).status,400);
  assert.equal((await send({revision,changes:{schemes:{put:[{...value.schemes[0],subjectId:'wrong'}],remove:[]}}})).status,400);
  const replies=await Promise.all([send(body),send(body)]);
  for(const response of replies){
   assert.equal(response.status,200);
   assert.deepEqual(await response.json(),{revision:revision+1});
  }
  assert.equal((await send({revision,changes:{subjects:{put:[subject],remove:[]}}})).status,409);
  const after=await (await ask(doc,{cookie:admin})).json();
  value.subjects[0]=changed;
  assert.deepEqual(after,{revision:revision+1,value});
  // An older editor may have a full document PUT in flight during rollout.
  const retry=()=>ask(doc,{cookie:admin,method:'PUT',body:{revision,value}});
  assert.equal((await retry()).status,200);
  value.subjects[0]=subject;
  assert.equal((await retry()).status,409);
  assert.equal((await send({revision:revision+1,changes:{subjects:{put:[subject],remove:[]}}})).status,200);
  assert.equal((await send(body)).status,409);
  assert.equal((await ask('documents/curriculum-last-save-v1',{cookie:admin})).status,404);
  // Seed a pre-existing draft, then edit a different scheme through the API.
  const draft={...value.schemes[1],status:'draft'};
  delete draft.approvedAt;
  await pool.query("UPDATE studio_documents SET value=jsonb_set(value,'{schemes,1}',$1::jsonb) WHERE key='curriculum'",[JSON.stringify(draft)]);
  const edited=structuredClone(value.schemes[0]);
  edited.weeks[0].notes='One changed week';
  const update={revision:revision+2,changes:{schemes:{put:[edited],remove:[]}}};
  assert.equal((await send(update)).status,200);
  const saved=await (await ask(doc,{cookie:teacher})).json();
  assert.deepEqual(saved.value.schemes[0],edited);
  assert.deepEqual(saved.value.schemes[1],draft);
 });
 await t.test('SS3 admin install is separate, visible in both directories, and repeatable',async()=>{
  const install=cookie=>ask('lessons/import-ss3',{method:'POST',cookie});
  assert.equal((await install(teacher)).status,403);
  const first=await (await install(admin)).json();
  assert.equal(first.ok,true);
  assert.equal(first.results.length,3);
  const {value:curriculum}=await (await ask('catalogue/curriculum',{cookie:teacher})).json();
  const {value:workspace}=await (await ask('catalogue/workspace',{cookie:teacher})).json();
  for(const r of first.results){
   const p=workspace.projects.find(p=>p.id===r.projectId);
   assert.equal(p.weekCount,12);
   assert.equal(p.subjectId,r.subjectId);
   assert.equal(p.classId,'ss-3');
   assert.ok(curriculum.subjects.some(s=>s.active&&s.id===p.subjectId&&s.classId===p.classId));
   assert.ok(curriculum.schemes.some(s=>s.id===p.sourceSchemeId&&s.subjectId===p.subjectId&&s.weekCount===12));
  }
  assert.deepEqual((await (await install(admin)).json()).changed,[]);
 });
 await t.test('a cancelled read during a lock is logged once and a fresh read succeeds',async()=>{
  const lock=await pool.connect();
  const id=randomUUID();
  const controller=new AbortController();
  try{
   await lock.query('BEGIN');
   await lock.query('LOCK TABLE studio_documents IN ACCESS EXCLUSIVE MODE');
   const read=ask('documents/workspace',{cookie:admin,headers:{'X-Request-Id':id},signal:controller.signal});
   await until(async()=>Number((await pool.query("SELECT count(*) FROM pg_locks WHERE relation='studio_documents'::regclass AND NOT granted")).rows[0].count)>0);
   controller.abort();
   await assert.rejects(read,{name:'AbortError'});
   await until(()=>entries().some(e=>e.requestId===id&&e.outcome==='cancelled'));
  }finally{await lock.query('ROLLBACK');lock.release()}
  assert.equal((await ask('documents/workspace',{cookie:admin})).status,200);
  assert.equal(entries().filter(e=>e.requestId===id).length,1);
 });
 await t.test('diagnostics exclude raw headers, account names, content and malformed bodies',async()=>{
  const invalid=await fetch(origin+'/api/documents/workspace',{method:'PUT',
   headers:{cookie:admin,origin,'Content-Type':'application/json'},body:'{"private-body-fragment":'});
  assert.equal(invalid.status,400);
  await until(()=>entries().some(e=>e.status===400));
  for(const secret of [admin,teacher,editor,password,'admin-test','private-example-lesson','private-body-fragment','do-not-echo']){
   assert.ok(!logs.includes(secret));
  }
 });
});
