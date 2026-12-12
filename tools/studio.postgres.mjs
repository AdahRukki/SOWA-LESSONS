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
