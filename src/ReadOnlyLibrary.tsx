import {subjectSearchMatches} from '../shared/ss3Subjects.mjs';
import { DeferredView } from './DeferredView';
import { lazy, useState } from 'react';
import { classById, type AcademicLibrary } from './academic';
import type { ClassExportProject } from './classExportSelection';
import { useStudioLoads, LoadNotice } from './useStudioLoads';
import { PreviousDrafts } from './recovery';
import { readProject, readScheme, readLesson } from './catalogue';
import { useDetail, DetailNotice } from './useDetail';
const LessonBody = lazy(() => import('./LessonBody'));

export function ReadOnlyLibrary({ canEdit = false }: { canEdit?: boolean }) {
  const [projects, setProjects] = useState<ClassExportProject[]>([]),
    [curriculum, setCurriculum] = useState<AcademicLibrary | null>(null);
  const [lessonState, setLessonState] = useState({ dirty: false, busy: false });
  const [pid, setPid] = useState(''),
    [wid, setWid] = useState(''),
    [search, setSearch] = useState(''),
    [schemeId, setSchemeId] = useState('');
  const loads = useStudioLoads<ClassExportProject>(setCurriculum, (data) => setProjects(data.projects));
  const index = useDetail(pid || null, (signal) => readProject<ClassExportProject>(pid, signal));
  const lesson = useDetail(pid && wid ? JSON.stringify([pid, wid]) : null, (signal) => readLesson(pid, wid, signal));
  const project = index.data,
    week = lesson.data;
  const schemeDetail = useDetail(schemeId || null, (signal) =>
    readScheme(
      curriculum!.schemes.find((s) => s.id === schemeId)!,
      curriculum!,
      signal,
    ),
  );
  const scheme = schemeDetail.data;
  function matches(p: ClassExportProject, query: string) {
    const normal = (text:string) => text.toLowerCase().replace(/\b(j?ss)[ -]*(\d)\b/g, '$1$2');
    const description=normal([p.name, p.className, p.subject, p.term].join(' '));
    return normal(query).trim().split(/\s+/).every(part=>description.includes(part)||subjectSearchMatches(p.subject,part));
  }
  const matching = projects.filter(p=>matches(p,search));

  function switchProject(id: string) {
    if (lessonState.busy || (lessonState.dirty && !window.confirm('Discard unsaved lesson changes?'))) return false;
    setLessonState({ dirty: false, busy: false });
    setPid(id);
    setWid('');
    return true;
  }
  function filterLessons(query:string) {
    // A search for a different subject must not leave the previous lesson on screen.
    if (pid && !projects.some(p=>p.id===pid&&matches(p,query)) && !switchProject('')) return;
    setSearch(query);
  }
  function switchWeek(id: string) {
    if (lessonState.busy || (lessonState.dirty && !window.confirm('Discard unsaved lesson changes?'))) return;
    setLessonState({ dirty: false, busy: false });
    setWid(id);
  }
  return (
    <main className="staff-library">
      <h1>{canEdit ? 'Lesson editor' : 'Academic library'}</h1>
      <p>
        {canEdit
          ? 'Edit and save individual lesson weeks. Curriculum and accounts are managed by administrators.'
          : 'Read lesson notes and schemes of work.'}
      </p>
      <LoadNotice loads={loads} />
      {canEdit && loads.workspace.status === 'failed' && <PreviousDrafts />}
      {curriculum && (
        <details>
          <summary>Schemes of work</summary>
          <label>
            Scheme{' '}
            <select value={schemeId} onChange={(e) => setSchemeId(e.target.value)}>
              <option value="">Select scheme</option>
              {curriculum.schemes.map((s) => (
                <option key={s.id} value={s.id}>
                  {classById(s.classId, curriculum)?.name ?? s.classId} —{' '}
                  {curriculum.subjects.find((x) => x.id === s.subjectId)?.name ?? s.subjectId} — {s.term} —{' '}
                  {s.sessionId}
                </option>
              ))}
            </select>
          </label>
          <DetailNotice label="scheme" request={schemeDetail} />
          {scheme && (
            <div>
              {scheme.weeks.map((w) => (
                <section key={w.id}>
                  <h3>Week {w.number}</h3>
                  <ul>
                    {w.topics.map((t) => (
                      <li key={t.id}>
                        {t.title}
                        {t.subtopics.length > 0 && (
                          <ul>
                            {t.subtopics.map((sub, i) => (
                              <li key={i}>{sub}</li>
                            ))}
                          </ul>
                        )}
                      </li>
                    ))}
                  </ul>
                  {w.notes && <p>{w.notes}</p>}
                </section>
              ))}
            </div>
          )}
        </details>
      )}
      {loads.workspace.status === 'ready' && (
        <>
          <h2>Lesson notes</h2>
          <div className="staff-pickers">
            <label>
              Find lesson{' '}
              <input value={search} disabled={lessonState.busy} onChange={(e) => filterLessons(e.target.value)} placeholder="Class, subject or term" />
            </label>
            <label>
              Lesson{' '}
              <select disabled={lessonState.busy} value={pid} onChange={(e) => switchProject(e.target.value)}>
                <option value="">Select lesson</option>
                {matching.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Week{' '}
              <select disabled={lessonState.busy || !project} value={wid} onChange={(e) => switchWeek(e.target.value)}>
                <option value="">Select week</option>
                {project?.weeks.map((w, i) => (
                  <option key={w.id} value={w.id}>
                    Week {i + 1} — {w.title}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <DetailNotice label="weeks" request={index} />
          <DetailNotice label="lesson" request={lesson} />
          {project && week ? (
            <DeferredView label="lesson">
              <LessonBody
                key={JSON.stringify([project.id, week.id])}
                project={{ ...project, weeks: project.weeks.map((w) => (w.id === week.id ? week : w)) }}
                week={week}
                canEdit={canEdit}
                onStateChange={setLessonState}
                onSelectWeek={switchWeek}
              />
            </DeferredView>
          ) : !projects.length ? (
            <p>No lesson projects have been saved yet.</p>
          ) : project && !project.weeks.length ? (
            <p>No lesson weeks available.</p>
          ) : !pid ? (
            <p>Choose a lesson and week to open the note.</p>
          ) : null}
        </>
      )}
    </main>
  );
}
