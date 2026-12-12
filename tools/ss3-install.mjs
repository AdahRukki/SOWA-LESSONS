import {mkdir,writeFile,stat} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {homedir} from 'node:os';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {importLessonBatch} from '../server/lessonPackageImport.mjs';
import {loadSs3Package} from '../server/ss3Package.mjs';

async function backup(rows){
 const dir=resolve(process.env.SOWA_IMPORT_BACKUP_DIR||join(homedir(),'backups/sowa-lesson-imports'));
 await mkdir(dir,{recursive:true,mode:0o700});
 const path=join(dir,'ss3-'+new Date().toISOString().replace(/[:.]/g,'-')+'.json');
 const json=JSON.stringify({createdAt:new Date().toISOString(),rows});
 await writeFile(path,json,{flag:'wx',mode:0o600,flush:true});
 if((await stat(path)).size!==Buffer.byteLength(json))throw Error('Backup verification failed.');
 return path;
}

export async function installSs3(subject){
 const args=process.argv.slice(2);
 if(args.length>1||args.length&&!['--dry-run','--apply'].includes(args[0]))throw Error('Use --dry-run or --apply.');
 if(!process.env.DATABASE_URL)throw Error('Load the SOWA Lessons database environment first.');
 const apply=args[0]==='--apply';
 const batch=await loadSs3Package(subject);
 const appDir=resolve(process.env.SOWA_APP_DIR||fileURLToPath(new URL('../',import.meta.url)));
 const {Pool}=createRequire(join(appDir,'package.json'))('pg');
 const pool=new Pool({connectionString:process.env.DATABASE_URL,max:1,connectionTimeoutMillis:5000});
 try{
  const report=await importLessonBatch(pool,batch,{apply,fillMissing:true,requireWorkspace:true,backup});
  console.log(JSON.stringify({mode:apply?'APPLY':'DRY RUN',...report},null,2));
  console.log(!apply?'Dry run successful. Database unchanged.':report.changed.length?'SS3 import verified and committed.':'Already installed. No changes needed.');
 }catch(e){console.error(e.message);process.exitCode=1}
 finally{await pool.end()}
}
