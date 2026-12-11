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
console.log('Backend syntax and frontend build passed. Runtime and database tests still required.');
