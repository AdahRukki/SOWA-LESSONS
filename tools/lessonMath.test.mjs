import {test} from 'node:test';
import assert from 'node:assert/strict';
import {splitMath,parseMath,sourceText,mathImage,mathScale,DEFAULT_MATH_SCALE} from '../src/lessonMath.mjs';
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

test('explicit size declarations are scoped and keep the original LaTeX intact',()=>{
 const tex=raw`4{\large\frac{1}{4}}-2{\large\frac{2}{3}}=1{\large\frac{7}{12}}`;
 const parsed=parseMath(tex);
 assert.equal(parsed.items[0].value,'4');
 assert.equal(parsed.items[1].items[0].kind,'sized');
 assert.equal(parsed.items[1].items[0].scale,1.2);
 assert.equal(parsed.items[1].items[0].body.kind,'frac');
 assert.equal(parsed.items[2].value,'-');
 assert.equal(parseMath(raw`\large 1\normalsize 2`).items[1].value,'2');
 const wrapped=sourceText(tex,true);
 assert.equal(splitMath(wrapped)[0].tex,tex);
});
test('only fraction digits grow, their baselines stay separated, and nested fractions are bounded',async()=>{
 const {mathImage}=await import('../src/lessonMath.mjs');
 const marks=[];let start;
 const ctx={font:'',measureText(value){return {width:value.length*parseFloat(this.font)*.5}},fillText(value,x,y){marks.push({value,x,y,size:parseFloat(this.font)})},scale(){},beginPath(){},moveTo(x,y){start={x,y}},lineTo(x,y){marks.push({start,end:{x,y}})},stroke(){}};
 const prior=globalThis.document;
 globalThis.document={createElement:()=>({getContext:()=>ctx,toDataURL:()=> 'data:image/png;base64,AA=='})};
 try{
  const normal=mathImage(raw`4\frac{1}{4}-2\frac{2}{3}=\frac{51-32}{12}=\frac{19}{12}=1\frac{7}{12}`);
  assert.ok(normal);
  assert.equal(marks[0].size,20*DEFAULT_MATH_SCALE); // whole number remains unchanged
  const numerator=marks.find(x=>x.value==='1'),denominator=marks.find((x,i)=>i>0&&x.value==='4');
  const bar=marks.find(x=>x.start);
  assert.ok(numerator.size>20*DEFAULT_MATH_SCALE&&denominator.size>20*DEFAULT_MATH_SCALE);
  assert.ok(numerator.y<bar.start.y&&bar.start.y<denominator.y);
  assert.ok(normal.height>normal.baseline);
  const ordinary=mathImage(raw`\frac{1}{4}`);marks.length=0;
  const large=mathImage(raw`{\large\frac{1}{4}}`);
  assert.ok(large.width>ordinary.width&&large.height>ordinary.height);
  assert.ok(marks.find(x=>x.value==='1').size>21.6);
  marks.length=0;
  assert.ok(mathImage(raw`\frac{\frac{1}{2}}{3}`));
  assert.ok(marks.find(x=>x.value==='1').size<marks.find(x=>x.value==='3').size);
 }finally{if(prior===undefined)delete globalThis.document;else globalThis.document=prior}
});

test('binary column calculation preserves phantom alignment and horizontal answer rule',async()=>{
 const tex=raw`\begin{array}{r}
101_2\\
+\phantom{0}10_2\\
\hline
111_2
\end{array}`;
 const parsed=parseMath(tex).items[0];
 assert.equal(parsed.kind,'array');assert.equal(parsed.rows.length,3);
 assert.deepEqual(parsed.rules,[2]);
 assert.equal(parsed.rows[1][0].items[1].kind,'phantom');
 assert.equal(splitMath(sourceText(tex,true))[0].tex,tex);
 const {mathImage}=await import('../src/lessonMath.mjs');
 const marks=[];let from;
 const ctx={font:'',measureText(value){return {width:value.length*parseFloat(this.font)*.5}},fillText(value,x,y){marks.push({value,x,y})},scale(){},beginPath(){},moveTo(x,y){from={x,y}},lineTo(x,y){marks.push({from,to:{x,y}})},stroke(){}};
 const prior=globalThis.document;
 globalThis.document={createElement:()=>({getContext:()=>ctx,toDataURL:()=> 'data:image/png;base64,AA=='})};
 try{
  assert.ok(mathImage(tex));
  const bar=marks.find(x=>x.from);
  assert.equal(bar.from.y,bar.to.y);
  assert.ok(bar.to.x>bar.from.x);
  assert.equal(marks.filter(x=>x.value==='0').length,2,'phantom zero must not be painted');
  const bases=marks.filter(x=>x.value==='2');assert.equal(bases.length,3);
  assert.ok(bases.every(x=>Math.abs(x.x-bases[0].x)<.001),'place-value columns must right-align');
  assert.ok(bases[1].y<bar.from.y&&bar.from.y<bases[2].y);
 }finally{if(prior===undefined)delete globalThis.document;else globalThis.document=prior}
});
test('array rules support a top and bottom boundary with vertical separators unchanged',()=>{
 const parsed=parseMath(raw`\begin{array}{r|r}\hline 2&4\\\hline 1&2\\\hline\end{array}`).items[0];
 assert.deepEqual(parsed.rules,[0,1,2]);
 assert.equal(parsed.spec,'r|r');
 assert.equal(parsed.rows.length,2);
});

const r=String.raw;
const fixtures={
carry:r`\begin{array}{rrrr}&\carry{1}&\carry{1}&\\&2&8&7\\+&1&5&6\\\hline&4&4&3\end{array}`,
borrow:r`\overset{3}{\cancel{4}}\;\overset{12}{\cancel{2}}`,
longDivision:r`\begin{array}{r}13\\\longdiv{156}{12}\\12\phantom{0}\\\hline36\\36\\\hline0\end{array}`,
partialRule:r`\begin{array}{r|cc}2&4&6\\\cline{2-3}1&2&3\end{array}`,
aligned:r`\begin{aligned}2x+4&=12\\2x&=8\\x&=4\end{aligned}`,
cubeRoot:r`\sqrt[3]{27}=3`,
recurring:r`\frac{1}{3}=0.\overline{3}`,
brackets:r`\left(\frac{2}{3}+\frac{1}{4}\right)`,
box:r`\boxed{x=5}`,
trig:r`\sin\theta=\frac{1}{2}`,
log:r`\log_{10}100=2`,
sets:r`x\in\mathbb{R},\quad A\cup B,\ A\cap B,\ A\subseteq B`,
geometry:r`\angle ABC=90^\circ,\quad AB\perp BC`,
vector:r`\vec{AB}+\overrightarrow{BC}`,
simultaneous:r`\begin{cases}x+y=7\\x-y=3\end{cases}`,
matrix:r`\begin{pmatrix}1&2\\3&4\end{pmatrix}`,
differentiate:r`\frac{dy}{dx}=2x`,
integral:r`\int_0^2 x^2\,dx=\frac{8}{3}`,
sum:r`\sum_{i=1}^{n}i=\frac{n(n+1)}{2}`,
limits:r`\lim_{x\to0}\frac{\sin x}{x}=1`,
nested:r`\left[\begin{matrix}\frac{1}{2}&\sqrt{3}\\1&\begin{matrix}2&3\\4&5\end{matrix}\end{matrix}\right]`,
binary:r`\begin{array}{r}101_2\\+\phantom{0}10_2\\\hline111_2\end{array}`,
styled:r`\Large\boxed{\sqrt[3]{27}=3}`,
};


test('school maths notation parses, renders at all three sizes and preserves source',()=>{
 const ctx={font:'',measureText(value){return {width:[...value].length*parseFloat(this.font)*.5}},fillText(){},scale(){},beginPath(){},moveTo(){},lineTo(){},quadraticCurveTo(){},stroke(){},save(){},restore(){},strokeRect(){}};
 const original=globalThis.document;
 globalThis.document={createElement:()=>({getContext:()=>ctx,toDataURL:()=> 'data:image/png;base64,AA=='})};
 try{
  for(const [name,tex] of Object.entries(fixtures)){
   assert.ok(parseMath(tex),name);
   const normal=mathImage(tex,1),large=mathImage(tex),extra=mathImage(tex,1.44),max=mathImage(tex,2);
   assert.ok(normal&&large&&extra&&max,name);
   assert.ok(large.width>normal.width&&large.height>normal.height,name);
   assert.ok(extra.width>large.width&&extra.height>large.height,name);
   assert.ok(max.width>extra.width&&max.height>extra.height,name);
   assert.deepEqual(large,mathImage(tex,1.2),name);
   assert.equal(splitMath(sourceText(tex,true))[0].tex,tex,name);
  }
 }finally{if(original===undefined)delete globalThis.document;else globalThis.document=original}
});
test('equation scale defaults safely and stays bounded',()=>{
 assert.equal(mathScale(undefined),1.2);
 assert.equal(mathScale('1.44'),1.44);
 assert.equal(mathScale(null),1.2);
 assert.equal(mathScale('1'),1);
 assert.equal(mathScale('0.8'),.8);
 assert.equal(mathScale('not-a-number'),1.2);
 assert.equal(mathScale(100),1.2);
 assert.equal(mathScale(.01),1.2);
 assert.equal(mathScale(2),2);
 assert.equal(mathScale(.6),.6);
});
