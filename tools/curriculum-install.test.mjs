import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ensureBundledCurriculum} from '../server/curriculum.mjs';

function fakePool(initial={}){
 let committed=new Map(Object.entries(initial)),draft=null,locks=0,releases=0;
 const client={async query(sql,params=[]){
  if(sql==='BEGIN'){assert.equal(draft,null);draft=new Map(committed);return {}}
  if(sql==='COMMIT'){assert.ok(draft);committed=draft;draft=null;return {}}
  if(sql==='ROLLBACK'){draft=null;return {}}
  assert.ok(draft,'queries must run in a transaction');
  if(sql.startsWith('SELECT pg_advisory_xact_lock')){locks++;return {rows:[],rowCount:1}}
  if(sql.startsWith('SELECT 1 FROM')){const exists=draft.has(params[0]);return {rows:exists?[{}]:[],rowCount:Number(exists)}}
  const match=sql.match(/WHERE key='([^']+)'/);
  if(sql.startsWith('SELECT')&&match){const value=draft.get(match[1]);return {rows:value===undefined?[]:[{value,revision:1}],rowCount:Number(value!==undefined)}}
  const insert=sql.match(/VALUES\('([^']+)',\$1\)/);
  if(sql.startsWith('INSERT')){
   const key=insert?.[1]??params[0],value=JSON.parse(insert?params[0]:params[1]);
   if(draft.has(key)){assert.match(sql,/ON CONFLICT DO NOTHING/);return {rowCount:0}}
   draft.set(key,value);return {rowCount:1};
  }
  if(sql.startsWith('UPDATE')&&match){draft.set(match[1],JSON.parse(params[0]));return {rowCount:1}}
  throw Error('Unexpected SQL: '+sql);
 },release(){releases++}};
 return {pool:{connect:async()=>client},get:(k)=>committed.get(k),get locks(){return locks},get releases(){return releases}};
}

test('build prepares 470 schemes; bootstrap installs once and locks each transaction',async()=>{
 const db=fakePool();const first=await ensureBundledCurriculum(db.pool);
 assert.equal(first.installed,true);assert.equal(first.added,470);assert.equal(db.get('curriculum').schemes.length,470);
 assert.ok(db.get('curriculum-bootstrap-v2'));
 const before=structuredClone(db.get('curriculum'));
 const second=await ensureBundledCurriculum(db.pool);
 assert.equal(second.installed,false);assert.equal(second.added,0);assert.deepEqual(db.get('curriculum'),before);
 assert.equal(db.locks,2);assert.equal(db.releases,2);
});
test('invalid existing curriculum rolls back without replacing it',async()=>{
 const bad={version:1,schemes:[]};const db=fakePool({curriculum:bad});
 await assert.rejects(ensureBundledCurriculum(db.pool),/invalid shape/);
 assert.deepEqual(db.get('curriculum'),bad);assert.equal(db.get('curriculum-bootstrap-v2'),undefined);assert.equal(db.releases,1);
});
test('existing valid library and archived subject are preserved during bootstrap',async()=>{
 const seed=fakePool();await ensureBundledCurriculum(seed.pool);
 const existing=structuredClone(seed.get('curriculum'));existing.subjects[0].active=false;
 existing.schemes[0].weeks[0].topics[0].title='Teacher custom title';
 const db=fakePool({curriculum:existing});const result=await ensureBundledCurriculum(db.pool);
 assert.equal(result.installed,false);assert.equal(db.get('curriculum').subjects[0].active,false);
 assert.equal(db.get('curriculum').schemes[0].weeks[0].topics[0].title,'Teacher custom title');
 assert.deepEqual(db.get('curriculum-before-bootstrap-v2'),existing);
});
