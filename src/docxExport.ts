import {mathImage,mathSourceHTML,sourceText,mathScale} from './lessonMath.mjs';
import {ExternalHyperlink,Document,Packer,Paragraph,TextRun,HeadingLevel,Table,TableRow,TableCell,WidthType,TableOfContents,AlignmentType,Header,Footer,PageNumber,ImageRun,BorderStyle,VerticalAlign} from 'docx';
import {formatLessonHTML} from './lessonHeadingFormat.mjs';
import type {PageSettings,PrintableWeek} from './DocumentSettings';
import type {SubjectExportGroup} from './classExportSelection';
type ExportProject={name:string;className:string;subject:string;term:string;weeks:PrintableWeek[];schemeSnapshot?:{week:number;topic:string;content:string}[]};
const mm=(v:number)=>Math.round(v*56.6929);
const sizes:Record<PageSettings['paper'],[number,number]>={A4:[210,297],A5:[148,210],Letter:[215.9,279.4],Legal:[215.9,355.6]};
const clean=(s:string)=>s.replace(/\s+/g,' ').trim();
const run=(text:string,bold=false,italic=false)=>new TextRun({text,bold,italics:italic});
type RunOptions=ConstructorParameters<typeof TextRun>[0];
type RunStyle=Exclude<RunOptions,string>;
const colorHex=(value:string)=>{const v=value.trim();if(/^#[0-9a-f]{6}$/i.test(v))return v.slice(1).toUpperCase();if(/^#[0-9a-f]{3}$/i.test(v))return v.slice(1).split('').map(c=>c+c).join('').toUpperCase();const m=/^rgba?\(\s*(\d+),\s*(\d+),\s*(\d+)/i.exec(v);return m?m.slice(1,4).map(n=>Math.min(255,Number(n)).toString(16).padStart(2,'0')).join('').toUpperCase():undefined};
function inline(node:Node,inherited:RunStyle={}):Array<TextRun|ExternalHyperlink|ImageRun>{
 if(node.nodeType===Node.TEXT_NODE)return [new TextRun({...inherited,text:node.textContent||''})];
 if(!(node instanceof HTMLElement))return [];
 const tag=node.tagName.toLowerCase(),css=node.style;
 if(node.hasAttribute('data-lesson-math')){
  const tex=node.getAttribute('data-lesson-math')??'',display=node.getAttribute('data-math-display')==='true',picture=mathImage(tex,mathScale(node.getAttribute('data-math-scale')??1));
  const data=picture&&imageData(picture.src);
  if(!picture||!data)return [new TextRun({...inherited,text:sourceText(tex,display)})];
  const em=(typeof inherited.size==='number'?inherited.size/2:12)*4/3;
  const scale=Math.min(em/20,440/picture.width);
  const image=new ImageRun({data:data.data,type:'png',transformation:{width:Math.max(1,Math.round(picture.width*scale)),height:Math.max(1,Math.round(picture.height*scale))},altText:{title:'Mathematics',description:sourceText(tex,display),name:'Mathematics'}});
  const alone=node.parentElement?.textContent?.trim()===node.textContent?.trim();
  return display&&!alone?[new TextRun({break:1}),image,new TextRun({break:1})]:[image];
 }
 if(tag==='a'&&/^(https?:\/\/|mailto:)/i.test(node.getAttribute('href')||''))return [new ExternalHyperlink({link:node.getAttribute('href')!,children:Array.from(node.childNodes).flatMap(child=>inline(child,{...inherited,underline:{},color:'07599E'})).filter((r):r is TextRun=>r instanceof TextRun)})];
 if(tag==='br')return [new TextRun({...inherited,break:1})];
 const style:RunStyle={...inherited};
 if(tag==='strong'||tag==='b'||Number(css.fontWeight)>=600||css.fontWeight==='bold')Object.assign(style,{bold:true});
 if(tag==='em'||tag==='i'||css.fontStyle==='italic')Object.assign(style,{italics:true});
 if(tag==='u'||css.textDecoration.includes('underline'))Object.assign(style,{underline:{}});
 if(tag==='s'||tag==='strike'||tag==='del'||css.textDecoration.includes('line-through'))Object.assign(style,{strike:true});
 if(tag==='sub'||css.verticalAlign==='sub')Object.assign(style,{subScript:true,superScript:false});
 if(tag==='sup'||css.verticalAlign==='super')Object.assign(style,{superScript:true,subScript:false});
 if(css.fontFamily)Object.assign(style,{font:css.fontFamily.replace(/["']/g,'')});
 if(css.fontSize){const n=parseFloat(css.fontSize);if(Number.isFinite(n))Object.assign(style,{size:Math.round(n*(css.fontSize.endsWith('px')?1.5:2))})}
 const color=colorHex(css.color);if(color)Object.assign(style,{color});
 const fill=colorHex(css.backgroundColor);if(fill)Object.assign(style,{shading:{fill}});
 return Array.from(node.childNodes).flatMap(child=>inline(child,style));
}
function paragraphStyle(el:HTMLElement){
 const onlyMath=el.matches('[data-lesson-math][data-math-display="true"]')?el:el.querySelector('[data-lesson-math][data-math-display="true"]');
 const a=onlyMath&&el.textContent?.trim()===onlyMath.textContent?.trim()?'center':el.style.textAlign||el.getAttribute('align')||'';
 const alignment=a==='center'?AlignmentType.CENTER:a==='right'?AlignmentType.RIGHT:a==='justify'?AlignmentType.JUSTIFIED:a==='left'?AlignmentType.LEFT:undefined;
 const line=parseFloat(el.style.lineHeight);const margin=parseFloat(el.style.marginLeft);
 return {alignment,spacing:Number.isFinite(line)&&line>=1&&line<=3?{line:Math.round(line*240)}:undefined,indent:Number.isFinite(margin)&&margin>0?{left:Math.round(margin*15)}:undefined};
}
function imageData(src:string):{data:Uint8Array;type:'png'|'jpg'|'gif'}|null{const match=/^data:image\/(png|jpeg|jpg|gif);base64,([\s\S]+)$/i.exec(src);if(!match)return null;try{const binary=atob(match[2]);const bytes=Uint8Array.from(binary,c=>c.charCodeAt(0));return {data:bytes,type:match[1].toLowerCase()==='jpeg'?'jpg':match[1].toLowerCase() as 'png'|'jpg'|'gif'}}catch{return null}}
function imageRatio(data:Uint8Array,type:'png'|'jpg'|'gif'){
 const view=new DataView(data.buffer,data.byteOffset,data.byteLength);
 try{if(type==='png'&&data.length>=24)return view.getUint32(16)/view.getUint32(20);if(type==='gif'&&data.length>=10)return view.getUint16(6,true)/view.getUint16(8,true);if(type==='jpg'){let p=2;while(p+9<data.length){if(data[p]!==255){p++;continue}const marker=data[p+1];if([192,193,194,195,197,198,199,201,202,203,205,206,207].includes(marker))return view.getUint16(p+7)/view.getUint16(p+5);if(marker===217||marker===218)break;const n=view.getUint16(p+2);if(n<2)break;p+=2+n}}}catch{}return 1.5;
}
function imageParagraph(el:HTMLElement,img:HTMLElement){
 const data=imageData(img.getAttribute('src')||'');if(!data)return new Paragraph({text:'[Image unavailable in Word export]'});
 const scale=Math.min(100,Math.max(20,Number(el.getAttribute('data-width')||img.getAttribute('data-width'))||70))/100;
 const ratio=imageRatio(data.data,data.type)||1.5;const width=Math.max(1,Math.round(Math.min(470*scale,550*ratio)));const height=Math.max(1,Math.round(width/ratio));
 const a=el.getAttribute('data-alignment')||img.getAttribute('data-alignment');
 return new Paragraph({alignment:a==='left'?AlignmentType.LEFT:a==='right'?AlignmentType.RIGHT:AlignmentType.CENTER,children:[new ImageRun({data:data.data,type:data.type,transformation:{width,height}})]});
}
function wordCell(cell:HTMLElement){
 const css=cell.style,fill=colorHex(css.backgroundColor),borderColor=colorHex(css.borderColor)||'666666';
 const borderStyle=css.borderStyle==='none'?BorderStyle.NIL:css.borderStyle==='dashed'?BorderStyle.DASHED:css.borderStyle==='dotted'?BorderStyle.DOTTED:css.borderStyle==='double'?BorderStyle.DOUBLE:BorderStyle.SINGLE;
 const border={style:borderStyle,size:Math.max(0,Math.round((parseFloat(css.borderWidth)||1)*6)),color:borderColor};
 const verticalAlign=css.verticalAlign==='bottom'?VerticalAlign.BOTTOM:css.verticalAlign==='middle'?VerticalAlign.CENTER:VerticalAlign.TOP;
 const paragraphs=Array.from(cell.children).filter((el):el is HTMLElement=>el instanceof HTMLElement).map(el=>new Paragraph({children:inline(el),...paragraphStyle(el)}));
 return new TableCell({children:paragraphs.length?paragraphs:[new Paragraph({children:inline(cell),...paragraphStyle(cell)})],columnSpan:Math.max(1,Number(cell.getAttribute('colspan'))||1),rowSpan:Math.max(1,Number(cell.getAttribute('rowspan'))||1),verticalAlign,shading:fill?{fill}:undefined,borders:{top:border,bottom:border,left:border,right:border}});
}
function htmlBlocks(html:string,weekNumber:number,headingOffset=0):Array<Paragraph|Table>{
 const root=new DOMParser().parseFromString('<div>'+formatLessonHTML(mathSourceHTML(html),'export')+'</div>','text/html').body.firstElementChild;if(!root)return [];
 const out:Array<Paragraph|Table>=[];let figureNumber=0;
 function visit(element:HTMLElement,depth=0){
  const tag=element.tagName.toLowerCase();
  if(element.hasAttribute('data-page-break')){out.push(new Paragraph({pageBreakBefore:true}));return}
  if(tag==='figure'){figureNumber++;const img=element.querySelector('img');if(img)out.push(imageParagraph(element,img));else out.push(new Paragraph({text:'[Image unavailable in Word export]'}));const caption=(element.querySelector('figcaption')?.textContent||img?.getAttribute('alt')||'Illustration').replace(/^Figure\s+\d+(?:\.\d+)?\s*[:.\-–]?\s*/i,'');out.push(new Paragraph({children:[run('Figure '+weekNumber+'.'+figureNumber+': '+caption,true)],alignment:AlignmentType.CENTER}));return}
  if(tag==='img'){out.push(imageParagraph(element,element));return}
  if(tag==='hr'){out.push(new Paragraph({border:{bottom:{style:BorderStyle.SINGLE,size:6,color:'777777'}}}));return}
  if(tag==='table'){const rows=Array.from(element.querySelectorAll(':scope > tbody > tr, :scope > thead > tr, :scope > tfoot > tr, :scope > tr')).map(tr=>new TableRow({children:Array.from(tr.children).filter((c):c is HTMLElement=>c instanceof HTMLElement).map(wordCell)}));if(rows.length)out.push(new Table({rows,width:{size:100,type:WidthType.PERCENTAGE}}));return}
  if(tag==='ul'||tag==='ol'){Array.from(element.children).forEach((li,i)=>{const content=Array.from(li.children).filter(c=>!['UL','OL'].includes(c.tagName));const prefix=tag==='ol'?String(i+1)+'. ':'• ';out.push(new Paragraph({children:[run(prefix),...content.length?content.flatMap(c=>inline(c)):Array.from(li.childNodes).filter(n=>!(n instanceof HTMLElement&&['UL','OL'].includes(n.tagName))).flatMap(n=>inline(n))],...paragraphStyle(li as HTMLElement),indent:{left:depth*300}}));Array.from(li.children).filter((c):c is HTMLElement=>c instanceof HTMLElement&&['UL','OL'].includes(c.tagName)).forEach(c=>visit(c,depth+1))});return}
  if(/^h[1-4]$/.test(tag)){const level=Math.min(4,Number(tag.slice(1))+headingOffset);out.push(new Paragraph({children:inline(element),heading:([HeadingLevel.HEADING_1,HeadingLevel.HEADING_2,HeadingLevel.HEADING_3,HeadingLevel.HEADING_4] as const)[level-1],...paragraphStyle(element)}));return}
  if(tag==='div'||tag==='blockquote'){if(Array.from(element.children).some(c=>/^(P|H[1-4]|UL|OL|TABLE|DIV|IMG|FIGURE|HR)$/.test(c.tagName))){Array.from(element.children).filter((c):c is HTMLElement=>c instanceof HTMLElement).forEach(c=>visit(c,depth));return}}
  out.push(new Paragraph({children:inline(element),...paragraphStyle(element)}));
 }
 Array.from(root.childNodes).forEach(c=>{if(c instanceof HTMLElement)visit(c);else if(c.nodeType===Node.TEXT_NODE&&c.textContent?.trim())out.push(new Paragraph({children:inline(c)}))});
 return out;
}
function guideBlocks(plan:PrintableWeek['plan'],nested=false):Array<Paragraph|Table>{if(!plan)return[];const out:Array<Paragraph|Table>=[new Paragraph({text:"Part A — Teacher's Lesson Guide",heading:nested?HeadingLevel.HEADING_3:HeadingLevel.HEADING_2})];const fields:[string,string][]=[['Duration',plan.duration],['Previous Knowledge',plan.previousKnowledge],['Instructional Materials',plan.materials],['Teaching Methods',plan.methods],['Learning Objectives',plan.objectives],['Introduction / Set Induction',plan.introduction]];fields.forEach(([label,text])=>{if(text)out.push(new Paragraph({children:[run(label+': ',true),run(text)]}))});if(plan.presentation.length){out.push(new Paragraph({text:'Lesson Presentation',heading:nested?HeadingLevel.HEADING_4:HeadingLevel.HEADING_3}));out.push(new Table({width:{size:100,type:WidthType.PERCENTAGE},rows:[new TableRow({children:['Stage',"Teacher's Activities","Pupils' Activities"].map(x=>new TableCell({children:[new Paragraph({children:[run(x,true)]})]}))}),...plan.presentation.map(p=>new TableRow({children:[p.stage,p.teacher,p.pupils].map(x=>new TableCell({children:[new Paragraph({text:x})]}))}))]}))}([['Class Activity',plan.activity],['Conclusion',plan.conclusion],['Differentiated Learning',plan.differentiation],['References',plan.references],["Teacher's Reflection",plan.reflection]] as [string,string][]).forEach(([label,text])=>{if(text)out.push(new Paragraph({children:[run(label+': ',true),run(text)]}))});return out}
export async function downloadDocx(project:ExportProject,settings:PageSettings):Promise<{warnings:string[]}>{
 const warnings:string[]=[];const dimensions=sizes[settings.paper];const [short,long]=dimensions;const landscape=settings.orientation==='landscape';const width=mm(landscape?long:short),height=mm(landscape?short:long);const margin=mm(settings.marginMm);
 let logoBytes:Uint8Array|undefined;try{const response=await fetch(new URL('assets/sowa-logo.png',document.baseURI));if(response.ok)logoBytes=new Uint8Array(await response.arrayBuffer())}catch{}
 const coverLogo=logoBytes?new ImageRun({data:logoBytes,type:'png',transformation:{width:132,height:133}}):null;
 const children:Array<Paragraph|Table|TableOfContents>=[...(coverLogo?[new Paragraph({children:[coverLogo],alignment:AlignmentType.CENTER,spacing:{after:280}})]:[]),new Paragraph({text:'SEAT OF WISDOM ACADEMY',heading:HeadingLevel.TITLE,alignment:AlignmentType.CENTER}),new Paragraph({text:project.subject||project.name,heading:HeadingLevel.TITLE,alignment:AlignmentType.CENTER}),new Paragraph({text:project.className+' — '+project.term,alignment:AlignmentType.CENTER}),new Paragraph({text:"Lesson Notes and Teacher's Guide",alignment:AlignmentType.CENTER})];
 if(project.schemeSnapshot?.length){children.push(new Paragraph({text:'Scheme of Work — '+project.term,heading:HeadingLevel.HEADING_1,pageBreakBefore:true}));children.push(new Table({width:{size:100,type:WidthType.PERCENTAGE},rows:[new TableRow({children:['Week','Topic','Content'].map(label=>new TableCell({children:[new Paragraph({children:[run(label,true)]})]}))}),...project.schemeSnapshot.map(row=>new TableRow({children:[String(row.week),row.topic,row.content].map(value=>new TableCell({children:[new Paragraph({text:value})]}))}))]}))}
 if(settings.showTOC){children.push(new Paragraph({text:'Table of Contents',heading:HeadingLevel.TITLE,pageBreakBefore:true}));children.push(new TableOfContents('Contents',{hyperlink:true,headingStyleRange:'1-3'}))}
 project.weeks.forEach((week,i)=>{children.push(new Paragraph({text:'Week '+(week.weekNumber??i+1)+': '+week.title,heading:HeadingLevel.HEADING_1,pageBreakBefore:true}));if(settings.showGuide)children.push(...guideBlocks(week.plan));children.push(new Paragraph({text:'Part B — Detailed Lesson Content',heading:HeadingLevel.HEADING_2}));children.push(...htmlBlocks(week.content,week.weekNumber??i+1));if(/<img\b/i.test(week.content))warnings.push('Check image sizes in Week '+(week.weekNumber??i+1)+'. Check image proportions and positioning in Word after export.')});
 const doc=new Document({creator:'SOWA Lessons',title:project.name,features:{updateFields:true},styles:{default:{document:{run:{font:settings.fontFamily,size:Math.round(settings.fontSize*2)},paragraph:{spacing:{line:Math.round(settings.lineSpacing*240)}}}}},sections:[{properties:{page:{size:{width,height},margin:{top:margin,right:margin,bottom:margin,left:margin}}},headers:{default:new Header({children:[new Paragraph({children:[...(logoBytes?[new ImageRun({data:logoBytes,type:'png',transformation:{width:25,height:25}})]:[]),run('  SEAT OF WISDOM ACADEMY · '+project.className)],alignment:AlignmentType.RIGHT})]})},footers:{default:new Footer({children:[new Paragraph({children:[run('Page '),new TextRun({children:[PageNumber.CURRENT]})],alignment:AlignmentType.CENTER})]})},children}]});
 const blob=await Packer.toBlob(doc);const a=document.createElement('a');const url=URL.createObjectURL(blob);a.href=url;a.download=clean(project.name).replace(/[^a-z0-9 -]/gi,'').replace(/\s+/g,'-')+'.docx';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);if(settings.showTOC)warnings.push('In Microsoft Word, right-click the table of contents and select Update Field → Update entire table to calculate final page numbers. Some WPS versions may require manual field updating.');return {warnings};
}

export type ClassExportDocument={className:string;session:string;term:string;subjects:SubjectExportGroup[];groupBy?:'subject'|'class'};
export async function downloadClassDocx(input:ClassExportDocument,settings:PageSettings,includeSchemes=false):Promise<{warnings:string[]}>{
 const subjects=input.subjects.filter(g=>g.projects.some(p=>p.weeks.length));
 if(!subjects.length)throw Error('Select at least one '+(input.groupBy==='class'?'class':'subject')+' with saved lesson notes.');
 const warnings=['In Microsoft Word, right-click the table of contents and choose Update Field → Update entire table to calculate final page numbers.'];
 const [short,long]=sizes[settings.paper],landscape=settings.orientation==='landscape';
 const width=mm(landscape?long:short),height=mm(landscape?short:long),margin=mm(settings.marginMm);
 let logoBytes:Uint8Array|undefined;try{const response=await fetch('/assets/sowa-logo.png');if(response.ok)logoBytes=new Uint8Array(await response.arrayBuffer())}catch{}
 const title=input.className+' — '+input.term+' — '+input.session+' — Lesson Notes';
 const center=(text:string,heading?:typeof HeadingLevel.TITLE)=>new Paragraph({text,heading,alignment:AlignmentType.CENTER,spacing:{after:200}});
 const children:Array<Paragraph|Table|TableOfContents>=[
  ...(logoBytes?[new Paragraph({children:[new ImageRun({data:logoBytes,type:'png',transformation:{width:132,height:133}})],alignment:AlignmentType.CENTER,spacing:{after:280}})]:[]),
  center('SEAT OF WISDOM ACADEMY, ASABA',HeadingLevel.TITLE),center(input.className+' Lesson Notes',HeadingLevel.TITLE),center(input.session+' Academic Session'),center(input.term),center(subjects.length+(input.groupBy==='class'?' Selected Classes':' Selected Subjects')),
  new Paragraph({text:'Table of Contents',heading:HeadingLevel.TITLE,pageBreakBefore:true}),
  new TableOfContents('Contents',{hyperlink:true,headingStyleRange:'1-2'})
 ];
 let containsImages=false;
 for(const subject of subjects){
  children.push(new Paragraph({text:subject.name,heading:HeadingLevel.HEADING_1,pageBreakBefore:true}));
  const projects=subject.projects.filter(p=>p.weeks.length);
  for(const [index,project] of projects.entries()){
   if(projects.length>1)children.push(new Paragraph({children:[run(project.name,true)],spacing:{before:200,after:160},pageBreakBefore:index>0}));
   if(includeSchemes&&project.schemeSnapshot?.length){
    children.push(new Paragraph({text:'Scheme of Work',heading:HeadingLevel.HEADING_2}));
    children.push(new Table({width:{size:100,type:WidthType.PERCENTAGE},rows:[new TableRow({children:['Week','Topic','Content'].map(label=>new TableCell({children:[new Paragraph({children:[run(label,true)]})]}))}),...project.schemeSnapshot.map(row=>new TableRow({children:[String(row.week),row.topic,row.content].map(value=>new TableCell({children:[new Paragraph({text:value})]}))}))]}));
   }
   project.weeks.forEach((week,i)=>{
    const number=week.weekNumber??i+1;
    children.push(new Paragraph({text:'Week '+number+': '+week.title,heading:HeadingLevel.HEADING_2,pageBreakBefore:i>0}));
    if(settings.showGuide)children.push(...guideBlocks(week.plan,true));
    children.push(new Paragraph({text:'Detailed Lesson Content',heading:HeadingLevel.HEADING_3}));
    children.push(...htmlBlocks(week.content,number,2));
    if(/<img\b/i.test(week.content))containsImages=true;
   });
  }
 }
 const doc=new Document({creator:'SOWA Lessons',title,features:{updateFields:true},styles:{default:{document:{run:{font:settings.fontFamily,size:Math.round(settings.fontSize*2)},paragraph:{spacing:{line:Math.round(settings.lineSpacing*240)}}}}},sections:[{properties:{page:{size:{width,height},margin:{top:margin,right:margin,bottom:margin,left:margin}}},headers:{default:new Header({children:[new Paragraph({children:[...(logoBytes?[new ImageRun({data:logoBytes,type:'png',transformation:{width:25,height:25}})]:[]),run('  SEAT OF WISDOM ACADEMY · '+input.className+' · '+input.term)],alignment:AlignmentType.RIGHT})]})},footers:{default:new Footer({children:[new Paragraph({children:[run('Page '),new TextRun({children:[PageNumber.CURRENT]})],alignment:AlignmentType.CENTER})]})},children}]});
 const blob=await Packer.toBlob(doc);const a=document.createElement('a');const url=URL.createObjectURL(blob);a.href=url;a.download=clean(title).replace(/[^a-z0-9 -]/gi,'').replace(/\s+/g,'-')+'.docx';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
 if(containsImages)warnings.push('Inspect image proportions and positioning in the downloaded document.');
 return {warnings};
}


