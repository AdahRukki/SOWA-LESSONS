import {useEffect,useState,useRef,useMemo} from 'react';
import {useEditor} from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Table from '@tiptap/extension-table';
import TableRow from '@tiptap/extension-table-row';
import TableHeader from '@tiptap/extension-table-header';
import TableCell from '@tiptap/extension-table-cell';
import {LayoutImage} from './LayoutImage';
import PagedEditor from './PagedEditor';
import EditorToolbar from './EditorToolbar';
import {editorFormatting} from './EditorFormatting';
import {lessonHeading,lessonContext} from './paperLayout';
import {WeekPdfButton} from './WeekPdfButton';
import {DEFAULT_SETTINGS} from './DocumentSettings';
import ImageLayoutControls from './ImageLayoutControls';
import {Figure} from './Figure';
import {classById,type AcademicLibrary} from './academic';
type Week={id:string;title:string;content:string};
type Project={id:string;name:string;className:string;subject:string;term:string;weeks:Week[]};
import {useStudioLoads,LoadNotice,SignInLink} from './useStudioLoads';
import {patchStudio} from './offlineStorage';
import {DraftWarning,PreviousDrafts,useDraft,type WeekDraft} from './recovery';
import {errorMessage,recheckAccess} from './studioApi';

function LessonBody({project,week,canEdit,onSaved,onStateChange}:{project:Project;week:Week;canEdit:boolean;onSaved:(content:string)=>void;onStateChange:(state:{dirty:boolean;busy:boolean})=>void}){
 const [original,setOriginal]=useState(week.content),[draft,setDraft]=useState<string|null>(null),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
 const imageInput=useRef<HTMLInputElement>(null);
 const dirty=draft!==null&&draft!==original;
 useEffect(()=>{onStateChange({dirty,busy})},[dirty,busy,onStateChange]);
 const editor=useEditor({extensions:[StarterKit.configure({heading:{levels:[1,2,3,4]}}),LayoutImage.configure({allowBase64:true}),Figure,Table.configure({resizable:true}),TableRow,TableHeader,TableCell,...editorFormatting],content:week.content,editable:canEdit,editorProps:{attributes:{class:'lesson-body',spellcheck:'true'}},onUpdate:({editor})=>{if(canEdit&&editor.isEditable){setDraft(editor.getHTML());setNotice('')}}});
 useEffect(()=>{if(!dirty)return;const before=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue=''};window.addEventListener('beforeunload',before);return()=>window.removeEventListener('beforeunload',before)},[dirty]);
 useEffect(()=>{if(editor)editor.setEditable(canEdit&&!busy,false)},[editor,canEdit,busy]);
 const copy=useMemo<WeekDraft|null>(()=>canEdit&&dirty&&draft!==null?{
  format:'sowa-week-v1',projectId:project.id,weekId:week.id,original,content:draft,updatedAt:new Date().toISOString()
 }:null,[draft,original,dirty,canEdit,project.id,week.id]);
 const draftState=useDraft(JSON.stringify([project.id,week.id]),copy);
 async function save(){
  if(!dirty||draft===null||busy||!canEdit)return;
  setBusy(true);setNotice('');
  try{
   await recheckAccess();
   await patchStudio('/api/lessons/'+encodeURIComponent(project.id)+'/weeks/'+encodeURIComponent(week.id),{previousContent:original,content:draft});
   setOriginal(draft);onSaved(draft);setNotice('Lesson saved.');
  }catch(e){setNotice(errorMessage(e))}finally{setBusy(false)}
 }
 function download(){const blob=new Blob([draft??original],{type:'text/html'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='lesson-backup.html';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
 return <section className="staff-document"><header className="studio-document-head"><div className="doc-identity"><small>{lessonContext(project)}</small><strong>{week.title}</strong></div>{canEdit&&<button disabled={busy||!dirty} onClick={()=>void save()}>{busy?'Saving…':'Save lesson'}</button>}<WeekPdfButton project={project} week={week} editor={editor} settings={DEFAULT_SETTINGS}/></header>
 {canEdit&&<>
 <PreviousDrafts filter={d=>d.format==='sowa-week-v1'&&d.projectId===project.id&&d.weekId===week.id&&d.content!==original}
  onRestore={d=>{
   if(!editor||busy||d.format!=='sowa-week-v1')return;
   if(d.original!==original){setNotice('The server lesson has changed. Download the draft to compare both copies.');return}
   if(dirty&&!window.confirm('Replace the edit in this tab with the selected draft?'))return;
   editor.commands.setContent(d.content,false);setDraft(d.content);setNotice('Draft opened. Review it before saving.');
  }}/>
 <DraftWarning state={draftState} draft={copy}/>
 <div className="editor-sticky-tools"><EditorToolbar editor={editor} weekId={week.id} revisions={[]} onImage={()=>imageInput.current?.click()}/><ImageLayoutControls editor={editor}/></div>
 <input hidden ref={imageInput} type="file" accept="image/*" onChange={async e=>{const f=e.target.files?.[0];e.target.value='';if(!f||!editor)return;if(f.size>1300000){setNotice('Choose an image smaller than 1.3 MB.');return}const reader=new FileReader();reader.onload=()=>{if(!editor.isDestroyed)editor.chain().focus().setImage({src:String(reader.result),alt:f.name}).run()};reader.readAsDataURL(f)}}/>
 <div className="staff-save"><span role="status">{notice||(dirty?(draftState==='stored'?'Saved on this device · Unsaved on server':'Unsaved changes'):'Saved')}</span><div className="recovery-actions"><SignInLink/><button onClick={download}>Back up week</button></div></div></>}
 <PagedEditor editor={editor} documentKey={project.id+'/'+week.id} title={lessonHeading(week,project.weeks.indexOf(week)+1)} context={lessonContext(project)} settings={DEFAULT_SETTINGS}/></section>
}
export function ReadOnlyLibrary({canEdit=false}:{canEdit?:boolean}){
 const [projects,setProjects]=useState<Project[]>([]),[curriculum,setCurriculum]=useState<AcademicLibrary|null>(null);
 const [lessonState,setLessonState]=useState({dirty:false,busy:false});
 const [pid,setPid]=useState(''),[wid,setWid]=useState(''),[search,setSearch]=useState(''),[schemeId,setSchemeId]=useState('');
 const loads=useStudioLoads<Project>(setCurriculum,data=>{
  setProjects(data.projects);setPid(data.projects[0]?.id??'');setWid(data.projects[0]?.weeks[0]?.id??'');
 });
 const project=projects.find(p=>p.id===pid),week=project?.weeks.find(w=>w.id===wid);
 const matching=projects.filter(p=>[p.name,p.className,p.subject,p.term].join(' ').toLowerCase().includes(search.toLowerCase())||p.id===pid);
 const scheme=curriculum?.schemes.find(s=>s.id===schemeId);
 function switchProject(id:string){if(lessonState.busy|| (lessonState.dirty&&!window.confirm('Discard unsaved lesson changes?')))return;setLessonState({dirty:false,busy:false});setPid(id);setWid(projects.find(p=>p.id===id)?.weeks[0]?.id??'')}
 function switchWeek(id:string){if(lessonState.busy|| (lessonState.dirty&&!window.confirm('Discard unsaved lesson changes?')))return;setLessonState({dirty:false,busy:false});setWid(id)}
 return <main className="staff-library">
  <h1>{canEdit?'Lesson editor':'Academic library'}</h1>
  <p>{canEdit?'Edit and save individual lesson weeks. Curriculum and accounts are managed by administrators.':'Read lesson notes and schemes of work.'}</p>
  <LoadNotice loads={loads}/>
  {canEdit&&loads.workspace.status==='failed'&&<PreviousDrafts/>}
  {curriculum&&<details><summary>Schemes of work</summary>
   <label>Scheme <select value={schemeId} onChange={e=>setSchemeId(e.target.value)}>
    <option value="">Select scheme</option>
    {curriculum.schemes.map(s=><option key={s.id} value={s.id}>{classById(s.classId,curriculum)?.name??s.classId} — {curriculum.subjects.find(x=>x.id===s.subjectId)?.name??s.subjectId} — {s.term} — {s.sessionId}</option>)}
   </select></label>
   {scheme&&<div>{scheme.weeks.map(w=><section key={w.id}><h3>Week {w.number}</h3>
    <ul>{w.topics.map(t=><li key={t.id}>{t.title}{t.subtopics.length>0&&<ul>{t.subtopics.map((sub,i)=><li key={i}>{sub}</li>)}</ul>}</li>)}</ul>
    {w.notes&&<p>{w.notes}</p>}</section>)}</div>}
  </details>}
  {loads.workspace.status==='ready'&&<>
   <h2>Lesson notes</h2>
   <div className="staff-pickers">
    <label>Find lesson <input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Class, subject or term"/></label>
    <label>Lesson <select disabled={lessonState.busy} value={pid} onChange={e=>switchProject(e.target.value)}>
     {matching.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
    </select></label>
    <label>Week <select disabled={lessonState.busy} value={wid} onChange={e=>switchWeek(e.target.value)}>
     {project?.weeks.map((w,i)=><option key={w.id} value={w.id}>Week {i+1} — {w.title}</option>)}
    </select></label>
   </div>
   {project&&week?<LessonBody key={JSON.stringify([project.id,week.id])} project={project} week={week} canEdit={canEdit}
    onStateChange={setLessonState} onSaved={content=>setProjects(prev=>prev.map(p=>p.id===project.id?{...p,weeks:p.weeks.map(w=>w.id===week.id?{...w,content}:w)}:p))}/>:
    <p>No lesson weeks available.</p>}
  </>}
 </main>
}
