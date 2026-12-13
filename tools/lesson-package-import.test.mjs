import test from 'node:test';
import assert from 'node:assert/strict';
import {planLessonImport,readLessonPackage} from '../server/lessonPackageImport.mjs';
const setup=()=>({c:{version:1,classes:[{id:'ss-3',name:'SS 3',active:true}],sessions:[{id:'2026-2027',active:true}],subjects:[],schemes:[]},w:{projects:[],selected:''},batch:{format:'sowa-lesson-batch-v1',sessionId:'2026-2027',projects:[{classId:'ss-3',className:'SS3',subject:'Chemistry',term:'Second Term',calendar:{1:'Ethics',2:'Titration',3:'Exam'},weeks:[{number:1,title:'Ethics',content:'<h2>Ethics</h2><p>Lesson.</p>'},{number:2,title:'Titration',content:'<h2>Titration</h2><table><tbody><tr><td></td></tr></tbody></table>'}]}]}});
test('creates class-scoped subject and links all calendar weeks',()=>{const {c,w,batch}=setup(),r=planLessonImport(c,w,batch);const p=r.workspace.projects[0],s=r.curriculum.schemes[0];assert.equal(r.results[0].imported,2);assert.equal(p.subjectId,r.curriculum.subjects[0].id);assert.equal(p.sourceSchemeId,s.id);assert.equal(p.weeks.length,3);assert.equal(p.weeks[1].sourceWeekId,s.weeks[1].id);assert.equal(p.weeks[1].content,batch.projects[0].weeks[1].content);assert.equal(c.subjects.length,0)});
test('reactivates archived subject and is idempotent',()=>{const {c,w,batch}=setup();c.subjects.push({id:'existing',classId:'ss-3',name:'Chemistry',order:1,active:false});const r=planLessonImport(c,w,batch);assert.equal(r.curriculum.subjects[0].active,true);assert.equal(r.workspace.projects[0].subjectId,'existing');const again=planLessonImport(r.curriculum,r.workspace,batch);assert.equal(again.results[0].unchanged,2);assert.deepEqual(again.curriculum,r.curriculum);assert.deepEqual(again.workspace,r.workspace)});
test('refuses edited notes without mutating inputs',()=>{const {c,w,batch}=setup(),r=planLessonImport(c,w,batch);r.workspace.projects[0].weeks[0].content='<p>Teacher edit</p>';const before=structuredClone(r);assert.throws(()=>planLessonImport(r.curriculum,r.workspace,batch),/edited note preserved/);assert.deepEqual(r,before)});
test('rejects unsafe markup and duplicate weeks',()=>{const {c,w,batch}=setup();batch.projects[0].weeks[0].content='<img src="https://example.com/p.png" onerror="alert(1)">';assert.throws(()=>planLessonImport(c,w,batch),/Unsupported/);batch.projects[0].weeks[0].content='<script>alert(1)</script>';assert.throws(()=>planLessonImport(c,w,batch),/Unsupported/);batch.projects[0].weeks[0].content='<p>safe</p>';batch.projects[0].weeks.push(batch.projects[0].weeks[0]);assert.throws(()=>planLessonImport(c,w,batch),/duplicate teaching week/)});
test('reads a manifest and rejects invalid package',()=>{const {batch}=setup();assert.deepEqual(readLessonPackage(Buffer.from(JSON.stringify(batch))),batch);assert.throws(()=>readLessonPackage(Buffer.from('PK invalid')),/ZIP/)});

import {readFile} from 'node:fs/promises';
import {loadSs3Package} from '../server/ss3Package.mjs';
import {checkImportSize,DOCUMENT_BYTES,MiB,SAVE_REQUEST_MIB,jsonBytes} from '../server/importLimits.mjs';
import {ss3Subject,subjectSearchMatches} from '../shared/ss3Subjects.mjs';

const ss3=await loadSs3Package();
const install=(c,w)=>planLessonImport(c,w,ss3,{fillMissing:true});
test('the SS3 bundle is identical to the three separate reviewed packages',async()=>{
 for(const p of ss3.projects){
  const path='../lesson-packages/ss3-'+p.subject.toLowerCase().replaceAll(' ','-')+'-second-term.json';
  const single=readLessonPackage(await readFile(new URL(path,import.meta.url)));
  assert.deepEqual(single.projects,[p]);
  assert.deepEqual((await loadSs3Package(p.subject)).projects,[p]);
 }
});
test('SS3 uses separate subjects and weeks, never Livestock, CHS, another class, term or session',()=>{
 const {c,w}=setup();
 for(const [i,name] of ['Livestock Farming','Citizenship and Heritage Studies','CRS'].entries()){
  const classId=i===2?'ss-2':'ss-3';
  c.subjects.push({id:'old'+i,name,classId,active:true,order:i+1});
  w.projects.push({id:'existing'+i,subjectId:'old'+i,subject:name,classId,sessionId:ss3.sessionId,term:'Second Term',weeks:[{id:'w',content:'Teacher notes'}]});
 }
 const r=install(c,w);
 assert.deepEqual(r.workspace.projects.slice(0,3),w.projects);
 assert.deepEqual(r.curriculum.subjects.slice(0,3),c.subjects);
 assert.equal(new Set(r.results.map(x=>x.subjectId)).size,3);
 assert.equal(new Set(r.results.map(x=>x.projectId)).size,3);
 assert.equal(r.results.reduce((n,x)=>n+x.imported,0),33);
 const weeks=new Set();
 for(const [i,row] of r.results.entries()){
  const p=r.workspace.projects.find(x=>x.id===row.projectId);
  const scheme=r.curriculum.schemes.find(s=>s.id===p.sourceSchemeId);
  assert.equal(p.subject,ss3.projects[i].subject);
  assert.equal(scheme.subjectId,p.subjectId);
  assert.equal(scheme.weeks.length,12);
  assert.equal(p.weeks.length,12);
  p.weeks.forEach((wk,n)=>{
   assert.equal(wk.sourceWeekId,scheme.weeks[n].id);
   assert.equal(wk.sourceSchemeId,scheme.id);
   assert.equal(wk.content,ss3.projects[i].weeks[n]?.content??'<p></p>');
   assert.equal(wk.title,ss3.projects[i].calendar[n+1]);
   weeks.add(wk.sourceWeekId);
  });
 }
 assert.equal(weeks.size,36);
 const [p]=r.workspace.projects.slice(3);
 for(const fields of [{term:'First Term'},{sessionId:'2025-2026'}]){
  r.workspace.projects.push({...p,id:'other'+r.workspace.projects.length,...fields,sourceSchemeId:undefined,weeks:[]});
 }
 const again=install(r.curriculum,r.workspace);
 assert.deepEqual(again.workspace,r.workspace);
 assert.deepEqual(again.curriculum,r.curriculum);
});
test('SS3 aliases reuse records, restore archived subjects and reject duplicate aliases',()=>{
 const {c,w}=setup();
 for(const [i,name] of ['Agric','Civic','C.R.S.'].entries())c.subjects.push({name,id:String(i),active:false,classId:'ss-3'});
 const r=install(c,w);
 assert.deepEqual(r.results.map(x=>x.subjectId),['0','1','2']);
 assert.ok(r.results.every(x=>x.restored&&!x.created));
 assert.ok(subjectSearchMatches('Christian Religious Studies','CRS'));
 assert.ok(subjectSearchMatches('Agric','Agricultural Science'));
 assert.equal(ss3Subject('ss-3','Citizenship and Heritage Studies'),undefined);
 assert.equal(ss3Subject('ss-3','Livestock Farming'),undefined);
 assert.equal(ss3Subject('ss-2','CRS'),undefined);
 c.subjects.push({id:'dup',name:'Civic Education',classId:'ss-3'});
 assert.throws(()=>install(c,w),/Duplicate subject/);
 assert.equal(w.projects.length,0);
});
test('a complete set of original notes can repair swapped subject and scheme links without moving content',()=>{
 const {c,w}=setup();
 const r=install(c,w),orig=structuredClone(r.workspace);
 const [a,b]=r.workspace.projects;
 for(const field of ['subjectId','subject','sourceSchemeId','name']) [a[field],b[field]]=[b[field],a[field]];
 const fixed=install(r.curriculum,r.workspace);
 assert.equal(fixed.results.filter(x=>x.relinked).length,2);
 assert.deepEqual(fixed.workspace,orig);
 assert.deepEqual(install(fixed.curriculum,fixed.workspace).workspace,orig);
});
test('teacher edits and images survive a partial installation, uncertain mixed links cancel safely',()=>{
 const {c,w}=setup();
 const r=planLessonImport(c,w,{...ss3,projects:[ss3.projects[0]]});
 const first=r.workspace.projects[0].weeks[0];
 first.content='<h2>Edited by teacher</h2><p>Original work</p><img src="data:image/png;base64,YQ==">';
 first.revisions=[{at:'today',content:'older version'}];
 r.curriculum.schemes[0].weeks[0].topics[0].title='Edited by teacher';
 const fixed=install(r.curriculum,r.workspace);
 assert.deepEqual(fixed.workspace.projects[0].weeks[0],first);
 assert.equal(fixed.results[0].preserved,1);
 assert.equal(fixed.results[1].imported,11);
 fixed.workspace.projects[0].sourceSchemeId=fixed.workspace.projects[1].sourceSchemeId;
 const copy=structuredClone(fixed.workspace);
 assert.throws(()=>install(fixed.curriculum,fixed.workspace),/conflicting links|Duplicate or unlinked/);
 assert.deepEqual(fixed.workspace,copy);
});
test('an isolated lesson belonging to a different course is never accepted as a teacher edit',()=>{
 const {c,w}=setup(),r=install(c,w);
 r.workspace.projects[0].weeks[0].content=r.workspace.projects[1].weeks[0].content;
 assert.throws(()=>install(r.curriculum,r.workspace),/different subject or week/);
});
test('document budget covers 41.7 MiB plus the bundle and checks exact UTF-8 byte boundaries',()=>{
 assert.equal(DOCUMENT_BYTES,60*MiB);
 assert.equal(SAVE_REQUEST_MIB,64);
 assert.doesNotThrow(()=>checkImportSize('workspace',Math.ceil(41.7*MiB)+jsonBytes(ss3)));
 assert.doesNotThrow(()=>checkImportSize('curriculum',DOCUMENT_BYTES));
 assert.throws(()=>checkImportSize('workspace',DOCUMENT_BYTES+1),/workspace.*60 MiB/);
 assert.equal(jsonBytes('₦'),5);
});
