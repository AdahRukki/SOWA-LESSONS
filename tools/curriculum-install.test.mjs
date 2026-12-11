import {test} from 'node:test';
import assert from 'node:assert/strict';
import {installInitialCurriculum} from '../server/curriculum.mjs';

test('build prepares all 427 schemes and installer inserts the library once',async()=>{
 let stored;const pool={query:async(sql,params)=>{
  if(sql.startsWith('SELECT'))return {rowCount:stored?1:0};
  assert.match(sql,/ON CONFLICT DO NOTHING/);
  stored=JSON.parse(params[0]);return {rowCount:1};
 }};
 assert.equal(await installInitialCurriculum(pool),true);
 assert.equal(stored.schemes.length,427);
 assert.equal(await installInitialCurriculum(pool,()=>{throw Error('must not reload')}),false);
});
test('invalid bundled data never reaches INSERT',async()=>{
 let writes=0;const pool={query:async(sql)=>{if(sql.startsWith('SELECT'))return {rowCount:0};writes++;return {rowCount:1}}};
 await assert.rejects(installInitialCurriculum(pool,async()=>JSON.stringify({version:1,schemes:[]})));
 assert.equal(writes,0);
});
test('concurrent import wins without an overwrite',async()=>{
 const pool={query:async(sql)=>{if(sql.startsWith('SELECT'))return {rowCount:0};assert.match(sql,/ON CONFLICT DO NOTHING/);return {rowCount:0}}};
 assert.equal(await installInitialCurriculum(pool),false);
});
