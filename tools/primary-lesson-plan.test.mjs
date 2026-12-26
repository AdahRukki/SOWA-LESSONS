import test from 'node:test';
import assert from 'node:assert/strict';
import {planPrimaryNotes} from '../server/primaryLessonPlan.mjs';
const source=[{classId:'basic-1',subject:'Basic Science',terms:[{term:'First Term',weeks:[
 {number:1,endNumber:2,title:'Non-Living Things',html:'<p>Source</p>'},
 {number:3,endNumber:3,title:'Energy',html:'<p>Energy</p>'}
]}]}];
const c=()=>({classes:[{id:'basic-1',name:'Basic 1'}],sessions:[{id:'2026-2027'}],subjects:[],schemes:[]});
const w=()=>({projects:[],selected:'',updatedAt:''});
test('combined ranges remain one lesson and rerun changes nothing',()=>{
 const a=planPrimaryNotes(c(),w(),source,'2026-2027');
 assert.equal(a.workspace.projects[0].weeks.length,2);
 assert.equal(a.curriculum.schemes[0].weeks.length,3);
 const b=planPrimaryNotes(a.curriculum,a.workspace,source,'2026-2027');
 assert.equal(b.changed,false);assert.deepEqual(b.results.map(r=>r.status),['preserved','preserved']);
});
test('preserve edited notes and populate empty placeholders, ignoring case',()=>{
 const a=planPrimaryNotes(c(),w(),source,'2026-2027');
 a.workspace.projects[0].weeks[0].content='<p>Teacher edit</p>';
 a.workspace.projects[0].weeks[0].title='NON-LIVING THINGS';
 a.workspace.projects[0].weeks[1].content='<p></p>';
 const b=planPrimaryNotes(a.curriculum,a.workspace,source,'2026-2027');
 assert.deepEqual(b.results.map(r=>r.status),['preserved','populated']);
 assert.equal(b.workspace.projects[0].weeks[0].content,'<p>Teacher edit</p>');
});
test('conflicting curriculum is left untouched',()=>{
 const a=planPrimaryNotes(c(),w(),source,'2026-2027');
 a.curriculum.schemes[0].weeks[0].topics[0].title='Different topic';
 const b=planPrimaryNotes(a.curriculum,a.workspace,source,'2026-2027');
 assert.equal(b.results[0].status,'conflict');
 assert.equal(b.curriculum.schemes[0].weeks[0].topics[0].title,'Different topic');
 assert.equal(b.workspace.projects[0].weeks[0].content,'<p>Source</p>');
});
test('ambiguous projects are flagged',()=>{
 const a=planPrimaryNotes(c(),w(),source,'2026-2027');
 a.workspace.projects.push({...a.workspace.projects[0],id:'duplicate'});
 const b=planPrimaryNotes(a.curriculum,a.workspace,source,'2026-2027');
 assert.ok(b.results.every(r=>r.status==='conflict'));
});
