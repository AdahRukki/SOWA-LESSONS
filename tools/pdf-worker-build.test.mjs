import test from 'node:test';
import assert from 'node:assert/strict';
import {readdir,readFile} from 'node:fs/promises';

test('production PDF worker is fingerprinted and served as a JavaScript asset',async t=>{
 const dir=new URL('../dist/assets/',import.meta.url);
 let files;
 try{files=await readdir(dir)}catch(e){
  if(e.code==='ENOENT'){t.skip('Run npm run build first.');return}
  throw e;
 }
 const workers=files.filter(name=>name.startsWith('pdf.worker.min-'));
 assert.equal(workers.length,1,'Expected exactly one built PDF worker');
 assert.match(workers[0],/^pdf\.worker\.min-[\w-]+\.js$/);
 const worker=await readFile(new URL(workers[0],dir),'utf8');
 assert.ok(worker.includes('WorkerMessageHandler'),'Must retain the original module worker');
 const renderer=files.find(name=>/^pdfRender-.*\.js$/.test(name));
 assert.ok(renderer,'Expected PDF renderer chunk');
 const code=await readFile(new URL(renderer,dir),'utf8');
 assert.ok(code.includes(workers[0]),'Preview must reference the fingerprinted .js worker');
});
