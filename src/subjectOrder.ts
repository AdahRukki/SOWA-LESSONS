import {ss3Subject} from '../shared/ss3Subjects.mjs';
import type {AcademicLibrary,AcademicSubject,ClassId} from './academic';
export const subjectNameKey=(name:string,classId='')=>(ss3Subject(classId,name)??name).trim().toLowerCase();
export function orderedClassSubjects(library:AcademicLibrary,classId:ClassId):AcademicSubject[]{
 return library.subjects.filter(s=>s.classId===classId).sort((a,b)=>a.order-b.order||a.name.localeCompare(b.name)||a.id.localeCompare(b.id));
}
export function reorderActiveSubjects(library:AcademicLibrary,classId:ClassId,fromId:string,toId:string):AcademicLibrary{
 const all=orderedClassSubjects(library,classId),active=all.filter(s=>s.active);
 const from=active.findIndex(s=>s.id===fromId),to=active.findIndex(s=>s.id===toId);
 if(from<0||to<0||from===to)return library;
 const [moved]=active.splice(from,1);active.splice(to,0,moved);
 // Preserve archived subjects and every other class's records.
 const order=new Map([...active,...all.filter(s=>!s.active)].map((s,i)=>[s.id,i+1]));
 return {...library,subjects:library.subjects.map(s=>s.classId===classId&&order.has(s.id)?{...s,order:order.get(s.id)!}:s)};
}
export function setSubjectActive(library:AcademicLibrary,classId:ClassId,id:string,active:boolean):AcademicLibrary{
 const subject=library.subjects.find(s=>s.id===id&&s.classId===classId);
 if(!subject||subject.active===active)return library;
 return {...library,subjects:library.subjects.map(s=>s.id===id&&s.classId===classId?{...s,active}:s)};
}
export function missingBundledSubjects(library:AcademicLibrary,classId:ClassId,names:string[]):string[]{
 const known=new Set(orderedClassSubjects(library,classId).map(s=>subjectNameKey(s.name,classId)));
 return [...new Map(names.filter(n=>!known.has(subjectNameKey(n,classId))).map(n=>[subjectNameKey(n,classId),n])).values()].sort((a,b)=>a.localeCompare(b));
}
