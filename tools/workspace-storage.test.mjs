import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';

const bundled=await build({entryPoints:['src/offlineStorage.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {readOffline,writeOffline}=await import('data:text/javascript;base64,'+Buffer.from(bundled.outputFiles[0].text).toString('base64'));
const reply=(value,revision)=>new Response(JSON.stringify({value,revision}),{headers:{'Content-Type':'application/json'}});
test('new workspace opens empty and first save uses revision zero',async()=>{
 const original=globalThis.fetch;const calls=[];
 try{
  globalThis.fetch=async(url,options)=>{calls.push({url,options});return options.method==='PUT'?new Response(JSON.stringify({revision:1})):reply(null,0)};
  const empty=await readOffline();assert.deepEqual(empty.projects,[]);assert.equal(empty.selected,'');assert.equal(calls.length,1);
  const project={id:'p',name:'First project',weeks:[]};
  await writeOffline({...empty,projects:[project],selected:'p'});
  assert.deepEqual(JSON.parse(calls[1].options.body),{value:{...empty,projects:[project],selected:'p'},revision:0});
 }finally{globalThis.fetch=original}
});
test('existing and explicitly empty workspace records load without replacement',async()=>{
 const original=globalThis.fetch;
 try{
  for(const projects of [[],[{id:'existing',name:'Existing notes',weeks:[]}]]){
   const value={projects,selected:projects[0]?.id??'',updatedAt:'2026-12-11'};
   globalThis.fetch=async()=>reply(value,7);
   assert.deepEqual(await readOffline(),value);
  }
 }finally{globalThis.fetch=original}
});
test('failed or malformed reads do not become empty workspaces',async()=>{
 const original=globalThis.fetch;
 try{
  for(const response of [new Response('',{status:500}),reply(null,3),reply({projects:'invalid'},2),reply({projects:[],selected:''},0)]){
   globalThis.fetch=async()=>response;
   await assert.rejects(readOffline());
  }
 }finally{globalThis.fetch=original}
});
test('first save cannot overwrite a workspace created concurrently',async()=>{
 const original=globalThis.fetch;
 try{
  globalThis.fetch=async(url,options)=>options.method==='PUT'?new Response('',{status:409}):reply(null,0);
  const empty=await readOffline();
  await assert.rejects(writeOffline({...empty,projects:[{id:'p'}]}),/Another session changed/);
 }finally{globalThis.fetch=original}
});
