import {readFile,writeFile} from 'node:fs/promises';
import {splitWorkspace,reconstructWorkspace,reconcile} from './migration.mjs';
const [mode,input,output]=process.argv.slice(2);
if (!input || !output || !['split','restore'].includes(mode)) throw Error('Usage: node convert.mjs split|restore input.json NEW-output.json');
const data=JSON.parse(await readFile(input,'utf8'));
const result=mode==='split'?splitWorkspace(data):reconstructWorkspace(data);
if(mode==='split') console.log(JSON.stringify(reconcile(data,result),null,2));
await writeFile(output,JSON.stringify(result,null,2)+'\n',{flag:'wx',mode:0o600});
