import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const bundle=await build({entryPoints:['src/exportScheme.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {lessonSchemeRows,editorTopics}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
test('scheme uses saved week titles and the editor topic order, without duplicate title',()=>{
 const weeks=[{title:'Fractions',content:'a'},{title:'Revision',content:'b'}];
 const fakeTopics=html=>html==='a'?['Fractions',' Addition  of fractions ','Subtraction of fractions']:[];
 assert.deepEqual(lessonSchemeRows(weeks,fakeTopics),[
  {week:1,title:'Fractions',topics:['Addition of fractions','Subtraction of fractions']},
  {week:2,title:'Revision',topics:[]}
 ]);
});
test('selected weeks retain their actual editor numbering and unloaded topics are not invented',()=>{
 assert.deepEqual(lessonSchemeRows([{title:'Midterm break',content:'',weekNumber:6},{title:'Reading',deferredWeek:'digest',content:'missing',weekNumber:9}],()=>['']),[
  {week:6,title:'Midterm break',topics:[]},{week:9,title:'Reading',topics:[]}
 ]);
});
test('PDF-only or plain paragraph weeks use just their saved titles and require no parsing',()=>{
 assert.deepEqual(editorTopics('<div data-sowa-pdf data-pdf-source="original"></div>'),[]);
 assert.deepEqual(lessonSchemeRows([{title:'Letter work',content:'<p>Practice</p>'}]),[{week:1,title:'Letter work',topics:[]}]);
});
