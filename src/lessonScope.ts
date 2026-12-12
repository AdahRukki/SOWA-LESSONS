import {ss3Subject} from '../shared/ss3Subjects.mjs';
import type {AcademicLibrary,AcademicSubject,Term} from './academic';

type Link = {
 id:string; subject:string; className:string; term:string;
 sessionId?:string; classId?:string; subjectId?:string; sourceSchemeId?:string;
};
const normal=(s:string)=>String(s??'').trim().toLowerCase().replace(/\s+/g,' ');
const classKey=(s:string)=>normal(s).replace(/[ -]/g,'');

// All the links a document carries must agree. A legacy link can fill a
// missing field, but cannot override a different class, year, subject or term.
export function lessonScope(library:AcademicLibrary,classId:string,className:string,sessionId:string,term:Term){
 const subjects=library.subjects.filter(s=>s.active&&s.classId===classId);
 const schemes=new Map(library.schemes.map(s=>[s.id,s]));
 const key=(name:string)=>normal(ss3Subject(classId,name)??name);
 return function resolve(project:Link):AcademicSubject|undefined{
  if(project.id==='demo'||project.term!==term)return;
  const source=project.sourceSchemeId?schemes.get(project.sourceSchemeId):undefined;
  if(project.sourceSchemeId&&!source)return;
  if(source&&(source.sessionId!==sessionId||source.classId!==classId||source.term!==term||
   (project.subjectId&&source.subjectId!==project.subjectId)))return;
  if((project.sessionId??source?.sessionId)!==sessionId)return;
  const resolvedClass=project.classId??source?.classId;
  if(resolvedClass?resolvedClass!==classId:classKey(project.className)!==classKey(className))return;
  const subjectId=project.subjectId??source?.subjectId;
  const matches=subjects.filter(s=>subjectId?s.id===subjectId:key(s.name)===key(project.subject));
  if(matches.length!==1)return;
  const subject=matches[0];
  if(project.subject&&(ss3Subject(classId,subject.name)||ss3Subject(classId,project.subject))&&
    key(subject.name)!==key(project.subject))return;
  return subject;
 };
}
