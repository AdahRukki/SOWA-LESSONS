import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {mergeBundledCurriculum,repairLinkedLessonTitles} from '../server/curriculum.mjs';

const read=async path=>JSON.parse(await readFile(new URL(path,import.meta.url),'utf8'));
const [seed,primary,secondary,manifest]=await Promise.all([
 read('../dist/curriculum/initial-library.json'),read('../public/curriculum/preprimary-primary-2026-2027.json'),
 read('../public/curriculum/secondary-2026-2027.json'),read('../src/curriculumTitleCorrections.json')
]);
assert.equal(seed.schemes.length,470);
assert.equal(seed.schemes.reduce((n,s)=>n+s.weeks.length,0),6068);
assert.equal(seed.subjects.length,163);
assert.ok(seed.schemes.every(s=>s.status==='approved'&&s.approvedAt));
assert.equal(Object.keys(manifest.repairs).length,1940);
const seedTopics=new Map(seed.schemes.flatMap(s=>s.weeks.flatMap(w=>w.topics.map(t=>[t.id,t]))));
for(const [id,pair] of Object.entries(manifest.repairs))assert.equal(seedTopics.get(id)?.title,pair[1],id);
for(const s of seed.schemes){
 assert.ok(seed.subjects.some(t=>t.id===s.subjectId&&t.classId===s.classId));
 assert.equal(new Set(s.weeks.map(w=>w.number)).size,s.weeks.length);
 assert.ok(s.weeks.every(w=>w.topics.length&&w.topics.every(t=>t.title.trim())));
}
const existing=structuredClone(primary);
const custom=existing.schemes.flatMap(s=>s.weeks.flatMap(w=>w.topics)).find(t=>manifest.repairs[t.id]);
custom.title='Teacher custom title';
const result=mergeBundledCurriculum(existing,seed,manifest.repairs);
assert.equal(result.value.schemes.length,470);
assert.equal(result.corrected,1939);
assert.equal(result.value.schemes.flatMap(s=>s.weeks.flatMap(w=>w.topics)).find(t=>t.id===custom.id)?.title,'Teacher custom title');
const repeat=mergeBundledCurriculum(result.value,seed,manifest.repairs);
assert.equal(repeat.added,0);assert.equal(repeat.corrected,0);
const old={schemes:[{id:'s',weeks:[{id:'w',topics:[{id:'t',title:'Introduction to'}]}]}]};
const next={schemes:[{id:'s',weeks:[{id:'w',topics:[{id:'t',title:'Introduction to Our Body'}]}]}]};
const workspace={projects:[{sourceSchemeId:'s',weeks:[{sourceWeekId:'w',title:'Introduction to',content:'<h2>Introduction to</h2><p>Original lesson content</p>'}],schemeSnapshot:[{week:1,topic:'Introduction to',content:'Keep'}]}]};
const fixed=repairLinkedLessonTitles(workspace,old,next);
assert.equal(fixed.value.projects[0].weeks[0].content,'<h2>Introduction to Our Body</h2><p>Original lesson content</p>');
assert.equal(workspace.projects[0].weeks[0].title,'Introduction to');
assert.equal(repairLinkedLessonTitles(fixed.value,old,next).changed,0);
assert.equal(primary.schemes.length+secondary.schemes.length,427);
console.log('Curriculum verified: 470 schemes, 163 class-subject records, 6,068 weekly records, 1,940 restored titles. Approval, migration idempotence and preservation tests passed.');
