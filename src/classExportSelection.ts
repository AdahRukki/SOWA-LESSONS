import {lessonScope} from './lessonScope';
import {getClasses,type AcademicLibrary,type ClassId,type Term} from './academic';
import type {PrintableWeek} from './DocumentSettings';
export type ClassExportProject={id:string;name:string;className:string;subject:string;term:string;sessionId?:string;classId?:ClassId;subjectId?:string;sourceSchemeId?:string;weekCount?:number;weeks:PrintableWeek[];schemeSnapshot?:{week:number;topic:string;content:string}[]};
export type SubjectExportGroup={id:string;name:string;projects:ClassExportProject[]};
const normalize=(value:string)=>(value??'').trim().toLowerCase();
export function classExportGroups(library:AcademicLibrary,projects:ClassExportProject[],classId:ClassId,className:string,sessionId:string,term:Term):SubjectExportGroup[]{
 const subjects=library.subjects.filter(s=>s.classId===classId&&s.active).sort((a,b)=>a.order-b.order||a.name.localeCompare(b.name));
 const groups=subjects.map(s=>({id:s.id,name:s.name,projects:[] as ClassExportProject[]}));
 const resolve=lessonScope(library,classId,className,sessionId,term);
 for(const project of projects){
  if(!(project.weekCount??project.weeks.length))continue;
  const subject=resolve(project);
  const group=subject&&groups.find(g=>g.id===subject.id);
  if(group)group.projects.push(project);
 }
 return groups.filter(g=>g.projects.length||subjects.some(s=>s.id===g.id&&s.active));
}

export const subjectKey=(name:string)=>normalize(name).replace(/\s+/g,' ');
export function subjectClassGroups(library:AcademicLibrary,projects:ClassExportProject[],key:string,sessionId:string,term:Term,stage?:string):SubjectExportGroup[]{
 return getClasses(library).filter(c=>c.active&&(!stage||c.stage===stage)).flatMap(c=>{
  const matching=library.subjects.filter(s=>s.active&&s.classId===c.id&&subjectKey(s.name)===key);
  if(!matching.length)return [];
  const ids=new Set(matching.map(s=>s.id));
  const selected=classExportGroups(library,projects,c.id,c.name,sessionId,term).filter(g=>ids.has(g.id)).flatMap(g=>g.projects);
  return [{id:c.id,name:c.name,projects:selected}];
 });
}
