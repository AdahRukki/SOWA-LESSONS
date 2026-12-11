import {build} from 'esbuild';
import {createHash} from 'node:crypto';
import {readFile,writeFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
const dir=await mkdtemp(join(tmpdir(),'sowa-curriculum-'));
try{
 const entry=join(dir,'academic.mjs');
 await build({stdin:{contents:"export * from './src/academic'; export * from './src/academicBackupUtils'; export * from './src/topicRepair';",resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',outfile:entry});
 const {createAcademicLibrary,mergeCurriculum,parseCurriculumBackup,makeCurriculumBackup,repairBundledTitles,confirmedRepairCount}=await import(pathToFileURL(entry).href);
 let library=createAcademicLibrary();
 for(const [name,count] of [['preprimary-primary-2026-2027',282],['secondary-2026-2027',145]]){
  const raw=JSON.parse(await readFile('public/curriculum/'+name+'.json','utf8'));
  const incoming=parseCurriculumBackup(makeCurriculumBackup(raw));
  if(incoming.schemes.length!==count)throw Error(name+' unexpected scheme count');
  const merged=mergeCurriculum(library,incoming);
  if(merged.added.schemes!==count)throw Error(name+' duplicate or missing schemes');
  library=merged.library;
 }
 const corrected=repairBundledTitles(library);
 if(corrected.count!==confirmedRepairCount)throw Error('Bundled title correction source mismatch: '+corrected.count+' of '+confirmedRepairCount);
 library=corrected.library;
 if(repairBundledTitles(library).count!==0)throw Error('Title repairs must be idempotent');
 if(library.schemes.length!==427)throw Error('Expected 427 base schemes');
 // Include the older, separately bundled library without duplicating the canonical schemes.
 const supplementary=JSON.parse(await readFile('src/preloadedCurriculum.json','utf8'));
 const norm=s=>s.toLowerCase().replace(/&/g,'and').replace(/\([^)]*\)/g,'').replace(/[^a-z0-9]/g,'');
 const stableId=key=>{const h=createHash('sha256').update(key).digest('hex');return [h.slice(0,8),h.slice(8,12),h.slice(12,16),h.slice(16,20),h.slice(20,32)].join('-')};
 const name=s=>s.toLowerCase().replace(/\b\w/g,c=>c.toUpperCase()).replace(/\b(Crs|Cca|Irs|Pv|Gsm)\b/g,c=>c.toUpperCase());
 let supplemental=0;
 for(const item of supplementary.schemes){
  const classId=item.class_id,term=item.term,sessionId='2026-2027';
  if(!library.classes.some(c=>c.id===classId)||!['First Term','Second Term','Third Term'].includes(term))throw Error('Invalid supplementary scheme');
  const subjectName=name(item.subject);
  let subject=library.subjects.find(s=>s.classId===classId&&norm(s.name)===norm(subjectName));
  if(!subject){subject={id:stableId('sowa-bundled-subject/'+classId+'/'+norm(subjectName)),classId,name:subjectName,active:true,order:library.subjects.filter(s=>s.classId===classId).length+1};library.subjects.push(subject)}
  if(library.schemes.some(s=>s.classId===classId&&s.subjectId===subject.id&&s.sessionId===sessionId&&s.term===term))continue;
  const id=stableId('sowa-bundled-scheme/'+subject.id+'/'+term),weeks=[];
  for(const row of item.rows){
   const match=String(row.week).trim().match(/^(\d+)(?:\s*[-–—]\s*(\d+))?$/);
   if(!match||!row.topic?.trim())throw Error('Invalid supplementary topic: '+subjectName+' '+row.week);
   const first=Number(match[1]),last=Number(match[2]??match[1]);
   if(first<1||last>24||last<first)throw Error('Invalid supplementary week range');
   for(let number=first;number<=last;number++){
    if(weeks.some(w=>w.number===number))throw Error('Duplicate supplementary week '+number);
    const weekId=stableId(id+'/week/'+number);
    weeks.push({id:weekId,number,notes:row.source_page?'Imported from source PDF page '+row.source_page:'',topics:[{id:stableId(weekId+'/topic'),title:row.topic.trim(),subtopics:[],learningObjectives:[],contentOutline:row.content?.trim()?[row.content.trim()]:[],activities:[],resources:[],order:1}]});
   }
  }
  if(!weeks.length)throw Error('Empty supplementary scheme '+subjectName);
  library.schemes.push({id,sessionId,classId,subjectId:subject.id,term,status:'approved',approvedAt:'2026-12-11T00:00:00.000Z',updatedAt:'2026-12-11T00:00:00.000Z',weeks,version:1});supplemental++;
 }
 if(supplemental!==43)throw Error('Unexpected supplementary scheme count '+supplemental);
 library.schemes=library.schemes.map(s=>({...s,status:'approved',approvedAt:s.approvedAt??'2026-12-11T00:00:00.000Z'}));
 parseCurriculumBackup(makeCurriculumBackup(library));
 if(library.schemes.length!==470)throw Error('Expected 470 total bundled schemes');
 const output=process.argv[2];
 if(!output)throw Error('Specify output JSON path');
 await writeFile(output,JSON.stringify(library,null,2),{flag:'wx',mode:0o600});
 console.log(JSON.stringify({classes:library.classes.length,subjects:library.subjects.length,schemes:library.schemes.length,correctedTitles:corrected.count,supplemental}));
}finally{await rm(dir,{recursive:true,force:true})}
