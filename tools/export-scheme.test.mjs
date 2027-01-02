import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const bundle=await build({entryPoints:['src/exportScheme.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {exportSchemeHeader,schemeRows,snapshotRows,missingSchemeMessage}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
const scheme={id:'scheme',classId:'basic-3',subjectId:'math',sessionId:'2026-2027',term:'Second Term',weeks:[
 {number:2,topics:[],notes:'Midterm break'},
 {number:1,notes:'',topics:[{title:'Fractions',order:2,subtopics:['Equivalent fractions'],contentOutline:['Equivalent fractions','Simplify fractions']},{title:'Revision',order:1,subtopics:[],contentOutline:[]}]}
]};
const library={classes:[{id:'basic-3',name:'Basic 3',rank:1,active:true}],subjects:[{id:'math',name:'Mathematics',classId:'basic-3',active:true}],schemes:[scheme]};
const project={id:'p',classId:'basic-3',className:'Basic 3',subject:'Mathematics',subjectId:'math',sessionId:'2026-2027',term:'Second Term'};
test('resolve exact term, class and session even without a source scheme link',()=>{
 assert.equal(exportSchemeHeader(project,library),scheme);
 assert.equal(exportSchemeHeader({...project,sourceSchemeId:'scheme'},library),scheme);
 for(const other of [{term:'First Term'},{classId:'basic-4'},{sessionId:'2025-2026'},{subjectId:'english'},{sourceSchemeId:'unknown'}])assert.equal(exportSchemeHeader({...project,...other},library),undefined);
});
test('scheme rows use saved order, actual subtopics, content and notes, including break weeks',()=>{
 assert.deepEqual(schemeRows(scheme),[
  {week:1,topic:'Revision',content:''},
  {week:1,topic:'Fractions',content:'Equivalent fractions\nSimplify fractions'},
  {week:2,topic:'',content:'Midterm break'}
 ]);
 assert.deepEqual(schemeRows({...scheme,weeks:[{number:1,topics:[],notes:''}]}),[]);
 assert.deepEqual(snapshotRows([{week:2,topic:'Fractions',content:''},{week:1,topic:'Revision',content:''}]).map(r=>r.week),[1,2]);
});
test('missing schemes are disclosed rather than populated from invented lesson titles',()=>{
 assert.equal(missingSchemeMessage([{name:'Mathematics',projects:[{schemeSnapshot:undefined}]},{name:'English',projects:[{schemeSnapshot:[{week:1,topic:'Reading'}]}]}]),' No saved scheme of work for: Mathematics.');
});
