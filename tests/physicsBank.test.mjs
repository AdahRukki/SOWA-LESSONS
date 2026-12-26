import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {loadPhysicsBank,filterPhysicsQuestions} from '../server/physicsBank.mjs';
const bank=loadPhysicsBank(readFileSync(new URL('../data/physics-bank.json.gz.b64',import.meta.url),'utf8'));
test('bank contains unique records with valid topics',()=>{
 assert.equal(bank.questions.length,372);
 assert.equal(new Set(bank.questions.map(q=>q.id)).size,372);
 const topics=new Set(bank.topics.map(t=>t.id));
 assert.ok(bank.questions.every(q=>topics.has(q.topic_id)));
});
test('filters separate objective, theory and original practice',()=>{
 assert.equal(filterPhysicsQuestions(bank,{type:'objective'}).length,300);
 assert.equal(filterPhysicsQuestions(bank,{type:'theory'}).length,72);
 assert.equal(filterPhysicsQuestions(bank,{year:'practice'}).length,37);
 assert.ok(filterPhysicsQuestions(bank,{topic:'mechanics'}).every(q=>q.topic_id==='mechanics'));
});
test('diagrams are embedded',()=>{
 for(const q of bank.questions)for(const d of q.diagrams??[])assert.match(d.data_url??'',/^data:image\//);
});
