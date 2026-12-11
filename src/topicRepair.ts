import type {AcademicLibrary} from './academic';

// Confirmed continuations transcribed from the retained source-table rows.
// Match the original topic ID AND title: never replace a user's edited title.
const confirmed: Record<string, readonly [string,string]> = {
 'd8896a93-e6e3-5c45-af65-1c0882eabb26':['Introduction to','Introduction to Our Body'],
 'ddfe70ac-2ef5-5267-9b02-c43689c7b0d6':['Introduction to','Introduction to Writing Tools and Pencil Grip'],
 'd30b8d2c-746e-59ce-84ef-d351609cac1f':['Introduction to','Introduction to Letter Shapes - Curved Lines'],
 '230c8f1d-2335-56be-965d-b271aaecc94d':['THE SENSE OF','THE SENSE OF SIGHT: EYES'],
 '97413250-a4c7-5c34-9fae-6e27e2c6f533':['THE SENSE OF','THE SENSE OF HEARING: EARS & THE SENSE OF SMELL: NOSE'],
 '713850c7-786b-5f65-ad34-93b4c39bda52':['THE SENSE OF','THE SENSE OF TOUCH: SKIN & THE SENSE OF TASTE: TONGUE'],
 '6a9bf6cc-8c99-52af-898e-8378aaea3021':['Using Sounds and Combinations of','Using Sounds and Combinations of Sounds to Spell and Pronounce Words'],
 'bb82afc6-ad56-578a-8d13-13bb9df2a161':['Phonics II (Consonant Blends and','Phonics II (Consonant Blends and Digraphs)'],
 '145dc070-6ed5-5999-87e0-27bcfaf8238c':['Simple Present and Past Tense of','Simple Present and Past Tense of Common Verbs'],
 '2fac48c8-8af9-5b74-b6ad-1f84a9324415':['The Senses (Part 1): Sense of','The Senses (Part 1): Sense of Sight'],
 'dbadef0d-6d34-5095-95cb-ae2e36885992':['The Senses (Part 2): Sense of','The Senses (Part 2): Sense of Hearing and Touch'],
 '04f6375e-32c0-5172-84e7-1aa3e29e2823':['The Senses (Part 3): Sense of','The Senses (Part 3): Sense of Smell and Taste'],
 '20890d7a-3a20-5526-b91d-19c6ac54087a':['Animals (Part 1): Types of','Animals (Part 1): Types of Animals'],
 '7f75fbf4-05e7-5141-a6ac-807ad6a8fdf2':['Clay (Part 3): Working with','Clay (Part 3): Working with Clay'],
 '8adff40b-608e-5d83-8a3a-8d5f9e8ee1f9':['Clay (Part 4): Clay Art and','Clay (Part 4): Clay Art and Projects'],
 'e9434963-0321-5f1a-88b0-1ddddeaadc0a':['Swimming: Water Safety and','Swimming: Water Safety and Introduction (Part 1)'],
 '0e5a44c7-d207-5fa2-8e62-ac8f307bb988':['Health and Hygiene (Part 1):','Health and Hygiene (Part 1): Personal Cleanliness'],
 'ec20f706-b1a1-5885-b8e2-65e2818eded3':['Health and Hygiene (Part 2):','Health and Hygiene (Part 2): Body Care'],
 'bec23cb5-fff4-5ef7-a02c-a4c4c442a815':['Health and Hygiene (Part 3):','Health and Hygiene (Part 3): Food and Environmental Hygiene'],
 '675948ee-70ce-5497-8001-0b8a927f7706':['Health and Hygiene (Part 4):','Health and Hygiene (Part 4): Toilet Hygiene and Healthy Habits'],
 '6d17a567-14a3-5a56-8814-f3ae1086e1a9':['How to Pray (Part 1): The',"How to Pray (Part 1): The Lord's Prayer Introduction"],
 '125ceec3-c530-506f-a4ce-f7d26cf8cdde':['How to Pray (Part 2): The',"How to Pray (Part 2): The Lord's Prayer Continued"],
 'b96da814-8cf9-5706-9b46-f13e30c285e8':['How to Pray (Part 3):','How to Pray (Part 3): Parts of Prayer'],
 'fe891ee0-ae70-576d-ba7d-7a9db895c478':['How to Pray (Part 4):','How to Pray (Part 4): Prayer in Action'],
 '30f11ba7-0c96-5eb9-b42f-99cf4eb4d09b':['Abraham (Part 2): The','Abraham (Part 2): The Birth of Isaac'],
};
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
  return changed?{...s,weeks,status:'draft' as const,approvedAt:undefined,updatedAt:new Date().toISOString()}:s;
 });
 return {library:count?{...library,schemes}:library,count};
}
export function repairBundledTitles(library:AcademicLibrary){
 return applyTopicRepairs(library,findTopicRepairs(library).filter(r=>r.confirmed));
}
