import {getClasses,type AcademicLibrary,type SchemeOfWork,type Term} from './academic';
import type {ClassExportProject,SubjectExportGroup} from './classExportSelection';
import {lessonScope} from './lessonScope';

export type SchemeRow={week:number;topic:string;content:string};
const key=(value:string)=>value.toLowerCase().replace(/[\s-]+/g,'');
// Only accept a scheme that belongs to the same classified lesson, session and term.
export function exportSchemeHeader(project:ClassExportProject,library:AcademicLibrary){
 const source=library.schemes.find(s=>s.id===project.sourceSchemeId);
 const session=project.sessionId??source?.sessionId;
 const classes=getClasses(library);
 const cls=classes.find(c=>c.id===(project.classId??source?.classId))??
  (!project.classId&&!source?classes.find(c=>key(c.name)===key(project.className)):undefined);
 if(!session||!cls)return;
 const subject=lessonScope(library,cls.id,cls.name,session,project.term as Term)(project);
 if(!subject)return;
 const matches=library.schemes.filter(s=>s.sessionId===session&&s.classId===cls.id&&s.subjectId===subject.id&&s.term===project.term);
 return source?matches.find(s=>s.id===source.id):matches.length===1?matches[0]:undefined;
}

export function schemeRows(scheme:SchemeOfWork):SchemeRow[]{
 // Do not replace a real saved snapshot with an empty scheme template.
 if(!scheme.weeks.some(w=>w.topics.some(t=>t.title.trim())||w.notes.trim()))return [];
 return [...scheme.weeks].sort((a,b)=>a.number-b.number).flatMap(w=>{
  const topics=[...w.topics].filter(t=>t.title.trim()).sort((a,b)=>a.order-b.order);
  if(!topics.length)return [{week:w.number,topic:'',content:w.notes}];
  return topics.map((t,i)=>({week:w.number,topic:t.title,
   content:[...new Set([...t.subtopics,...t.contentOutline,...(i===topics.length-1&&w.notes?[w.notes]:[])].map(s=>s.trim()).filter(Boolean))].join('\n')}));
 });
}
export function snapshotRows(rows:SchemeRow[]|undefined){
 return (rows??[]).flatMap(row=>{
  if(!row||!Number.isSafeInteger(row.week)||row.week<1)return [];
  const topic=typeof row.topic==='string'?row.topic:'',content=typeof row.content==='string'?row.content:'';
  return topic.trim()||content.trim()?[{week:row.week,topic,content}]:[];
 }).sort((a,b)=>a.week-b.week);
}
export function missingSchemeMessage(groups:SubjectExportGroup[]){
 const missing=groups.filter(g=>!g.projects.some(p=>p.schemeSnapshot?.length)).map(g=>g.name);
 return missing.length?' No saved scheme of work for: '+missing.join(', ')+'.':'';
}
