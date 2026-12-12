/**
 * SOWA Lessons academic structure (v1).
 * A master curriculum is shared between branches; branch overrides can be added later.
 * Schemes are independent from existing lesson-note projects to preserve legacy work.
 */
export const ACADEMIC_CLASSES = [
 {id:'nursery-1',name:'Nursery 1',stage:'Nursery',rank:1},
 {id:'nursery-2',name:'Nursery 2',stage:'Nursery',rank:2},
 {id:'nursery-3',name:'Nursery 3',stage:'Nursery',rank:3},
 ...Array.from({length:6},(_,i)=>({id:'basic-'+(i+1),name:'Basic '+(i+1),stage:'Primary',rank:i+4})),
 ...Array.from({length:3},(_,i)=>({id:'jss-'+(i+1),name:'JSS '+(i+1),stage:'Junior Secondary',rank:i+10})),
 ...Array.from({length:3},(_,i)=>({id:'ss-'+(i+1),name:'SS '+(i+1),stage:'Senior Secondary',rank:i+13}))
] as const;
export type ClassId = typeof ACADEMIC_CLASSES[number]['id'];
export type SchoolStage = typeof ACADEMIC_CLASSES[number]['stage'];
export interface AcademicClass {id:ClassId;name:string;stage:string;rank:number;active:boolean}
export function getClasses(library:AcademicLibrary):AcademicClass[]{return (library.classes??ACADEMIC_CLASSES.map(c=>({...c,active:true}))).slice().sort((a,b)=>a.rank-b.rank)}
export type Term = 'First Term'|'Second Term'|'Third Term';
export const TERMS:readonly Term[]=['First Term','Second Term','Third Term'];
export type SchemeStatus='draft'|'in-review'|'approved';
export interface AcademicSession { id:string; label:string; startsIn:number; active:boolean }
export interface AcademicSubject { id:string; classId:ClassId; name:string; order:number; active:boolean }
export interface SchemeTopic { id:string; title:string; subtopics:string[]; learningObjectives:string[]; contentOutline:string[]; activities:string[]; resources:string[]; order:number }
export interface SchemeWeek { id:string; number:number; topics:SchemeTopic[]; notes:string }
export interface SchemeOfWork {
 weekCount?:number;topicCount?:number;
 id:string;sessionId:string;classId:ClassId;subjectId:string;term:Term;
 status:SchemeStatus;weeks:SchemeWeek[];approvedAt?:string;updatedAt:string;version:1
}
export interface AcademicLibrary {catalogue?:boolean;version:1;sessions:AcademicSession[];subjects:AcademicSubject[];schemes:SchemeOfWork[];classes?:AcademicClass[]}
export function makeAcademicSession(startYear:number):AcademicSession {
 if(!Number.isInteger(startYear)||startYear<2000||startYear>2200)throw Error('Invalid academic session year');
 return {id:String(startYear)+'-'+String(startYear+1),label:String(startYear)+'/'+String(startYear+1),startsIn:startYear,active:false}
}
export function createAcademicLibrary(startYear=2026):AcademicLibrary{
 return {version:1,sessions:[{...makeAcademicSession(startYear),active:true}],subjects:[],schemes:[],classes:ACADEMIC_CLASSES.map(c=>({...c,active:true}))}
}
export function classById(id:string,library?:AcademicLibrary){return library?getClasses(library).find(c=>c.id===id):ACADEMIC_CLASSES.find(c=>c.id===id)}
export function createSubject(classId:ClassId,name:string,order:number,library?:AcademicLibrary):AcademicSubject{
 if(!classById(classId,library))throw Error('Unknown class');
 const title=name.trim();if(!title)throw Error('Subject name is required');
 return {id:crypto.randomUUID(),classId,name:title,order,active:true}
}
export function createScheme(sessionId:string,classId:ClassId,subjectId:string,term:Term,weeks=12,library?:AcademicLibrary):SchemeOfWork{
 if(!classById(classId,library))throw Error('Unknown class');
 if(!TERMS.includes(term))throw Error('Unknown term');
 if(!Number.isInteger(weeks)||weeks<1||weeks>24)throw Error('Weeks must be between 1 and 24');
 return {id:crypto.randomUUID(),sessionId,classId,subjectId,term,status:'approved',approvedAt:new Date().toISOString(),version:1,updatedAt:new Date().toISOString(),weeks:Array.from({length:weeks},(_,i)=>({id:crypto.randomUUID(),number:i+1,topics:[],notes:''}))}
}
export function addTopic(week:SchemeWeek,title:string):SchemeWeek{
 if(!title.trim())throw Error('Topic title is required');
 return {...week,topics:[...week.topics,{id:crypto.randomUUID(),title:title.trim(),subtopics:[],learningObjectives:[],contentOutline:[],activities:[],resources:[],order:week.topics.length+1}]}
}
export function findScheme(library:AcademicLibrary,sessionId:string,classId:ClassId,subjectId:string,term:Term){
 return library.schemes.find(s=>s.sessionId===sessionId&&s.classId===classId&&s.subjectId===subjectId&&s.term===term);
}
export function validateAcademicLibrary(library:AcademicLibrary):string[]{
 const problems:string[]=[];
 if(!library||library.version!==1||!Array.isArray(library.sessions)||
    !Array.isArray(library.subjects)||!Array.isArray(library.schemes)||
    (library.classes!==undefined&&!Array.isArray(library.classes)))return ['Invalid curriculum directory.'];
 const id=(item:{id:string})=>item&&typeof item.id==='string'&&item.id.length>0;
 const named=(item:{id:string;name:string})=>id(item)&&typeof item.name==='string';
 if(library.classes?.some(c=>!named(c)||typeof c.stage!=='string')||
    library.sessions.some(s=>!id(s)||typeof s.label!=='string')||
    library.subjects.some(s=>!named(s)||typeof s.classId!=='string'))return ['Invalid class, session or subject record.'];
 const keys=new Set<string>(),schemeIds=new Set<string>();
 for(const [i,s] of library.schemes.entries()){
  if(!id(s)||!Array.isArray(s.weeks)||!TERMS.includes(s.term)){
   problems.push('Invalid scheme at position '+(i+1));continue;
  }
  const key=[s.sessionId,s.classId,s.subjectId,s.term].join('/');
  if(keys.has(key)||schemeIds.has(s.id))problems.push('Duplicate scheme: '+key);
  keys.add(key);schemeIds.add(s.id);
  if(!library.sessions.some(x=>x.id===s.sessionId))problems.push('Unknown session: '+key);
  if(!library.subjects.some(x=>x.id===s.subjectId&&x.classId===s.classId))problems.push('Unknown subject: '+key);
  const nums=new Set<number>(), weekIds=new Set<string>();
  for(const [index,w] of s.weeks.entries()){
   if(!id(w)||!Number.isInteger(w.number)||!Array.isArray(w.topics)||
      w.topics.some(t=>!id(t)||typeof t.title!=='string'||
       [t.subtopics,t.learningObjectives,t.contentOutline,t.activities,t.resources].some(list=>!Array.isArray(list)||list.some(x=>typeof x!=='string')))){
    problems.push('Invalid week or topic: '+key+' at position '+(index+1));continue;
   }
   if(nums.has(w.number)||weekIds.has(w.id))problems.push('Repeated week: '+key+' week '+w.number);
   nums.add(w.number);weekIds.add(w.id);
  }
 }
 return problems;
}
