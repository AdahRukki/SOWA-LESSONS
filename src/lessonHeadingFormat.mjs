// Shared lesson presentation rules. Stored text is never uppercased or rewritten
// by the editor; uppercase is a presentation choice, applied literally in exports.
const sectionPattern=/^(?:learning\s+)?objectives?\s*:?$|^(?:evaluation|assignment|assessment|homework)\s*:?$/i;
const alignments=new Set(['left','center','right','justify']);
const clean=text=>String(text??'').replace(/\s+/g,' ').trim();
const plainLabel=text=>clean(text).replace(/\*\*|__|<\/?u>/gi,'').trim();
export function headingRole(level,text){
  if(sectionPattern.test(clean(text)))return 'section';
  return Number(level)<=3?'major':'minor';
}
export function headingAlignment(level,text){
  return headingRole(level,text)==='major'?'center':'left';
}
function ownAlignment(el){
  const value=(el.style.textAlign||el.getAttribute('align')||'').trim().toLowerCase();
  return alignments.has(value)?value:el.tagName==='CENTER'?'center':null;
}
export function inheritedAlignment(el){
  for(let node=el;node&&node.tagName!=='BODY';node=node.parentElement){
    const value=ownAlignment(node);if(value)return value;
  }
  return null;
}
function wrap(el,tag){
  if(Array.from(el.querySelectorAll(tag)).some(mark=>clean(mark.textContent)===clean(el.textContent)))return;
  const wrapper=el.ownerDocument.createElement(tag);
  while(el.firstChild)wrapper.append(el.firstChild);
  el.append(wrapper);
}
function decorated(el,property){
  return el.style.textDecoration.includes(property)||el.style.textDecorationLine.includes(property);
}
function promote(el,level){
  const heading=el.ownerDocument.createElement('h'+level);
  for(const attr of el.attributes)heading.setAttribute(attr.name,attr.value);
  while(el.firstChild)heading.append(el.firstChild);
  el.replaceWith(heading);
  return heading;
}
function uppercase(el){
  const walker=el.ownerDocument.createTreeWalker(el,4);
  while(walker.nextNode())walker.currentNode.nodeValue=walker.currentNode.nodeValue.toUpperCase();
}
const isStrong=el=>!!el.querySelector('strong,b')&&clean(el.querySelector('strong,b').textContent)===clean(el.textContent)||
  el.style.fontWeight==='bold'||Number(el.style.fontWeight)>=600;
const titleLike=text=>text.length>=3&&text.length<=150&&/[A-Z]{2}/.test(text)&&text===text.toUpperCase()&&!/[.!?]$/.test(text);
export function formatLessonHTML(html,mode='paste'){
  const doc=new DOMParser().parseFromString(String(html??''),'text/html');
  const root=doc.body;
  if(mode==='paste'){
    // ChatGPT sometimes copies heading-looking paragraphs instead of heading tags.
    // Only recognise named sections or a fully-bold, uppercase first title.
    const first=root.querySelector('h1,h2,h3,h4,p');
    for(const p of Array.from(root.querySelectorAll('p'))){
      if(p.closest('li,td,th,blockquote,figure,pre'))continue;
      const title=clean(p.textContent);
      if(sectionPattern.test(title))promote(p,3);
      else if(p===first&&isStrong(p)&&titleLike(title))promote(p,2);
    }
    for(const el of root.querySelectorAll('p,h1,h2,h3,h4')){
      const a=inheritedAlignment(el);if(a)el.style.textAlign=a;
      if(decorated(el,'underline'))wrap(el,'u');
      if(el.style.fontWeight==='bold'||Number(el.style.fontWeight)>=600)wrap(el,'strong');
    }
    // The clipboard may use text-decoration-line rather than the shorthand.
    for(const span of root.querySelectorAll('span[style]')){
      if(decorated(span,'underline')&&!span.closest('u'))wrap(span,'u');
    }
  }
  for(const el of root.querySelectorAll('h1,h2,h3,h4')){
    const level=Number(el.tagName.slice(1)),role=headingRole(level,el.textContent);
    el.setAttribute('data-lesson-heading',role);
    if(mode==='export'){
      el.style.textAlign=inheritedAlignment(el)||headingAlignment(level,el.textContent);
      if(role!=='minor'){
        // Inline semantic marks give Word and PDF identical typography even
        // when an exporter does not implement CSS text-transform or inheritance.
        uppercase(el);wrap(el,'u');wrap(el,'strong');
      }
    }
  }
  return root.innerHTML;
}
// Only intercept clearly structured plain-text lesson pastes. Ordinary
// clipboard prose follows the editor's standard plain-text paste behaviour.
function appendInlineText(el,value){
  const doc=el.ownerDocument,pattern=/<u>([\s\S]+?)<\/u>|\*\*([\s\S]+?)\*\*|__([\s\S]+?)__/gi;
  let start=0;
  for(const match of value.matchAll(pattern)){
    el.append(doc.createTextNode(value.slice(start,match.index)));
    const mark=doc.createElement(match[1]!==undefined?'u':'strong');
    appendInlineText(mark,match[1]??match[2]??match[3]);el.append(mark);
    start=match.index+match[0].length;
  }
  el.append(doc.createTextNode(value.slice(start)));
}
export function structuredLessonText(text){
  const lines=String(text??'').replace(/\r\n?/g,'\n').split('\n');
  if(!lines.some(line=>/^\s*#{1,4}\s+\S/.test(line)||sectionPattern.test(plainLabel(line))))return null;
  const doc=new DOMParser().parseFromString('','text/html');
  const root=doc.body;
  let list=null;
  for(const line of lines){
    const value=line.trim();if(!value){list=null;continue;}
    const heading=/^(#{1,4})\s+(.+)$/.exec(value);
    const named=sectionPattern.test(plainLabel(value));
    const title=heading?heading[2]:value;
    if(heading||named||(!root.children.length&&titleLike(plainLabel(value)))){
      list=null;const el=doc.createElement('h'+(heading?heading[1].length:named?3:2));appendInlineText(el,title);root.append(el);continue;
    }
    const item=/^(\d+)\\?[.)]\s+(.+)$/.exec(value);
    if(item){if(!list){list=doc.createElement('ol');if(Number(item[1])!==1)list.start=Number(item[1]);root.append(list);}
      const li=doc.createElement('li');appendInlineText(li,item[2]);list.append(li);continue;}
    list=null;const p=doc.createElement('p');appendInlineText(p,value);root.append(p);
  }
  return formatLessonHTML(root.innerHTML,'paste');
}
