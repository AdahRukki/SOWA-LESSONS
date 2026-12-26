import {DeferredView} from './DeferredView';
import {preferences} from './preferences';
import {AuthGate} from './AuthGate';
import PhysicsQuestions from './PhysicsQuestions';
import {StudioSkeleton} from './StudioSkeleton';
import React,{useEffect,useRef,useState,useMemo} from 'react';
import {createRoot} from 'react-dom/client';
import {lessonHeading,lessonContext} from './paperLayout';
import {WeekPdfButton} from './WeekPdfButton';
import './editorDesk.css';
import {BookOpen,Plus,Trash2,Download,ImagePlus,Save,Wifi,WifiOff,Table2,ArrowUp,ArrowDown,Undo2,Redo2,Maximize2,Minimize2} from 'lucide-react';
import './style.css';
import './mobileStudio.css';
import TeacherGuide,{newPlan,type LessonPlan} from './TeacherGuide';
import ChatGPTBridge from './ChatGPTBridge';
import IllustrationLibrary,{type Illustration} from './IllustrationLibrary';
import {DocumentSettings,PrintableDocument,DEFAULT_SETTINGS,type PageSettings} from './DocumentSettings';
import {adoptWorkspace,restoreChanges,writeOffline,workspaceDraft,pendingChanges,validateWorkspace,type StoredData} from './offlineStorage';
import {DraftWarning,PreviousDrafts,downloadJson,readDrafts,useDraft,type CurriculumDraft} from './recovery';
import {useStudioLoads,LoadNotice,SignInLink} from './useStudioLoads';
import {errorMessage,recheckAccess} from './studioApi';
import ClassHome from './ClassHome';
import {type ClassId,type AcademicLibrary,type SchemeOfWork,type AcademicSubject,type Term,getClasses,classById} from './academic';
import {documentFromScheme} from './schemeGeneration';
import CoveragePanel from './CoveragePanel';
import SchemeReference from './SchemeReference';
import LessonTemplatePicker from './LessonTemplatePicker';
import {checkSchemeCoverage} from './schemeCoverage';
import {writeAcademicLibrary} from './academicStorage';
import {addRevision,type Revision} from './revisions';
import type {Editor} from '@tiptap/react';
import {readCurriculumIndex,readWorkspaceIndex,readProject,cachedLesson,readScheme,projectHeader,type WeekReference,type ProjectReference} from './catalogue';
import {useDetail,DetailNotice} from './useDetail';
import {LessonPreview,type Preview} from './LessonPreview';
import {lessonScope} from './lessonScope';
import type {ImportResult} from './LessonPackageImport';
const LessonRuntime=React.lazy(()=>import('./LessonRuntime'));
const PagedEditor=React.lazy(()=>import('./PagedEditor'));
const ImageLayoutControls=React.lazy(()=>import('./ImageLayoutControls'));
const EditorToolbar=React.lazy(()=>import('./EditorToolbar'));
type Week=WeekReference & {id:string;title:string;content:string;revisions?:Revision[];plan?:LessonPlan;illustrations?:Illustration[];sourceWeekId?:string;sourceSchemeId?:string};
type Project=ProjectReference & {id:string;name:string;className:string;subject:string;term:string;weeks:Week[];sessionId?:string;classId?:ClassId;subjectId?:string;sourceSchemeId?:string;schemeSnapshot?:{week:number;topic:string;content:string}[]};
const selectedKey='sowa-lessons-module3-selected';
const weekKey=(projectId:string)=>'sowa-lessons-last-week-'+projectId;
const uid=()=>crypto.randomUUID();
function collectHeadings(editor:Editor){const items:{level:number;text:string;pos:number}[]=[];editor.state.doc.descendants((node,pos)=>{if(node.type.name==='heading')items.push({level:node.attrs.level,text:node.textContent,pos})});return items}
function nextBoundary(h:{level:number;pos:number}[],i:number,size:number){for(let j=i+1;j<h.length;j++)if(h[j].level<=h[i].level)return h[j].pos;return size}
function App(){
 const [preview,setPreview]=useState<Preview|null>(null);
 const [restoring,setRestoring]=useState(false);
 const [projects,setProjects]=useState<Project[]>([]);
 const [academicView,setAcademicView]=useState(true);
 const [editorScope,setEditorScope]=useState(false);
 const [selectedClass,setSelectedClass]=useState<ClassId|null>(null);
 const [academicLibrary,setAcademicLibrary]=useState<AcademicLibrary|null>(null);
 const [academicError,setAcademicError]=useState('');
 const [retryingCurriculum,setRetryingCurriculum]=useState(false);
 const [retryingLessons,setRetryingLessons]=useState(false);
 const [academicDirty,setAcademicDirty]=useState(false);
 const academicWriteQueue=useRef<Promise<void>>(Promise.resolve());
 const academicRevision=useRef(0);
 const [academicSaved,setAcademicSaved]=useState(true);
 const [pid,setPid]=useState(()=>preferences.getItem(selectedKey)||'');
 const [wid,setWid]=useState('week-1');
 const [online,setOnline]=useState(navigator.onLine);
 const [saved,setSaved]=useState(true);
 const projectWriteQueue=useRef<Promise<void>>(Promise.resolve());
 const projectRevision=useRef(0);
 const persistedProjects=useRef<Project[]|null>(null);
 const saveBlocked=useRef(false);
 const [submitted,setSubmitted]=useState<Project[]|null>(null);
 const [storageError,setStorageError]=useState('');
 const loads=useStudioLoads<Project>(setAcademicLibrary,data=>{
  persistedProjects.current=data.projects;
  setProjects(data.projects);
  const active=data.projects.find(p=>p.id===pid)??data.projects.find(p=>p.id===data.selected)??data.projects[0];
  setPid(active?.id??'');
  const remembered=active?preferences.getItem(weekKey(active.id)):null;
  setWid(active?.weeks.some(w=>w.id===remembered)?remembered!:active?.weeks[0]?.id??'');
 });
 const storageReady=loads.workspace.status==='ready';
 const lessonDraft=useMemo(()=>storageReady&&projects!==persistedProjects.current?
  workspaceDraft({projects,selected:pid,updatedAt:new Date().toISOString()},submitted):null,[projects,storageReady,pid,submitted,saved]);
 const curriculumDraft=useMemo<CurriculumDraft|null>(()=>academicDirty&&academicLibrary?
  {format:'sowa-academic-library-v1',library:academicLibrary,updatedAt:new Date().toISOString()}:null,[academicDirty,academicLibrary]);
 const lessonDraftState=useDraft('lessons',lessonDraft);
 const curriculumDraftState=useDraft('curriculum',curriculumDraft);
 const [search,setSearch]=useState('');
 const [showGuide,setShowGuide]=useState(false);
 const [showAI,setShowAI]=useState(false);
 const [showIllustrations,setShowIllustrations]=useState(false);
 const [showFormatting,setShowFormatting]=useState(false);
 const [formatSettings,setFormatSettings]=useState<PageSettings>(DEFAULT_SETTINGS);
 const [printSnapshot,setPrintSnapshot]=useState<{project:Project;ids:string[]}|null>(null);
 useEffect(()=>{const clear=()=>setPrintSnapshot(null);window.addEventListener('afterprint',clear);return()=>window.removeEventListener('afterprint',clear)},[]);
 const [dragWeek,setDragWeek]=useState<string|null>(null);
 const [deletedWeek,setDeletedWeek]=useState<{projectId:string;week:Week;index:number}|null>(null);
 const [editingTopic,setEditingTopic]=useState<number|null>(null);
 const [topicTitle,setTopicTitle]=useState('');
 const [headings,setHeadings]=useState<{level:number;text:string;pos:number}[]>([]);
 const imageInput=useRef<HTMLInputElement>(null);
 const writingStage=useRef<HTMLDivElement>(null);
 const nativeFocus=useRef(false);
 const [focusMode,setFocusMode]=useState(false);
 const [navOpen,setNavOpen]=useState(false);
 const [outlineOpen,setOutlineOpen]=useState(()=>window.matchMedia('(min-width:1200px)').matches);
 useEffect(()=>{
  const wide=window.matchMedia('(min-width:1200px)');
  const adapt=()=>{setNavOpen(false);setOutlineOpen(wide.matches)};
  wide.addEventListener('change',adapt);
  return()=>wide.removeEventListener('change',adapt);
 },[]);
 function enterFocus(){setFocusMode(true)}
 async function enterNativeFocus(){
  const stage=writingStage.current;if(!stage?.requestFullscreen||document.fullscreenElement)return;
  try{await stage.requestFullscreen();nativeFocus.current=document.fullscreenElement===stage}catch{}
 }
 async function leaveFocus(){
  if(document.fullscreenElement===writingStage.current){
   try{await document.exitFullscreen()}catch{return}
  }
  nativeFocus.current=false;setFocusMode(false);
 }
 useEffect(()=>{
  function changed(){
   if(document.fullscreenElement===writingStage.current&&writingStage.current){nativeFocus.current=true;return}
   if(nativeFocus.current){nativeFocus.current=false}
  }
  document.addEventListener('fullscreenchange',changed);
  return()=>document.removeEventListener('fullscreenchange',changed);
 },[]);
 useEffect(()=>{
  if(!focusMode)return;
  const previousOverflow=document.body.style.overflow;document.body.style.overflow='hidden';
  function onKey(event:KeyboardEvent){if(event.key==='Escape'&&!document.fullscreenElement){setFocusMode(false);event.preventDefault()}}
  window.addEventListener('keydown',onKey);
  return()=>{document.body.style.overflow=previousOverflow;window.removeEventListener('keydown',onKey)};
 },[focusMode]);
 useEffect(()=>{if(academicView||!storageReady){if(document.fullscreenElement===writingStage.current&&writingStage.current)void document.exitFullscreen().catch(()=>undefined);nativeFocus.current=false;setFocusMode(false)}},[academicView,storageReady]);
 const selectionRef=useRef({pid:'',wid:''});
 const projectsRef=useRef(projects);
 const academicLibraryRef=useRef(academicLibrary);
 const project=projects.find(p=>p.id===pid)??(editorScope?undefined:projects[0]);
 const week=project?.weeks.find(w=>w.id===wid)??project?.weeks[0];
 const needsLesson=!academicView&&!preview&&project&&(project.weekCount!==undefined||!!week?.deferredWeek);
 const clean=projects===persistedProjects.current;
 // Release embedded images and lesson text on returning to the dashboard.
 // Keep the local edit and its recovery draft intact until a save is confirmed.
 useEffect(()=>{
  if(!academicView||!clean||!projects.some(p=>p.weekCount===undefined))return;
  const directory=projects.map(p=>p.weekCount===undefined?projectHeader(p):p);
  adoptWorkspace({projects:directory,selected:pid,updatedAt:''});
  persistedProjects.current=directory;
  setProjects(directory);setWid('');setDeletedWeek(null);
 },[academicView,clean,projects,pid]);
 const selection=useDetail(needsLesson&&clean?JSON.stringify([project.id,project.weekCount!==undefined,wid]):null,async signal=>{
  if(!project)throw Error('Select a lesson before loading a week.');
  if(project.weekCount!==undefined){
   const next=await readProject<Project>(project.id,signal);
   const requested=wid||preferences.getItem(weekKey(next.id));
   const active=next.weeks.find(w=>w.id===requested)??next.weeks[0];
   return {next,weekId:active?.id??''};
  }
  if(!week)throw Error('Select a week to continue.');
  const loaded=await cachedLesson<Week>(project.id,week.id,week.deferredWeek!,signal);
  return {next:{...project,weeks:project.weeks.map(w=>w.id===loaded.id?loaded:w)},weekId:loaded.id};
 });
 useEffect(()=>{
  if(!selection.data||!needsLesson||!clean)return;
  const {next,weekId}=selection.data;
  const hydrated=projects.map(p=>p.id===next.id?next:p.weekCount===undefined?projectHeader(p):p);
  // A read changes both sides of the diff together. Never acknowledge a dirty edit here.
  adoptWorkspace({projects:hydrated,selected:next.id,updatedAt:''});
  persistedProjects.current=hydrated;
  setProjects(hydrated);setWid(weekId);setSaved(true);
 },[selection.data,clean,needsLesson,projects]);
 // Warm the next week while the current lesson is being read. A failed
 // prefetch is harmless and the normal navigation request can still retry.
 useEffect(()=>{
  if(academicView||preview||!project||!week||!clean||needsLesson)return;
  const next=project.weeks[project.weeks.findIndex(w=>w.id===week.id)+1];
  if(!next?.deferredWeek)return;
  const controller=new AbortController();
  const timer=setTimeout(()=>{
   void cachedLesson(project.id,next.id,next.deferredWeek!,controller.signal).catch(()=>undefined);
  },300);
  return()=>{clearTimeout(timer);controller.abort()};
 },[academicView,preview,project?.id,week?.id,clean,needsLesson]);
 const header=academicLibrary?.schemes.find(s=>s.id===project?.sourceSchemeId);
 const schemeDetail=useDetail(!academicView&&!preview&&header?.weekCount!==undefined?header.id:null,
  signal=>readScheme(header!,academicLibrary!,signal));
 const linkedScheme=header?.weekCount===undefined?header:schemeDetail.data;
 const linkedTopicCount=linkedScheme?.weeks.reduce((count,w)=>count+w.topics.length,0)??0;
 const scopedSubjects=editorScope&&project?.classId?academicLibrary?.subjects.filter(s=>s.classId===project.classId&&s.active).sort((a,b)=>a.order-b.order)??[]:[];
 const scopedSubjectIndex=scopedSubjects.findIndex(s=>s.id===project?.subjectId);
 projectsRef.current=projects;academicLibraryRef.current=academicLibrary;
 useEffect(()=>{setPrintSnapshot(null);setEditingTopic(null)},[project?.id,week?.id]);
 selectionRef.current={pid:project?.id??'',wid:week?.id??''};
 const [activeEditor,setActiveEditor]=useState<{key:string;editor:Editor}|null>(null);
 const editorKey=JSON.stringify([project?.id,week?.id]);
 const editor=activeEditor?.key===editorKey?activeEditor.editor:null;
 const editorReady=React.useCallback((instance:Editor|null)=>{
  setActiveEditor(instance?{key:editorKey,editor:instance}:null);
  setHeadings(instance?collectHeadings(instance):[]);
 },[editorKey]);
 function onEditorUpdate(editor:Editor){
  if(editor.isDestroyed||week?.deferredWeek||project?.weekCount!==undefined)return;
  setHeadings(collectHeadings(editor));const html=editor.getHTML(),projectId=selectionRef.current.pid,weekId=selectionRef.current.wid;const currentProject=projectsRef.current.find(p=>p.id===projectId);const currentWeek=currentProject?.weeks.find(w=>w.id===weekId);const topicTitles:string[]=[];editor.state.doc.descendants(node=>{if(node.type.name==='heading'&&node.attrs.level===2)topicTitles.push(node.textContent.trim())});
  if(currentProject&&currentWeek&&currentWeek.content!==html){const priorHeadings=Array.from(new DOMParser().parseFromString(currentWeek.content,'text/html').querySelectorAll('h2')).map(node=>node.textContent?.trim()??'');const headingsChanged=priorHeadings.length!==topicTitles.length||priorHeadings.some((title,i)=>title!==topicTitles[i]);const oldRows=currentProject.schemeSnapshot?.filter(row=>row.week===(currentProject.weeks.findIndex(w=>w.id===weekId)+1))??[];const otherRows=currentProject.schemeSnapshot?.filter(row=>row.week!==(currentProject.weeks.findIndex(w=>w.id===weekId)+1))??[];const snapshot=headingsChanged&&currentProject.schemeSnapshot?[...otherRows,...topicTitles.filter(Boolean).map((topic,i)=>({week:currentProject.weeks.findIndex(w=>w.id===weekId)+1,topic,content:oldRows[i]?.content??''}))]:currentProject.schemeSnapshot;const updatedProject={...currentProject,schemeSnapshot:snapshot,weeks:currentProject.weeks.map(w=>w.id===weekId?{...w,content:html,revisions:!w.revisions?.length||Date.now()-Date.parse(w.revisions[0].at)>300000?addRevision(w.revisions,w.content):w.revisions}:w)};projectsRef.current=projectsRef.current.map(p=>p.id===projectId?updatedProject:p);setProjects(prev=>prev.map(p=>p.id===projectId?updatedProject:p));
   const library=academicLibraryRef.current;const scheme=linkedScheme;const schemeWeek=scheme?.weeks.find(w=>w.id===currentWeek.sourceWeekId);if(headingsChanged&&library&&scheme&&schemeWeek&&!topicTitles.some(title=>!title)){const existing=schemeWeek.topics;const same=existing.length===topicTitles.length&&existing.every((topic,i)=>topic.title===topicTitles[i]&&topic.order===i+1);if(!same){const used=new Set<string>();const topics=topicTitles.map((title,i)=>{const previous=existing.find(item=>item.title===title&&!used.has(item.id))??existing[i];if(previous){used.add(previous.id);return {...previous,title,order:i+1}}return {id:uid(),title,subtopics:[],learningObjectives:[],contentOutline:[],activities:[],resources:[],order:i+1}});const next={...library,schemes:library.schemes.map(item=>item.id===scheme.id?{...scheme,status:'approved' as const,approvedAt:new Date().toISOString(),updatedAt:new Date().toISOString(),weeks:scheme.weeks.map(w=>w.id===schemeWeek.id?{...w,topics}:w)}:item)};academicLibraryRef.current=next;academicRevision.current+=1;setAcademicLibrary(next);setAcademicDirty(true);setAcademicSaved(false)}}}
 }
 useEffect(()=>{if(!storageReady)return;if(pid)preferences.setItem(selectedKey,pid);if(!academicView&&pid&&wid)preferences.setItem(weekKey(pid),wid)},[pid,wid,storageReady]);
 async function persistProjects(snapshot:Project[],selected:string,manual=false){
  if(snapshot===persistedProjects.current)return;
  const value={projects:snapshot,selected,updatedAt:new Date().toISOString()};
  if(!pendingChanges(value).length){
   if(saveBlocked.current)throw Error('The last save could not be confirmed. Download the draft and compare the saved version before continuing.');
   persistedProjects.current=snapshot;return;
  }
  if(saveBlocked.current&&!manual)throw Error('Saving paused. Download the recovery draft or retry manually.');
  if(manual)await recheckAccess();
  setSubmitted(snapshot);
  try{await writeOffline<Project>(value);persistedProjects.current=snapshot;saveBlocked.current=false;setSubmitted(null)}
  catch(error){saveBlocked.current=true;throw error}
 }
 useEffect(()=>{if(!storageReady||projects===persistedProjects.current)return;const revision=++projectRevision.current;setSaved(false);const t=setTimeout(()=>{
  projectWriteQueue.current=projectWriteQueue.current.catch(()=>undefined).then(async()=>{if(projectRevision.current!==revision)return;await persistProjects(projectsRef.current,selectionRef.current.pid)});
  projectWriteQueue.current.then(()=>{if(projectRevision.current===revision){setSaved(true);setStorageError('')}}).catch(e=>{if(projectRevision.current===revision){setSaved(false);setStorageError(errorMessage(e))}})
 },900);return()=>clearTimeout(t)},[projects,storageReady]);
 async function saveCurriculum(library:AcademicLibrary,revision:number,manual=false){
  if(manual)setRetryingCurriculum(true);
  academicWriteQueue.current=academicWriteQueue.current.catch(()=>undefined).then(async()=>{
   if(academicRevision.current!==revision)return;
   if(manual)await recheckAccess();
   await writeAcademicLibrary(library);
  });
  try{
   await academicWriteQueue.current;
   if(academicRevision.current===revision){setAcademicSaved(true);setAcademicError('');setAcademicDirty(false)}
  }catch(e){
   if(academicRevision.current===revision){setAcademicError(errorMessage(e));setAcademicSaved(false)}
  }finally{if(manual)setRetryingCurriculum(false)}
 }
 useEffect(()=>{
  if(!academicDirty||!academicLibrary||academicError)return;
  const revision=academicRevision.current;
  const timer=setTimeout(()=>void saveCurriculum(academicLibrary,revision),500);
  return()=>clearTimeout(timer);
 },[academicLibrary,academicDirty,academicError]);
 useEffect(()=>{const on=()=>setOnline(navigator.onLine);addEventListener('online',on);addEventListener('offline',on);return()=>{removeEventListener('online',on);removeEventListener('offline',on)}},[]);
 function patch(mut:(p:Project)=>Project){if(!project)return;setProjects(xs=>xs.map(p=>p.id===project.id?mut(p):p))}
 async function selectWeek(id:string){
  if(id===week?.id)return;
  const target=project?.weeks.find(w=>w.id===id);
  // Start fetching while the current week saves, so network latency overlaps.
  // Navigation still waits for acknowledgement of any unsaved edits.
  if(project&&target?.deferredWeek)
   void cachedLesson<Week>(project.id,target.id,target.deferredWeek).catch(()=>undefined);
  if(!clean&&!await flushProjectSave())return;
  setWid(id);
 }
 function choose(p:Project){setPid(p.id);setWid(p.weeks[0]?.id??'')}
 function openScopedEditor(classId:ClassId,subjectId:string,term:Term,create=false,source?:SchemeOfWork){
  if(!academicLibrary||!storageReady)return;
  const subject=academicLibrary.subjects.find(s=>s.id===subjectId&&s.classId===classId);
  const session=academicLibrary.sessions.find(s=>s.active)??academicLibrary.sessions[0];
  if(!subject?.active||!session)return;
  const scheme=academicLibrary.schemes.find(s=>s.sessionId===session.id&&s.classId===classId&&s.subjectId===subjectId&&s.term===term);
  const resolve=lessonScope(academicLibrary,classId,classById(classId,academicLibrary)?.name??classId,session.id,term);
  const matches=projects.filter(p=>resolve(p)?.id===subjectId);
  const conflict=projects.some(p=>(p.sessionId===session.id&&p.classId===classId&&p.subjectId===subjectId&&p.term===term||
    scheme&&p.sourceSchemeId===scheme.id)&&!matches.includes(p));
  if(conflict||matches.length>1){
   window.alert('Check the saved lessons for '+subject.name+' in the legacy editor. Multiple or conflicting links were found. No new project was created.');
   return;
  }
  let target:Project|undefined=matches[0];
  if(!target){
   if(!create){
    setSelectedClass(classId);setPreview({subject,term,scheme});return;
   }
   target=source?.weeks.length?{...documentFromScheme(source,subject,academicLibrary),classId,subjectId}: {
    id:uid(),name:classById(classId,academicLibrary)?.name+' — '+subject.name+' — '+term,className:classById(classId,academicLibrary)?.name??classId,subject:subject.name,term,sessionId:session.id,classId,subjectId,weeks:[{id:uid(),title:'Week 1',content:'<h2>Week 1</h2><p>Start writing this lesson note.</p>'}]
   };
   setProjects(prev=>[...prev,target!]);
  }
  setPreview(null);setSelectedClass(classId);setPid(target.id);const remembered=preferences.getItem(weekKey(target.id));setWid(target.weeks.some(w=>w.id===remembered)?remembered!:target.weeks[0]?.id??'');setEditorScope(true);setAcademicView(false);
 }
 async function migrateLegacy(id:string,classId:ClassId,subjectId:string,term:Term,sessionId:string){
  if(!storageReady)return false;
  let original=projects.find(p=>p.id===id);
  if(original?.weekCount!==undefined||original?.weeks.some(w=>w.deferredWeek||w.revisions?.some(r=>r.deferredRevision))){
   original=await readProject<Project>(id,undefined,'full');
  }
  const subject=academicLibrary?.subjects.find(x=>x.id===subjectId&&x.classId===classId);
  const cls=academicLibrary?getClasses(academicLibrary).find(x=>x.id===classId):undefined;
  if(!original||!subject||!cls||!academicLibrary?.sessions.some(x=>x.id===sessionId))return false;
  const copy:Project={...original,id:uid(),name:cls.name+' — '+subject.name+' — '+term+' (migrated)',className:cls.name,subject:subject.name,term,sessionId,classId,subjectId,sourceSchemeId:undefined,weeks:original.weeks.map(w=>({...w,id:uid(),sourceWeekId:undefined,sourceSchemeId:undefined}))};
  setProjects(xs=>[...xs,copy]);setPid(copy.id);setWid(copy.weeks[0]?.id||'');return true;
 }
 function addProject(){const name=prompt('Project name (e.g., Basic 4 Mathematics)');if(!name?.trim())return;const p:Project={id:uid(),name:name.trim(),className:'Basic 3',subject:'',term:'First Term',weeks:[{id:uid(),title:'New topic',content:'<h2>New topic</h2><p>Start writing here.</p>'}]};setProjects(xs=>[...xs,p]);choose(p)}
 function addWeek(){const w={id:uid(),title:'New topic',content:'<h2>New topic</h2><p>Type your lesson here.</p>'};patch(p=>({...p,weeks:[...p.weeks,w]}));setWid(w.id)}
 function deleteCurrentWeek(){if(!project||!week||project.weeks.length<2||!confirm('Delete this week? You can undo this immediately.'))return;const index=project.weeks.findIndex(w=>w.id===week.id);setDeletedWeek({projectId:project.id,week,index});const next=project.weeks.filter(w=>w.id!==week.id);patch(p=>({...p,weeks:next}));setWid(next[Math.min(index,next.length-1)]?.id??'')}
 function undoDeleteWeek(){if(!project||!deletedWeek||deletedWeek.projectId!==project.id)return;patch(p=>{const weeks=[...p.weeks];weeks.splice(Math.min(deletedWeek.index,weeks.length),0,deletedWeek.week);return {...p,weeks}});setWid(deletedWeek.week.id);setDeletedWeek(null)}
 function addTopicSection(){if(!editor)return;editor.chain().focus().insertContentAt(editor.state.doc.content.size,'<h2>New topic</h2><p>Write the lesson content for this topic.</p>').run()}
 function renameTopic(pos:number){const node=editor?.state.doc.nodeAt(pos);if(!node)return;setEditingTopic(pos);setTopicTitle(node.textContent)}
 function saveTopicTitle(){if(!editor||editingTopic===null||!topicTitle.trim())return;const node=editor.state.doc.nodeAt(editingTopic);if(node)editor.chain().focus().insertContentAt({from:editingTopic+1,to:editingTopic+node.nodeSize-1},topicTitle.trim()).run();setEditingTopic(null);setTopicTitle('')}
 function removeTopic(pos:number){if(!editor)return;const node=editor.state.doc.nodeAt(pos);if(!node||!confirm('Remove this topic and its lesson content?'))return;const index=headings.findIndex(h=>h.pos===pos);const end=nextBoundary(headings,index,editor.state.doc.content.size);editor.view.dispatch(editor.state.tr.delete(pos,end));editor.commands.focus()}
 function reorderWeeks(fromId:string,toId:string){if(fromId===toId)return;patch(p=>{const weeks=[...p.weeks];const from=weeks.findIndex(w=>w.id===fromId),to=weeks.findIndex(w=>w.id===toId);if(from<0||to<0)return p;const [moved]=weeks.splice(from,1);weeks.splice(to,0,moved);return {...p,weeks}})}
 function moveWeek(delta:number){if(!project)return;const i=project.weeks.findIndex(x=>x.id===week?.id),j=i+delta;if(i<0||j<0||j>=project.weeks.length)return;patch(p=>{const weeks=[...p.weeks];[weeks[i],weeks[j]]=[weeks[j],weeks[i]];return {...p,weeks}})}
 async function moveSubject(delta:number){const next=scopedSubjects[scopedSubjectIndex+delta];if(next&&project?.classId&&await flushProjectSave())openScopedEditor(project.classId,next.id,project.term as Term)}
 async function jumpSubject(subjectId:string){if(project?.classId&&subjectId!==project.subjectId&&await flushProjectSave())openScopedEditor(project.classId,subjectId,project.term as Term)}
 function weekStarted(item:Week){if(item.deferredWeek)return item.started;let text=item.content.replace(/<[^>]*>/g,' ').replace(/&nbsp;/g,' ').replace(/&amp;/g,'&').replace(/\s+/g,' ').trim();for(const phrase of ['Develop the explanation using the approved scheme. Add examples appropriate to the class.','Complete this section before teaching.','Add questions based on the objectives.'])text=text.split(phrase).join('');if(item.title)text=text.split(item.title).join('');return text.trim().length>=40}
 function moveSection(pos:number,direction:-1|1){if(!editor)return;const doc=editor.state.doc;const hs=collectHeadings(editor);const i=hs.findIndex(h=>h.pos===pos);if(i<0)return;const section=hs[i];const end=nextBoundary(hs,i,doc.content.size);let j=-1;if(direction<0){for(let k=i-1;k>=0;k--)if(hs[k].level<=section.level){j=k;break}}else{for(let k=i+1;k<hs.length;k++)if(hs[k].level<=section.level){j=k;break}}if(j<0||hs[j].level!==section.level)return;const adjacentEnd=nextBoundary(hs,j,doc.content.size);const from=direction<0?hs[j].pos:pos;const mid=direction<0?pos:end;const to=direction<0?end:adjacentEnd;const first=doc.slice(from,mid).content;const second=doc.slice(mid,to).content;const nodes=[...second.content,...first.content];editor.view.dispatch(editor.state.tr.replaceWith(from,to,nodes));editor.commands.focus()}
 function jumpToHeading(pos:number){if(editor)editor.chain().focus().setTextSelection(pos+1).run()}
 function updateGuide(next:LessonPlan){if(!week)return;patch(p=>({...p,weeks:p.weeks.map(w=>w.id===week.id?{...w,plan:next}:w)}))}
 function updateIllustrations(items:Illustration[]){if(!week)return;patch(p=>({...p,weeks:p.weeks.map(w=>w.id===week.id?{...w,illustrations:items}:w)}))}
 function insertApprovedImage(image:string,caption:string){if(!editor)return;editor.chain().focus().insertContent({type:'figure',attrs:{src:image,alt:caption,caption:caption||'Illustration',width:70,alignment:'center'}}).run()}
 function insertAIContent(html:string){if(!editor)return;editor.chain().focus().insertContentAt(editor.state.doc.content.size,html).run()}
 function addImage(e:React.ChangeEvent<HTMLInputElement>){const f=e.target.files?.[0];e.target.value='';if(!f||!editor)return;if(f.size>1300000){alert('Please choose an image smaller than 1.3 MB for this early local-storage version.');return}const reader=new FileReader();reader.onload=()=>editor.chain().focus().setImage({src:String(reader.result),alt:f.name}).run();reader.readAsDataURL(f)}
 async function restoreBackup(e:React.ChangeEvent<HTMLInputElement>){const file=e.target.files?.[0];e.target.value='';if(!file)return;try{const text=await file.text();const data=JSON.parse(text);if(data.format!=='sowa-lessons-project-v1'||!data.project||!Array.isArray(data.project.weeks))throw Error('Invalid backup format');const imported=data.project as Project;validateWorkspace({projects:[imported],selected:imported.id,updatedAt:''});if(imported.weekCount!==undefined||imported.weeks.some(w=>w.deferredWeek||w.revisions?.some(r=>r.deferredRevision)))throw Error('Choose a complete project backup.');if(!imported.id||typeof imported.name!=='string'||!imported.weeks.every(w=>w.id&&typeof w.content==='string'))throw Error('Invalid project');const item={...imported,id:uid(),name:imported.name+' (restored)',weeks:imported.weeks.map(w=>({...w,id:uid()}))};setProjects(prev=>[...prev,item]);setPid(item.id);setWid(item.weeks[0]?.id||'');alert('Backup restored as a new project.')}catch(err){alert('Cannot restore backup: '+(err instanceof Error?err.message:'Unknown error'))}}
 async function flushProjectSave(manual=false){
  if(!storageReady||retryingLessons)return false;
  if(manual)setRetryingLessons(true);
  const revision=++projectRevision.current;
  setSaved(false);
  try{
   projectWriteQueue.current=projectWriteQueue.current.catch(()=>undefined).then(()=>persistProjects(projectsRef.current,selectionRef.current.pid,manual));
   await projectWriteQueue.current;
   if(projectRevision.current!==revision)return false;
   setSaved(true);setStorageError('');return true;
  }catch(e){
   if(projectRevision.current===revision){setStorageError(errorMessage(e));setSaved(false)}
   return false;
  }finally{if(manual)setRetryingLessons(false)}
 }
 async function downloadRecovery(){
  const drafts:unknown[]=[lessonDraft,curriculumDraft].filter(Boolean);
  try{drafts.push(...(await readDrafts()).filter(item=>!item.legacy).map(item=>item.value))}
  catch{if(!drafts.length){alert('Could not read recovery drafts on this device.');return}}
  if(!drafts.length){alert('No unsaved recovery drafts found on this browser.');return}
  downloadJson(drafts);
 }
 useEffect(()=>{
  const guard=(e:BeforeUnloadEvent)=>{
   if(academicDirty||(projectsRef.current!==persistedProjects.current&&storageReady)){
    e.preventDefault();e.returnValue='';
   }
  };
  window.addEventListener('beforeunload',guard);
  return()=>window.removeEventListener('beforeunload',guard);
 },[storageReady,academicDirty]);
 async function backup(){
  if(!project||!await flushProjectSave())return;
  try{
   const full=await readProject<Project>(project.id,undefined,'full');
   const blob=new Blob([JSON.stringify({format:'sowa-lessons-project-v1',project:full},null,2)],{type:'application/json'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=project.name.replace(/[^a-z0-9]+/gi,'-')+'.sowa.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)
  }catch(e){alert(errorMessage(e))}
 }
 const recovery=<>
  <LoadNotice loads={loads} admin>
   {loads.workspace.status==='failed'&&<button onClick={()=>void downloadRecovery()}>Download recovery draft</button>}
  </LoadNotice>
  <DraftWarning state={lessonDraftState} draft={lessonDraft}/>
  <DraftWarning state={curriculumDraftState} draft={curriculumDraft}/>
  {storageError&&<div role="alert" className="studio-recovery problem">
   <p><strong>Lesson save paused.</strong> {storageError}</p>
   <div className="recovery-actions"><SignInLink/>
    <button disabled={retryingLessons} onClick={()=>void flushProjectSave(true)}>{retryingLessons?'Saving…':'Retry save'}</button>
    <button onClick={()=>void downloadRecovery()}>Download recovery draft</button>
   </div>
  </div>}
  {academicError&&academicLibrary&&<div role="alert" className="studio-recovery problem">
   <p><strong>Curriculum save paused.</strong> {academicError}</p>
   <div className="recovery-actions"><SignInLink/>
    <button disabled={retryingCurriculum} onClick={()=>void saveCurriculum(academicLibrary,academicRevision.current,true)}>
     {retryingCurriculum?'Saving…':'Retry curriculum save'}
    </button>
    <button onClick={()=>downloadJson(curriculumDraft,'sowa-curriculum-draft.json')}>Download curriculum draft</button>
   </div>
  </div>}
 </>;
 async function refreshImportedLessons(rows:ImportResult[]){
  const controller=new AbortController();
  // Refresh each directory together with its write baseline, even if the other read fails.
  const status=await Promise.allSettled([
   readCurriculumIndex(controller.signal).then(library=>{
    academicLibraryRef.current=library;setAcademicLibrary(library);
   }),
   readWorkspaceIndex<Project>(controller.signal).then(data=>{
    persistedProjects.current=data.projects;projectsRef.current=data.projects;setProjects(data.projects);
   })
  ]);
  if(status.some(r=>r.status==='rejected')||rows.some(row=>!projectsRef.current.some(p=>
   p.id===row.projectId&&p.classId===row.classId&&p.subjectId===row.subjectId&&p.sessionId===row.sessionId&&p.term===row.term
  )))throw Error('Reload to check the imported lessons.');
 }
 function openExisting(id:string,scoped:boolean){
  const p=projects.find(x=>x.id===id);
  if(!storageReady||!p)return;
  const remembered=preferences.getItem(weekKey(p.id));
  setPid(p.id);setWid(p.weeks.some(w=>w.id===remembered)?remembered!:p.weeks[0]?.id??'');
  setEditorScope(scoped);setAcademicView(false);
 }
 if(restoring)return <main className="academic-home"><p role="status">Restoring lesson changes…</p></main>;
 if(preview&&academicLibrary)return <>{recovery}<LessonPreview preview={preview} library={academicLibrary}
  back={()=>{setPreview(null);setAcademicView(true)}} create={scheme=>openScopedEditor(preview.subject.classId,preview.subject.id,preview.term,true,scheme)}/></>;
 if(academicView||!storageReady){
  if(loads.curriculum.status==='loading'&&loads.workspace.status==='loading')return <>{recovery}<StudioSkeleton/></>;
  const connection=<>{recovery}<PreviousDrafts action="Restore and save"
   canRestore={draft=>draft.format==='sowa-lessons-recovery-v1'&&storageReady&&clean&&!academicDirty}
   onRestore={async draft=>{
    if(draft.format!=='sowa-lessons-recovery-v1'||!storageReady||!clean||academicDirty||restoring)return;
    if(!window.confirm('Restore and save '+draft.changes.length+' lesson changes from this device?'))return;
    // Apply only the recorded changes against the locked current records on the server.
    // The catalogue intentionally lacks the week bodies needed for a local comparison.
    setRestoring(true);
    try{
     await recheckAccess();
     await restoreChanges(draft.changes);
     location.reload();
    }catch(e){setRestoring(false);alert(errorMessage(e))}
   }}/></>;
  return academicLibrary?<ClassHome importReady={storageReady&&clean&&saved&&!academicDirty&&academicSaved&&!storageError&&!academicError}
    onLessonImported={refreshImportedLessons} onLoaded={setAcademicLibrary} connection={connection} storageReady={storageReady} library={academicLibrary} selected={selectedClass}
    onSelect={setSelectedClass} onBack={()=>setSelectedClass(null)}
    onOpenLegacy={()=>{if(storageReady){setEditorScope(false);setAcademicView(false)}}}
    legacyCount={projects.length}
    onLibraryChange={next=>{academicRevision.current+=1;setAcademicLibrary(next);setAcademicDirty(true);setAcademicSaved(false)}}
    saved={academicSaved} saveError={academicError}
    onGenerate={(scheme:SchemeOfWork,subject:AcademicSubject)=>openScopedEditor(scheme.classId,subject.id,scheme.term)}
    onOpenScopedEditor={openScopedEditor} lastLesson={projects.find(p=>p.id===pid&&p.id!=='demo')}
    onResumeLastLesson={()=>openExisting(pid,true)}
    legacyProjects={projects} onOpenLesson={id=>openExisting(id,true)} onMigrate={migrateLegacy}/>:
    <main className="academic-home academic-studio">
     <header className="studio-topbar"><div className="studio-logo"><img className="studio-mark-logo" src="/assets/sowa-logo.png" alt="School logo"/>
      <div><strong>SOWA Lessons</strong><small>Curriculum &amp; Publishing Studio</small></div>
     </div></header>
     <div className="academic-intro"><a href="/studio/questions">Physics Questions</a><h1>{storageReady?'Lesson notes':'Academic workspace'}</h1>
      {storageReady?<p>Choose a saved lesson to keep working while the curriculum is unavailable.</p>:
       <p>Keep this tab open. Retry the failed sections when your connection returns.</p>}
     </div>
     {connection}
     {storageReady&&<section className="lesson-recovery-panel">
      {project?<><label className="studio-class-search">Saved lesson
       <select value={project.id} onChange={e=>{const p=projects.find(x=>x.id===e.target.value);if(p)choose(p)}}>
        {projects.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
       </select>
      </label><button type="button" className="class-export-launch" onClick={()=>openExisting(project.id,false)}>Open lesson editor</button></>:
       <p>No lesson projects have been saved yet.</p>}
     </section>}
    </main>;
 }
 if(needsLesson)return <main className="academic-home academic-studio">
  {recovery}<div className="academic-intro"><h1>{project.name}</h1></div>
  <DetailNotice label="lesson" request={selection}/>
  {!clean&&!storageError&&<p role="status">Saving previous changes…</p>}
  {(selection.error||storageError)&&project.weeks.map((w,i)=><button className="academic-back" key={w.id} onClick={()=>setWid(w.id)}>Week {i+1} · {w.title}</button>)}
  <button className="academic-back" onClick={()=>setAcademicView(true)}>← Back to subjects</button>
 </main>;
 if(!project)return <main className="academic-home">{recovery}<h1>Lesson workspace</h1><p>No lesson projects yet. Create a project, choose a class and subject, or restore a previous project backup.</p><div style={{display:'flex',gap:12,flexWrap:'wrap'}}><button type="button" onClick={addProject}>Create first project</button><button type="button" onClick={()=>{setEditorScope(false);setAcademicView(true)}}>Classes &amp; Subjects</button><label className="backup import-backup">Restore project backup <input type="file" accept=".json,.sowa.json,application/json" onChange={restoreBackup}/></label></div><p>Previous browser data is not automatically imported or deleted.</p></main>;
 return <DeferredView label="editor" back={()=>setAcademicView(true)}>
 {week&&<LessonRuntime key={editorKey} content={week.content} onReady={editorReady} onUpdate={onEditorUpdate}/>}
 <div className={'shell adaptive-editor '+(editorScope?'scoped-editor ':'')+(!navOpen?'nav-collapsed ':'')+(!outlineOpen?'outline-collapsed':'')}><aside id="lesson-navigation" className="sidebar"><div className="brand"><img className="crest-logo" src="/assets/sowa-logo.png" alt="Seat of Wisdom Academy logo"/><div><strong>SOWA LESSONS</strong><small>TEXTBOOK STUDIO</small></div></div><>{editorScope?<><button className="new" onClick={async()=>{if(await flushProjectSave()){setSelectedClass(project.classId??null);setEditorScope(false);setAcademicView(true)}}}>← Back to subjects</button><button className="new" onClick={async()=>{if(await flushProjectSave()){setSelectedClass(null);setEditorScope(false);setAcademicView(true)}}}>All classes</button><div className="scope-context"><strong>{project?.className}</strong><span>{project?.subject}</span><small>{project?.term}</small><small>Subject {Math.max(scopedSubjectIndex+1,1)} of {scopedSubjects.length} · {project?.weeks.filter(weekStarted).length}/{project?.weeks.length} weeks started</small></div><div className="subject-stepper"><button type="button" disabled={scopedSubjectIndex<=0} onClick={()=>moveSubject(-1)}>← Previous subject</button><button type="button" disabled={scopedSubjectIndex<0||scopedSubjectIndex>=scopedSubjects.length-1} onClick={()=>moveSubject(1)}>Next subject →</button><label className="subject-jump"><span>Jump to subject</span><select aria-label="Jump to another subject in this class" value={project?.subjectId??''} onChange={e=>jumpSubject(e.target.value)}>{scopedSubjects.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label></div><label className="sub-label">WEEKS</label></>:<><button className="new" onClick={async()=>{if(await flushProjectSave())setAcademicView(true)}}>← Select class</button><button className="new" onClick={addProject}><Plus size={16}/> New project</button><label className="sub-label">PROJECTS</label><input className="project-search" placeholder="Search projects" value={search} onChange={e=>setSearch(e.target.value)}/></>}{!editorScope&&projects.filter(p=>p.name.toLowerCase().includes(search.toLowerCase())).map(p=><button className={'project '+(p.id===project.id?'active':'')} key={p.id} onClick={async()=>{if(await flushProjectSave())choose(p)}}><BookOpen size={16}/>{p.name}</button>)}<div className="sidebar-bottom">{editorScope?'CURRENT SUBJECT ONLY':'MODULE 15 · QUALITY CHECKS'}</div></></aside><main><section className="workspace"><div id="lesson-outline" className="outline"><div className="outline-head"><strong>Weeks &amp; Topics</strong><div className="week-nav-buttons"><button type="button" title="Previous week" disabled={project.weeks.findIndex(w=>w.id===week?.id)<=0} onClick={()=>{const i=project.weeks.findIndex(w=>w.id===week?.id);if(i>0)void selectWeek(project.weeks[i-1].id)}}>←</button><button type="button" title="Next week" disabled={project.weeks.findIndex(w=>w.id===week?.id)>=project.weeks.length-1} onClick={()=>{const i=project.weeks.findIndex(w=>w.id===week?.id);if(i<project.weeks.length-1)void selectWeek(project.weeks[i+1].id)}}>→</button><button title="Add week" onClick={addWeek}><Plus size={18}/></button></div></div>{project?.weeks.map((w,i)=><button key={w.id} draggable className={'week '+(week?.id===w.id?'chosen':'')+(dragWeek===w.id?' dragging':'')} onDragStart={e=>{setDragWeek(w.id);e.dataTransfer.setData('text/plain',w.id)}} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();const id=e.dataTransfer.getData('text/plain');if(project.weeks.some(x=>x.id===id))reorderWeeks(id,w.id);setDragWeek(null)}} onDragEnd={()=>setDragWeek(null)} onClick={()=>void selectWeek(w.id)}><small>WEEK {i+1} · {weekStarted(w)?'IN PROGRESS':'NOT STARTED'}</small><span>{w.title}</span></button>)}<button className="outline-add" onClick={addWeek}>+ Add week</button><div className="topic-tree"><div className="topic-tree-head"><strong>TOPICS IN THIS WEEK</strong><button type="button" onClick={addTopicSection}>+ Add topic</button></div><small className="topic-sync-hint">{linkedScheme?'Topic edits update this week’s Scheme of Work.':'Topic headings are part of this lesson note.'}</small>{headings.filter(h=>h.level===2).map((h,i)=><div className="topic-row" key={h.pos}>{editingTopic===h.pos?<><input aria-label="Topic title" value={topicTitle} onChange={e=>setTopicTitle(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')saveTopicTitle();if(e.key==='Escape')setEditingTopic(null)}}/><button type="button" onClick={saveTopicTitle}>Save</button><button type="button" onClick={()=>setEditingTopic(null)}>Cancel</button></>:<><button type="button" className="topic-name" onClick={()=>jumpToHeading(h.pos)}>{i+1}. {h.text||'Untitled topic'}</button><button type="button" title="Rename topic" onClick={()=>renameTopic(h.pos)}>Edit</button><button type="button" title="Move topic up" disabled={i===0} onClick={()=>moveSection(h.pos,-1)}>↑</button><button type="button" title="Move topic down" disabled={i===headings.filter(x=>x.level===2).length-1} onClick={()=>moveSection(h.pos,1)}>↓</button><button type="button" title="Remove topic" onClick={()=>removeTopic(h.pos)}>×</button></>}</div>)}</div><div className="section-tree"><strong>TOPICS &amp; SUBTOPICS</strong><small>Click to edit · arrows to move</small>{headings.map(h=><div className="section-line" key={h.pos} style={{paddingLeft:(h.level-1)*10+4}}><button title={'Jump to '+h.text} onClick={()=>jumpToHeading(h.pos)}><span className="heading-level">H{h.level}</span> {h.text||'Untitled'}</button><button title="Move section up" onClick={()=>moveSection(h.pos,-1)}>↑</button><button title="Move section down" onClick={()=>moveSection(h.pos,1)}>↓</button></div>)}</div><div className="outline-actions"><button onClick={()=>moveWeek(-1)}><ArrowUp size={15}/> Move up</button><button onClick={()=>moveWeek(1)}><ArrowDown size={15}/> Move down</button><button onClick={deleteCurrentWeek} disabled={project.weeks.length<2}><Trash2 size={15}/> Delete week</button>{deletedWeek?.projectId===project.id&&<button onClick={undoDeleteWeek}><Undo2 size={15}/> Undo delete {deletedWeek.week.title}</button>}</div></div><div className="writing">{editorScope&&project?.classId&&!project.sourceSchemeId&&<div className="editor-empty-scheme"><strong>No Scheme of Work is linked to this subject and term yet.</strong><span>You can still write and save lesson notes. Add topics with the sidebar, or return to the class to import a scheme.</span></div>}{editorScope&&project?.sourceSchemeId&&linkedScheme&&!linkedTopicCount&&<div className="editor-empty-scheme"><strong>This term scheme has no topics yet.</strong><span>Add the first topic from the sidebar. It will also be added to the Scheme of Work.</span></div>}<div ref={writingStage} className={'writing-stage document-desk'+(focusMode?' writing-focus':'')}>{recovery}<DetailNotice label="linked scheme" request={schemeDetail}/>
<header className="studio-document-head">
<button type="button" title="Return to classes and subjects" aria-label="Return to classes and subjects" onClick={async()=>{if(await flushProjectSave()){setSelectedClass(project.classId??null);setAcademicView(true)}}}>←</button>
<div className="doc-identity"><small>{lessonContext(project)}</small><input aria-label="Week topic" value={week?.title??''} onChange={e=>patch(p=>({...p,weeks:p.weeks.map(w=>w.id===week?.id?{...w,title:e.target.value}:w)}))}/></div>
<span className="doc-save" role="status">{storageError?'Save failed':!online?'Offline':saved?'Saved':'Saving…'}</span>
{week&&<WeekPdfButton project={project} week={week} editor={editor} settings={formatSettings}/>}
<details className="desk-menu"><summary aria-label="Document menu">•••</summary><div>
<button onClick={()=>setOutlineOpen(v=>!v)}>Weeks and topics</button><button onClick={()=>setNavOpen(v=>!v)}>Class navigation</button>
<button onClick={()=>setShowGuide(v=>!v)}>Teacher guide</button>
<button onClick={()=>setShowFormatting(v=>!v)}>Page setup and downloads</button>
<button onClick={()=>{const el=writingStage.current?.querySelector<HTMLDetailsElement>('.editor-extras');if(el)el.open=!el.open}}>Curriculum and resources</button>
<button onClick={backup}>Back up project</button><label>Restore project<input type="file" accept=".json" onChange={restoreBackup}/></label>
<button onClick={()=>void downloadRecovery()}>Recovery drafts</button>

{focusMode&&<button onClick={()=>void enterNativeFocus()}>Browser fullscreen</button>}
</div></details></header>
{showGuide&&week&&<TeacherGuide key={week.id} value={week.plan??newPlan()} onChange={updateGuide} weekTitle={week.title} onClose={()=>setShowGuide(false)}/>}
{showFormatting&&<DocumentSettings key={project.id} currentWeekId={week?.id} onPrintSelection={(ids,printable)=>setPrintSnapshot({ids,project:printable as Project})} settings={formatSettings} onChange={setFormatSettings} project={project} coverage={linkedScheme&&!project.weeks.some(w=>w.deferredWeek)?checkSchemeCoverage(linkedScheme,project.weeks):undefined}/>}
<details className="editor-extras"><summary>Lesson resources</summary><SchemeReference rows={project?.schemeSnapshot} term={project?.term??""} currentWeek={(project?.weeks.findIndex(w=>w.id===week?.id)??0)+1}/><CoveragePanel scheme={linkedScheme??null} project={project}/><LessonTemplatePicker key={project?.id} subject={project?.subject??""} disabled={!editor||!week} onApplyLayout={layout=>{setFormatSettings(prev=>({...prev,paper:layout.paper,orientation:layout.orientation}));setShowFormatting(true)}} onInsert={html=>{if(!editor||!week)return;editor.chain().focus().insertContentAt(editor.state.doc.content.size,html).run()}}/><div className="illustration-launch"><button type="button" onClick={()=>setShowIllustrations(v=>!v)}>{showIllustrations?'Hide':'Manage'} Illustrations</button><span>Review suggestions, approve images and insert them</span></div>{showIllustrations&&week&&<IllustrationLibrary items={week.illustrations??[]} onChange={updateIllustrations} onInsert={insertApprovedImage}/>}<div className="ai-launch"><button type="button" onClick={()=>setShowAI(v=>!v)}>{showAI?'Close ChatGPT Assistant':'Generate with ChatGPT'}</button><span>Prepare prompt → use ChatGPT → review → insert</span></div>{showAI&&week&&<ChatGPTBridge project={project} week={week} onClose={()=>setShowAI(false)} onInsert={insertAIContent}/>}</details><div className="editor-sticky-tools"><EditorToolbar projectId={project.id} editor={editor} weekId={week?.id} revisions={week?.revisions??[]} onCheckpoint={html=>patch(p=>({...p,weeks:p.weeks.map(w=>w.id===week?.id?{...w,revisions:addRevision(w.revisions,html)}:w)}))} onImage={()=>imageInput.current?.click()}/><input ref={imageInput} hidden type="file" accept="image/*" onChange={addImage}/><ImageLayoutControls editor={editor}/></div>{week&&<PagedEditor editor={editor} documentKey={project.id+'/'+week.id} settings={formatSettings} title={lessonHeading(week,project.weeks.indexOf(week)+1)} context={lessonContext(project)} weeks={project.weeks} currentWeekId={week.id} onSelectWeek={selectWeek} expanded={focusMode} onExpand={()=>void(focusMode?leaveFocus():enterFocus())}/>}</div></div></section></main><PrintableDocument project={printSnapshot?.project??project} settings={formatSettings} printWeekIds={printSnapshot?.ids??(week?[week.id]:[])}/></div></DeferredView>
}
function Landing(){
 return <div className="sowa-landing" style={{background:'#fff',color:'#12344e',minHeight:'100vh',fontFamily:'system-ui,sans-serif'}}>
 <style>{`
 .sowa-landing *{box-sizing:border-box}.sowa-landing a{text-decoration:none}.sl-wrap{max-width:1200px;margin:auto;padding:0 24px}.sl-nav{display:flex;align-items:center;justify-content:space-between;gap:20px;padding:20px 0}.sl-brand{display:flex;align-items:center;gap:14px}.sl-brand img{width:64px;height:64px;object-fit:contain}.sl-brand strong{display:block;font-size:22px;color:#0066ad}.sl-brand small{font-size:11px;letter-spacing:1px}.sl-button{display:inline-flex;align-items:center;justify-content:center;background:#0066ad;color:white!important;padding:14px 22px;border-radius:8px;font-weight:700}.sl-button:focus-visible,.sl-link:focus-visible{outline:3px solid #df1919;outline-offset:4px}.sl-hero{background:#eff6fb;border-top:4px solid #ffda38;padding:72px 0}.sl-hero-grid{display:grid;grid-template-columns:1.25fr 1fr;align-items:center;gap:48px}.sl-hero h1{font-size:clamp(36px,5vw,64px);line-height:1.08;letter-spacing:-.035em;margin:16px 0;color:#12344e}.sl-hero p{font-size:18px;line-height:1.65;max-width:620px}.sl-kicker{color:#0066ad;font-weight:750;letter-spacing:2px;font-size:12px}.sl-actions{display:flex;align-items:center;gap:22px;flex-wrap:wrap;margin-top:28px}.sl-link{color:#0066ad;font-weight:700}.sl-preview{background:white;border:1px solid #d6e3ed;border-radius:16px;padding:28px;box-shadow:0 18px 45px #12344e12}.sl-preview h2{font-size:22px;margin:12px 0 20px}.sl-preview-row{display:flex;align-items:center;gap:12px;padding:16px 0;border-top:1px solid #e4ebf0}.sl-preview-row svg{color:#0066ad;flex-shrink:0}.sl-features{padding:60px 24px}.sl-features h2{font-size:30px;margin:0 0 24px}.sl-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:16px}.sl-feature{border:1px solid #dce5ec;border-radius:12px;padding:22px;border-top:3px solid #0066ad}.sl-feature svg{color:#df1919}.sl-feature h3{font-size:18px;margin:14px 0 8px}.sl-feature p{font-size:14px;line-height:1.6;margin:0;color:#486174}.sl-footer{background:#12344e;color:white;padding:24px 0;border-top:4px solid #ffda38}.sl-footer .sl-wrap{display:flex;justify-content:space-between;gap:16px;flex-wrap:wrap}@media(max-width:760px){.sl-hero-grid{grid-template-columns:1fr;gap:28px}.sl-hero{padding:40px 0}.sl-grid{grid-template-columns:repeat(2,1fr)}.sl-nav .sl-button{padding:10px 12px;font-size:13px}.sl-brand img{width:44px;height:44px}.sl-brand strong{font-size:18px}.sl-brand small{font-size:9px}}@media(max-width:420px){.sl-grid{grid-template-columns:1fr}.sl-wrap{padding-left:16px;padding-right:16px}}
 `}</style>
 <header className="sl-wrap"><nav className="sl-nav" aria-label="Main navigation"><a className="sl-brand" href="/"><img src="/assets/sowa-logo.png" alt="Seat of Wisdom Academy crest"/><span><strong>SOWA LESSONS</strong><small>SEAT OF WISDOM ACADEMY</small></span></a><a className="sl-button" href="/studio">Open workspace →</a></nav></header>
 <section className="sl-hero"><div className="sl-wrap sl-hero-grid"><div><span className="sl-kicker">CURRICULUM · CONTENT · PUBLISHING</span><h1>Better teaching begins with <span style={{color:'#0066ad'}}>better content.</span></h1><p>Organise your curriculum, develop detailed lesson notes and prepare professional educational materials in one workspace.</p><div className="sl-actions"><a className="sl-button" href="/studio">Open workspace →</a><a className="sl-link" href="#features">Explore features</a></div></div><div className="sl-preview"><span className="sl-kicker">YOUR ACADEMIC WORKSPACE</span><h2>From curriculum to classroom</h2>{['Schemes of work','Weekly lesson notes','Teacher lesson guides','Print-ready documents'].map(item=><div className="sl-preview-row" key={item}><BookOpen size={22}/><strong>{item}</strong></div>)}</div></div></section>
 <section id="features" className="sl-wrap sl-features"><h2>Tools for educational content</h2><div className="sl-grid">{[{title:'Academic library',body:'Organise classes, subjects, terms and schemes of work.',Icon:BookOpen},{title:'Lesson note studio',body:'Write structured weekly notes and integrated teacher guides.',Icon:Plus},{title:'Templates & illustrations',body:'Use reusable layouts and manage educational images.',Icon:ImagePlus},{title:'Publishing & export',body:'Prepare documents for printing and editable Word export.',Icon:Download}].map(({title,body,Icon})=><article className="sl-feature" key={title}><Icon size={28}/><h3>{title}</h3><p>{body}</p></article>)}</div></section>
 <footer className="sl-footer"><div className="sl-wrap"><strong>Seat of Wisdom Academy, Asaba</strong><span>WISDOM &amp; FEAR OF GOD</span></div></footer></div>
}
createRoot(document.getElementById('root')!).render(<React.StrictMode>{window.location.pathname==='/'?<Landing/>:<AuthGate>{window.location.pathname==='/studio/questions'?<PhysicsQuestions/>:<App/>}</AuthGate>}</React.StrictMode>);
