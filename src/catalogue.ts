import { validateAcademicLibrary, type AcademicLibrary, type SchemeOfWork } from './academic';
import { adoptWorkspace, validateWorkspace, type StoredData } from './offlineStorage';
import { readServer } from './serverStorage';
import { invalidData, studioRequest, StudioError } from './studioApi';
import type { ClassExportProject, SubjectExportGroup } from './classExportSelection';
import {exportSchemeHeader,schemeRows,snapshotRows} from './exportScheme';
import type { Revision } from './EditorFormatting';

export type WeekReference = { deferredWeek?: string; started?: boolean };
export type ProjectReference = { weekCount?: number };
const encoded = encodeURIComponent;
const pathFor = (id: string) => '/api/lessons/' + encoded(id);
const count = (v: unknown) => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;

export async function readCurriculumIndex(signal: AbortSignal) {
  const data = await readServer<AcademicLibrary>(
    'curriculum',
    signal,
    (library) => {
      if (library === null)
        throw new StudioError('missing', 'The school curriculum has not been set up. Contact the administrator.');
      if (
        !Array.isArray(library.schemes) ||
        library.schemes.some((s) => !s || !count(s.weekCount) || !count(s.topicCount))
      )
        throw invalidData(['Invalid scheme directory.']);
      library.catalogue = true;
      library.schemes = library.schemes.map((s) => ({ ...s, weeks: [] }));
      const issues = validateAcademicLibrary(library);
      if (issues.length) throw invalidData(issues);
    },
    'catalogue',
  );
  return data!;
}

export async function readWorkspaceIndex<T>(signal: AbortSignal): Promise<StoredData<T>> {
  const data = await readServer<StoredData<T>>(
    'workspace',
    signal,
    (workspace) => {
      if (workspace === null) return;
      if (!Array.isArray(workspace.projects) || workspace.projects.some((p: any) => !p || !count(p.weekCount)))
        throw invalidData(['Invalid lesson directory.']);
      workspace.projects = workspace.projects.map((p) => ({ ...p, weeks: [] }));
      validateWorkspace(workspace);
    },
    'catalogue',
  );
  signal.throwIfAborted();
  return adoptWorkspace(data);
}

function detail<T>(path: string, signal: AbortSignal | undefined, decode: (value: any) => T, timeout = 45000) {
  return studioRequest(path, { signal }, timeout, (response) => {
    if (!Number.isSafeInteger(response?.revision) || response.revision < 1 || !response.value) throw invalidData();
    return decode(response.value);
  });
}

export function readScheme(header: SchemeOfWork, library: AcademicLibrary, signal?: AbortSignal) {
  if (header.weekCount === undefined) return Promise.resolve(header);
  return detail<SchemeOfWork>('/api/schemes/' + encoded(header.id), signal, (s) => {
    const issues = validateAcademicLibrary({ ...library, schemes: [s] });
    if (
      issues.length ||
      s.id !== header.id ||
      s.classId !== header.classId ||
      s.subjectId !== header.subjectId ||
      s.sessionId !== header.sessionId ||
      s.term !== header.term ||
      s.weekCount !== undefined
    )
      throw invalidData(issues);
    return s;
  });
}

export function readProject<T extends ClassExportProject>(
  id: string,
  signal?: AbortSignal,
  mode: 'index' | 'full' | 'export' = 'index',
) {
  return detail<T>(pathFor(id) + (mode === 'index' ? '' : '/' + mode), signal, (p) => {
    if (p.id !== id || !Array.isArray(p.weeks) || p.weekCount !== undefined) throw invalidData();
    if (mode === 'index')
      p.weeks = p.weeks.map((w: any) => {
        if (!w || typeof w.deferredWeek !== 'string' || !w.deferredWeek || typeof w.started !== 'boolean')
          throw invalidData();
        return { ...w, content: '' };
      });
    validateWorkspace({ projects: [p], selected: id, updatedAt: '' });
    return p;
  });
}
export function readLesson<T extends { id: string; title: string; content: string }>(
  id: string,
  weekId: string,
  signal?: AbortSignal,
) {
  return detail<T>(pathFor(id) + '/weeks/' + encoded(weekId), signal, (w) => {
    if (w.id !== weekId || w.deferredWeek !== undefined || typeof w.title !== 'string' || typeof w.content !== 'string')
      throw invalidData();
    if (w.revisions !== undefined) {
      if (
        !Array.isArray(w.revisions) ||
        w.revisions.some((r: any) => typeof r?.at !== 'string' || typeof r.deferredRevision !== 'string')
      )
        throw invalidData();
      w.revisions = w.revisions.map((r: Revision) => ({ ...r, content: '' }));
    }
    return w;
  });
}

// Cache only against the directory's content digest. Edited local weeks are
// never replaced by a prefetched response.
const lessonCache = new Map<string, { id:string; title:string; content:string }>();
const lessonRequests = new Map<string, Promise<{ id:string; title:string; content:string }>>();
function waitForLesson<T>(request:Promise<T>,signal?:AbortSignal):Promise<T>{
  if(!signal)return request;
  signal.throwIfAborted();
  return new Promise((resolve,reject)=>{
    const abort=()=>reject(signal.reason);
    signal.addEventListener('abort',abort,{once:true});
    request.then(resolve,reject).finally(()=>signal.removeEventListener('abort',abort));
  });
}
export function cachedLesson<T extends { id:string; title:string; content:string }>(
  projectId:string, weekId:string, digest:string, signal?:AbortSignal,
):Promise<T> {
  const key=JSON.stringify([projectId,weekId,digest]);
  const cached=lessonCache.get(key);
  if(cached){
    signal?.throwIfAborted();
    lessonCache.delete(key);lessonCache.set(key,cached);
    return Promise.resolve(cached as T);
  }
  let request=lessonRequests.get(key);
  if(!request){
    request=readLesson<T>(projectId,weekId).then(lesson=>{
      lessonCache.set(key,lesson);
      while(lessonCache.size>8||[...lessonCache.values()].reduce((n,w)=>n+w.content.length,0)>12000000)
        lessonCache.delete(lessonCache.keys().next().value!);
      return lesson;
    }).finally(()=>lessonRequests.delete(key));
    lessonRequests.set(key,request);
  }
  return waitForLesson(request as Promise<T>,signal);
}
export function projectHeader<T extends ClassExportProject>(p: T) {
  const { id, name, className, subject, term, sessionId, classId, subjectId, sourceSchemeId } = p;
  return {
    id,
    name,
    className,
    subject,
    term,
    sessionId,
    classId,
    subjectId,
    sourceSchemeId,
    weekCount: p.weeks.length,
    weeks: [],
  };
}

export function readHistory(id: string, weekId: string, signal?: AbortSignal) {
  return detail<Revision[]>(pathFor(id) + '/weeks/' + encoded(weekId) + '/history', signal, (w) => {
    if (
      w.id !== weekId ||
      !Array.isArray(w.revisions) ||
      w.revisions.some((r: any) => typeof r?.at !== 'string' || typeof r?.content !== 'string')
    )
      throw invalidData();
    return w.revisions;
  });
}

// Load only the checked weeks. Keep original numbering and unsaved local edits.
// Serial reads bound peak traffic on the shared VPS. Never mutate the save baseline.
export async function prepareWeeks<T extends ClassExportProject>(
  project: T,
  ids: string[],
  progress?: (s: string) => void,
  signal?: AbortSignal,
): Promise<T> {
  const pending = project.weeks.filter((w) => ids.includes(w.id) && w.deferredWeek);
  if (!pending.length) return project;
  const weeks = project.weeks.slice();
  for (const [i, w] of pending.entries()) {
    progress?.('Loading week ' + (i + 1) + ' of ' + pending.length + '…');
    weeks[weeks.indexOf(w)] = await readLesson(project.id, w.id, signal);
  }
  return { ...project, weeks };
}
// Hydrate the current curriculum scheme separately; never modify the stored
// lesson, revision history, or original imported PDF bytes during export.
export async function prepareProjectScheme<T extends ClassExportProject>(
  project:T, library?:AcademicLibrary, loadedScheme?:SchemeOfWork,
  cache=new Map<string,Promise<SchemeOfWork>>(),
):Promise<T>{
  const header=library&&exportSchemeHeader(project,library);
  let rows=snapshotRows(project.schemeSnapshot);
  if(header&&library){
    let request=cache.get(header.id);
    if(!request){
      request=loadedScheme?.id===header.id&&loadedScheme.weekCount===undefined
        ? Promise.resolve(loadedScheme):readScheme(header,library);
      cache.set(header.id,request);
    }
    const current=schemeRows(await request);
    if(current.length)rows=current;
  }
  return {...project,schemeSnapshot:rows};
}

export async function prepareGroups(groups: SubjectExportGroup[], progress: (s: string) => void,library?:AcademicLibrary) {
  const selected = groups.flatMap(g => g.projects);
  const loaded = new Map<string, ClassExportProject>();
  // One request and one database scan for up to three subjects, rather than
  // downloading the entire workspace or firing many large responses at once.
  for (let i = 0; i < selected.length; i += 3) {
    const batch = selected.slice(i, i + 3);
    const ids = batch.map(p => p.id);
    progress('Loading lesson documents ' + (i + 1) + '–' + (i + batch.length) + ' of ' + selected.length + '…');
    const full = ids.length === 1
      ? [await readProject<ClassExportProject>(ids[0], undefined, 'export')]
      : await detail<ClassExportProject[]>('/api/lessons/export-batch?' + new URLSearchParams(ids.map(id => ['ids', id])), undefined, (value) => {
        if (!Array.isArray(value) || value.length !== ids.length) throw invalidData();
        for (const [j, p] of value.entries()) {
          if (!p || p.id !== ids[j] || !Array.isArray(p.weeks) || p.weekCount !== undefined) throw invalidData();
          validateWorkspace({ projects: [p], selected: p.id, updatedAt: '' });
        }
        return value;
      }, 90000);
    for (const [j, p] of batch.entries()) {
      const item = full[j];
      if (!item.weeks.length || item.weeks.length !== (p.weekCount ?? p.weeks.length) ||
          p.term !== item.term || p.classId !== item.classId ||
          p.subjectId !== item.subjectId || p.sessionId !== item.sessionId || p.sourceSchemeId !== item.sourceSchemeId)
        throw Error('A selected lesson has changed. Refresh the list before downloading.');
      loaded.set(p.id, item);
    }
  }
  if(library){
    const cache=new Map<string,Promise<SchemeOfWork>>();
    for(let i=0;i<selected.length;i+=3){
      const batch=selected.slice(i,i+3);
      progress('Loading schemes of work '+(i+1)+'–'+(i+batch.length)+' of '+selected.length+'…');
      await Promise.all(batch.map(async p=>loaded.set(p.id,await prepareProjectScheme(loaded.get(p.id)!,library,undefined,cache))));
    }
  }
  progress('Lesson documents loaded. Preparing export…');
  return groups.map(group => {
    const seen=new Set<string>();
    return {...group,projects:group.projects.map(p=>{
      const item=loaded.get(p.id)!;
      // If a subject has several saved documents linked to the same current
      // scheme, print its scheme once before the first set of lesson notes.
      const header=library&&exportSchemeHeader(item,library);
      if(!header||!item.schemeSnapshot?.length)return item;
      if(seen.has(header.id))return {...item,schemeSnapshot:undefined};
      seen.add(header.id);return item;
    })};
  });
}
