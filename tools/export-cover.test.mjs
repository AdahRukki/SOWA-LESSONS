import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const bundle=await build({entryPoints:['src/exportCover.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {projectCover,combinedCover}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
const project={name:'SS 1 Biology',className:'SS 1',subject:'Biology',term:'Second Term',sessionId:'2026-2027',weeks:[{},{}]};
test('individual cover uses subject, class, term, session and selected week count',()=>{
 assert.deepEqual(projectCover(project),{focus:'Biology',details:['SS 1','Second Term','2026/2027 Academic Session'],coverage:'2 weekly lessons'});
 assert.deepEqual(projectCover({...project,sessionId:undefined,weeks:[{}]}).details,['SS 1','Second Term']);
});
test('combined cover counts nonempty selected subjects or classes, not the entire catalogue',()=>{
 const input={className:'SS 1',term:'Second Term',session:'2026/2027',subjects:[{projects:[project]},{projects:[{...project,weeks:[]}]}]};
 assert.deepEqual(combinedCover(input),{focus:'SS 1',details:['Second Term','2026/2027 Academic Session'],coverage:'1 subject  ·  2 weekly lessons'});
 assert.equal(combinedCover({...input,className:'Biology',groupBy:'class',subjects:[{projects:[project]},{projects:[project]}]}).coverage,'2 classes  ·  4 weekly lessons');
});
