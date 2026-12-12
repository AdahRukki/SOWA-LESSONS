import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  applyReferencedChanges,
  projectIndex,
  lessonDetail,
  exportProject,
  incompleteProject,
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
