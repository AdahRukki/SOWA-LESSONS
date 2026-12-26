import {randomUUID} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';

const norm = s => String(s ?? '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
const blank = s => !String(s ?? '').replace(/<[^>]*>/g, '').replace(/&nbsp;|&#160;/gi, '').trim() && !/<(?:img|table|video|audio)\b/i.test(String(s ?? ''));

// Plan on copies. A conflicting source entry leaves its destination untouched.
export function planPrimaryNotes(curriculum, workspace, sources, sessionId, {id=randomUUID, now=new Date().toISOString()}={}) {
 if (!Array.isArray(curriculum?.classes) || !Array.isArray(curriculum?.subjects) ||
     !Array.isArray(curriculum?.schemes) || !curriculum.sessions?.some(s=>s.id===sessionId) ||
     !Array.isArray(workspace?.projects)) throw Error('Existing curriculum, workspace and session required');
 const c=structuredClone(curriculum), w=structuredClone(workspace), results=[];
 const seen=new Set();
 const report=(base, status, reason)=>results.push({...base,status,...(reason?{reason}:{})});
 for (const source of sources) for (const term of source.terms) for (const entry of term.weeks) {
  const base={classId:source.classId,subject:source.subject,term:term.term,number:entry.number,endNumber:entry.endNumber,title:entry.title};
  const key=JSON.stringify([source.classId,norm(source.subject),term.term,entry.number]);
  const end=entry.endNumber??entry.number;
  if(seen.has(key)||!Number.isInteger(entry.number)||!Number.isInteger(end)||entry.number<1||end<entry.number||end>24||
     !['First Term','Second Term','Third Term'].includes(term.term)||blank(entry.html)) {
   report(base,'failed','Invalid or duplicate source entry');continue;
  }
  seen.add(key);
  const cls=c.classes.find(x=>x.id===source.classId);
  if(!cls){report(base,'conflict','Class not found');continue}
  const subjects=c.subjects.filter(x=>x.classId===cls.id&&norm(x.name)===norm(source.subject));
  if(subjects.length>1){report(base,'conflict','Multiple subjects');continue}
  const subject=subjects[0];
  const schemes=c.schemes.filter(x=>x.sessionId===sessionId&&x.classId===cls.id&&x.term===term.term&&x.subjectId===subject?.id);
  if(schemes.length>1){report(base,'conflict','Multiple schemes');continue}
  const scheme=schemes[0];
  const projects=w.projects.filter(p=>{
   if(scheme&&p.sourceSchemeId===scheme.id)return true;
   const sameClass=p.classId? p.classId===cls.id : [norm(cls.name),norm(cls.id),norm(cls.name).replace(/^basic /,'primary ')].includes(norm(p.className));
   return sameClass&&p.term===term.term&&(!p.sessionId||p.sessionId===sessionId)&&
    (subject&&p.subjectId===subject.id||norm(p.subject)===norm(source.subject));
  });
  if(projects.length>1){report(base,'conflict','Multiple projects');continue}
  const project=projects[0];
  if(project&&(!project.sessionId||project.sessionId!==sessionId||project.sourceSchemeId&&project.sourceSchemeId!==scheme?.id||
    project.subjectId&&project.subjectId!==subject?.id||project.classId&&project.classId!==cls.id||
    !Array.isArray(project.weeks))){report(base,'conflict','Unverified project links');continue}
  const weeks=scheme?.weeks??[];
  if(!Array.isArray(weeks)||new Set(weeks.map(x=>x.number)).size!==weeks.length){report(base,'conflict','Invalid scheme weeks');continue}
  const range=Array.from({length:end-entry.number+1},(_,i)=>entry.number+i);
  const sw=weeks.find(x=>x.number===entry.number);
  if(range.some(n=>{
   const x=weeks.find(y=>y.number===n);
   return x?.topics?.some(t=>norm(t.title)&&norm(t.title)!==norm(entry.title));
  })){report(base,'conflict','Existing curriculum topic differs');continue}
  const candidates=(project?.weeks??[]).filter(x=>
   sw&&x.sourceWeekId===sw.id ||
   !x.sourceWeekId&&(norm(x.title)===norm(entry.title)||new RegExp('^week '+entry.number+'(?: |$)','i').test(norm(x.title)))
  );
  if(candidates.length>1){report(base,'conflict','Multiple matching lessons');continue}
  const existing=candidates[0];
  if(!existing&&project&&project.weeks.some((x,i)=>i+1===entry.number&&!x.sourceWeekId&&!blank(x.content))){
   report(base,'conflict','Unlinked lesson occupies this week');continue;
  }
  if(existing?.sourceSchemeId&&existing.sourceSchemeId!==scheme?.id ||
     existing?.sourceWeekId&&existing.sourceWeekId!==sw?.id ||
     existing&&!blank(existing.content)&&norm(existing.title)!==norm(entry.title)&&!existing.sourceWeekId) {
   report(base,'conflict','Existing lesson links or topic differ');continue;
  }
  const status=existing?(blank(existing.content)?'populated':'preserved'):'new';
  // Only create records after all checks for this entry have passed.
  const sub=subject??{id:id(),classId:cls.id,name:source.subject,active:true,order:c.subjects.filter(x=>x.classId===cls.id).length};
  if(!subject)c.subjects.push(sub);
  const sc=scheme??{id:id(),sessionId,classId:cls.id,subjectId:sub.id,term:term.term,status:'draft',version:1,updatedAt:now,weeks:[]};
  if(!scheme)c.schemes.push(sc);
  const pr=project??{id:id(),name:cls.name+' — '+sub.name+' — '+term.term,className:cls.name,subject:sub.name,
   classId:cls.id,subjectId:sub.id,sessionId,term:term.term,sourceSchemeId:sc.id,weeks:[]};
  if(!project)w.projects.push(pr);
  const before=JSON.stringify(sc.weeks);
  for(const n of range){
   let x=sc.weeks.find(y=>y.number===n);
   if(!x){x={id:id(),number:n,topics:[],notes:''};sc.weeks.push(x)}
   if(!x.topics?.length)x.topics=[{id:id(),title:entry.title,subtopics:[],learningObjectives:[],contentOutline:[],activities:[],resources:[],order:1}];
  }
  sc.weeks.sort((a,b)=>a.number-b.number);
  if(before!==JSON.stringify(sc.weeks))sc.updatedAt=now;
  const first=sc.weeks.find(x=>x.number===entry.number);
  const lesson=existing??{id:id(),title:entry.title,content:''};
  if(!existing)pr.weeks.push(lesson);
  if(status!=='preserved'){lesson.content=entry.html;lesson.title=entry.title;}
  lesson.sourceWeekId=first.id;lesson.sourceSchemeId=sc.id;
  if(!pr.sourceSchemeId)pr.sourceSchemeId=sc.id;
  if(!pr.subjectId)pr.subjectId=sub.id;
  if(!pr.classId)pr.classId=cls.id;
  results.push({...base,status});
 }
 // Sort only fully linked projects; leave legacy unlinked ordering untouched.
 for(const p of w.projects){
  const sc=c.schemes.find(s=>s.id===p.sourceSchemeId);
  if(sc&&p.weeks.length&&p.weeks.every(x=>sc.weeks.some(y=>y.id===x.sourceWeekId))){
   const numbers=new Map(sc.weeks.map(x=>[x.id,x.number]));
   p.weeks.sort((a,b)=>numbers.get(a.sourceWeekId)-numbers.get(b.sourceWeekId));
  }
 }
 return {curriculum:c,workspace:w,results,changed:!isDeepStrictEqual(c,curriculum)||!isDeepStrictEqual(w,workspace)};
}
