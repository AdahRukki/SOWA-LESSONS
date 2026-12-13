// The server validates the complete document after merging an edit.
export function validateAcademicLibrary(library){
 const problems=[];
 if(!library||library.version!==1||!Array.isArray(library.sessions)||
    !Array.isArray(library.subjects)||!Array.isArray(library.schemes)||
    (library.classes!==undefined&&!Array.isArray(library.classes)))return ['Invalid curriculum directory.'];
 const id=(item)=>item&&typeof item.id==='string'&&item.id.length>0;
 const named=(item)=>id(item)&&typeof item.name==='string';
 if(library.classes?.some(c=>!named(c)||typeof c.stage!=='string')||
    library.sessions.some(s=>!id(s)||typeof s.label!=='string')||
    library.subjects.some(s=>!named(s)||typeof s.classId!=='string'))return ['Invalid class, session or subject record.'];
 const keys=new Set(),schemeIds=new Set();
 for(const [i,s] of library.schemes.entries()){
  if(!id(s)||!Array.isArray(s.weeks)||!['First Term','Second Term','Third Term'].includes(s.term)){
   problems.push('Invalid scheme at position '+(i+1));continue;
  }
  const key=[s.sessionId,s.classId,s.subjectId,s.term].join('/');
  if(keys.has(key)||schemeIds.has(s.id))problems.push('Duplicate scheme: '+key);
  keys.add(key);schemeIds.add(s.id);
  if(!library.sessions.some(x=>x.id===s.sessionId))problems.push('Unknown session: '+key);
  if(!library.subjects.some(x=>x.id===s.subjectId&&x.classId===s.classId))problems.push('Unknown subject: '+key);
  const nums=new Set(), weekIds=new Set();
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
