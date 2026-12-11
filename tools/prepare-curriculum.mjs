import {build} from 'esbuild';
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
 parseCurriculumBackup(makeCurriculumBackup(library));
 if(library.schemes.length!==427)throw Error('Expected 427 schemes');
 const output=process.argv[2];
 if(!output)throw Error('Specify output JSON path');
 await writeFile(output,JSON.stringify(library,null,2),{flag:'wx',mode:0o600});
 console.log(JSON.stringify({classes:library.classes.length,subjects:library.subjects.length,schemes:library.schemes.length,correctedTitles:corrected.count}));
}finally{await rm(dir,{recursive:true,force:true})}
