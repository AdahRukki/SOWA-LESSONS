import {test} from 'node:test';
import assert from 'node:assert/strict';
import {curriculumChanges,applyCurriculumChanges} from '../shared/curriculumChanges.mjs';
const row=id=>({id,name:id});
const scheme=(id,week)=>({id,subjectId:id,weeks:[{id:week,topics:[]}]});
const before={version:1,subjects:['a','b','c'].map(row),schemes:[scheme('a','w1'),scheme('b','w2')]};
test('edits preserve untouched records and support explicit order, addition and removal',()=>{
 const next={...before,subjects:[row('d'),{id:'c',name:'Civic'},row('a')]};
 const changes=curriculumChanges(before,next);
 assert.deepEqual(changes,{subjects:{put:next.subjects.slice(0,2),remove:['b'],order:['d','c','a']}});
 assert.deepEqual(applyCurriculumChanges(before,changes),next);
 assert.throws(()=>applyCurriculumChanges(before,{subjects:{...changes.subjects,order:['a','d','d']}}));
 assert.throws(()=>applyCurriculumChanges(before,{subjects:{...changes.subjects,order:['a']}}));
 assert.throws(()=>applyCurriculumChanges(before,{schemes:{put:[{...before.schemes[0],subjectId:'b'}],remove:[]}}));
 assert.throws(()=>applyCurriculumChanges(before,{unknown:{put:[],remove:[]}}));
 assert.throws(()=>applyCurriculumChanges(before,{subjects:{put:[row('x'),row('x')],remove:[]}}));
});
test('a partial directory cannot replace, drop or reorder any unseen scheme',()=>{
 const directory={...before,catalogue:true,schemes:before.schemes.map(s=>({...s,weekCount:1,weeks:[]}))};
 const edited={...directory,schemes:[scheme('a','edited'),directory.schemes[1]]};
 const changes=curriculumChanges(directory,edited);
 assert.deepEqual(applyCurriculumChanges(before,changes).schemes,[scheme('a','edited'),before.schemes[1]]);
 for(const schemes of [[edited.schemes[0]],[...directory.schemes].reverse(),[{...directory.schemes[0],weekCount:0},directory.schemes[1]]])
  assert.throws(()=>curriculumChanges(directory,{...directory,schemes}));
 assert.throws(()=>applyCurriculumChanges(before,{schemes:{put:directory.schemes,remove:[]}}));
});
test('subject management from a directory preserves all unseen schemes',()=>{
 const directory={...before,catalogue:true,schemes:before.schemes.map(s=>({...s,weekCount:1,weeks:[]}))};
 const edited={...directory,subjects:[{...row('a'),active:false},row('b'),row('c'),row('d')]};
 const changes=curriculumChanges(directory,edited);
 const saved=applyCurriculumChanges(before,changes);
 assert.deepEqual(saved.subjects,edited.subjects);
 assert.deepEqual(saved.schemes,before.schemes);
 assert.throws(()=>curriculumChanges(directory,{...directory,subjects:directory.subjects.slice(1)}));
});
