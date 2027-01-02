import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  applyReferencedChanges,
  projectIndex,
  lessonDetail,
  exportProject,
  incompleteProject,
  installCatalogue,
} from '../server/catalogue.mjs';

const revisions = [1, 2, 3].map((i) => ({ at: '2026-12-0' + i, content: 'private revision ' + i }));
const first = { id: 'a', title: 'Cells', content: 'First lesson', revisions };
const second = { id: 'b', title: 'Tissues', content: 'Second lesson', illustrations: [{ src: 'image file' }] };
const project = { id: 'biology', name: 'SS 1 Biology', weeks: [first, second] };
const source = { selected: project.id, projects: [project] };
const weekChange = (before, after) => ({ kind: 'week', projectId: project.id, weekId: first.id, before, after });
const projectChange = (before, after) => ({ kind: 'project', projectId: project.id, before, after });

test('index, lesson and print projections never include history content', () => {
  const index = projectIndex(project);
  assert.doesNotMatch(JSON.stringify(index), /First lesson|Second lesson|private revision|image file/);
  assert.doesNotMatch(JSON.stringify(lessonDetail(first)), /private revision/);
  assert.doesNotMatch(JSON.stringify(exportProject(project)), /private revision|image file/);
  assert.equal(exportProject(project).weeks[1].content, second.content);
  assert.equal(exportProject({...project,schemeSnapshot:[{week:1,topic:'Uploaded curriculum'}]}).schemeSnapshot,undefined);
  assert.ok(incompleteProject(index));
  assert.ok(incompleteProject({ ...project, weeks: [lessonDetail(first)] }));
  assert.equal(incompleteProject(project), false);
});

test('retrying a checkpoint after eviction of its oldest version is idempotent', () => {
  const before = lessonDetail(first);
  const version = { at: '2026-12-04', content: before.content };
  const after = { ...before, content: 'Latest lesson', revisions: [version, ...before.revisions.slice(0, 2)] };
  const changes = [weekChange(before, after)];
  const result = applyReferencedChanges(source, changes);
  assert.ok(result.changed);
  assert.deepEqual(result.value.projects[0].weeks[0].revisions, [version, ...revisions.slice(0, 2)]);
  const retried = applyReferencedChanges(result.value, changes);
  assert.ok(retried.ok);
  assert.equal(retried.changed, false);
  assert.equal(
    applyReferencedChanges(result.value, [weekChange(before, { ...after, content: 'Conflicting edit' })]).status,
    409,
  );
});

test('editing a loaded week preserves simultaneous edits to a different week', () => {
  const before = lessonDetail(first);
  const changed = { ...second, content: 'Edited elsewhere' };
  const latest = { projects: [{ ...project, weeks: [first, changed] }] };
  const result = applyReferencedChanges(latest, [weekChange(before, { ...before, content: 'New lesson' })]);
  assert.deepEqual(result.value.projects[0].weeks, [{ ...first, content: 'New lesson' }, changed]);
  const index = projectIndex(project);
  assert.equal(
    applyReferencedChanges(latest, [projectChange(index, { ...index, weeks: [...index.weeks].reverse() })]).status,
    409,
  );
});

test('unknown or cross-project references cannot insert partial projects or erase unseen content', () => {
  const index = projectIndex(project);
  const copy = { ...index, id: 'copy' };
  const result = applyReferencedChanges(source, [{ ...projectChange(null, copy), projectId: copy.id }]);
  assert.equal(result.status, 409);
  const before = lessonDetail(first);
  const bad = { ...before, revisions: [{ at: revisions[0].at, deferredRevision: 'wrong' }] };
  assert.equal(applyReferencedChanges(source, [weekChange(before, bad)]).status, 409);
  assert.equal(
    applyReferencedChanges(source, [projectChange(index, { ...index, weekCount: 2, weeks: [] })]).status,
    409,
  );
  assert.equal(applyReferencedChanges(source, [null]).status, 400);
});

test('batch export is bounded, returns selected projects in order and rejects missing or duplicate IDs', async () => {
  const routes = new Map();
  const other = {...project, id:'chemistry'};
  let calls = 0;
  let rows = [project,other].map(value=>({revision:2,value}));
  installCatalogue({get:(path,handler)=>routes.set(path,handler)},{
    async query(sql,params){
      calls++;
      assert.match(sql,/ANY/);
      assert.deepEqual(params,[['chemistry','biology']]);
      return {rows};
    },
  });
  async function request(ids){
    const res = {status:200,type(){return this},vary(){return this},send(body){this.body=JSON.parse(body);return this},sendStatus(status){this.status=status;return this}};
    await routes.get('/api/lessons/export-batch')({query:{ids},get:()=>undefined},res);
    return res;
  }
  const result = await request(['chemistry','biology']);
  assert.equal(result.status,200);
  assert.deepEqual(result.body.value,JSON.parse(JSON.stringify([exportProject(other),exportProject(project)])));
  assert.equal((await request(['a','a'])).status,400);
  assert.equal((await request(['a','b','c','d'])).status,400);
  assert.equal(calls,1);
  rows=rows.slice(0,1);
  assert.equal((await request(['chemistry','biology'])).status,404);
  rows=[rows[0],rows[0]];
  assert.equal((await request(['chemistry','biology'])).status,409);
});
