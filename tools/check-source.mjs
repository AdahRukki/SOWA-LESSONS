import {spawnSync} from 'node:child_process';
import {readdirSync} from 'node:fs';
for(const dir of ['server','tools']){
 for(const file of readdirSync(dir).filter(x=>x.endsWith('.mjs'))){
  const r=spawnSync(process.execPath,['--check',dir+'/'+file],{stdio:'inherit'});
  if(r.status!==0)process.exit(1);
 }
}
const build=spawnSync('npm',['run','build'],{stdio:'inherit',shell:process.platform==='win32'});
if(build.status!==0)process.exit(1);
const curriculum=spawnSync(process.execPath,['tools/verify-curriculum.mjs'],{stdio:'inherit'});
if(curriculum.status!==0)process.exit(1);
console.log('Backend syntax, frontend build and curriculum checks passed. Live database and browser tests still required.');
