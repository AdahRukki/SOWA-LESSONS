import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {loadPhysicsBank} from '../server/physicsBank.mjs';
import {planPhysicsImport} from '../server/physicsImport.mjs';

const bank=loadPhysicsBank(readFileSync(new URL('../data/physics-bank.json.gz.b64',import.meta.url),'utf8'));
const template=JSON.parse(readFileSync(new URL('../data/physics-question-template.json',import.meta.url),'utf8'));
const plan=input=>planPhysicsImport(bank,input);
const example=template.questions[0];
const question={...example,topic_id:'mechanics'};
test('downloadable template previews objective and theory with marks, leaving the bundled bank unchanged',()=>{
  const p=plan(template);
  assert.deepEqual(p.errors,[]);
  assert.equal(p.topics.length,1);
  assert.equal(p.questions.length,2);
  assert.equal(p.questions[0].options.length,4);
  assert.equal(p.questions[1].parts[1].marks,3);
  assert.equal(p.questions[0].year,null);
  assert.equal(p.questions[0].content_origin,'original_practice');
  assert.equal(bank.questions.length,372);
});
test('topic-only imports, inline topic creation, reuse and conflicting IDs',()=>{
  assert.deepEqual(plan({topics:['Lunar Motion']}).topics,[{id:'lunar-motion',name:'Lunar Motion'}]);
  assert.equal(plan({topics:['  MECHANICS  ']}).topics.length,0);
  assert.match(plan({topics:[{name:'Waves',id:'mechanics'}]}).errors[0],/already belongs/);
  const p=plan({questions:[{...question,topic_id:undefined,topic:'Rotational motion'}]});
  assert.equal(p.questions[0].topic_id,'rotational-motion');
  assert.equal(plan({questions:[{...question,topic_id:'missing'}]}).errors.length,1);
});
test('duplicate rows are skipped, conflicting IDs block confirmation',()=>{
  const p=plan({questions:[{...question,id:'item1'},{...question,id:'item2'}, {...question,id:'item1',question:'Changed prompt'}]});
  assert.equal(p.duplicates[0].row,2);
  assert.equal(p.questions.length,1);
  assert.match(p.errors[0],/already used/);
  const conflict=plan({questions:[question,{...question,id:'copy'},{...question,id:'copy',question:'Another prompt'}]});
  assert.match(conflict.errors[0],/Question 3 .*already used/);
  const existing=bank.questions[0];
  assert.equal(plan({questions:[existing]}).duplicates.length,1);
  const replay=planPhysicsImport({topics:bank.topics,questions:p.questions},{questions:[question]});
  assert.equal(replay.duplicates.length,1);
});
test('invalid rows report their numbers and unsupported data is refused',()=>{
  const p=plan({questions:[{...question,options:['a','b']},{...question,diagram:'http://invalid'},
    {...question,question:''},{...question,content_origin:'source_transcription'},
    {...template.questions[1],topic_id:'mechanics',marks_total:6}]});
  assert.equal(p.errors.length,5);
  p.errors.forEach((e,i)=>assert.ok(e.startsWith('Question '+(i+1)+' ')));
  assert.throws(()=>plan({questions:Array(501).fill(question)}),/500/);
  const many=Array.from({length:101},(_,i)=>({...question,topic_id:undefined,topic:'Unit '+i}));
  assert.match(plan({questions:many}).errors[0],/100 new topics/);
  assert.throws(()=>plan({subject:'Biology',questions:[question]}),/Physics/);
});
test('exam metadata, private series and nested theory parts survive validation',()=>{
  const p=plan({questions:[{topic_id:'mechanics',type:'theory',content_origin:'source_transcription',
    question_number:20,year:2024,candidate_type:'private',series:2,parts:[{label:'a',parts:[{label:'i',question:'Define torque.',marks:2}]}]}]});
  assert.deepEqual(p.errors,[]);
  assert.equal(p.questions[0].parts[0].parts[0].marks,2);
  assert.equal(p.questions[0].series,2);
});
