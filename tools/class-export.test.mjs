import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const bundle=await build({entryPoints:['src/classExportSelection.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {classExportGroups,subjectClassGroups,subjectKey}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
const library={subjects:[{id:'math',classId:'basic-3',name:'Mathematics',order:2,active:true},{id:'eng',classId:'basic-3',name:'English',order:1,active:true},{id:'sci',classId:'basic-3',name:'Science',order:3,active:true},{id:'other',classId:'basic-4',name:'English',order:1,active:true}],schemes:[{id:'s',sessionId:'2026',classId:'basic-3',subjectId:'eng',term:'First Term'}]};
const project={id:'p',name:'Math',className:'Basic 3',subject:'Mathematics',term:'First Term',sessionId:'2026',classId:'basic-3',subjectId:'math',weeks:[{id:'w',title:'Numbers',content:'Original'}]};
const groups=projects=>classExportGroups(library,projects,'basic-3','Basic 3','2026','First Term');
test('class export groups use subject order and exclude wrong class, term and session',()=>{
 const result=groups([project,{...project,id:'wrong-class',classId:'basic-4'},{...project,id:'wrong-term',term:'Second Term'},{...project,id:'wrong-year',sessionId:'2025'},{...project,id:'demo'},{...project,id:'empty',weeks:[]}]);
 assert.deepEqual(result.map(g=>[g.name,g.projects.map(p=>p.id)]),[['English',[]],['Mathematics',['p']],['Science',[]]]);
});
test('linked and explicitly classified legacy projects are included, unassigned sessions are excluded',()=>{
 const legacy={...project,id:'old',classId:undefined,subjectId:undefined,subject:'English',sourceSchemeId:'s',sessionId:undefined};
 const result=groups([legacy,{...project,id:'legacy-name',classId:undefined,subjectId:undefined},{...project,id:'unassigned',sessionId:undefined}]);
 assert.deepEqual(result.map(g=>g.projects.map(p=>p.id)),[['old'],['legacy-name'],[]]);
 assert.equal(result[0].projects[0].weeks[0].content,'Original');
});
test('multiple saved projects for a subject remain separate',()=>{
 assert.deepEqual(groups([project,{...project,id:'p2'}])[1].projects.map(p=>p.id),['p','p2']);
});

test('removed subjects are excluded from class export until restored',()=>{
 const archived={...library,subjects:library.subjects.map(s=>s.id==='math'?{...s,active:false}:s)};
 assert.equal(classExportGroups(archived,[project],'basic-3','Basic 3','2026','First Term').some(g=>g.id==='math'),false);
});

test('subject export groups same-named subjects by class and preserves session and term boundaries',()=>{
 const lib={...library,classes:[{id:'basic-3',name:'Basic 3',active:true,stage:'Primary',rank:1},{id:'basic-4',name:'Basic 4',active:true,stage:'Primary',rank:2},{id:'jss-1',name:'JSS 1',active:true,stage:'Junior Secondary',rank:3}],subjects:[...library.subjects,{id:'math4',classId:'basic-4',name:' mathematics ',order:1,active:true},{id:'mathj',classId:'jss-1',name:'Mathematics',order:1,active:true}]};
 const p4={...project,id:'p4',classId:'basic-4',className:'Basic 4',subjectId:'math4'};
 const result=subjectClassGroups(lib,[project,p4,{...p4,id:'wrong-year',sessionId:'2025'},{...p4,id:'wrong-term',term:'Second Term'}],subjectKey('Mathematics'),'2026','First Term','Primary');
 assert.deepEqual(result.map(g=>[g.name,g.projects.map(p=>p.id)]),[['Basic 3',['p']],['Basic 4',['p4']]]);
 assert.equal(result[1].projects[0].weeks[0].content,'Original');
});

import {loadSs3Package} from '../server/ss3Package.mjs';
import {planLessonImport} from '../server/lessonPackageImport.mjs';

test('SS3 subject and class views keep all 36 weeks attached to their own course',async()=>{
 const batch=await loadSs3Package();
 const initial={version:1,sessions:[{id:batch.sessionId,active:true}],classes:[{id:'ss-3',name:'SS 3',active:true,stage:'Senior Secondary',rank:1}],subjects:[],schemes:[]};
 const {curriculum,workspace}=planLessonImport(initial,{projects:[]},batch);
 const projects=workspace.projects;
 const [agric,civic,crs]=projects;
 const examples=[...projects,{...agric,id:'bad-subject',subjectId:civic.subjectId},
  {...agric,id:'bad-scheme',sourceSchemeId:crs.sourceSchemeId},
  {...agric,id:'bad-label',subject:'Civic Education'},
  {...civic,id:'bad-class',classId:'ss-2'},
  {...crs,id:'bad-year',sessionId:'2025-2026'},
  {...crs,id:'bad-term',term:'First Term'}];
 const groups=classExportGroups(curriculum,examples,'ss-3','SS 3',batch.sessionId,'Second Term');
 assert.equal(groups.length,3);
 for(const [i,g] of groups.entries()){
  assert.deepEqual(g.projects,[projects[i]]);
  assert.equal(g.projects[0].weeks.length,12);
  const bySubject=subjectClassGroups(curriculum,examples,subjectKey(g.name),batch.sessionId,'Second Term','Senior Secondary');
  assert.deepEqual(bySubject.map(x=>x.projects),[[projects[i]]]);
 }
 const legacy={...crs,id:'legacy',subject:'CRS',className:'SS3',classId:undefined,subjectId:undefined,sourceSchemeId:undefined};
 const list=classExportGroups(curriculum,[legacy],'ss-3','SS 3',batch.sessionId,'Second Term');
 assert.deepEqual(list.map(g=>g.projects.length),[0,0,1]);
});
