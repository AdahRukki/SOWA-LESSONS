import {lessonScope} from './lessonScope';
import type {AcademicLibrary,ClassId,Term} from './academic';
import {TERMS,getClasses} from './academic';
type Lesson={id:string;name:string;className:string;subject:string;term:string;sessionId?:string;classId?:ClassId;subjectId?:string;sourceSchemeId?:string;weekCount?:number;weeks:{id:string;title:string}[]};
type Props={library:AcademicLibrary;classId:ClassId;subjectId:string;lessons:Lesson[];onOpen:(id:string)=>void};
export default function AcademicLessons({library,classId,subjectId,lessons,onOpen}:Props){
 const session=library.sessions.find(x=>x.active)??library.sessions[0];
 const subject=library.subjects.find(x=>x.id===subjectId&&x.classId===classId);
 const activeSchemes=library.schemes.filter(s=>s.sessionId===session?.id&&s.classId===classId&&s.subjectId===subjectId);
 const className=getClasses(library).find(c=>c.id===classId)?.name??classId;
 return <section className="academic-lessons"><h3>Lesson notes — {session?.label}</h3><p>Open an existing lesson document, or create a new one from the term topics. Existing lesson notes are not overwritten.</p>
 {TERMS.map(term=>{const scheme=activeSchemes.find(s=>s.term===term);const resolve=lessonScope(library,classId,className,session?.id,term);const docs=subject?lessons.filter(p=>resolve(p)?.id===subjectId):[];
 return <div className="academic-lesson-term" key={term}><h4>{term} <small>Scheme: {scheme?.status??'Not created'}</small></h4>{docs.length?docs.map(p=><button type="button" key={p.id} onClick={()=>onOpen(p.id)}>{p.name} · {p.weekCount??p.weeks.length} weeks · Open editor</button>):<p>No lesson notes saved for this term.</p>}</div>})}
 <small>Unclassified legacy documents remain available in the existing lesson editor and migration tool.</small></section>
}
