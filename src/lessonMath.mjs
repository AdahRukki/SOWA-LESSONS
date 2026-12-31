// Delimited TeX is stored as source, never as generated images. The renderer
// supports the arithmetic subset used in school notes; unsupported syntax is
// left verbatim rather than silently changing its mathematical meaning.
const MAX_SOURCE=4000;
const MARKER='data-lesson-math';
// Top-level fraction digits should be as readable as the surrounding lesson
// text. Nested fractions remain smaller to avoid runaway height and width.
const FRACTION_SCALE=1.08;
const NESTED_FRACTION_SCALE=.82;
const TEX_SIZE={tiny:.5,scriptsize:.7,footnotesize:.8,small:.9,normalsize:1,large:1.2,Large:1.44,LARGE:1.73,huge:2.07,Huge:2.49};
const ESC=String.fromCharCode(92);
const symbols={times:'×',div:'÷',cdot:'·',pm:'±',mp:'∓',le:'≤',leq:'≤',ge:'≥',geq:'≥',neq:'≠',ne:'≠',approx:'≈',pi:'π',theta:'θ',alpha:'α',beta:'β',infty:'∞',degree:'°',circ:'°',ldots:'…',dots:'…',colon:':',rightarrow:'→',quad:'  ',qquad:'    ',',':' ', ';':' ', ':':' ', '!':'', '%':'%', '$':'$', '&':'&', '{':'{', '}':'}', ' ':' '};
function escaped(s,i){let n=0;while(i>0&&s[--i]===ESC)n++;return n%2===1}
function closeAt(s,token,start){for(let i=s.indexOf(token,start);i>=0;i=s.indexOf(token,i+token.length))if(!escaped(s,i))return i;return -1}
function dollarMath(s){
  // Deliberately exclude ambiguous numeric prices and prose between dollars.
  return s===s.trim()&&(/\\(?:frac|dfrac|tfrac|sqrt|begin|times|div|cdot|leq|geq|pi)\b/.test(s)||
    /^[\d\s.a-z()+*/=<>^_{}-]+$/i.test(s)&&(/[=+*/<>^_]/.test(s)||/\d\s*-\s*\d/.test(s)||/^[a-z]$/i.test(s)));
}
export function splitMath(value){
  const out=[];let from=0;
  for(let i=0;i<value.length;i++){
    if(escaped(value,i))continue;
    const starts=[['\\[','\\]',true],['\\(','\\)',false],['$$','$$',true],['$','$',false]];
    const pair=starts.find(([a])=>value.startsWith(a,i));
    if(!pair)continue;
    const [open,close,display]=pair;
    const end=closeAt(value,close,i+open.length);
    if(end<0)continue;
    const tex=value.slice(i+open.length,end);
    if(!tex.trim()||tex.length>MAX_SOURCE||open==='$'&&(!dollarMath(tex)||value[end+1]==='$'))continue;
    if(i>from)out.push({text:value.slice(from,i)});
    out.push({tex,display,raw:value.slice(i,end+close.length)});
    i=end+close.length-1;from=i+1;
  }
  if(from<value.length)out.push({text:value.slice(from)});
  return out;
}
export function sourceText(tex,display){return (display?'\\[':'\\(')+tex+(display?'\\]':'\\)')}
function mathMarker(doc,tex,display){
  const span=doc.createElement('span');
  span.setAttribute(MARKER,tex);
  span.setAttribute('data-math-display',display?'true':'false');
  span.textContent=sourceText(tex,display);
  return span;
}
function textOf(el){return Array.from(el.childNodes).map(n=>n.nodeName==='BR'?'\n':n.nodeType===3?n.textContent:textOf(n)).join('')}
function mergeDisplayParagraphs(root){
  for(const p of Array.from(root.querySelectorAll('p'))){
    if(!p.parentNode||p.querySelector('['+MARKER+'],img,figure,code'))continue;
    const first=textOf(p).trimStart(),open=first.startsWith('\\[')?'\\[':first.startsWith('$$')?'$$':null;
    if(!open)continue;
    const close=open==='$$'?'$$':'\\]';
    if(closeAt(first,close,open.length)>=0)continue;
    const group=[p];let combined=first;
    for(let next=p.nextElementSibling;next?.tagName==='P'&&group.length<100;next=next.nextElementSibling){
      if(next.querySelector('['+MARKER+'],img,figure,code'))break;
      group.push(next);combined+='\n'+textOf(next);
      if(combined.length>MAX_SOURCE+4)break;
      const end=closeAt(combined,close,open.length);
      if(end<0)continue;
      if(combined.slice(end+close.length).trim())break;
      const tex=combined.slice(open.length,end);
      p.replaceChildren(mathMarker(p.ownerDocument,tex,true));
      group.slice(1).forEach(el=>el.remove());break;
    }
  }
}
function convertBlock(block){
  const doc=block.ownerDocument;let run=[];
  function flush(){
    if(!run.length)return;
    const text=run.map(n=>n.nodeName==='BR'?'\n':n.textContent).join('');
    const parts=splitMath(text);let offset=0;
    const replacements=[];
    for(const p of parts){const length=('text'in p?p.text:p.raw).length;if('tex'in p)replacements.push({start:offset,end:offset+length,p});offset+=length}
    function point(at,ending){
      let offset=0;
      for(const n of run){
        const length=n.nodeName==='BR'?1:n.textContent.length;
        if(at<offset+length||ending&&at===offset+length){
          if(n.nodeName==='BR'){const parent=n.parentNode;return [parent,Array.prototype.indexOf.call(parent.childNodes,n)+(at>offset?1:0)]}
          return [n,at-offset];
        }
        offset+=length;
      }
      const n=run.at(-1);return n.nodeName==='BR'?[n.parentNode,Array.prototype.indexOf.call(n.parentNode.childNodes,n)+1]:[n,n.textContent.length];
    }
    // Construct all live ranges before changing any nodes.
    const ranges=replacements.map(({start,end,p})=>{const range=doc.createRange();range.setStart(...point(start,false));range.setEnd(...point(end,true));return {range,p}});
    for(const {range,p} of ranges.reverse()){range.deleteContents();range.insertNode(mathMarker(doc,p.tex,p.display))}
    run=[];
  }
  function walk(node){
    if(node.nodeType===3||node.nodeName==='BR'){run.push(node);return}
    if(node.nodeType!==1)return;
    if(node!==block&&node.matches('['+MARKER+'],pre,code,script,style,img,figure,table,p,h1,h2,h3,h4,h5,ul,ol,li,div,blockquote')){flush();return}
    for(const child of Array.from(node.childNodes))walk(child);
  }
  walk(block);flush();
}
export function mathSourceHTML(html){
  const source=String(html??'');
  if(!/[\\$]|data-lesson-math|katex/i.test(source))return source;
  const doc=new DOMParser().parseFromString(source,'text/html');
  // ChatGPT HTML clipboard may carry KaTeX's original TeX annotation.
  for(const katex of Array.from(doc.body.querySelectorAll('.katex'))){
    const annotation=katex.querySelector('annotation[encoding="application/x-tex"]');
    const tex=annotation?.textContent;
    if(!tex||tex.length>MAX_SOURCE)continue;
    const container=katex.parentElement?.classList.contains('katex-display')?katex.parentElement:katex;
    container.replaceWith(mathMarker(doc,tex,container.classList.contains('katex-display')));
  }
  mergeDisplayParagraphs(doc.body);
  const blocks=[doc.body,...doc.body.querySelectorAll('p,h1,h2,h3,h4,h5,li,td,th,div,blockquote')];
  for(const el of blocks)if(!el.closest('pre,code,figure,['+MARKER+']'))convertBlock(el);
  return doc.body.innerHTML;
}
export function mathPlainTextHTML(text){
  if(!splitMath(text).some(p=>'tex'in p))return null;
  const doc=new DOMParser().parseFromString('','text/html');
  for(const line of text.replace(/\r\n?/g,'\n').split('\n')){const p=doc.createElement('p');p.textContent=line;doc.body.append(p)}
  return mathSourceHTML(doc.body.innerHTML);
}

// Parse a small, explicit TeX grammar rather than guessing unknown commands.
export function parseMath(input){
  if(input.length>MAX_SOURCE)throw Error('Equation is too long');
  let i=0,depth=0;
  const ws=()=>{while(/\s/.test(input[i]??'')&&i<input.length)i++};
  function group(){
    ws();if(input[i++]!=='{')throw Error('Expected a group');
    const result=sequence('}');if(input[i++]!=='}')throw Error('Unclosed group');return result;
  }
  function command(){
    i++;const name=/^[A-Za-z]+/.exec(input.slice(i))?.[0]??input[i];
    if(!name)throw Error('Incomplete command');i+=name.length;
    if(['frac','dfrac','tfrac'].includes(name))return {kind:'frac',top:group(),bottom:group()};
    if(name==='sqrt')return {kind:'sqrt',body:group()};
    if(['phantom','hphantom','vphantom'].includes(name))return {kind:'phantom',mode:name,body:group()};
    if(name==='text'||name==='mathrm'||name==='operatorname'){
      ws();const literal=/^\{([^{}\\]*)\}/.exec(input.slice(i));
      if(!literal)throw Error('Unsupported text group');
      i+=literal[0].length;return {kind:'text',value:literal[1]};
    }
    if(name==='left'||name==='right'){ws();if(input[i]==='.'){i++;return {kind:'text',value:''}}return atom()}
    if(name==='begin'){
      const env=group().items.map(x=>x.value??'').join('');
      if(env!=='array')throw Error('Unsupported environment');
      const spec=group().items.map(x=>x.value??'').join('');
      if(!/^[lcr| ]+$/.test(spec))throw Error('Unsupported array columns');
      const endToken='\\end{array}',end=input.indexOf(endToken,i);
      if(end<0)throw Error('Unclosed array');
      const rawRows=input.slice(i,end).trim().split(/\\\\/),rows=[],rules=[];
      for(let index=0;index<rawRows.length;index++){
        let row=rawRows[index].trim();
        // A horizontal rule belongs to a boundary between rows, not a cell.
        // Keep any trailing rule after the last row as well.
        while(/^\\hline(?![A-Za-z])/.test(row)){
          rules.push(rows.length);row=row.slice(6).trimStart();
        }
        if(!row&&index===rawRows.length-1)continue;
        rows.push(row.split('&').map(cell=>parseMath(cell.trim())));
      }
      i=end+endToken.length;
      if(!rows.length||rows.length>30||rules.length>60||rows.some(r=>r.length!==spec.replace(/[| ]/g,'').length))throw Error('Invalid array columns');
      return {kind:'array',spec,rows,rules};
    }
    if(Object.hasOwn(symbols,name))return {kind:'text',value:symbols[name]};
    throw Error('Unsupported TeX command: '+name);
  }
  function atom(){const ch=input[i];if(ch===ESC)return command();if(ch==='{')return group();if(ch===undefined||ch==='}')throw Error('Expected value');i++;return {kind:'text',value:ch}}
  function script(){ws();return atom()}
  function sequence(stop){
    if(++depth>40)throw Error('Equation nesting is too deep');
    const items=[];let activeScale=1;
    while(i<input.length&&input[i]!==stop){
      if(input[i]==='}')throw Error('Unexpected closing brace');
      if(/\s/.test(input[i])){i++;continue}
      // TeX size commands are declarations scoped to the current group.
      // Preserve the original expression; this only changes its layout AST.
      const sizeCommand=input[i]===ESC?/^[A-Za-z]+/.exec(input.slice(i+1))?.[0]:null;
      if(sizeCommand&&Object.hasOwn(TEX_SIZE,sizeCommand)){
        activeScale=TEX_SIZE[sizeCommand];i+=sizeCommand.length+1;continue;
      }
      let item=atom(),sup,sub;
      while(input[i]==='^'||input[i]==='_'){const op=input[i++];if(op==='^'){if(sup)throw Error('Duplicate superscript');sup=script()}else{if(sub)throw Error('Duplicate subscript');sub=script()}}
      if(sup||sub)item={kind:'script',base:item,sup,sub};
      items.push(activeScale===1?item:{kind:'sized',scale:activeScale,body:item});
    }
    depth--;return {kind:'seq',items};
  }
  return sequence();
}
const font=(size)=>size+'px "Times New Roman", serif';
function layout(ctx,node,size,fractionDepth=0){
  function text(value){ctx.font=font(size);const width=ctx.measureText(value).width;return {w:width,a:size*.8,d:size*.23,draw(x,y){ctx.font=font(size);ctx.fillText(value,x,y)}}}
  if(node.kind==='text')return text(node.value==='-'?' − ':/^[=+×÷·±∓≤≥≠≈<>]$/.test(node.value)?' '+node.value+' ':node.value);
  if(node.kind==='sized')return layout(ctx,node.body,size*node.scale,fractionDepth);
  if(node.kind==='phantom'){
    const body=layout(ctx,node.body,size,fractionDepth);
    return {w:node.mode==='vphantom'?0:body.w,a:node.mode==='hphantom'?0:body.a,d:node.mode==='hphantom'?0:body.d,draw(){}};
  }
  if(node.kind==='seq'){
    const parts=node.items.map(n=>layout(ctx,n,size,fractionDepth));
    return {w:parts.reduce((s,p)=>s+p.w,0),a:Math.max(size*.8,...parts.map(p=>p.a)),d:Math.max(size*.23,...parts.map(p=>p.d)),draw(x,y){for(const p of parts){p.draw(x,y);x+=p.w}}};
  }
  function line(x,y,x2,y2){ctx.lineWidth=Math.max(1,size*.055);ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x2,y2);ctx.stroke()}
  if(node.kind==='frac'){
    const digitSize=size*(fractionDepth===0?FRACTION_SCALE:NESTED_FRACTION_SCALE);
    const n=layout(ctx,node.top,digitSize,fractionDepth+1),d=layout(ctx,node.bottom,digitSize,fractionDepth+1),gap=size*.12,w=Math.max(n.w,d.w)+size*.28,bar=-size*.23;
    const ny=bar-gap-n.d,dy=bar+gap+d.a;
    return {w,a:-ny+n.a,d:Math.max(size*.23,dy+d.d),draw(x,y){n.draw(x+(w-n.w)/2,y+ny);d.draw(x+(w-d.w)/2,y+dy);line(x,y+bar,x+w,y+bar)}};
  }
  if(node.kind==='sqrt'){
    const b=layout(ctx,node.body,size,fractionDepth),r=text('√');
    return {w:r.w+b.w+size*.1,a:Math.max(r.a,b.a+size*.13),d:Math.max(r.d,b.d),draw(x,y){r.draw(x,y);b.draw(x+r.w,y);line(x+r.w,y-b.a-size*.08,x+r.w+b.w,y-b.a-size*.08)}};
  }
  if(node.kind==='script'){
    const b=layout(ctx,node.base,size,fractionDepth),s=node.sup&&layout(ctx,node.sup,size*.67,fractionDepth),t=node.sub&&layout(ctx,node.sub,size*.67,fractionDepth),sy=-b.a*.65,ty=Math.max(size*.24,b.d*.35);
    return {w:b.w+Math.max(s?.w??0,t?.w??0),a:Math.max(b.a,s?s.a-sy:0),d:Math.max(b.d,t?t.d+ty:0),draw(x,y){b.draw(x,y);s?.draw(x+b.w,y+sy);t?.draw(x+b.w,y+ty)}};
  }
  if(node.kind==='array'){
    const rows=node.rows.map(row=>row.map(cell=>layout(ctx,cell,size,fractionDepth))),cols=node.spec.replace(/[| ]/g,''),widths=Array.from(cols,(_,c)=>Math.max(...rows.map(r=>r[c].w))+size*.65);
    const heights=rows.map(row=>({a:Math.max(...row.map(v=>v.a))+size*.12,d:Math.max(...row.map(v=>v.d))+size*.12}));
    const boundaryGap=Array.from({length:rows.length+1},(_,r)=>(node.rules??[]).filter(n=>n===r).length*size*.18);
    const h=heights.reduce((s,v)=>s+v.a+v.d,0)+boundaryGap.reduce((s,v)=>s+v,0),w=widths.reduce((s,v)=>s+v,0),a=h/2+size*.25;
    return {w,a,d:h-a,draw(x,y){
      let top=y-a;
      function ruleAt(r){const gap=boundaryGap[r];for(let n=0;n<Math.round(gap/(size*.18));n++){const yRule=top+(n+.5)*size*.18;line(x,yRule,x+w,yRule)}top+=gap}
      for(let r=0;r<rows.length;r++){ruleAt(r);let left=x;rows[r].forEach((v,c)=>{const pad=size*.325;v.draw(left+(cols[c]==='r'?widths[c]-pad-v.w:cols[c]==='l'?pad:(widths[c]-v.w)/2),top+heights[r].a);left+=widths[c]});top+=heights[r].a+heights[r].d}
      ruleAt(rows.length);
      let col=0,left=x;for(const ch of node.spec){if(ch==='|')line(left,y-a,left,y-a+h);else if(ch!==' ')left+=widths[col++]}
    }};

  }
  throw Error('Unsupported equation');
}
export function mathImage(tex){
  try{
    const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');if(!ctx)return null;
    const size=20,box=layout(ctx,parseMath(tex),size),pad=2,w=Math.ceil(box.w+pad*2),h=Math.ceil(box.a+box.d+pad*2);
    if(w>2400||h>1200||w<1||h<1)return null;
    canvas.width=w*3;canvas.height=h*3;ctx.scale(3,3);ctx.fillStyle='#111';ctx.strokeStyle='#111';ctx.textBaseline='alphabetic';
    box.draw(pad,pad+box.a);
    return {src:canvas.toDataURL('image/png'),width:w,height:h,baseline:box.d+pad};
  }catch{return null}
}
export function fillMathElement(el,tex,display){
  el.className='lesson-math'+(display?' lesson-math-display':'');
  el.style.display=display?'block':'inline-block';el.style.textAlign=display?'center':'';
  el.style.maxWidth='100%';el.style.breakInside='avoid';
  const image=mathImage(tex);
  if(!image){el.textContent=sourceText(tex,display);el.title='Unsupported or incomplete mathematics — source preserved';return}
  const img=el.ownerDocument.createElement('img');img.src=image.src;img.alt=sourceText(tex,display);
  img.setAttribute('data-math-image','true');img.style.width=(image.width/20)+'em';img.style.maxWidth='100%';img.style.height='auto';img.style.verticalAlign=display?'middle':(-image.baseline/20)+'em';img.style.display='inline-block';
  el.replaceChildren(img);
}
export function renderMathHTML(html){
  const source=mathSourceHTML(html);
  if(!source.includes(MARKER))return source;
  const doc=new DOMParser().parseFromString(source,'text/html');
  for(const el of doc.body.querySelectorAll('['+MARKER+']'))fillMathElement(el,el.getAttribute(MARKER),el.getAttribute('data-math-display')==='true');
  return doc.body.innerHTML;
}


