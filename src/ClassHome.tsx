import LessonPackageImport,{type ImportResult} from './LessonPackageImport';
import {DeferredView} from './DeferredView';
import {readAcademicLibrary} from './academicStorage';
import {errorMessage,recheckAccess} from './studioApi';
import {SignInLink} from './useStudioLoads';
import {preferences} from './preferences';
import {lazy,useEffect,useState,useRef,type ReactNode} from 'react';
import ClassLessonExport from './ClassLessonExport';
import SubjectWorkspace from './SubjectWorkspace';
import type {ClassExportProject} from './classExportSelection';
import SchemeEditor from './SchemeEditor';
import AcademicLessons from './AcademicLessons';
import ClassManager from './ClassManager';
const CurriculumInstaller=lazy(()=>import('./CurriculumInstaller'));
const TopicRepair=lazy(()=>import('./TopicRepairPanel'));
import SessionManager from './SessionManager';
import CurriculumBackup from './CurriculumBackup';
import LegacyMigration,{type LegacyProject} from './LegacyMigration';
import SubjectManager from './SubjectManager';
const SubjectOverview=lazy(()=>import('./SubjectOverview'));
import TemplateManager from './TemplateManager';
import {getClasses,TERMS,type ClassId,type AcademicLibrary,type SchemeOfWork,type AcademicSubject,type Term} from './academic';

type Props={importReady:boolean;onLessonImported:(rows:ImportResult[])=>Promise<void>;onLoaded:(library:AcademicLibrary)=>void;connection:ReactNode;library:AcademicLibrary;selected:ClassId|null;onSelect:(id:ClassId)=>void;onBack:()=>void;onOpenLegacy:()=>void;legacyCount:number;onLibraryChange:(next:AcademicLibrary)=>void;saved:boolean;saveError:string;onGenerate:(scheme:SchemeOfWork,subject:AcademicSubject)=>void;onOpenScopedEditor:(classId:ClassId,subjectId:string,term:Term)=>void;lastLesson?:{id:string;name:string};onResumeLastLesson:()=>void;legacyProjects:(LegacyProject & ClassExportProject)[];storageReady:boolean;onOpenLesson:(id:string)=>void;onMigrate:(projectId:string,classId:ClassId,subjectId:string,term:Term,sessionId:string)=>Promise<boolean>};
type Area='classes'|'curriculum'|'settings'|'lessons-import';
const groups=['Nursery','Primary','Junior Secondary','Senior Secondary'];
export default function ClassHome({importReady,onLessonImported,onLoaded,connection,library,selected,onSelect,onBack,onOpenLegacy,legacyCount,onLibraryChange,saved,saveError,onGenerate,onOpenScopedEditor,lastLesson,onResumeLastLesson,legacyProjects,onMigrate,onOpenLesson,storageReady}:Props){
 const [importing,setImporting]=useState(false);
 const [management,setManagement]=useState<{retry:()=>void;error?:string}|null>(null);
 const preparing=useRef<AbortController|null>(null);
 useEffect(()=>()=>preparing.current?.abort(),[]);
 async function manage(open:()=>void,retry=false){
  if(preparing.current)return;
  if(!library.catalogue){open();return}
  if(!saved){setManagement({error:'Save the pending scheme change first.',retry:()=>setManagement(null)});return}
  const controller=preparing.current=new AbortController();
  const again=()=>void manage(open,true);
  setManagement({retry:again});
  try{
   if(retry)await recheckAccess();
   const full=await readAcademicLibrary(controller.signal);
   controller.signal.throwIfAborted();
   onLoaded(full);setManagement(null);open();
  }catch(e){if(!controller.signal.aborted)setManagement({error:errorMessage(e),retry:again})}
  finally{preparing.current=null}
 }
 const [area,setArea]=useState<Area>('classes');
 const [view,setView]=useState<'class'|'subject'>(()=>preferences.getItem('sowa-browse-view')==='subject'?'subject':'class');
 const switchView=(next:'class'|'subject')=>{setView(next);preferences.setItem('sowa-browse-view',next);setOpenedSubject(null);setOverviewSubject(null);onBack()};
 const [tool,setTool]=useState<'sessions'|'classes'|'backup'|'migration'|'templates'|'repair'|null>(null);
 const [openedSubject,setOpenedSubject]=useState<string|null>(null);
 const [editorTerm,setEditorTerm]=useState<Term>(()=>{const value=preferences.getItem('sowa-selected-term');return TERMS.includes(value as Term)?value as Term:'First Term'});
 const [overviewSubject,setOverviewSubject]=useState<string|null>(null);
 const [classQuery,setClassQuery]=useState('');
 const [curriculumFilter,setCurriculumFilter]=useState<{classId:string;subject:string}|null>(null);
 const classes=getClasses(library),session=library.sessions.find(s=>s.active)??library.sessions[0];
 const classInfo=classes.find(c=>c.id===selected);
 const chosenSubject=library.subjects.find(s=>s.id===openedSubject&&s.classId===selected&&s.active);
 const installed=selected?library.subjects.filter(s=>s.classId===selected&&s.active):[];
 const allStages=[...new Set([...groups,...classes.map(c=>c.stage)])];
 const go=(next:Area)=>{setArea(next);setTool(null);setOpenedSubject(null);setOverviewSubject(null);setCurriculumFilter(null);if(next!=='classes')onBack()};
 const viewCurriculum=(classId:string,subject:string)=>{setCurriculumFilter({classId,subject});setArea('curriculum');setTool(null);setOpenedSubject(null);onBack()};
 const enterClass=(id:ClassId)=>{setArea('classes');setOpenedSubject(null);setOverviewSubject(null);onSelect(id)};
 function openScheme(classId:ClassId,id:string,term:Term){
  void manage(()=>{
   onSelect(classId);
   setEditorTerm(term);
   setOverviewSubject(null);
   setOpenedSubject(id);
  });
 }
 const back=()=>{if(openedSubject){setOpenedSubject(null);return}if(overviewSubject){setOverviewSubject(null);return}onBack()};
 async function showImports(rows:ImportResult[]){
  await onLessonImported(rows);
  const first=rows[0];
  if(first&&rows.every(r=>r.term===first.term)){
   setEditorTerm(first.term);
   preferences.setItem('sowa-selected-term',first.term);
  }
  if(first&&rows.every(r=>r.classId===first.classId)&&classes.some(c=>c.id===first.classId)){
   onSelect(first.classId as ClassId);
   setView('class');preferences.setItem('sowa-browse-view','class');
  }
 }

 const classSchemeSummary=(id:string)=>{const rows=library.schemes.filter(s=>s.classId===id&&s.sessionId===session?.id);return {schemes:rows.length,topics:rows.reduce((n,s)=>n+(s.topicCount??s.weeks.reduce((m,w)=>m+w.topics.length,0)),0)}};
 return <div className="academic-home academic-studio">
  <header className="studio-topbar"><div className="studio-logo"><img className="studio-mark-logo" src="/assets/sowa-logo.png" alt="Seat of Wisdom Academy logo"/><div><strong>SOWA Lessons</strong><small>Curriculum &amp; Publishing Studio</small></div></div><div className="studio-topbar-right"><span>{session?.label??'No session'}</span><span className="academic-save-status" role="status">{saveError?'Save error':saved?(storageReady?'Saved to server':'Curriculum connected'):'Saving…'}</span></div></header>
  {connection}
  {management&&<div className="studio-recovery" role={management.error?'alert':'status'}>
   {management.error?<><p>{management.error}</p><SignInLink/><button onClick={management.retry}>Retry curriculum tools</button>
    <button onClick={()=>setManagement(null)}>Dismiss</button></>:<p>Loading curriculum tools…</p>}
  </div>}
  <DeferredView label="curriculum tools">
  <nav className="studio-main-nav" inert={importing||!!preparing.current} aria-label="Main navigation">
   <button type="button" className={area==='classes'?'active':''} onClick={()=>go('classes')}>Classes &amp; Subjects</button>
   <button type="button" className={area==='lessons-import'?'active':''} onClick={()=>go('lessons-import')}>Import Lesson Notes</button>
   <button type="button" className={area==='curriculum'?'active':''} onClick={()=>manage(()=>go('curriculum'))}>Curriculum Import</button>
   <button type="button" className={area==='settings'?'active':''} onClick={()=>go('settings')}>Settings &amp; Tools</button>
  </nav>
  {area==='classes'&&<div className="class-export-select" role="group" aria-label="Browse classes and subjects"><button type="button" aria-pressed={view==='class'} className={view==='class'?'active':''} onClick={()=>switchView('class')}>By class</button><button type="button" aria-pressed={view==='subject'} className={view==='subject'?'active':''} onClick={()=>switchView('subject')}>By subject</button></div>}
  {area==='lessons-import'?<LessonPackageImport ready={importReady} onImported={showImports} onOpen={onOpenLesson} onBusy={setImporting}/>:area==='settings'?<section className="studio-settings"><div className="academic-intro"><h1>Settings &amp; Tools</h1><p>Manage academic sessions, classes, backups and legacy lesson notes.</p></div><div className="studio-tool-grid">
   <button type="button" onClick={()=>manage(()=>setTool('sessions'))}>Academic Sessions<small>Select or create a school year</small></button>
   <button type="button" onClick={()=>manage(()=>setTool('classes'))}>Manage Classes<small>Rename, reorder, add or hide classes</small></button>
   <button type="button" onClick={()=>manage(()=>setTool('backup'))}>Backups &amp; Recovery<small>Protect or restore curriculum</small></button>
   <button type="button" onClick={()=>setTool('templates')}>Lesson Templates<small>Create and manage reusable lesson-note layouts</small></button>
   <button type="button" disabled={!storageReady} onClick={()=>setTool('migration')}>Migrate Old Lessons<small>Organize lessons made previously</small></button>
   <button type="button" onClick={()=>manage(()=>setTool('repair'))}>Curriculum Maintenance<small>Optional topic text corrections</small></button>
   <button type="button" disabled={!storageReady} onClick={onOpenLegacy}>Open Legacy Editor<small>{storageReady?legacyCount+' saved projects':'Requires lesson notes'}</small></button>
  </div>
   {tool==='sessions'&&<SessionManager library={library} onChange={onLibraryChange} classId={selected}/>}
   {tool==='classes'&&<ClassManager library={library} onChange={onLibraryChange}/>}
   {tool==='backup'&&<CurriculumBackup library={library} onChange={onLibraryChange} legacyCount={storageReady?legacyCount:undefined}/>}
   {tool==='templates'&&<TemplateManager/>}
   {tool==='repair'&&<TopicRepair library={library} onChange={onLibraryChange}/>} 
   {tool==='migration'&&<LegacyMigration projects={legacyProjects} library={library} onMigrate={onMigrate}/>}
  </section>:area==='curriculum'?<><div className="academic-intro"><span className="studio-eyebrow">IMPORT &amp; LIBRARY</span><h1>Bring schemes into the Studio</h1><p>The bundled curriculum is already available in Classes & Subjects. Upload additional schemes only when needed; structurally valid records are added automatically without replacing existing schemes.</p></div><CurriculumInstaller library={library} onChange={onLibraryChange} initialClassId={curriculumFilter?.classId} initialSubject={curriculumFilter?.subject}/></>:view==='subject'&&!chosenSubject?<SubjectWorkspace onScheme={openScheme} library={library} projects={legacyProjects} term={editorTerm} onTerm={term=>{setEditorTerm(term);preferences.setItem('sowa-selected-term',term)}} storageReady={storageReady} onOpen={onOpenScopedEditor}/>:!selected?<><div className="academic-intro"><span className="studio-eyebrow">ACADEMIC WORKSPACE</span><h1>Classes &amp; Subjects</h1><p>Choose a class to see available subjects, schemes of work and lesson notes.</p></div>
   <div className="studio-overview"><div><strong>{classes.filter(c=>c.active).length}</strong><span>Active classes</span></div><div><strong>{library.schemes.filter(s=>s.sessionId===session?.id).length}</strong><span>Term schemes in {session?.label??'active session'}</span></div><div><strong>{library.subjects.filter(s=>s.active).length}</strong><span>Available subjects</span></div></div>
   <label className="studio-class-search">Find a class<input type="search" value={classQuery} onChange={e=>setClassQuery(e.target.value)} placeholder="Search classes…"/></label>{lastLesson&&<button type="button" className="resume-lesson" onClick={onResumeLastLesson}><span>Continue where you left off</span><strong>{lastLesson.name}</strong><small>Open the last lesson note you were editing</small></button>}
   {allStages.map(group=>{const visible=classes.filter(c=>c.stage===group&&c.active&&c.name.toLowerCase().includes(classQuery.trim().toLowerCase()));return visible.length?<section className="class-group" key={group}><h2>{group}</h2><div className="class-card-grid">{visible.map(c=>{const summary=classSchemeSummary(c.id);return <button type="button" key={c.id} className="academic-class-card" onClick={()=>enterClass(c.id)}><span>{c.name}</span><small>{summary.schemes} term schemes · {summary.topics} topics</small></button>})}</div></section>:null})}
  </>:<><button type="button" className="academic-back" onClick={back}>{(openedSubject||overviewSubject)?'← Back to subjects':'← All classes'}</button><div className="academic-intro"><span className="studio-eyebrow">{classInfo?.stage??'CLASS'}</span><h1>{classInfo?.name}</h1><p>{session?.label??'Academic session'} · {installed.length} active subjects</p></div>
   {overviewSubject&&!chosenSubject?<SubjectOverview storageReady={storageReady} classId={classInfo?.id??''} subjectName={overviewSubject} library={library} lessons={legacyProjects} onOpenLesson={onOpenLesson} onGenerate={onGenerate} onEdit={(id,term)=>openScheme(selected,id,term)} onBrowse={name=>manage(()=>viewCurriculum(classInfo?.id??'',name))}/>:chosenSubject?<><SchemeEditor storageReady={storageReady} key={chosenSubject.id+'-'+editorTerm} initialTerm={editorTerm} library={library} subject={chosenSubject} onGenerate={onGenerate} onChange={onLibraryChange} onBack={()=>setOpenedSubject(null)}/>{storageReady&&<AcademicLessons library={library} classId={chosenSubject.classId} subjectId={chosenSubject.id} lessons={legacyProjects} onOpen={onOpenLesson}/>}</>:<>
   {classInfo&&<ClassLessonExport key={classInfo.id} library={library} classId={classInfo.id} className={classInfo.name} projects={legacyProjects} initialTerm={editorTerm} storageReady={storageReady}/>}
   <section className="class-group"><h2>Subjects in this class</h2><p className="studio-hint">Choose a term, then open the scheme of work or lesson notes for a subject.</p><label className="editor-term-select">Term <select value={editorTerm} onChange={e=>{const value=e.target.value as Term;setEditorTerm(value);preferences.setItem('sowa-selected-term',value)}}>{TERMS.map(t=><option key={t}>{t}</option>)}</select></label>
   {classInfo&&<SubjectManager onManage={open=>open()} key={classInfo.id} library={library} classId={classInfo.id} onChange={onLibraryChange} bundledNames={[]} canOpen={storageReady} onOpen={id=>onOpenScopedEditor(classInfo.id,id,editorTerm)} onScheme={id=>openScheme(classInfo.id,id,editorTerm)} onBrowse={setOverviewSubject}/>}
   </section>
   </>}
  </>}
  </DeferredView>
 </div>
}
