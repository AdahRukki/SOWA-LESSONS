import {getClasses,type AcademicLibrary,type ClassId,type Term} from './academic';
import type {PrintableWeek} from './DocumentSettings';
export type ClassExportProject={id:string;name:string;className:string;subject:string;term:string;sessionId?:string;classId?:ClassId;subjectId?:string;sourceSchemeId?:string;weekCount?:number;weeks:PrintableWeek[];schemeSnapshot?:{week:number;topic:string;content:string}[]};
export type SubjectExportGroup={id:string;name:string;projects:ClassExportProject[]};
const normalize=(value:string)=>(value??'').trim().toLowerCase();
export function classExportGroups(library:AcademicLibrary,projects:ClassExportProject[],classId:ClassId,className:string,sessionId:string,term:Term):SubjectExportGroup[]{
 const subjects=library.subjects.filter(s=>s.classId===classId&&s.active).sort((a,b)=>a.order-b.order||a.name.localeCompare(b.name));
 const groups=subjects.map(s=>({id:s.id,name:s.name,projects:[] as ClassExportProject[]}));
 const schemes=new Map(library.schemes.map(s=>[s.id,s]));
 for(const project of projects){
  if(project.id==='demo'||project.term!==term||!(project.weekCount??project.weeks.length))continue;
  const source=project.sourceSchemeId?schemes.get(project.sourceSchemeId):undefined;
  // Never infer a session from an unclassified document.
  if((project.sessionId??source?.sessionId)!==sessionId)continue;
  if(project.sessionId&&source&&project.sessionId!==source.sessionId&&!project.classId)continue;
  const resolvedClass=project.classId??source?.classId;
  if(resolvedClass?resolvedClass!==classId:normalize(project.className)!==normalize(className))continue;
  const subjectId=project.subjectId??source?.subjectId;
  const group=subjectId?groups.find(g=>g.id===subjectId):groups.find(g=>normalize(g.name)===normalize(project.subject));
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
