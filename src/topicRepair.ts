import type {AcademicLibrary} from './academic';
import sourceCorrections from './curriculumTitleCorrections.json';

// Confirmed continuations transcribed from the retained source-table rows.
// Match the original topic ID AND title: never replace a user's edited title.
const confirmed: Record<string, readonly [string,string,number,number]> = Object.fromEntries(Object.entries(sourceCorrections.repairs).map(([id,pair])=>[id,[String(pair[0]),String(pair[1]),Number(pair[2]),Number(pair[3])] as const]));
export const confirmedRepairCount=Object.keys(confirmed).length;
export type TopicRepair={schemeId:string;weekId:string;topicId:string;before:string;after:string};
export type RepairCandidate=TopicRepair&{className:string;subject:string;term:string;session:string;week:number;source:string;notes:string;confirmed:boolean};
export function looksIncomplete(title:string){
 const value=title.trim();
 return /(?:\b(?:of|to|and|in|for|the|with|on|from|a|an)|[:;,/\-–—])$/i.test(value)||((value.match(/\(/g)?.length??0)>(value.match(/\)/g)?.length??0));
}
// The retained PDF text sometimes has irregular column order. These are
// suggestions only; do not add them to the confirmed bulk-repair set.
function suggestContinuation(title:string,source:string,week:number){
 const lines=source.split('\n');
 const first=lines[0]?.match(/^(\s*\d+\s+)(.*)$/);
 if(!first||Number(first[1].trim())!==week||first[2].split(/\s{2,}/)[0].trim()!==title.trim())return '';
 const parts:string[]=[];
 for(const line of lines.slice(1,5)){
  const match=line.match(/^(\s+)(\S.*)$/);
  if(!match||match[1].length>Math.max(14,first[1].length+3))break;
  const part=match[2].split(/\s{2,}/)[0].trim();
  if(!part||part.length>90||/^(?:[•*\-–—]|\d+\.|[ivxlcdm]+\.|Teacher\b|Pupils\b|Students\b|Learners\b)/i.test(part))break;
  parts.push(part);
 }
 return parts.length?title.trim()+' '+parts.join(' '):'';
}
export function findTopicRepairs(library:AcademicLibrary):RepairCandidate[]{
 const out:RepairCandidate[]=[];
 const subjects=new Map(library.subjects.map(s=>[s.id,s.name]));
 const classes=new Map(library.classes?.map(c=>[c.id,c.name])??[]);
 for(const s of library.schemes)for(const w of s.weeks)for(const t of w.topics){
  const pair=confirmed[t.id];
  const exact=!!pair&&t.title===pair[0];
  const source=t.contentOutline.join('\n');
  const suggestion=exact?'':suggestContinuation(t.title,source,w.number);
  if(!exact&&!suggestion&&!looksIncomplete(t.title))continue;
  out.push({schemeId:s.id,weekId:w.id,topicId:t.id,before:t.title,after:exact?pair[1]:suggestion,className:classes.get(s.classId)??s.classId,subject:subjects.get(s.subjectId)??s.subjectId,term:s.term,session:s.sessionId,week:w.number,source,notes:w.notes,confirmed:exact});
 }
 return out;
}
export function applyTopicRepairs(library:AcademicLibrary,repairs:TopicRepair[]){
 const key=(s:string,w:string,t:string)=>JSON.stringify([s,w,t]);
 const map=new Map(repairs.filter(r=>r.after.trim()&&r.before!==r.after.trim()).map(r=>[key(r.schemeId,r.weekId,r.topicId),r]));
 let count=0;
 const schemes=library.schemes.map(s=>{
  let changed=false;
  const weeks=s.weeks.map(w=>{
   let weekChanged=false;
   const topics=w.topics.map(t=>{
    const repair=map.get(key(s.id,w.id,t.id));
    if(!repair||t.title!==repair.before)return t;
    changed=weekChanged=true;count++;return {...t,title:repair.after.trim()};
   });
   return weekChanged?{...w,topics}:w;
  });
  return changed?{...s,weeks,status:'approved' as const,approvedAt:s.approvedAt??new Date().toISOString(),updatedAt:new Date().toISOString()}:s;
 });
 return {library:count?{...library,schemes}:library,count};
}
export function repairBundledTitles(library:AcademicLibrary){
 return applyTopicRepairs(library,findTopicRepairs(library).filter(r=>r.confirmed));
}
