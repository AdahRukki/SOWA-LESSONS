import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {ensureBundledCurriculum} from '../server/curriculum.mjs';

function fixture({race=false}={}){
 const state={marker:false,stored:null,sql:[],released:0};
 const pool={connect:async()=>({
  async query(sql,params){
   state.sql.push(sql);
   if(sql.startsWith('SELECT 1 FROM'))return {rowCount:Number(state.marker)};
   if(sql.startsWith('SELECT value,revision'))return {rows:[]};
   if(sql.includes("VALUES('curriculum',")){
    if(race)throw Object.assign(Error('Concurrent import'),{code:'23505'});
    state.stored=JSON.parse(params[0]);
   }
   if(sql.includes('VALUES($1,$2)'))state.marker=true;
   if(sql.startsWith('UPDATE'))assert.fail('Unexpected overwrite');
   return {rowCount:1};
  },
  release(){state.released++}
 })};
 return {state,pool};
}
test('transaction installs 470 schemes once and skips completed setup',async()=>{
 const {state,pool}=fixture();
 assert.equal((await ensureBundledCurriculum(pool)).installed,true);
 assert.equal(state.stored.schemes.length,470);
 assert.equal(state.stored.schemes.reduce((sum,s)=>sum+s.weeks.length,0),6068);
 assert.equal((await ensureBundledCurriculum(pool,()=>assert.fail('must not reload'))).installed,false);
 assert.equal(state.sql.filter(sql=>sql==='COMMIT').length,2);
 assert.equal(state.sql.filter(sql=>sql.includes('pg_advisory_xact_lock')).length,2);
 assert.equal(state.released,2);
});
test('invalid bundled data rolls back before any insert',async()=>{
 const {state,pool}=fixture();
 await assert.rejects(ensureBundledCurriculum(pool,(url,encoding)=>
  url.pathname.endsWith('initial-library.json')?'{"version":1,"schemes":[]}':readFile(url,encoding)
 ),/Invalid bundled curriculum/);
 assert.equal(state.sql.at(-1),'ROLLBACK');
 assert.ok(!state.sql.some(sql=>sql.startsWith('INSERT')));
 assert.equal(state.released,1);
});
test('a concurrent import cannot be overwritten by setup',async()=>{
 const {state,pool}=fixture({race:true});
 await assert.rejects(ensureBundledCurriculum(pool),{code:'23505'});
 assert.equal(state.sql.at(-1),'ROLLBACK');
 assert.equal(state.marker,false);
 assert.equal(state.released,1);
});
