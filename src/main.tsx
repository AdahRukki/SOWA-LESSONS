import {lessonScope} from './lessonScope';
import {AuthGate} from './AuthGate';
import {StudioSkeleton} from './StudioSkeleton';
import React,{useEffect,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {useEditor} from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import {LayoutImage} from './LayoutImage';
import ImageLayoutControls from './ImageLayoutControls';
import EditorToolbar from './EditorToolbar';
import PagedEditor from './PagedEditor';
import {lessonHeading,lessonContext} from './paperLayout';
import {WeekPdfButton} from './WeekPdfButton';
import './editorDesk.css';
import {editorFormatting,addRevision,type Revision} from './EditorFormatting';
import {Figure} from './Figure';
import Table from '@tiptap/extension-table';
import TableRow from '@tiptap/extension-table-row';
import TableHeader from '@tiptap/extension-table-header';
import TableCell from '@tiptap/extension-table-cell';
import {BookOpen,Plus,Trash2,Download,ImagePlus,Save,Wifi,WifiOff,Table2,ArrowUp,ArrowDown,Undo2,Redo2,Maximize2,Minimize2} from 'lucide-react';
import './style.css';
import TeacherGuide,{newPlan,type LessonPlan} from './TeacherGuide';
import ChatGPTBridge from './ChatGPTBridge';
import IllustrationLibrary,{type Illustration} from './IllustrationLibrary';
import {DocumentSettings,PrintableDocument,DEFAULT_SETTINGS,type PageSettings} from './DocumentSettings';
import {readOffline,writeOffline,saveRecoveryDraft,readRecoveryDrafts,pendingChanges} from './offlineStorage';
import ClassHome from './ClassHome';
import type {ImportResult} from './LessonPackageImport';
import {type ClassId,type AcademicLibrary,type SchemeOfWork,type AcademicSubject,type Term,getClasses,classById} from './academic';
import {documentFromScheme} from './schemeGeneration';
import CoveragePanel from './CoveragePanel';
import SchemeReference from './SchemeReference';
import LessonTemplatePicker from './LessonTemplatePicker';
import {checkSchemeCoverage} from './schemeCoverage';
import {readAcademicLibrary,writeAcademicLibrary,CurriculumNotProvisionedError} from './academicStorage';
type Week={id:string;title:string;content:string;revisions?:Revision[];plan?:LessonPlan;illustrations?:Illustration[];sourceWeekId?:string;sourceSchemeId?:string};
type Project={id:string;name:string;className:string;subject:string;term:string;weeks:Week[];sessionId?:string;classId?:ClassId;subjectId?:string;sourceSchemeId?:string;schemeSnapshot?:{week:number;topic:string;content:string}[]};
const selectedKey='sowa-lessons-module3-selected';
const weekKey=(projectId:string)=>'sowa-lessons-last-week-'+projectId;
const uid=()=>crypto.randomUUID();
function collectHeadings(editor:NonNullable<ReturnType<typeof useEditor>>){const items:{level:number;text:string;pos:number}[]=[];editor.state.doc.descendants((node,pos)=>{if(node.type.name==='heading')items.push({level:node.attrs.level,text:node.textContent,pos})});return items}
function nextBoundary(h:{level:number;pos:number}[],i:number,size:number){for(let j=i+1;j<h.length;j++)if(h[j].level<=h[i].level)return h[j].pos;return size}
function App(){
 const [projects,setProjects]=useState<Project[]>([]);
 const [academicView,setAcademicView]=useState(true);
 const [editorScope,setEditorScope]=useState(false);
 const [selectedClass,setSelectedClass]=useState<ClassId|null>(null);
 const [academicLibrary,setAcademicLibrary]=useState<AcademicLibrary|null>(null);
 const [academicError,setAcademicError]=useState('');
 const [curriculumMissing,setCurriculumMissing]=useState(false);
 const [curriculumBusy,setCurriculumBusy]=useState(false);
 const [academicDirty,setAcademicDirty]=useState(false);
 const academicWriteQueue=useRef<Promise<void>>(Promise.resolve());
 const academicRevision=useRef(0);
 const [academicSaved,setAcademicSaved]=useState(true);
 const [pid,setPid]=useState(()=>localStorage.getItem(selectedKey)||'');
 const [wid,setWid]=useState('week-1');
 const [online,setOnline]=useState(navigator.onLine);
 const [saved,setSaved]=useState(true);
 const [storageReady,setStorageReady]=useState(false);
 const projectWriteQueue=useRef<Promise<void>>(Promise.resolve());
 const projectRevision=useRef(0);
 const persistedProjects=useRef<Project[]|null>(null);
 const saveBlocked=useRef(false);
 const [storageError,setStorageError]=useState('');
 const [search,setSearch]=useState('');
 const [showGuide,setShowGuide]=useState(false);
 const [showAI,setShowAI]=useState(false);
 const [showIllustrations,setShowIllustrations]=useState(false);
 const [showFormatting,setShowFormatting]=useState(false);
 const [formatSettings,setFormatSettings]=useState<PageSettings>(DEFAULT_SETTINGS);
 const [printWeekIds,setPrintWeekIds]=useState<string[]|undefined>(undefined);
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
 const linkedScheme=academicLibrary?.schemes.find(s=>s.id===project?.sourceSchemeId);
 const linkedTopicCount=linkedScheme?.weeks.reduce((count,w)=>count+w.topics.length,0)??0;
 const scopedSubjects=editorScope&&project?.classId?academicLibrary?.subjects.filter(s=>s.classId===project.classId&&s.active).sort((a,b)=>a.order-b.order)??[]:[];
 const scopedSubjectIndex=scopedSubjects.findIndex(s=>s.id===project?.subjectId);
 projectsRef.current=projects;academicLibraryRef.current=academicLibrary;
 useEffect(()=>{setPrintWeekIds(project?.weeks.map(w=>w.id)??[])},[project?.id]);
 selectionRef.current={pid:project?.id??'',wid:week?.id??''};
 // Each document needs a fresh undo history. Replacing its content inside the
 // previous editor can put another subject's text back with Ctrl+Z.
 const editor=useEditor({extensions:[StarterKit.configure({heading:{levels:[1,2,3,4]}}),LayoutImage.configure({allowBase64:true}),Figure,Table.configure({resizable:true}),TableRow,TableHeader,TableCell,...editorFormatting],content:week?.content??'',editorProps:{attributes:{class:'lesson-body',spellcheck:'true'}},onUpdate:({editor})=>{
  setHeadings(collectHeadings(editor));const html=editor.getHTML(),projectId=selectionRef.current.pid,weekId=selectionRef.current.wid;const currentProject=projectsRef.current.find(p=>p.id===projectId);const currentWeek=currentProject?.weeks.find(w=>w.id===weekId);const topicTitles:string[]=[];editor.state.doc.descendants(node=>{if(node.type.name==='heading'&&node.attrs.level===2)topicTitles.push(node.textContent.trim())});
  if(currentProject&&currentWeek&&currentWeek.content!==html){const priorHeadings=Array.from(new DOMParser().parseFromString(currentWeek.content,'text/html').querySelectorAll('h2')).map(node=>node.textContent?.trim()??'');const headingsChanged=priorHeadings.length!==topicTitles.length||priorHeadings.some((title,i)=>title!==topicTitles[i]);const oldRows=currentProject.schemeSnapshot?.filter(row=>row.week===(currentProject.weeks.findIndex(w=>w.id===weekId)+1))??[];const otherRows=currentProject.schemeSnapshot?.filter(row=>row.week!==(currentProject.weeks.findIndex(w=>w.id===weekId)+1))??[];const snapshot=headingsChanged&&currentProject.schemeSnapshot?[...otherRows,...topicTitles.filter(Boolean).map((topic,i)=>({week:currentProject.weeks.findIndex(w=>w.id===weekId)+1,topic,content:oldRows[i]?.content??''}))]:currentProject.schemeSnapshot;const updatedProject={...currentProject,schemeSnapshot:snapshot,weeks:currentProject.weeks.map(w=>w.id===weekId?{...w,content:html,revisions:!w.revisions?.length||Date.now()-Date.parse(w.revisions[0].at)>300000?addRevision(w.revisions,w.content):w.revisions}:w)};projectsRef.current=projectsRef.current.map(p=>p.id===projectId?updatedProject:p);setProjects(prev=>prev.map(p=>p.id===projectId?updatedProject:p));
   const library=academicLibraryRef.current;const scheme=library?.schemes.find(s=>s.id===currentProject.sourceSchemeId);const schemeWeek=scheme?.weeks.find(w=>w.id===currentWeek.sourceWeekId);if(headingsChanged&&library&&scheme&&schemeWeek&&!topicTitles.some(title=>!title)){const existing=schemeWeek.topics;const same=existing.length===topicTitles.length&&existing.every((topic,i)=>topic.title===topicTitles[i]&&topic.order===i+1);if(!same){const used=new Set<string>();const topics=topicTitles.map((title,i)=>{const previous=existing.find(item=>item.title===title&&!used.has(item.id))??existing[i];if(previous){used.add(previous.id);return {...previous,title,order:i+1}}return {id:uid(),title,subtopics:[],learningObjectives:[],contentOutline:[],activities:[],resources:[],order:i+1}});const next={...library,schemes:library.schemes.map(item=>item.id===scheme.id?{...item,status:'approved' as const,approvedAt:new Date().toISOString(),updatedAt:new Date().toISOString(),weeks:item.weeks.map(w=>w.id===schemeWeek.id?{...w,topics}:w)}:item)};academicLibraryRef.current=next;academicRevision.current+=1;setAcademicLibrary({...next,schemes:next.schemes.map(s=>s.status==='approved'&&s.approvedAt?s:{...s,status:'approved',approvedAt:s.approvedAt??new Date().toISOString()})});setAcademicDirty(true);setAcademicSaved(false)}}}
 }},[project?.id,week?.id,academicView]);
 useEffect(()=>{
  if(editor&&!editor.isDestroyed)setHeadings(collectHeadings(editor));
  setEditingTopic(null);
 },[editor]);
 useEffect(()=>{let alive=true;readOffline<Project>().then(data=>{if(!alive)return;persistedProjects.current=data.projects;setProjects(data.projects);const active=data.projects.find(p=>p.id===pid)??data.projects.find(p=>p.id===data.selected)??data.projects[0];setPid(active?.id??'');const remembered=active?localStorage.getItem(weekKey(active.id)):null;setWid(active?.weeks.some(w=>w.id===remembered)?remembered!:active?.weeks[0]?.id??'');setStorageError('');setStorageReady(true)}).catch(e=>{if(!alive)return;setStorageError('Server lesson storage unavailable. Reload to retry. Editing is disabled.');setStorageReady(false);console.error(e)});return()=>{alive=false}},[]);
 useEffect(()=>{if(!storageReady)return;if(pid)localStorage.setItem(selectedKey,pid);if(pid&&wid)localStorage.setItem(weekKey(pid),wid)},[pid,wid,storageReady]);
 async function persistProjects(snapshot:Project[],selected:string,manual=false){
  if(snapshot===persistedProjects.current)return;
  const value={projects:snapshot,selected,updatedAt:new Date().toISOString()};
  if(!pendingChanges(value).length){persistedProjects.current=snapshot;return}
  if(saveBlocked.current&&!manual){await saveRecoveryDraft(value).catch(()=>undefined);throw Error('Saving paused. Download the recovery draft, or retry manually.')}
  try{await writeOffline<Project>(value);persistedProjects.current=snapshot;saveBlocked.current=false}
  catch(error){saveBlocked.current=true;throw error}
 }
 useEffect(()=>{if(!storageReady||projects===persistedProjects.current)return;const revision=++projectRevision.current;setSaved(false);const t=setTimeout(()=>{
  projectWriteQueue.current=projectWriteQueue.current.catch(()=>undefined).then(async()=>{if(projectRevision.current!==revision)return;await persistProjects(projectsRef.current,selectionRef.current.pid)});
  projectWriteQueue.current.then(()=>{if(projectRevision.current===revision){setSaved(true);setStorageError('')}}).catch(e=>{if(projectRevision.current===revision){setSaved(false);setStorageError(String(e));console.error(e)}})
 },900);return()=>clearTimeout(t)},[projects,storageReady]);
 function handleCurriculumError(e:unknown){setCurriculumMissing(e instanceof CurriculumNotProvisionedError);setAcademicError(e instanceof CurriculumNotProvisionedError?'The server curriculum is not ready. Retry loading.':'Could not load academic library: '+String(e))}
 useEffect(()=>{let alive=true;readAcademicLibrary().then(l=>{if(alive){setAcademicLibrary(l);setCurriculumMissing(false)}}).catch(e=>{if(alive)handleCurriculumError(e)});return()=>{alive=false}},[]);
 async function loadCurriculum(){setCurriculumBusy(true);setAcademicError('');try{const library=await readAcademicLibrary();setAcademicLibrary(library);setCurriculumMissing(false)}catch(e){handleCurriculumError(e)}finally{setCurriculumBusy(false)}}
 useEffect(()=>{if(!academicDirty||!academicLibrary)return;const revision=academicRevision.current;setAcademicSaved(false);const timer=setTimeout(()=>{academicWriteQueue.current=academicWriteQueue.current.catch(()=>undefined).then(()=>writeAcademicLibrary(academicLibrary));academicWriteQueue.current.then(()=>{if(academicRevision.current===revision){setAcademicSaved(true);setAcademicError('');setAcademicDirty(false)}}).catch(e=>{if(academicRevision.current===revision){setAcademicError('Could not save academic library: '+String(e));setAcademicSaved(false)}})},500);return()=>clearTimeout(timer)},[academicLibrary,academicDirty]);
 useEffect(()=>{const on=()=>setOnline(navigator.onLine);addEventListener('online',on);addEventListener('offline',on);return()=>{removeEventListener('online',on);removeEventListener('offline',on)}},[]);
 function patch(mut:(p:Project)=>Project){if(!project)return;setProjects(xs=>xs.map(p=>p.id===project.id?mut(p):p))}
 function choose(p:Project){setPid(p.id);setWid(p.weeks[0]?.id??'')}
 function openScopedEditor(classId:ClassId,subjectId:string,term:Term){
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
  let target=matches[0];
  if(!target){
   target=scheme?{...documentFromScheme(scheme,subject,academicLibrary),classId,subjectId}: {
    id:uid(),name:classById(classId,academicLibrary)?.name+' — '+subject.name+' — '+term,className:classById(classId,academicLibrary)?.name??classId,subject:subject.name,term,sessionId:session.id,classId,subjectId,weeks:[{id:uid(),title:'Week 1',content:'<h2>Week 1</h2><p>Start writing this lesson note.</p>'}]
   };
   setProjects(prev=>[...prev,target!]);
  }
  setSelectedClass(classId);setPid(target.id);const remembered=localStorage.getItem(weekKey(target.id));setWid(target.weeks.some(w=>w.id===remembered)?remembered!:target.weeks[0]?.id??'');setEditorScope(true);setAcademicView(false);
 }
 function migrateLegacy(id:string,classId:ClassId,subjectId:string,term:Term,sessionId:string){
  if(!storageReady)return;
  const original=projects.find(p=>p.id===id);
  const subject=academicLibrary?.subjects.find(x=>x.id===subjectId&&x.classId===classId);
  const cls=academicLibrary?getClasses(academicLibrary).find(x=>x.id===classId):undefined;
  if(!original||!subject||!cls||!academicLibrary?.sessions.some(x=>x.id===sessionId))return;
  const copy:Project={...original,id:uid(),name:cls.name+' — '+subject.name+' — '+term+' (migrated)',className:cls.name,subject:subject.name,term,sessionId,classId,subjectId,sourceSchemeId:undefined,weeks:original.weeks.map(w=>({...w,id:uid(),sourceWeekId:undefined,sourceSchemeId:undefined}))};
  setProjects(xs=>[...xs,copy]);setPid(copy.id);setWid(copy.weeks[0]?.id||'');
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
 function weekStarted(item:Week){let text=item.content.replace(/<[^>]*>/g,' ').replace(/&nbsp;/g,' ').replace(/&amp;/g,'&').replace(/\s+/g,' ').trim();for(const phrase of ['Develop the explanation using the approved scheme. Add examples appropriate to the class.','Complete this section before teaching.','Add questions based on the objectives.'])text=text.split(phrase).join('');if(item.title)text=text.split(item.title).join('');return text.trim().length>=40}
 function moveSection(pos:number,direction:-1|1){if(!editor)return;const doc=editor.state.doc;const hs=collectHeadings(editor);const i=hs.findIndex(h=>h.pos===pos);if(i<0)return;const section=hs[i];const end=nextBoundary(hs,i,doc.content.size);let j=-1;if(direction<0){for(let k=i-1;k>=0;k--)if(hs[k].level<=section.level){j=k;break}}else{for(let k=i+1;k<hs.length;k++)if(hs[k].level<=section.level){j=k;break}}if(j<0||hs[j].level!==section.level)return;const adjacentEnd=nextBoundary(hs,j,doc.content.size);const from=direction<0?hs[j].pos:pos;const mid=direction<0?pos:end;const to=direction<0?end:adjacentEnd;const first=doc.slice(from,mid).content;const second=doc.slice(mid,to).content;const nodes=[...second.content,...first.content];editor.view.dispatch(editor.state.tr.replaceWith(from,to,nodes));editor.commands.focus()}
 function jumpToHeading(pos:number){if(editor)editor.chain().focus().setTextSelection(pos+1).run()}
 function updateGuide(next:LessonPlan){if(!week)return;patch(p=>({...p,weeks:p.weeks.map(w=>w.id===week.id?{...w,plan:next}:w)}))}
 function updateIllustrations(items:Illustration[]){if(!week)return;patch(p=>({...p,weeks:p.weeks.map(w=>w.id===week.id?{...w,illustrations:items}:w)}))}
 function insertApprovedImage(image:string,caption:string){if(!editor)return;editor.chain().focus().insertContent({type:'figure',attrs:{src:image,alt:caption,caption:caption||'Illustration',width:70,alignment:'center'}}).run()}
 function insertAIContent(html:string){if(!editor)return;editor.chain().focus().insertContentAt(editor.state.doc.content.size,html).run()}
 function addImage(e:React.ChangeEvent<HTMLInputElement>){const f=e.target.files?.[0];e.target.value='';if(!f||!editor)return;if(f.size>1300000){alert('Please choose an image smaller than 1.3 MB for this early local-storage version.');return}const reader=new FileReader();reader.onload=()=>editor.chain().focus().setImage({src:String(reader.result),alt:f.name}).run();reader.readAsDataURL(f)}
 async function restoreBackup(e:React.ChangeEvent<HTMLInputElement>){const file=e.target.files?.[0];e.target.value='';if(!file)return;try{const text=await file.text();const data=JSON.parse(text);if(data.format!=='sowa-lessons-project-v1'||!data.project||!Array.isArray(data.project.weeks))throw Error('Invalid backup format');const imported=data.project as Project;if(!imported.id||typeof imported.name!=='string'||!imported.weeks.every(w=>w.id&&typeof w.content==='string'))throw Error('Invalid project');const item={...imported,id:uid(),name:imported.name+' (restored)',weeks:imported.weeks.map(w=>({...w,id:uid()}))};setProjects(prev=>[...prev,item]);setPid(item.id);setWid(item.weeks[0]?.id||'');alert('Backup restored as a new project.')}catch(err){alert('Cannot restore backup: '+(err instanceof Error?err.message:'Unknown error'))}}
 async function flushProjectSave(manual=false){if(!storageReady)return false;const revision=++projectRevision.current;setSaved(false);try{projectWriteQueue.current=projectWriteQueue.current.catch(()=>undefined).then(()=>persistProjects(projectsRef.current,selectionRef.current.pid,manual));await projectWriteQueue.current;if(projectRevision.current===revision){setSaved(true);setStorageError('')}return true}catch(e){setStorageError(String(e));setSaved(false);console.error(e);return false}}
 async function downloadRecovery(){const value={projects:projectsRef.current,selected:selectionRef.current.pid,updatedAt:new Date().toISOString()};const changes=pendingChanges(value);const ids=new Set(changes.map(c=>c.projectId));const drafts:unknown[]=await readRecoveryDrafts().catch(():unknown[]=>[]);if(changes.length)drafts.push({format:'sowa-lessons-recovery-v1',updatedAt:value.updatedAt,projects:value.projects.filter(p=>ids.has(p.id)),changes});if(!drafts.length){alert('No unsaved recovery drafts found on this browser.');return}const url=URL.createObjectURL(new Blob([JSON.stringify(drafts,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='sowa-recovery-drafts.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
 useEffect(()=>{const guard=(e:BeforeUnloadEvent)=>{if(projectsRef.current!==persistedProjects.current&&storageReady){e.preventDefault();e.returnValue=''}};window.addEventListener('beforeunload',guard);return()=>window.removeEventListener('beforeunload',guard)},[storageReady]);
 async function refreshImportedLessons(rows:ImportResult[]){
  const [library,data]=await Promise.all([readAcademicLibrary(),readOffline<Project>()]);
  persistedProjects.current=data.projects;projectsRef.current=data.projects;academicLibraryRef.current=library;setProjects(data.projects);setAcademicLibrary(library);setSaved(true);setAcademicSaved(true);setStorageError('');setAcademicError('');
  const targets=rows.map(row=>data.projects.find(p=>p.id===row.projectId&&p.classId===row.classId&&p.subjectId===row.subjectId&&p.sessionId===row.sessionId&&p.term===row.term));
  if(targets.some(p=>!p))throw Error('An imported project was not found after saving.');
  const row=rows.length===1?rows[0]:undefined,target=row&&targets[0];
  if(target&&row){setSelectedClass(target.classId??null);setPid(target.id);setWid(target.weeks[0]?.id??'');localStorage.setItem('sowa-selected-term',row.term);setEditorScope(true);setAcademicView(false)}
 }
 function backup(){if(!project)return;const blob=new Blob([JSON.stringify({format:'sowa-lessons-project-v1',project},null,2)],{type:'application/json'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=project.name.replace(/[^a-z0-9]+/gi,'-')+'.sowa.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
 const B=({label,active,action}:{label:string;active?:boolean;action:()=>void})=><button type="button" className={'tool '+(active?'on':'')} onClick={action}>{label}</button>;
 if(academicView&&(curriculumBusy||(!storageReady&&!storageError)||(!academicLibrary&&!curriculumMissing&&!academicError)))return <StudioSkeleton/>;
 if(!academicView&&!storageReady&&!storageError)return <StudioSkeleton/>;
 if(academicView)return <>{storageError&&<p role="alert">{storageError} <button onClick={()=>void downloadRecovery()}>Download recovery draft</button> <button onClick={()=>storageReady?void flushProjectSave(true):window.location.reload()}>Retry connection</button></p>}{academicError&&<p role="alert">{academicError}</p>}{academicLibrary?<ClassHome importReady={storageReady&&saved&&academicSaved&&!academicDirty&&!academicError&&!storageError&&projects===persistedProjects.current} onLessonImported={refreshImportedLessons} storageReady={storageReady} library={academicLibrary} selected={selectedClass} onSelect={setSelectedClass} onBack={()=>setSelectedClass(null)} onOpenLegacy={()=>{setEditorScope(false);setAcademicView(false)}} legacyCount={projects.length} onLibraryChange={next=>{academicRevision.current+=1;setAcademicLibrary(next);setAcademicDirty(true);setAcademicSaved(false)}} saved={academicSaved} saveError={academicError} onGenerate={(scheme:SchemeOfWork,subject:AcademicSubject)=>openScopedEditor(scheme.classId,subject.id,scheme.term)} onOpenScopedEditor={openScopedEditor} lastLesson={projects.find(p=>p.id===pid&&p.id!=='demo')} onResumeLastLesson={()=>{const p=projects.find(x=>x.id===pid&&x.id!=='demo');if(!p)return;setWid(p.weeks.some(w=>w.id===localStorage.getItem(weekKey(p.id)))?localStorage.getItem(weekKey(p.id))!:p.weeks[0]?.id||'');setEditorScope(true);setAcademicView(false)}} legacyProjects={projects} onOpenLesson={id=>{const p=projects.find(x=>x.id===id);if(!p)return;setSelectedClass(p.classId??null);setPid(p.id);setWid(p.weeks.some(w=>w.id===localStorage.getItem(weekKey(p.id)))?localStorage.getItem(weekKey(p.id))!:p.weeks[0]?.id||'');setEditorScope(true);setAcademicView(false)}} onMigrate={migrateLegacy}/>:<main className="academic-home"><header className="brand"><img className="crest-logo" src="/assets/sowa-logo.png" alt="School logo"/><div><strong>SOWA LESSONS</strong><small>ACADEMIC WORKSPACE</small></div></header><h1>Academic workspace</h1><p role="status">{curriculumBusy?'Loading curriculum…':curriculumMissing?'Loading school curriculum':academicError?'Curriculum unavailable':'Connecting to curriculum server…'}</p>{curriculumMissing&&<section style={{padding:24,background:'white',border:'1px solid #dce5ee',borderRadius:12,margin:'16px 0'}}><h2>Preparing curriculum</h2><p>The server provisions the bundled curriculum automatically. Retry loading if it is temporarily unavailable.</p></section>}{academicError&&<p>No existing schemes were overwritten by this action.</p>}<button type="button" disabled={curriculumBusy} onClick={()=>void loadCurriculum()}>Retry loading</button><button type="button" disabled={!storageReady} onClick={()=>setAcademicView(false)}>Open lesson editor</button><p role="status">{storageError||(!storageReady?"Connecting to lesson storage…":"Lesson storage connected")}</p><a href="/">Return to home</a></main>}</>;
 if(!storageReady)return <main className="academic-home"><h1>Lesson workspace</h1><p role="status">{storageError||'Connecting to lesson storage…'}</p><button onClick={()=>window.location.reload()}>Retry connection</button><button onClick={()=>setAcademicView(true)}>Academic library</button></main>;
 if(!project)return <main className="academic-home"><h1>Lesson workspace</h1><p>No lesson projects yet. Create a project, choose a class and subject, or restore a previous project backup.</p>{storageError&&<p role="alert">{storageError}</p>}<div style={{display:'flex',gap:12,flexWrap:'wrap'}}><button type="button" onClick={addProject}>Create first project</button><button type="button" onClick={()=>{setEditorScope(false);setAcademicView(true)}}>Classes &amp; Subjects</button><label className="backup import-backup">Restore project backup <input type="file" accept=".json,.sowa.json,application/json" onChange={restoreBackup}/></label></div><p>Previous browser data is not automatically imported or deleted.</p></main>;
 return <div className={'shell adaptive-editor '+(editorScope?'scoped-editor ':'')+(!navOpen?'nav-collapsed ':'')+(!outlineOpen?'outline-collapsed':'')}><aside id="lesson-navigation" className="sidebar"><div className="brand"><img className="crest-logo" src="/assets/sowa-logo.png" alt="Seat of Wisdom Academy logo"/><div><strong>SOWA LESSONS</strong><small>TEXTBOOK STUDIO</small></div></div><>{editorScope?<><button className="new" onClick={async()=>{if(await flushProjectSave()){setSelectedClass(project.classId??null);setEditorScope(false);setAcademicView(true)}}}>← Back to subjects</button><button className="new" onClick={async()=>{if(await flushProjectSave()){setSelectedClass(null);setEditorScope(false);setAcademicView(true)}}}>All classes</button><div className="scope-context"><strong>{project?.className}</strong><span>{project?.subject}</span><small>{project?.term}</small><small>Subject {Math.max(scopedSubjectIndex+1,1)} of {scopedSubjects.length} · {project?.weeks.filter(weekStarted).length}/{project?.weeks.length} weeks started</small></div><div className="subject-stepper"><button type="button" disabled={scopedSubjectIndex<=0} onClick={()=>moveSubject(-1)}>← Previous subject</button><button type="button" disabled={scopedSubjectIndex<0||scopedSubjectIndex>=scopedSubjects.length-1} onClick={()=>moveSubject(1)}>Next subject →</button><label className="subject-jump"><span>Jump to subject</span><select aria-label="Jump to another subject in this class" value={project?.subjectId??''} onChange={e=>jumpSubject(e.target.value)}>{scopedSubjects.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label></div><label className="sub-label">WEEKS</label></>:<><button className="new" onClick={()=>setAcademicView(true)}>← Select class</button><button className="new" onClick={addProject}><Plus size={16}/> New project</button><label className="sub-label">PROJECTS</label><input className="project-search" placeholder="Search projects" value={search} onChange={e=>setSearch(e.target.value)}/></>}{!editorScope&&projects.filter(p=>p.name.toLowerCase().includes(search.toLowerCase())).map(p=><button className={'project '+(p.id===project.id?'active':'')} key={p.id} onClick={()=>choose(p)}><BookOpen size={16}/>{p.name}</button>)}<div className="sidebar-bottom">{editorScope?'CURRENT SUBJECT ONLY':'MODULE 15 · QUALITY CHECKS'}</div></></aside><main><section className="workspace"><div id="lesson-outline" className="outline"><div className="outline-head"><strong>Weeks &amp; Topics</strong><div className="week-nav-buttons"><button type="button" title="Previous week" disabled={project.weeks.findIndex(w=>w.id===week?.id)<=0} onClick={()=>{const i=project.weeks.findIndex(w=>w.id===week?.id);if(i>0)setWid(project.weeks[i-1].id)}}>←</button><button type="button" title="Next week" disabled={project.weeks.findIndex(w=>w.id===week?.id)>=project.weeks.length-1} onClick={()=>{const i=project.weeks.findIndex(w=>w.id===week?.id);if(i<project.weeks.length-1)setWid(project.weeks[i+1].id)}}>→</button><button title="Add week" onClick={addWeek}><Plus size={18}/></button></div></div>{project?.weeks.map((w,i)=><button key={w.id} draggable className={'week '+(week?.id===w.id?'chosen':'')+(dragWeek===w.id?' dragging':'')} onDragStart={e=>{setDragWeek(w.id);e.dataTransfer.setData('text/plain',w.id)}} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();const id=e.dataTransfer.getData('text/plain');if(project.weeks.some(x=>x.id===id))reorderWeeks(id,w.id);setDragWeek(null)}} onDragEnd={()=>setDragWeek(null)} onClick={()=>setWid(w.id)}><small>WEEK {i+1} · {weekStarted(w)?'IN PROGRESS':'NOT STARTED'}</small><span>{w.title}</span></button>)}<button className="outline-add" onClick={addWeek}>+ Add week</button><div className="topic-tree"><div className="topic-tree-head"><strong>TOPICS IN THIS WEEK</strong><button type="button" onClick={addTopicSection}>+ Add topic</button></div><small className="topic-sync-hint">{project?.sourceSchemeId?'Topic edits update this week’s Scheme of Work.':'Topic headings are part of this lesson note.'}</small>{headings.filter(h=>h.level===2).map((h,i)=><div className="topic-row" key={h.pos}>{editingTopic===h.pos?<><input aria-label="Topic title" value={topicTitle} onChange={e=>setTopicTitle(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')saveTopicTitle();if(e.key==='Escape')setEditingTopic(null)}}/><button type="button" onClick={saveTopicTitle}>Save</button><button type="button" onClick={()=>setEditingTopic(null)}>Cancel</button></>:<><button type="button" className="topic-name" onClick={()=>jumpToHeading(h.pos)}>{i+1}. {h.text||'Untitled topic'}</button><button type="button" title="Rename topic" onClick={()=>renameTopic(h.pos)}>Edit</button><button type="button" title="Move topic up" disabled={i===0} onClick={()=>moveSection(h.pos,-1)}>↑</button><button type="button" title="Move topic down" disabled={i===headings.filter(x=>x.level===2).length-1} onClick={()=>moveSection(h.pos,1)}>↓</button><button type="button" title="Remove topic" onClick={()=>removeTopic(h.pos)}>×</button></>}</div>)}</div><div className="section-tree"><strong>TOPICS &amp; SUBTOPICS</strong><small>Click to edit · arrows to move</small>{headings.map(h=><div className="section-line" key={h.pos} style={{paddingLeft:(h.level-1)*10+4}}><button title={'Jump to '+h.text} onClick={()=>jumpToHeading(h.pos)}><span className="heading-level">H{h.level}</span> {h.text||'Untitled'}</button><button title="Move section up" onClick={()=>moveSection(h.pos,-1)}>↑</button><button title="Move section down" onClick={()=>moveSection(h.pos,1)}>↓</button></div>)}</div><div className="outline-actions"><button onClick={()=>moveWeek(-1)}><ArrowUp size={15}/> Move up</button><button onClick={()=>moveWeek(1)}><ArrowDown size={15}/> Move down</button><button onClick={deleteCurrentWeek} disabled={project.weeks.length<2}><Trash2 size={15}/> Delete week</button>{deletedWeek?.projectId===project.id&&<button onClick={undoDeleteWeek}><Undo2 size={15}/> Undo delete {deletedWeek.week.title}</button>}</div></div><div className="writing">{storageError&&<div role="alert" className="storage-warning">{storageError}</div>}{editorScope&&project?.classId&&!project.sourceSchemeId&&<div className="editor-empty-scheme"><strong>No Scheme of Work is linked to this subject and term yet.</strong><span>You can still write and save lesson notes. Add topics with the sidebar, or return to the class to import a scheme.</span></div>}{editorScope&&project?.sourceSchemeId&&linkedScheme&&!linkedTopicCount&&<div className="editor-empty-scheme"><strong>This term scheme has no topics yet.</strong><span>Add the first topic from the sidebar. It will also be added to the Scheme of Work.</span></div>}<div ref={writingStage} className={'writing-stage document-desk'+(focusMode?' writing-focus':'')}>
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
{storageError&&<button onClick={()=>void flushProjectSave(true)}>Retry save</button>}
{focusMode&&<button onClick={()=>void enterNativeFocus()}>Browser fullscreen</button>}
</div></details></header>
{showGuide&&week&&<TeacherGuide key={week.id} value={week.plan??newPlan()} onChange={updateGuide} weekTitle={week.title} onClose={()=>setShowGuide(false)}/>}
{showFormatting&&<DocumentSettings key={project.id} currentWeekId={week?.id} onPrintSelection={setPrintWeekIds} settings={formatSettings} onChange={setFormatSettings} project={project} coverage={linkedScheme?checkSchemeCoverage(linkedScheme,project.weeks):undefined}/>}
<details className="editor-extras"><summary>Lesson resources</summary><SchemeReference rows={project?.schemeSnapshot} term={project?.term??""} currentWeek={(project?.weeks.findIndex(w=>w.id===week?.id)??0)+1}/><CoveragePanel scheme={academicLibrary?.schemes.find(x=>x.id===project?.sourceSchemeId)??null} weeks={project?.weeks??[]}/><LessonTemplatePicker key={project?.id} subject={project?.subject??""} disabled={!editor||!week} onApplyLayout={layout=>{setFormatSettings(prev=>({...prev,paper:layout.paper,orientation:layout.orientation}));setShowFormatting(true)}} onInsert={html=>{if(!editor||!week)return;editor.chain().focus().insertContentAt(editor.state.doc.content.size,html).run()}}/><div className="illustration-launch"><button type="button" onClick={()=>setShowIllustrations(v=>!v)}>{showIllustrations?'Hide':'Manage'} Illustrations</button><span>Review suggestions, approve images and insert them</span></div>{showIllustrations&&week&&<IllustrationLibrary items={week.illustrations??[]} onChange={updateIllustrations} onInsert={insertApprovedImage}/>}<div className="ai-launch"><button type="button" onClick={()=>setShowAI(v=>!v)}>{showAI?'Close ChatGPT Assistant':'Generate with ChatGPT'}</button><span>Prepare prompt → use ChatGPT → review → insert</span></div>{showAI&&week&&<ChatGPTBridge project={project} week={week} onClose={()=>setShowAI(false)} onInsert={insertAIContent}/>}</details><div className="editor-sticky-tools"><EditorToolbar editor={editor} weekId={week?.id} revisions={week?.revisions??[]} onCheckpoint={html=>patch(p=>({...p,weeks:p.weeks.map(w=>w.id===week?.id?{...w,revisions:addRevision(w.revisions,html)}:w)}))} onImage={()=>imageInput.current?.click()}/><input ref={imageInput} hidden type="file" accept="image/*" onChange={addImage}/><ImageLayoutControls editor={editor}/></div>{week&&<PagedEditor editor={editor} documentKey={project.id+'/'+week.id} settings={formatSettings} title={lessonHeading(week,project.weeks.indexOf(week)+1)} context={lessonContext(project)} expanded={focusMode} onExpand={()=>void(focusMode?leaveFocus():enterFocus())}/>}</div></div></section></main><PrintableDocument project={project} settings={formatSettings} printWeekIds={printWeekIds}/></div>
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
createRoot(document.getElementById('root')!).render(<React.StrictMode>{window.location.pathname==='/'?<Landing/>:<AuthGate><App/></AuthGate>}</React.StrictMode>);
