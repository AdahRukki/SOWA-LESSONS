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
  return s===s.trim()&&(/\\[A-Za-z]+/.test(s)||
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

const MORE_SYMBOLS={
  alpha:'α',beta:'β',gamma:'γ',delta:'δ',epsilon:'ε',varepsilon:'ε',zeta:'ζ',eta:'η',theta:'θ',vartheta:'ϑ',iota:'ι',kappa:'κ',lambda:'λ',mu:'μ',nu:'ν',xi:'ξ',omicron:'ο',rho:'ρ',sigma:'σ',tau:'τ',upsilon:'υ',phi:'φ',varphi:'ϕ',chi:'χ',psi:'ψ',omega:'ω',
  Gamma:'Γ',Delta:'Δ',Theta:'Θ',Lambda:'Λ',Xi:'Ξ',Pi:'Π',Sigma:'Σ',Upsilon:'Υ',Phi:'Φ',Psi:'Ψ',Omega:'Ω',
  in:'∈',notin:'∉',ni:'∋',cup:'∪',cap:'∩',subset:'⊂',subseteq:'⊆',supset:'⊃',supseteq:'⊇',emptyset:'∅',varnothing:'∅',setminus:'∖',forall:'∀',exists:'∃',neg:'¬',land:'∧',lor:'∨',
  angle:'∠',measuredangle:'∡',triangle:'△',perp:'⊥',parallel:'∥',cong:'≅',sim:'∼',simeq:'≃',equiv:'≡',propto:'∝',therefore:'∴',because:'∵',
  partial:'∂',nabla:'∇',prime:'′',dprime:'″',ell:'ℓ',Re:'ℜ',Im:'ℑ',hbar:'ℏ',infty:'∞',
  leftarrow:'←',leftrightarrow:'↔',Rightarrow:'⇒',Leftarrow:'⇐',Leftrightarrow:'⇔',to:'→',mapsto:'↦',
  lt:'<',gt:'>',leqslant:'≤',geqslant:'≥',ll:'≪',gg:'≫',asymp:'≍',bullet:'•',ast:'∗',star:'⋆',oplus:'⊕',otimes:'⊗',
  lbrace:'{',rbrace:'}',lbrack:'[',rbrack:']',lparen:'(',rparen:')',langle:'⟨',rangle:'⟩',lvert:'|',rvert:'|',vert:'|',lVert:'‖',rVert:'‖',Vert:'‖','|':'‖', backslash:'\\',
  vdots:'⋮',cdots:'⋯',ddots:'⋱',checkmark:'✓',degree:'°',
};
const FUNCTION_NAMES=new Set(['sin','cos','tan','cot','sec','csc','arcsin','arccos','arctan','sinh','cosh','tanh','log','ln','exp','lim','limsup','liminf','min','max','det','gcd','lcm','mod','Pr']);
const LARGE_OPERATORS={sum:'∑',prod:'∏',coprod:'∐',int:'∫',iint:'∬',iiint:'∭',oint:'∮',bigcup:'⋃',bigcap:'⋂'};
const DELIMITERS={...MORE_SYMBOLS, '{':'{','}':'}'};
const STYLE_SIZE={...TEX_SIZE,displaystyle:1,textstyle:1,scriptstyle:.7,scriptscriptstyle:.5};
const ACCENTS=new Set(['overline','underline','bar','vec','overrightarrow','overleftarrow','hat','widehat','tilde','widetilde','dot','ddot','boxed','cancel','bcancel','xcancel']);
const MATRIX_DELIMS={matrix:['',''],pmatrix:['(',')'],bmatrix:['[',']'],Bmatrix:['{','}'],vmatrix:['|','|'],Vmatrix:['‖','‖'],smallmatrix:['',''],cases:['{','']};
function tableParts(body){
  const rows=[];let cells=[],start=0,braces=0,env=0;
  for(let i=0;i<body.length;i++){
    if(body[i]===ESC){
      const m=/^\\(begin|end)\{[^{}]+\}/.exec(body.slice(i));
      if(m){env+=m[1]==='begin'?1:-1;i+=m[0].length-1;continue}
      if(body[i+1]===ESC&&braces===0&&env===0){
        cells.push(body.slice(start,i));rows.push(cells);cells=[];i++;
        // Optional TeX row spacing is recognised, but clamped to the normal
        // school-note row spacing instead of growing the page arbitrarily.
        const spacing=/^\s*\[[+-]?\d+(?:\.\d+)?(?:pt|em|ex|mm|cm)?\]/.exec(body.slice(i+1));
        if(spacing)i+=spacing[0].length;
        start=i+1;continue;
      }
      if(body[i+1]===ESC||/[{}&]/.test(body[i+1]??'')){i++;continue}
    }
    if(body[i]==='{')braces++;
    else if(body[i]==='}')braces--;
    else if(body[i]==='&'&&braces===0&&env===0){cells.push(body.slice(start,i));start=i+1}
  }
  cells.push(body.slice(start));rows.push(cells);
  return rows;
}
// Supported school-level mathematical notation. Unknown commands are rejected
// rather than being replaced with a mathematically different expression.
export function parseMath(input){
  if(input.length>MAX_SOURCE)throw Error('Equation is too long');
  let i=0,depth=0;
  const ws=()=>{while(i<input.length&&/\s/.test(input[i]))i++};
  function rawGroup(){
    ws();if(input[i++]!=='{')throw Error('Expected a group');
    let n=1,start=i;
    while(i<input.length&&n){if(input[i]===ESC&&/[{}]/.test(input[i+1]??'')){i+=2;continue}if(input[i]==='{')n++;else if(input[i]==='}')n--;i++}
    if(n)throw Error('Unclosed group');return input.slice(start,i-1);
  }
  function group(){ws();if(input[i++]!=='{')throw Error('Expected a group');const result=sequence('}');if(input[i++]!=='}')throw Error('Unclosed group');return result}
  function delimiter(){
    ws();if(input[i]===ESC){i++;const n=/^[A-Za-z]+/.exec(input.slice(i))?.[0]??input[i];if(!n||!Object.hasOwn(DELIMITERS,n)||!/[()\[\]{}|‖⟨⟩]/.test(DELIMITERS[n]))throw Error('Unsupported delimiter');i+=n.length;return DELIMITERS[n]}
    const ch=input[i++];if(!ch||!/[()[\]{}|.]/.test(ch))throw Error('Expected delimiter');return ch==='.'?'':ch;
  }
  function envBody(name){
    const start=i,pattern=/\\(begin|end)\{([^{}]+)\}/g;pattern.lastIndex=i;const nesting=[name];let match;
    while((match=pattern.exec(input))){if(match[1]==='begin')nesting.push(match[2]);else{if(nesting.pop()!==match[2])throw Error('Mismatched environment');if(!nesting.length){i=pattern.lastIndex;return input.slice(start,match.index)}}}
    throw Error('Unclosed environment');
  }
  function environment(){
    const name=rawGroup().trim();
    const isArray=name==='array';
    const aligned=['aligned','align','align*','split','alignedat','alignat','alignat*'].includes(name);
    const gathered=['gathered','gather','gather*','multline','multline*'].includes(name);
    const matrix=Object.hasOwn(MATRIX_DELIMS,name);
    if(!isArray&&!aligned&&!gathered&&!matrix)throw Error('Unsupported environment: '+name);
    let spec=isArray?rawGroup().replace(/\s/g,''):null;
    if(spec&&!/^[lcr|]+$/.test(spec))throw Error('Unsupported array columns');
    if(['alignedat','alignat','alignat*'].includes(name))rawGroup();
    const rawRows=tableParts(envBody(name)),rows=[],rules=[];
    for(let index=0;index<rawRows.length;index++){
      const row=rawRows[index].slice();row[0]=row[0].trimStart();
      while(true){
        if(/^\\hline(?![A-Za-z])/.test(row[0])){rules.push(rows.length);row[0]=row[0].slice(6).trimStart();continue}
        const partial=/^\\cline\s*\{\s*(\d+)\s*-\s*(\d+)\s*\}/.exec(row[0]);
        if(partial){rules.push({row:rows.length,start:Number(partial[1]),end:Number(partial[2])});row[0]=row[0].slice(partial[0].length).trimStart();continue}
        break;
      }
      if(row.length===1&&!row[0].trim()&&index===rawRows.length-1)continue;
      rows.push(row.map(cell=>parseMath(cell.trim())));
    }
    if(!rows.length||rows.length>60||rules.length>120)throw Error('Invalid array rows');
    const count=Math.max(...rows.map(r=>r.length));
    if(!spec)spec=aligned?Array.from({length:count},(_,c)=>c%2?'l':'r').join(''):name==='cases'?'l'.repeat(count):'c'.repeat(count);
    const cols=spec.replace(/\|/g,'').length;
    if(!cols||cols>30||rows.some(r=>r.length>cols)||rules.some(r=>typeof r!=='number'&&(r.start<1||r.end<r.start||r.end>cols)))throw Error('Invalid array columns');
    if(isArray&&rows.some(r=>r.length!==cols))throw Error('Invalid array columns');
    for(const row of rows)while(row.length<cols)row.push({kind:'seq',items:[]});
    const table={kind:'array',spec,rows,rules,compact:aligned||name==='smallmatrix'};
    if(matrix){const [left,right]=MATRIX_DELIMS[name];if(left||right)return {kind:'delimited',left,right,body:table};if(name==='smallmatrix')return {kind:'sized',scale:.8,body:table}}
    return table;
  }
  function command(){
    i++;const name=/^[A-Za-z]+/.exec(input.slice(i))?.[0]??input[i];if(!name)throw Error('Incomplete command');i+=name.length;
    if(['frac','dfrac','tfrac','cfrac'].includes(name))return {kind:'frac',top:group(),bottom:group()};
    if(name==='sqrt'){
      ws();let index=null;if(input[i]==='['){i++;index=sequence(']');if(input[i++]!==']')throw Error('Unclosed root index')}
      return {kind:'sqrt',body:group(),index};
    }
    if(['phantom','hphantom','vphantom'].includes(name))return {kind:'phantom',mode:name,body:group()};
    if(name==='carry')return {kind:'sized',scale:.55,body:group()};
    if(name==='overset'||name==='stackrel')return {kind:'stacked',top:group(),body:group()};
    if(name==='underset')return {kind:'stacked',bottom:group(),body:group()};
    if(ACCENTS.has(name))return {kind:'accent',mode:name,body:group()};
    if(name==='longdiv'||name==='longdivision')return {kind:'longdiv',dividend:group(),divisor:group()};
    if(name==='enclose'){
      const mode=rawGroup().trim();
      if(mode==='longdiv')return {kind:'longdiv',dividend:group(),divisor:{kind:'seq',items:[]}};
      if(mode==='box')return {kind:'accent',mode:'boxed',body:group()};
      throw Error('Unsupported enclosure: '+mode);
    }
    if(name==='hspace'){
      if(input[i]==='*')i++;
      const m=/^\s*([+-]?\d+(?:\.\d+)?)\s*(em|ex|pt|mm|cm|mu)\s*$/.exec(rawGroup());
      if(!m)throw Error('Invalid space length');
      return {kind:'space',amount:Math.max(-2,Math.min(8,Number(m[1])*({em:1,ex:.5,pt:1/15,mm:.19,cm:1.9,mu:1/18}[m[2]])))};
    }
    if(name==='text'||name==='textrm'){
      const literal=rawGroup().replace(/\\([%$&#_{}])/g,'$1');
      if(literal.includes(ESC))throw Error('Unsupported text group');
      return {kind:'text',value:literal,literal:true};
    }
    if(name==='operatorname')return {kind:'function',value:rawGroup()};
    if(['mathrm','mathit','mathbf','boldsymbol','mathsf','mathtt','mathcal','mathbb'].includes(name)){
      const value=group();return {kind:'font',mode:name,body:value};
    }
    if(name==='left'){const left=delimiter(),body=sequence(undefined,true);if(!/^\\right(?![A-Za-z])/.test(input.slice(i)))throw Error('Unclosed left delimiter');i+=6;return {kind:'delimited',left,right:delimiter(),body}}
    if(name==='right')throw Error('Unpaired right delimiter');
    if(['big','Big','bigg','Bigg','bigl','bigr','Bigl','Bigr','biggl','biggr','Biggl','Biggr'].includes(name))return {kind:'sized',scale:/gg/.test(name)?1.65:1.3,body:{kind:'text',value:delimiter()}};
    if(name==='begin')return environment();
    if(Object.hasOwn(LARGE_OPERATORS,name))return {kind:'operator',value:LARGE_OPERATORS[name],limits:!['int','iint','iiint','oint'].includes(name)};
    if(FUNCTION_NAMES.has(name))return {kind:'function',value:name,limits:['lim','limsup','liminf','min','max'].includes(name)};
    if(name==='quad'||name==='qquad'||[',',':',';','!'].includes(name))return {kind:'space',amount:({quad:1,qquad:2,',':.167,':':.222,';':.278,'!':-.167})[name]};
    if(Object.hasOwn(MORE_SYMBOLS,name))return {kind:'text',value:MORE_SYMBOLS[name]};
    if(Object.hasOwn(symbols,name))return {kind:'text',value:symbols[name]};
    throw Error('Unsupported TeX command: '+name);
  }
  function atom(){const ch=input[i];if(ch===ESC)return command();if(ch==='{')return group();if(ch===undefined||ch==='}')throw Error('Expected value');i++;return {kind:'text',value:ch}}
  function script(){ws();return atom()}
  function sequence(stop,stopRight=false){
    if(++depth>40)throw Error('Equation nesting is too deep');
    const items=[];let activeScale=1;
    while(i<input.length&&input[i]!==stop){
      if(stopRight&&/^\\right(?![A-Za-z])/.test(input.slice(i)))break;
      if(input[i]==='}')throw Error('Unexpected closing brace');
      if(/\s/.test(input[i])){i++;continue}
      const sizeCommand=input[i]===ESC?/^[A-Za-z]+/.exec(input.slice(i+1))?.[0]:null;
      if(sizeCommand&&Object.hasOwn(STYLE_SIZE,sizeCommand)){activeScale=STYLE_SIZE[sizeCommand];i+=sizeCommand.length+1;continue}
      let item=atom(),sup,sub,limits=item.limits;
      ws();
      const limitCmd=/^\\(limits|nolimits)(?![A-Za-z])/.exec(input.slice(i));
      if(limitCmd){limits=limitCmd[1]==='limits';i+=limitCmd[0].length;ws()}
      while(input[i]==='^'||input[i]==='_'){const op=input[i++];if(op==='^'){if(sup)throw Error('Duplicate superscript');sup=script()}else{if(sub)throw Error('Duplicate subscript');sub=script()}ws()}
      if(sup||sub)item={kind:'script',base:item,sup,sub,limits};
      items.push(activeScale===1?item:{kind:'sized',scale:activeScale,body:item});
    }
    depth--;return {kind:'seq',items};
  }
  return sequence();
}
const font=(size,mode)=>((mode==='mathbf'||mode==='boldsymbol')?'bold ':mode==='mathit'?'italic ':'')+size+'px '+(mode==='mathsf'?'Arial, sans-serif':mode==='mathtt'?'monospace':mode==='mathbb'||mode==='mathcal'?'"DejaVu Math TeX Gyre", "Cambria Math", "Noto Sans Math", "DejaVu Serif", serif':'"Times New Roman", "Cambria Math", "Noto Sans Math", "DejaVu Serif", serif');
const DOUBLE_STRUCK={N:'ℕ',Z:'ℤ',Q:'ℚ',R:'ℝ',C:'ℂ',P:'ℙ',H:'ℍ'};
function layout(ctx,node,size,fractionDepth=0,mode=''){
  function inner(n,sz=size,dep=fractionDepth,m=mode){return layout(ctx,n,sz,dep,m)}
  function text(value,sz=size,m=mode){
    if(m==='mathbb')value=[...value].map(ch=>DOUBLE_STRUCK[ch]??ch).join('');
    ctx.font=font(sz,m);const width=ctx.measureText(value).width;
    return {w:width,a:sz*.8,d:sz*.23,draw(x,y){ctx.font=font(sz,m);ctx.fillText(value,x,y)}};
  }
  function line(x,y,x2,y2){ctx.lineWidth=Math.max(1,size*.055);ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x2,y2);ctx.stroke()}
  function stacked(body,top,bottom){
    const pad=size*.10,w=Math.max(body.w,top?.w??0,bottom?.w??0),ty=-(body.a+pad+(top?.d??0)),by=body.d+pad+(bottom?.a??0);
    return {w,a:Math.max(body.a,top?top.a-ty:0),d:Math.max(body.d,bottom?by+bottom.d:0),draw(x,y){body.draw(x+(w-body.w)/2,y);top?.draw(x+(w-top.w)/2,y+ty);bottom?.draw(x+(w-bottom.w)/2,y+by)}};
  }
  if(node.kind==='text')return text(node.literal?node.value:node.value==='-'?' − ':/^[=+×÷·±∓≤≥≠≈<>∈∉⊂⊆∪∩≡∼]$/.test(node.value)?' '+node.value+' ':node.value);
  if(node.kind==='space')return {w:size*node.amount,a:0,d:0,draw(){}};
  if(node.kind==='function')return text(node.value+' ');
  if(node.kind==='operator')return text(node.value,size*(node.value.includes('∫')||['∬','∭','∮'].includes(node.value)?1.45:1.3));
  if(node.kind==='font')return inner(node.body,size,fractionDepth,node.mode);
  if(node.kind==='sized')return inner(node.body,size*node.scale);
  if(node.kind==='phantom'){const b=inner(node.body);return {w:node.mode==='vphantom'?0:b.w,a:node.mode==='hphantom'?0:b.a,d:node.mode==='hphantom'?0:b.d,draw(){}}}
  if(node.kind==='seq'){
    const parts=node.items.map(n=>inner(n));
    return {w:Math.max(0,parts.reduce((s,p)=>s+p.w,0)),a:Math.max(size*.8,...parts.map(p=>p.a)),d:Math.max(size*.23,...parts.map(p=>p.d)),draw(x,y){for(const p of parts){p.draw(x,y);x+=p.w}}};
  }
  if(node.kind==='frac'){
    const digitSize=size*(fractionDepth===0?FRACTION_SCALE:NESTED_FRACTION_SCALE);
    const n=inner(node.top,digitSize,fractionDepth+1),d=inner(node.bottom,digitSize,fractionDepth+1),gap=size*.12,w=Math.max(n.w,d.w)+size*.28,bar=-size*.23;
    const ny=bar-gap-n.d,dy=bar+gap+d.a;
    return {w,a:-ny+n.a,d:Math.max(size*.23,dy+d.d),draw(x,y){n.draw(x+(w-n.w)/2,y+ny);d.draw(x+(w-d.w)/2,y+dy);line(x,y+bar,x+w,y+bar)}};
  }
  if(node.kind==='sqrt'){
    const body=inner(node.body),index=node.index&&inner(node.index,size*.58),r=text('√',Math.max(size,(body.a+body.d)*.90)),gap=size*.08;
    const pad=Math.max(0,(index?.w??0)-r.w*.25),rootBaseline=(body.d-body.a)/2+(r.a-r.d)/2;
    const top=-body.a-gap;
    return {w:pad+r.w+body.w+gap,a:Math.max(body.a+gap,r.a-rootBaseline,index?index.a+body.a*.6:0),d:Math.max(body.d,r.d+rootBaseline),draw(x,y){r.draw(x+pad,y+rootBaseline);body.draw(x+pad+r.w,y);line(x+pad+r.w*.88,y+top,x+pad+r.w+body.w+gap,y+top);index?.draw(x,y-body.a*.6)}};
  }
  if(node.kind==='stacked')return stacked(inner(node.body),node.top&&inner(node.top,size*.55),node.bottom&&inner(node.bottom,size*.62));
  if(node.kind==='script'){
    const b=inner(node.base),s=node.sup&&inner(node.sup,size*.67),t=node.sub&&inner(node.sub,size*.67);
    if(node.limits)return stacked(b,s,t);
    const sy=-b.a*.65,ty=Math.max(size*.24,b.d*.35);
    return {w:b.w+Math.max(s?.w??0,t?.w??0),a:Math.max(b.a,s?s.a-sy:0),d:Math.max(b.d,t?t.d+ty:0),draw(x,y){b.draw(x,y);s?.draw(x+b.w,y+sy);t?.draw(x+b.w,y+ty)}};
  }
  if(node.kind==='delimited'){
    const b=inner(node.body),target=Math.max(size,(b.a+b.d)*.95);
    const l=node.left?text(node.left,target):null,r=node.right?text(node.right,target):null;
    const center=(b.d-b.a)/2,ly=l?center+(l.a-l.d)/2:0,ry=r?center+(r.a-r.d)/2:0;
    const pad=size*.05,lw=l?l.w+pad:0,rw=r?r.w+pad:0;
    return {w:lw+b.w+rw,a:Math.max(b.a,l?l.a-ly:0,r?r.a-ry:0),d:Math.max(b.d,l?l.d+ly:0,r?r.d+ry:0),draw(x,y){l?.draw(x,y+ly);b.draw(x+lw,y);r?.draw(x+lw+b.w+pad,y+ry)}};
  }
  if(node.kind==='accent'){
    const b=inner(node.body),gap=size*.12,kind=node.mode;
    if(['cancel','bcancel','xcancel'].includes(kind))return {...b,draw(x,y){b.draw(x,y);if(kind!=='bcancel')line(x,y+b.d,x+b.w,y-b.a);if(kind!=='cancel')line(x,y-b.a,x+b.w,y+b.d)}};
    if(kind==='boxed'){
      const pad=size*.16,w=b.w+pad*2,a=b.a+pad,d=b.d+pad;
      return {w,a,d,draw(x,y){b.draw(x+pad,y);line(x,y-a,x+w,y-a);line(x+w,y-a,x+w,y+d);line(x+w,y+d,x,y+d);line(x,y+d,x,y-a)}};
    }
    if(kind==='underline')return {...b,d:b.d+gap,draw(x,y){b.draw(x,y);line(x,y+b.d+gap*.5,x+b.w,y+b.d+gap*.5)}};
    if(['hat','widehat','tilde','widetilde','dot','ddot'].includes(kind)){
      const mark=text(({hat:'ˆ',widehat:'ˆ',tilde:'˜',widetilde:'˜',dot:'·',ddot:'¨'})[kind],size*.85);
      const w=Math.max(b.w,mark.w),yMark=-b.a-mark.d+size*.06;
      return {w,a:Math.max(b.a,mark.a-yMark),d:b.d,draw(x,y){b.draw(x+(w-b.w)/2,y);mark.draw(x+(w-mark.w)/2,y+yMark)}};
    }
    const arrow=['vec','overrightarrow','overleftarrow'].includes(kind),a=b.a+gap+(arrow?size*.12:0),w=Math.max(b.w,size*.3);
    return {w,a,d:b.d,draw(x,y){b.draw(x+(w-b.w)/2,y);const yy=y-b.a-gap*.5-(arrow?size*.07:0);line(x,yy,x+w,yy);if(arrow){const left=kind==='overleftarrow',tip=left?x:x+w,tail=tip+(left?1:-1)*size*.22;line(tip,yy,tail,yy-size*.12);line(tip,yy,tail,yy+size*.12)}}};
  }
  if(node.kind==='longdiv'){
    const dividend=inner(node.dividend),divisor=inner(node.divisor),gap=size*.14,hook=size*.20;
    const dx=divisor.w+(divisor.w?gap:0)+hook+gap,w=dx+dividend.w+gap,a=Math.max(divisor.a,dividend.a+gap*2),d=Math.max(divisor.d,dividend.d);
    return {w,a,d,draw(x,y){divisor.draw(x,y);dividend.draw(x+dx,y);const top=y-dividend.a-gap,bottom=y+dividend.d,edge=x+dx-gap;line(edge-hook,top,x+w,top);if(typeof ctx.quadraticCurveTo==='function'){ctx.beginPath();ctx.moveTo(edge-hook,top);ctx.quadraticCurveTo(edge+hook,(top+bottom)/2,edge-hook,bottom);ctx.stroke()}else line(edge-hook,top,edge-hook,bottom)}};
  }
  if(node.kind==='array'){
    const rows=node.rows.map(row=>row.map(cell=>inner(cell))),cols=node.spec.replace(/[| ]/g,''),padding=size*(node.compact ? .20 : .65),widths=Array.from(cols,(_,c)=>Math.max(...rows.map(r=>r[c].w))+padding);
    const heights=rows.map(row=>({a:Math.max(...row.map(v=>v.a))+size*.12,d:Math.max(...row.map(v=>v.d))+size*.12}));
    const rowRules=Array.from({length:rows.length+1},(_,r)=>(node.rules??[]).filter(n=>(typeof n==='number'?n:n.row)===r));
    const boundaryGap=rowRules.map(r=>r.length*size*.18);
    const h=heights.reduce((s,v)=>s+v.a+v.d,0)+boundaryGap.reduce((s,v)=>s+v,0),w=widths.reduce((s,v)=>s+v,0),a=h/2+size*.25;
    const offsets=[0];widths.forEach(v=>offsets.push(offsets.at(-1)+v));
    return {w,a,d:h-a,draw(x,y){
      let top=y-a;
      function ruleAt(r){for(const [n,rule] of rowRules[r].entries()){const yy=top+(n+.5)*size*.18;line(x+(typeof rule==='number'?0:offsets[rule.start-1]),yy,x+(typeof rule==='number'?w:offsets[rule.end]),yy)}top+=boundaryGap[r]}
      for(let r=0;r<rows.length;r++){ruleAt(r);let left=x;rows[r].forEach((v,c)=>{const pad=padding/2;v.draw(left+(cols[c]==='r'?widths[c]-pad-v.w:cols[c]==='l'?pad:(widths[c]-v.w)/2),top+heights[r].a);left+=widths[c]});top+=heights[r].a+heights[r].d}
      ruleAt(rows.length);
      let col=0,left=x;for(const ch of node.spec){if(ch==='|')line(left,y-a,left,y-a+h);else if(ch!==' ')left+=widths[col++]}
    }};
  }
  throw Error('Unsupported equation');
}
export const DEFAULT_MATH_SCALE=1.2;
export function mathScale(value){const n=Number(value);return Number.isFinite(n)&&n>=.6&&n<=2?Math.round(n*100)/100:DEFAULT_MATH_SCALE}
export function mathImage(tex,scale=DEFAULT_MATH_SCALE){
  try{
    const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');if(!ctx)return null;
    const size=20*mathScale(scale),box=layout(ctx,parseMath(tex),size),pad=2,w=Math.ceil(box.w+pad*2),h=Math.ceil(box.a+box.d+pad*2);
    if(w>2400||h>1200||w<1||h<1)return null;
    canvas.width=w*3;canvas.height=h*3;ctx.scale(3,3);ctx.fillStyle='#111';ctx.strokeStyle='#111';ctx.textBaseline='alphabetic';
    box.draw(pad,pad+box.a);
    return {src:canvas.toDataURL('image/png'),width:w,height:h,baseline:box.d+pad};
  }catch{return null}
}
export function fillMathElement(el,tex,display,scale=DEFAULT_MATH_SCALE){
  el.className='lesson-math'+(display?' lesson-math-display':'');
  el.style.display=display?'block':'inline-block';el.style.textAlign=display?'center':'';
  el.style.maxWidth='100%';el.style.breakInside='avoid';
  const image=mathImage(tex,scale);
  if(!image){el.textContent=sourceText(tex,display);el.title='Unsupported or incomplete mathematics — source preserved';return}
  const img=el.ownerDocument.createElement('img');img.src=image.src;img.alt=sourceText(tex,display);
  img.setAttribute('data-math-image','true');img.style.width=(image.width/20)+'em';img.style.maxWidth='100%';img.style.height='auto';img.style.verticalAlign=display?'middle':(-image.baseline/20)+'em';img.style.display='inline-block';
  el.replaceChildren(img);
}
export function renderMathHTML(html){
  const source=mathSourceHTML(html);
  if(!source.includes(MARKER))return source;
  const doc=new DOMParser().parseFromString(source,'text/html');
  for(const el of doc.body.querySelectorAll('['+MARKER+']'))fillMathElement(el,el.getAttribute(MARKER),el.getAttribute('data-math-display')==='true',mathScale(el.getAttribute('data-math-scale')));
  return doc.body.innerHTML;
}



