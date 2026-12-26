import {ACADEMIC_CLASSES,getClasses,type AcademicLibrary,type ClassId,type Term,type SchemeOfWork,type AcademicSubject} from './academic';

type SourceWeek={number:number;endNumber:number;title:string;html:string};
type SourceNotes={classId:string;subject:string;source:string;terms:{term:Term;weeks:SourceWeek[]}[]};
type NoteProject={
 id:string;name:string;className:string;subject:string;term:string;sessionId?:string;
 classId?:ClassId;subjectId?:string;sourceSchemeId?:string;pdfSource?:string;figuresLoaded?:boolean;
 weeks:{id:string;title:string;content:string;sourceWeekId?:string;sourceSchemeId?:string}[];
};
const files=import.meta.glob<SourceNotes>('./primaryNotes/*.json',{eager:true,import:'default'});
const normalize=(s:string)=>s.toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const slug=(s:string)=>normalize(s).replace(/ /g,'-');

/** Add source documents once. Existing projects and schemes are always preserved. */
export function importPrimaryNotes<T extends NoteProject>(library:AcademicLibrary,projects:T[]){
 const session=library.sessions.find(s=>s.active)??library.sessions[0];
 if(!session)return {library,projects,added:0};
 const classes=getClasses(library).map(c=>({...c}));
 for(const c of ACADEMIC_CLASSES)if(['basic-1','basic-2','basic-3'].includes(c.id)&&!classes.some(x=>x.id===c.id))classes.push({...c,active:true});
 for(const c of classes)if(['basic-1','basic-2','basic-3'].includes(c.id))c.active=true;
 const subjects=[...library.subjects],schemes=[...library.schemes],next=[...projects];
 let added=0;
 for(const source of Object.values(files)){
  const classId=source.classId as ClassId;
  const classRecord=classes.find(c=>c.id===classId);
  if(!classRecord)continue;
  let subject=subjects.find(s=>s.classId===classId&&normalize(s.name)===normalize(source.subject));
  if(!subject){
   subject={id:'pdf-subject-'+classId+'-'+slug(source.subject),classId,name:source.subject,
    order:subjects.filter(s=>s.classId===classId).length,active:true} satisfies AcademicSubject;
   subjects.push(subject);
  }
  if(!subject.active){subject={...subject,active:true};subjects[subjects.findIndex(s=>s.id===subject!.id)]=subject;}
  for(const term of source.terms){
   const baseKey='pdf-v1-'+classId+'-'+slug(source.subject)+'-'+slug(term.term);
   const key=session.id==='2026-2027'?baseKey:baseKey+'-'+slug(session.id);
   // Preserve every existing project. A separate PDF copy makes source notes accessible
   // even when an earlier empty or partially written project already exists.
   if(next.some(p=>p.pdfSource===classId+'-'+slug(source.subject)&&p.sessionId===session.id&&p.term===term.term))continue;
   const projectKey=next.some(p=>p.id===key)?key+'-source':key;
   const expanded=term.weeks.flatMap(w=>Array.from({length:w.endNumber-w.number+1},(_,i)=>({...w,number:w.number+i})));
   let scheme=schemes.find(s=>s.sessionId===session.id&&s.classId===classId&&s.subjectId===subject!.id&&s.term===term.term);
   const createLinkedScheme=!scheme;
   if(!scheme){
    scheme={id:key+'-scheme',sessionId:session.id,classId,subjectId:subject.id,term:term.term,status:'draft',
     version:1,updatedAt:new Date().toISOString(),weeks:expanded.map(w=>({id:key+'-scheme-week-'+w.number,number:w.number,notes:'',
      topics:[{id:key+'-topic-'+w.number,title:w.title,subtopics:[],learningObjectives:[],contentOutline:[],activities:[],resources:[],order:1}]}))} satisfies SchemeOfWork;
    schemes.push(scheme);
   }
   const linked=scheme;
   const project:NoteProject={id:projectKey,name:classRecord.name+' — '+subject.name+' — '+term.term,
    className:classRecord.name,subject:subject.name,term:term.term,sessionId:session.id,classId,subjectId:subject.id,
    sourceSchemeId:createLinkedScheme?linked.id:undefined,pdfSource:classId+'-'+slug(source.subject),weeks:expanded.map(w=>({id:key+'-week-'+w.number,title:w.title,content:w.html,
     sourceSchemeId:createLinkedScheme?linked.id:undefined,sourceWeekId:createLinkedScheme?linked.weeks.find(x=>x.number===w.number)?.id:undefined}))};
   next.push(project as unknown as T);added++;
  }
 }
 return {library:{...library,classes,subjects,schemes},projects:next,added};
}

/** Fetch illustrations only when a source document is opened. */
export async function readPrimaryFigures(source:string,term:string):Promise<Record<string,string>>{
 if(!/^basic-[1-6]-[a-z0-9-]+$/.test(source))throw Error('Invalid source');
 const response=await fetch(import.meta.env.BASE_URL+'primary-figures/'+source+'.json');
 if(!response.ok)throw Error('Illustrations unavailable');
 const data=await response.json() as Record<string,Record<string,string>>;
 return data[term]??{};
}
