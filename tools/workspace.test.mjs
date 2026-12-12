import {test} from 'node:test';
import assert from 'node:assert/strict';
import {replaceLessonContent} from '../server/workspace.mjs';
const fixture=()=>({selected:'a',projects:[{id:'a',weeks:[{id:'w1',title:'Week 1',content:'old',plan:{keep:true}},{id:'w2',content:'other'}]},{id:'b',weeks:[{id:'w1',content:'second'}]}]});
test('edits one week and preserves other data',()=>{const original=fixture();const r=replaceLessonContent(original,'a','w1','old','new');assert.equal(r.ok,true);assert.equal(r.value.projects[0].weeks[0].content,'new');assert.deepEqual(r.value.projects[0].weeks[0].plan,{keep:true});assert.deepEqual(r.value.projects[1],original.projects[1]);assert.equal(original.projects[0].weeks[0].content,'old')});
test('separate lesson changes coexist',()=>{const first=replaceLessonContent(fixture(),'a','w1','old','new');const second=replaceLessonContent(first.value,'a','w2','other','newer');assert.equal(second.value.projects[0].weeks[0].content,'new');assert.equal(second.value.projects[0].weeks[1].content,'newer')});
test('stale same-week changes are rejected',()=>{assert.equal(replaceLessonContent(fixture(),'a','w1','stale','new').status,409)});
test('no-op does not change workspace',()=>{const v=fixture();const r=replaceLessonContent(v,'a','w1','old','old');assert.equal(r.changed,false);assert.equal(r.value,v)});
test('unknown or duplicated lesson is rejected',()=>{assert.equal(replaceLessonContent(fixture(),'a','missing','old','new').status,404);const v=fixture();v.projects[0].weeks.push(v.projects[0].weeks[0]);assert.equal(replaceLessonContent(v,'a','w1','old','new').status,404)});
test('a lost editor save response can be retried without a second change',()=>{
 const original=fixture();
 const accepted=replaceLessonContent(original,'a','w1','old','new');
 const retry=replaceLessonContent(accepted.value,'a','w1','old','new');
 assert.equal(retry.ok,true);
 assert.equal(retry.changed,false);
 assert.equal(retry.value,accepted.value);
 assert.equal(replaceLessonContent(accepted.value,'a','w1','old','different').status,409);
});
