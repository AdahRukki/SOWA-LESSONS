import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {readFile} from 'node:fs/promises';

const seed=JSON.parse(await readFile('dist/curriculum/initial-library.json','utf8'));
const {outputFiles}=await build({
 stdin:{contents:`
  export * from './src/offlineStorage.ts';
  export * from './src/catalogue.ts';
  export * from './src/academicStorage.ts';
  export * from './src/studioApi.ts';
 `,resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',write:false,
 define:{'import.meta.env.BASE_URL':'"/"'}
});
const api=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].text).toString('base64'));
const reply=(value,revision=1)=>Response.json({value,revision});
const week={id:'w',title:'Cells',content:'lesson'};
const p={id:'p',name:'Biology',weeks:[week]};
const workspace={selected:'p',projects:[p]};
test('missing, broken and duplicate curricula cannot set or advance a save revision',async t=>{
 const response=t.mock.method(globalThis,'fetch',async()=>reply(null,0));
 await assert.rejects(api.readAcademicLibrary(),{kind:'missing'});
 await assert.rejects(api.writeAcademicLibrary(seed),/Read server data/);
 response.mock.mockImplementation(async()=>reply(seed,7));
 await api.readAcademicLibrary();
 for(const value of [{}, {...seed,schemes:[seed.schemes[0],seed.schemes[0]]},{...seed,schemes:[null]}]){
  response.mock.mockImplementation(async()=>reply(value,8));
  await assert.rejects(api.readAcademicLibrary(),{kind:'invalid'});
 }
 let sent;
 response.mock.mockImplementation(async(url,options)=>{sent=JSON.parse(options.body);return Response.json({revision:8})});
 await api.writeAcademicLibrary({...seed,subjects:seed.subjects.map((s,i)=>i?s:{...s,name:'New name'})});
 assert.equal(sent.revision,7);
 assert.equal(sent.changes.subjects.put.length,1);
});
test('cancelling an older read prevents stale response and baseline replacement',async t=>{
 let unlock;
 const controller=new AbortController();
 const slow=new Promise(resolve=>{unlock=resolve});
 const fetch=t.mock.method(globalThis,'fetch',async()=>slow);
 const old=api.readOffline(controller.signal);
 controller.abort();
 fetch.mock.mockImplementation(async()=>reply(workspace,5));
 const loaded=await api.readOffline();
 unlock(reply(null,0));
 await assert.rejects(old,{name:'AbortError'});
 assert.deepEqual(api.pendingChanges(loaded),[]);
});
test('failed workspace reads cannot erase the last acknowledged local view',async t=>{
 const fetch=t.mock.method(globalThis,'fetch',async()=>reply(workspace,5));
 const loaded=await api.readOffline();
 for(const bad of [null,{projects:[]},{...workspace,projects:[p,p]}, {...workspace,projects:[{...p,weeks:[week,week]}]}, {...workspace,projects:[{...p,weeks:[null]}]}]){
  fetch.mock.mockImplementation(async()=>reply(bad,6));
  await assert.rejects(api.readOffline(),{kind:'invalid'});
  assert.deepEqual(api.pendingChanges(loaded),[]);
 }
});
test('a timeout during download is reported separately from cancellation',async t=>{
 t.mock.method(globalThis,'fetch',async(_,opts)=>new Response(new ReadableStream({
  start(stream){opts.signal.addEventListener('abort',()=>stream.error(opts.signal.reason))}
 })));
 await assert.rejects(api.studioRequest('/api/me',{},25,x=>x),{kind:'timeout'});
});
test('401 pauses subsequent requests until the same account has been confirmed',async t=>{
 const user={role:'editor',username:'test-editor'};
 api.setAccount(user);
 const fetch=t.mock.method(globalThis,'fetch',async()=>new Response('',{status:401}));
 await assert.rejects(api.readOffline(),{kind:'expired'});
 await assert.rejects(api.readAcademicLibrary(),{kind:'expired'});
 assert.equal(fetch.mock.callCount(),1);
 fetch.mock.mockImplementation(async()=>Response.json({...user,role:'teacher'}));
 await assert.rejects(api.recheckAccess(),{kind:'forbidden'});
 assert.equal(api.needsSignIn(),true);
 fetch.mock.mockImplementation(async()=>Response.json(user));
 await Promise.all([api.recheckAccess(),api.recheckAccess()]);
 assert.equal(fetch.mock.callCount(),3);
 assert.equal(api.needsSignIn(),false);
});

test('recovery of a failed first lesson uses the revision-zero insert guard',async t=>{
 const response=t.mock.method(globalThis,'fetch',async()=>reply(null,0));
 await api.readOffline();
 const changes=[{kind:'project',projectId:p.id,before:null,after:p}];
 response.mock.mockImplementation(async()=>Response.json({revision:1}));
 await api.restoreChanges(changes);
 const [url,init]=response.mock.calls.at(-1).arguments;
 assert.equal(url,'/api/documents/workspace');
 assert.equal(init.method,'PUT');
 assert.equal(JSON.parse(init.body).revision,0);
 assert.deepEqual(JSON.parse(init.body).value.projects,[p]);
});

test('a single heading uses one scheme and one safe automatic retry after timeout',async t=>{
 const old=seed.schemes[0];
 const index={...seed,schemes:seed.schemes.map(({id,classId,sessionId,subjectId,term,weeks})=>
  ({id,classId,sessionId,subjectId,term,weekCount:weeks.length,topicCount:0}))};
 const response=t.mock.method(globalThis,'fetch',async()=>reply(index,20));
 const library=await api.readCurriculumIndex(new AbortController().signal);
 const scheme={...old,weeks:old.weeks.map((w,i)=>i?w:{...w,notes:'Edited in the lesson editor'})};
 const next={...library,schemes:library.schemes.map(s=>s.id===old.id?scheme:s)};
 const timeouts=[],realTimer=globalThis.setTimeout;
 t.mock.method(globalThis,'setTimeout',(fn,ms,...args)=>{
  timeouts.push(ms);
  return realTimer(fn,ms===60000?2:ms,...args);
 });
 const calls=[];
 response.mock.mockImplementation(async(path,options)=>{
  calls.push({path,method:options.method,body:options.body});
  if(calls.length===1)return new Promise((_,reject)=>options.signal.addEventListener('abort',()=>reject(Error('timeout'))));
  return Response.json({revision:21});
 });
 await api.writeAcademicLibrary(next);
 assert.deepEqual(timeouts,[60000,60000]);
 assert.equal(calls.length,2);
 assert.equal(calls[0].method,'PATCH');
 assert.deepEqual(calls[0],calls[1]);
 assert.deepEqual(JSON.parse(calls[0].body),{revision:20,changes:{schemes:{put:[scheme],remove:[]}}});
 t.diagnostic('Heading save: '+Buffer.byteLength(calls[0].body)+' bytes, full library: '+Buffer.byteLength(JSON.stringify(seed))+' bytes');
 await api.writeAcademicLibrary(next);
 assert.equal(calls.length,2);
});

test('later typing waits for the exact unconfirmed save and conflicts never auto-retry',async t=>{
 const response=t.mock.method(globalThis,'fetch',async()=>reply(seed,10));
 const lib=await api.readAcademicLibrary();
 const edit=name=>({...lib,subjects:lib.subjects.map((s,i)=>i?s:{...s,name})});
 const data=[];
 response.mock.mockImplementation(async(_url,options)=>{
  data.push(JSON.parse(options.body));
  if(data.length<=2)throw Error('connection lost');
  if(data.length===3)return Response.json({revision:11});
  return Response.json({error:'Conflict'},{status:409});
 });
 await assert.rejects(api.writeAcademicLibrary(edit('Draft A')),{kind:'network'});
 await assert.rejects(api.writeAcademicLibrary(edit('Draft B')),{kind:'conflict'});
 assert.equal(data.length,4);
 assert.deepEqual(data[0],data[1]);
 assert.deepEqual(data[1],data[2]);
 assert.equal(data[3].revision,11);
 assert.equal(data[3].changes.subjects.put[0].name,'Draft B');
});
