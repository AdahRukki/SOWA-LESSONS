import {test} from 'node:test';
import assert from 'node:assert/strict';
import {splitMath,parseMath,sourceText} from '../src/lessonMath.mjs';
const raw=String.raw;
test('explicit delimiters keep complete source and distinguish display',()=>{
 const value=raw`Add \(\frac{2}{3}\) and \(\frac{1}{4}\).\[\frac{2}{3}+\frac{1}{4}=\frac{11}{12}\]`;
 const maths=splitMath(value).filter(x=>'tex'in x);
 assert.equal(maths.length,3);assert.equal(maths[0].tex,raw`\frac{2}{3}`);assert.equal(maths[2].display,true);
 assert.equal(splitMath(value).map(x=>x.raw??x.text).join(''),value);
 assert.equal(sourceText(maths[0].tex,false),maths[0].raw);
});
test('currency and literal dollars remain text',()=>{
 for(const text of ['Cost ₦500','$5 and $10','A $ is a currency sign','$5','Total $500.00','Cost $5 + $10'])assert.equal(splitMath(text).filter(x=>'tex'in x).length,0,text);
 assert.equal(splitMath('$x+2$ and $$2+3$$').filter(x=>'tex'in x).length,2);
});
test('proper fractions, mixed fractions and nested fractions are structured',()=>{
 const prop=parseMath(raw`\frac{1}{4}`);assert.equal(prop.items[0].kind,'frac');
 assert.equal(prop.items[0].top.items[0].value,'1');
 assert.equal(parseMath(raw`4\frac{1}{4}-2\frac{2}{3}=1\frac{7}{12}`).items.filter(x=>x.kind==='frac').length,3);
 assert.equal(parseMath(raw`\frac{\frac{1}{2}}{3}`).items[0].top.items[0].kind,'frac');
});
test('LCM division array retains all rows and vertical separator',()=>{
 const tex=raw`\begin{array}{r|cc}
2 & 4 & 6\\
2 & 2 & 3\\
3 & 1 & 3\\
  & 1 & 1
\end{array}`;
 const array=parseMath(tex).items[0];
 assert.equal(array.kind,'array');assert.equal(array.spec,'r|cc');assert.equal(array.rows.length,4);assert.equal(array.rows[3][0].items.length,0);
});
test('unknown and incomplete expressions are not guessed',()=>{
 assert.throws(()=>parseMath(raw`\unknown{1}`));
 assert.throws(()=>parseMath(raw`\frac{1}{2`));
});
test('canvas layout puts numerator and denominator on opposite sides of a fraction bar',async()=>{
 const {mathImage}=await import('../src/lessonMath.mjs');
 const marks=[];let from;
 const context={font:'',measureText:value=>({width:value.length*10}),fillText:(value,x,y)=>marks.push({value,x,y}),scale(){},beginPath(){},moveTo(x,y){from={x,y}},lineTo(x,y){marks.push({from,to:{x,y}})},stroke(){}};
 const original=globalThis.document;
 globalThis.document={createElement:()=>({getContext:()=>context,toDataURL:()=> 'data:image/png;base64,AA=='})};
 try{
  const result=mathImage(raw`\frac{1}{4}`);
  assert.ok(result&&result.height>result.width);
  const top=marks.find(mark=>mark.value==='1'),bottom=marks.find(mark=>mark.value==='4'),bar=marks.find(mark=>mark.from);
  assert.ok(top.y<bar.from.y&&bar.from.y<bottom.y);
  assert.equal(bar.from.y,bar.to.y);
  marks.length=0;
  assert.ok(mathImage(raw`\begin{array}{r|cc}2 & 4 & 6\\2 & 2 & 3\\3 & 1 & 3\\ & 1 & 1\end{array}`));
  const vertical=marks.find(mark=>mark.from);
  assert.equal(vertical.from.x,vertical.to.x);
  assert.ok(vertical.to.y>vertical.from.y);
 }finally{if(original===undefined)delete globalThis.document;else globalThis.document=original}
});
