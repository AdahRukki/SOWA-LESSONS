import {readFile} from 'node:fs/promises';
import {ss3SubjectNames} from '../shared/ss3Subjects.mjs';

// Pin the built-in action to the reviewed session, courses and calendar.
export async function loadSs3Package(onlySubject) {
  const raw = await readFile(new URL('../lesson-packages/ss3-three-subjects-second-term.json', import.meta.url));
  const batch = JSON.parse(raw);
  if (batch.format !== 'sowa-lesson-batch-v1' || batch.sessionId !== '2026-2027' ||
      batch.projects?.length !== ss3SubjectNames.length || !ss3SubjectNames.every(name => {
        const p = batch.projects.find(x => x.subject === name);
        return p?.classId === 'ss-3' && p.term === 'Second Term' && p.weeks?.length === 11 &&
          p.weeks.every((w,i) => w.number === i+1 && p.calendar?.[i+1] === w.title) &&
          Object.keys(p.calendar).length === 12 && p.calendar[12] === 'Mock Examination';
      })) throw Error('Unexpected SS3 package, destination or calendar.');
  if (onlySubject !== undefined) {
    if (!ss3SubjectNames.includes(onlySubject)) throw Error('Unknown SS3 subject.');
    batch.projects = batch.projects.filter(p => p.subject === onlySubject);
  }
  return batch;
}
