import {useState} from 'react';
import {ArrowUp,ArrowDown,GripVertical,Plus,Archive,RotateCcw,Pencil} from 'lucide-react';
import {createSubject,type AcademicLibrary,type ClassId} from './academic';
import {orderedClassSubjects,reorderActiveSubjects,setSubjectActive,subjectNameKey,missingBundledSubjects} from './subjectOrder';
type Props={onManage:(open:()=>void)=>void;classId:ClassId;library:AcademicLibrary;onChange:(next:AcademicLibrary)=>void;onOpen:(id:string)=>void;bundledNames:string[];onScheme:(id:string)=>void;onBrowse:(name:string)=>void;canOpen:boolean};
export default function SubjectManager({onManage,classId,library,onChange,onOpen,onScheme,bundledNames,onBrowse,canOpen}:Props){
 const [managing,setManaging]=useState(false);
 const [name,setName]=useState('');
 const [editing,setEditing]=useState<string|null>(null);
 const [draft,setDraft]=useState('');
 const [error,setError]=useState('');
 const [dragged,setDragged]=useState<string|null>(null);
 const [target,setTarget]=useState<string|null>(null);
 const [notice,setNotice]=useState('');
 const subjects=orderedClassSubjects(library,classId);
 const active=subjects.filter(s=>s.active),archived=subjects.filter(s=>!s.active);
 const missing=missingBundledSubjects(library,classId,bundledNames);
 const commit=(next:AcademicLibrary,message:string)=>{if(next!==library)onChange(next);setError('');setNotice(message)};
 const unique=(value:string,exclude?:string)=>!subjects.some(s=>s.id!==exclude&&subjectNameKey(s.name,classId)===subjectNameKey(value,classId));
 function add(e:React.FormEvent){
  e.preventDefault();const title=name.trim();if(!title){setError('Enter a subject name.');return}
  if(!unique(title)){setError('This subject already exists. Restore it below if it was removed.');return}
  const last=subjects.reduce((max,s)=>Math.max(max,s.order),0);
  try{commit({...library,subjects:[...library.subjects,createSubject(classId,title,last+1,library)]},title+' added.');setName('')}catch(e){setError(String(e))}
 }
 function rename(id:string){const title=draft.trim();if(!title){setError('Subject name cannot be empty.');return}if(!unique(title,id)){setError('This subject already exists in this class.');return}commit({...library,subjects:library.subjects.map(s=>s.id===id&&s.classId===classId?{...s,name:title}:s)},'Subject renamed.');setEditing(null)}
 function remove(id:string){const subject=active.find(s=>s.id===id);if(!subject||!window.confirm('Remove '+subject.name+' from this class? Existing schemes and lesson notes will be preserved. You can restore it later.'))return;commit(setSubjectActive(library,classId,id,false),subject.name+' removed from the active class list.')}
 function restore(id:string){commit(setSubjectActive(library,classId,id,true),'Subject restored.')}
 function move(from:string,to:string){if(from===to)return;commit(reorderActiveSubjects(library,classId,from,to),'Subject order updated.')}
 function closeManage(){setManaging(false);setEditing(null);setDragged(null);setTarget(null);setError('')}
 return <div className="subject-card-manager">
 <div className="subject-manager-toolbar"><span>{active.length} active subjects</span><button type="button" className={managing?'subject-manage-done':'subject-manage-start'} aria-expanded={managing} onClick={()=>managing?closeManage():onManage(()=>setManaging(true))}>{managing?'Done managing':'Manage subjects'}</button></div>
 {managing&&<><p className="studio-hint">Drag cards into your preferred order, or use the arrows. Changes save to the central curriculum.</p><form className="subject-add" onSubmit={add}><label htmlFor="subject-name">Add a subject</label><div><input id="subject-name" value={name} onChange={e=>setName(e.target.value)} maxLength={100} placeholder="e.g. Mathematics"/><button type="submit"><Plus size={15}/> Add subject</button></div></form></>}
 {error&&<p role="alert" className="subject-error">{error}</p>}{notice&&<p className="subject-manager-notice" role="status">{notice}</p>}
 <div className="studio-subject-grid">{active.map((subject,i)=><div key={subject.id} className={'studio-subject-card subject-managed-card'+(dragged===subject.id?' subject-dragging':'')+(target===subject.id&&dragged!==subject.id?' subject-drop-target':'')} onDragOver={e=>{if(managing&&dragged){e.preventDefault();e.dataTransfer.dropEffect='move';setTarget(subject.id)}}} onDrop={e=>{if(!managing||!dragged)return;e.preventDefault();move(dragged,subject.id);setDragged(null);setTarget(null)}}>
 <div className="subject-managed-title">{managing&&<span className="subject-drag-handle" draggable title="Drag to reorder" onDragStart={e=>{e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',subject.id);setDragged(subject.id)}} onDragEnd={()=>{setDragged(null);setTarget(null)}}><GripVertical size={18}/></span>}<div>{editing===subject.id&&managing?<input aria-label={'Rename '+subject.name} autoFocus value={draft} maxLength={100} onChange={e=>setDraft(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')rename(subject.id);if(e.key==='Escape')setEditing(null)}}/>:<strong>{subject.name}</strong>}<small>{!managing&&<button type="button" onClick={()=>onBrowse(subject.name)}>View all terms</button>} {managing?'Position '+(i+1)+' · ':''}{library.schemes.filter(s=>s.subjectId===subject.id).length} term schemes</small></div></div>
 {managing?<div className="subject-card-actions">{editing===subject.id?<><button type="button" onClick={()=>rename(subject.id)}>Save</button><button type="button" onClick={()=>setEditing(null)}>Cancel</button></>:<><button type="button" title="Move earlier" aria-label={'Move '+subject.name+' earlier'} disabled={i===0} onClick={()=>move(subject.id,active[i-1].id)}><ArrowUp size={16}/></button><button type="button" title="Move later" aria-label={'Move '+subject.name+' later'} disabled={i===active.length-1} onClick={()=>move(subject.id,active[i+1].id)}><ArrowDown size={16}/></button><button type="button" onClick={()=>{setEditing(subject.id);setDraft(subject.name);setError('')}}><Pencil size={14}/> Rename</button><button type="button" className="subject-remove" onClick={()=>remove(subject.id)}><Archive size={14}/> Remove</button></>}</div>:<div className="subject-card-actions"><button type="button" onClick={()=>onScheme(subject.id)}>Scheme of Work</button><button type="button" disabled={!canOpen} onClick={()=>onOpen(subject.id)}>Lesson Notes</button></div>}
 </div>)}</div>
 {!active.length&&<p className="academic-empty">No active subjects. Use Manage subjects to add or restore a subject.</p>}
 {managing&&<section className="subject-archive"><h3>Removed subjects ({archived.length})</h3>{archived.length?archived.map(s=><div className="subject-archive-row" key={s.id}><span>{s.name}</span><button type="button" onClick={()=>restore(s.id)}><RotateCcw size={14}/> Restore</button></div>):<p>No removed subjects.</p>}<small>Removed subjects are hidden from the class and new class exports, not permanently deleted. Saved notes and schemes remain intact.</small></section>}
 {missing.length>0&&<details className="subject-bundled-library"><summary>Other subjects available in the curriculum library ({missing.length})</summary><div className="studio-subject-grid">{missing.map(n=><div className="studio-subject-card" key={n}><div><strong>{n}</strong><small>Not installed in this class</small></div><button type="button" onClick={()=>onBrowse(n)}>Review available schemes →</button></div>)}</div></details>}
 </div>;
}
