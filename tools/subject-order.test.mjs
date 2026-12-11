import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const bundle=await build({entryPoints:['src/subjectOrder.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {orderedClassSubjects,reorderActiveSubjects,setSubjectActive,missingBundledSubjects}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
const make=(id,order,active=true,classId='basic-3')=>({id,name:id,classId,order,active});
const library={subjects:[make('English',1),make('Maths',2),make('Science',3),make('Archived',4,false),make('Other',1,true,'basic-4')],schemes:[{id:'scheme',subjectId:'Maths'}],sessions:[]};
test('drag reorder changes only the active card order in the selected class',()=>{
 const next=reorderActiveSubjects(library,'basic-3','Science','English');
 assert.deepEqual(orderedClassSubjects(next,'basic-3').filter(s=>s.active).map(s=>s.id),['Science','English','Maths']);
 assert.deepEqual(next.subjects.find(s=>s.id==='Other'),library.subjects[4]);
 assert.equal(next.schemes,library.schemes);
 assert.equal(reorderActiveSubjects(library,'basic-3','Other','English'),library);
});
test('removed subjects retain schemes and do not reappear as bundled candidates',()=>{
 const next=setSubjectActive(library,'basic-3','Maths',false);
 assert.equal(next.subjects.find(s=>s.id==='Maths').active,false);
 assert.equal(next.schemes,library.schemes);
 assert.deepEqual(missingBundledSubjects(next,'basic-3',[' maths ','English','French','FRENCH']),['FRENCH']);
 assert.equal(setSubjectActive(next,'basic-3','Maths',true).subjects.find(s=>s.id==='Maths').active,true);
});
