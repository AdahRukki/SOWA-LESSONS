import {ExternalHyperlink,Document,Packer,Paragraph,TextRun,HeadingLevel,Table,TableRow,TableCell,WidthType,TableOfContents,AlignmentType,Header,Footer,PageNumber,ImageRun,BorderStyle,VerticalAlign,Bookmark,SimpleField,TabStopType,LeaderType,Tab} from 'docx';
import {lessonSchemeRows,type SchemeRow} from './exportScheme';
import {COVER_BRAND,projectCover,combinedCover,type ExportCover} from './exportCover';
import {PDF_SELECTOR,pdfAttrs,hasImportedPdf} from './pdfImport';
import type {PageSettings,PrintableWeek} from './DocumentSettings';
import type {SubjectExportGroup} from './classExportSelection';
type ExportProject={name:string;className:string;subject:string;term:string;sessionId?:string;weeks:PrintableWeek[]};
const mm=(v:number)=>Math.round(v*56.6929);
const sizes:Record<PageSettings['paper'],[number,number]>={A4:[210,297],A5:[148,210],Letter:[215.9,279.4],Legal:[215.9,355.6]};
const clean=(s:string)=>s.replace(/\s+/g,' ').trim();
const run=(text:string,bold=false,italic=false)=>new TextRun({text,bold,italics:italic});
type RunOptions=ConstructorParameters<typeof TextRun>[0];
type RunStyle=Exclude<RunOptions,string>;
const colorHex=(value:string)=>{const v=value.trim();if(/^#[0-9a-f]{6}$/i.test(v))return v.slice(1).toUpperCase();if(/^#[0-9a-f]{3}$/i.test(v))return v.slice(1).split('').map(c=>c+c).join('').toUpperCase();const m=/^rgba?\(\s*(\d+),\s*(\d+),\s*(\d+)/i.exec(v);return m?m.slice(1,4).map(n=>Math.min(255,Number(n)).toString(16).padStart(2,'0')).join('').toUpperCase():undefined};
function inline(node:Node,inherited:RunStyle={}):Array<TextRun|ExternalHyperlink>{
 if(node.nodeType===Node.TEXT_NODE)return [new TextRun({...inherited,text:node.textContent||''})];
 if(!(node instanceof HTMLElement))return [];
 const tag=node.tagName.toLowerCase(),css=node.style;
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
 const a=el.style.textAlign||el.getAttribute('align')||'';
 const alignment=a==='center'?AlignmentType.CENTER:a==='right'?AlignmentType.RIGHT:a==='justify'?AlignmentType.JUSTIFIED:a==='left'?AlignmentType.LEFT:undefined;
 const line=parseFloat(el.style.lineHeight);const margin=parseFloat(el.style.marginLeft);
 return {alignment,spacing:Number.isFinite(line)&&line>=1&&line<=3?{line:Math.round(line*240)}:undefined,indent:Number.isFinite(margin)&&margin>0?{left:Math.round(margin*15)}:undefined};
}
function imageData(src:string):{data:Uint8Array;type:'png'|'jpg'|'gif'}|null{const match=/^data:image\/(png|jpeg|jpg|gif);base64,([\s\S]+)$/i.exec(src);if(!match)return null;try{const binary=atob(match[2]);const bytes=new Uint8Array(binary.length);for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);return {data:bytes,type:match[1].toLowerCase()==='jpeg'?'jpg':match[1].toLowerCase() as 'png'|'jpg'|'gif'}}catch{return null}}
function imageRatio(data:Uint8Array,type:'png'|'jpg'|'gif'){
 const view=new DataView(data.buffer,data.byteOffset,data.byteLength);
 try{if(type==='png'&&data.length>=24)return view.getUint32(16)/view.getUint32(20);if(type==='gif'&&data.length>=10)return view.getUint16(6,true)/view.getUint16(8,true);if(type==='jpg'){let p=2;while(p+9<data.length){if(data[p]!==255){p++;continue}const marker=data[p+1];if([192,193,194,195,197,198,199,201,202,203,205,206,207].includes(marker))return view.getUint16(p+7)/view.getUint16(p+5);if(marker===217||marker===218)break;const n=view.getUint16(p+2);if(n<2)break;p+=2+n}}}catch{}return 1.5;
}
function imageParagraph(el:HTMLElement,img:HTMLElement,original?:Uint8Array){
 const data=original?{data:original,type:'png' as const}:imageData(img.getAttribute('src')||'');if(!data)return new Paragraph({text:'[Image unavailable in Word export]'});
 const scale=Math.min(100,Math.max(20,Number(el.getAttribute('data-width')||img.getAttribute('data-width'))||70))/100;
 const ratio=imageRatio(data.data,data.type)||1.5;const width=Math.max(1,Math.round(Math.min(470*scale,550*ratio)));const height=Math.max(1,Math.round(width/ratio));
 const a=el.getAttribute('data-alignment')||img.getAttribute('data-alignment');
 return new Paragraph({pageBreakBefore:img.hasAttribute('data-original-pdf-page'),alignment:a==='left'?AlignmentType.LEFT:a==='right'?AlignmentType.RIGHT:AlignmentType.CENTER,children:[new ImageRun({data:data.data,type:data.type,transformation:{width,height}})]});
}
function wordCell(cell:HTMLElement){
 const css=cell.style,fill=colorHex(css.backgroundColor),borderColor=colorHex(css.borderColor)||'666666';
 const borderStyle=css.borderStyle==='none'?BorderStyle.NIL:css.borderStyle==='dashed'?BorderStyle.DASHED:css.borderStyle==='dotted'?BorderStyle.DOTTED:css.borderStyle==='double'?BorderStyle.DOUBLE:BorderStyle.SINGLE;
 const border={style:borderStyle,size:Math.max(0,Math.round((parseFloat(css.borderWidth)||1)*6)),color:borderColor};
 const verticalAlign=css.verticalAlign==='bottom'?VerticalAlign.BOTTOM:css.verticalAlign==='middle'?VerticalAlign.CENTER:VerticalAlign.TOP;
 const paragraphs=Array.from(cell.children).filter((el):el is HTMLElement=>el instanceof HTMLElement).map(el=>new Paragraph({children:inline(el),...paragraphStyle(el)}));
 return new TableCell({children:paragraphs.length?paragraphs:[new Paragraph({children:inline(cell),...paragraphStyle(cell)})],columnSpan:Math.max(1,Number(cell.getAttribute('colspan'))||1),rowSpan:Math.max(1,Number(cell.getAttribute('rowspan'))||1),verticalAlign,shading:fill?{fill}:undefined,borders:{top:border,bottom:border,left:border,right:border}});
}
async function htmlBlocks(html:string,weekNumber:number,headingOffset=0):Promise<Array<Paragraph|Table>>{
 // Word cannot contain native PDF pages. Rasterize on export only, using lossless PNG.
 const parsed=new DOMParser().parseFromString('<div>'+html+'</div>','text/html');
 const originalImages=new Map<HTMLElement,Uint8Array>();
 if(parsed.querySelector(PDF_SELECTOR)){
  const {wordPdfImages}=await import('./pdfRender');
  for(const el of Array.from(parsed.querySelectorAll(PDF_SELECTOR))){
   const images=await wordPdfImages(pdfAttrs(el)),fragment=parsed.createDocumentFragment();
   for(const page of images){
    const img=parsed.createElement('img');originalImages.set(img,page.data);img.setAttribute('data-width','100');img.setAttribute('data-alignment','center');img.setAttribute('data-original-pdf-page','true');fragment.append(img);
   }
   el.replaceWith(fragment);
  }
 }
 const root=parsed.body.firstElementChild;if(!root)return [];
 const out:Array<Paragraph|Table>=[];let figureNumber=0;
 function visit(element:HTMLElement,depth=0){
  const tag=element.tagName.toLowerCase();
  if(element.hasAttribute('data-page-break')){out.push(new Paragraph({pageBreakBefore:true}));return}
  if(tag==='figure'){figureNumber++;const img=element.querySelector('img');if(img)out.push(imageParagraph(element,img));else out.push(new Paragraph({text:'[Image unavailable in Word export]'}));const caption=(element.querySelector('figcaption')?.textContent||img?.getAttribute('alt')||'Illustration').replace(/^Figure\s+\d+(?:\.\d+)?\s*[:.\-–]?\s*/i,'');out.push(new Paragraph({children:[run('Figure '+weekNumber+'.'+figureNumber+': '+caption,true)],alignment:AlignmentType.CENTER}));return}
  if(tag==='img'){out.push(imageParagraph(element,element,originalImages.get(element)));return}
  if(tag==='hr'){out.push(new Paragraph({border:{bottom:{style:BorderStyle.SINGLE,size:6,color:'777777'}}}));return}
  if(tag==='table'){const rows=Array.from(element.querySelectorAll(':scope > tbody > tr, :scope > thead > tr, :scope > tfoot > tr, :scope > tr')).map(tr=>new TableRow({children:Array.from(tr.children).filter((c):c is HTMLElement=>c instanceof HTMLElement).map(wordCell)}));if(rows.length)out.push(new Table({rows,width:{size:100,type:WidthType.PERCENTAGE}}));return}
  if(tag==='ul'||tag==='ol'){Array.from(element.children).forEach((li,i)=>{const content=Array.from(li.children).filter(c=>!['UL','OL'].includes(c.tagName));const prefix=tag==='ol'?String(i+1)+'. ':'• ';out.push(new Paragraph({children:[run(prefix),...content.length?content.flatMap(c=>inline(c)):Array.from(li.childNodes).filter(n=>!(n instanceof HTMLElement&&['UL','OL'].includes(n.tagName))).flatMap(n=>inline(n))],...paragraphStyle(li as HTMLElement),indent:{left:depth*300}}));Array.from(li.children).filter((c):c is HTMLElement=>c instanceof HTMLElement&&['UL','OL'].includes(c.tagName)).forEach(c=>visit(c,depth+1))});return}
  if(/^h[1-4]$/.test(tag)){const level=Math.min(4,Number(tag.slice(1))+headingOffset);out.push(new Paragraph({children:inline(element),heading:([HeadingLevel.HEADING_1,HeadingLevel.HEADING_2,HeadingLevel.HEADING_3,HeadingLevel.HEADING_4] as const)[level-1],...paragraphStyle(element)}));return}
  if(tag==='div'||tag==='blockquote'){if(Array.from(element.children).some(c=>/^(P|H[1-4]|UL|OL|TABLE|DIV|IMG|FIGURE|HR)$/.test(c.tagName))){Array.from(element.children).filter((c):c is HTMLElement=>c instanceof HTMLElement).forEach(c=>visit(c,depth));return}}
  out.push(new Paragraph({children:inline(element),...paragraphStyle(element)}));
 }
 Array.from(root.children).filter((c):c is HTMLElement=>c instanceof HTMLElement).forEach(c=>visit(c));
 return out;
}
function guideBlocks(plan:PrintableWeek['plan'],nested=false):Array<Paragraph|Table>{if(!plan)return[];const out:Array<Paragraph|Table>=[new Paragraph({text:"Part A — Teacher's Lesson Guide",heading:nested?HeadingLevel.HEADING_3:HeadingLevel.HEADING_2})];const fields:[string,string][]=[['Duration',plan.duration],['Previous Knowledge',plan.previousKnowledge],['Instructional Materials',plan.materials],['Teaching Methods',plan.methods],['Learning Objectives',plan.objectives],['Introduction / Set Induction',plan.introduction]];fields.forEach(([label,text])=>{if(text)out.push(new Paragraph({children:[run(label+': ',true),run(text)]}))});if(plan.presentation.length){out.push(new Paragraph({text:'Lesson Presentation',heading:nested?HeadingLevel.HEADING_4:HeadingLevel.HEADING_3}));out.push(new Table({width:{size:100,type:WidthType.PERCENTAGE},rows:[new TableRow({children:['Stage',"Teacher's Activities","Pupils' Activities"].map(x=>new TableCell({children:[new Paragraph({children:[run(x,true)]})]}))}),...plan.presentation.map(p=>new TableRow({children:[p.stage,p.teacher,p.pupils].map(x=>new TableCell({children:[new Paragraph({text:x})]}))}))]}))}([['Class Activity',plan.activity],['Conclusion',plan.conclusion],['Differentiated Learning',plan.differentiation],['References',plan.references],["Teacher's Reflection",plan.reflection]] as [string,string][]).forEach(([label,text])=>{if(text)out.push(new Paragraph({children:[run(label+': ',true),run(text)]}))});return out}
// An editable, single-page cover. Size explicitly against paper geometry so
// landscape and smaller paper formats keep every item within the margins.
function coverParagraphs(data:ExportCover,logo:Uint8Array|undefined,width:number,height:number,margin:number){
 const usableWidth=width-2*margin,usableHeight=height-2*margin;
 const scale=Math.min(1,usableWidth/8700,usableHeight/14000);
 const space=(n:number)=>Math.round(n*scale);
 const centre=(text:string,size:number,color:string,bold=false,before=0,after=0,font='Arial')=>new Paragraph({
  alignment:AlignmentType.CENTER,spacing:{before:space(before),after:space(after),line:space(size*24),lineRule:'exact'},
  children:[new TextRun({text,size:Math.max(14,space(size*2)),font,bold,color})]
 });
 const rule=(before=240,after=390)=>new Paragraph({spacing:{before:space(before),after:space(after),line:space(100),lineRule:'exact'},
  indent:{left:Math.round(usableWidth*.13),right:Math.round(usableWidth*.13)},
  border:{bottom:{style:BorderStyle.SINGLE,size:8,color:COVER_BRAND.gold}}});
 const topSpacer=new Paragraph({spacing:{before:space(1000),after:0,line:space(100),lineRule:'exact'}});
 const focusSize=Math.min(25,Math.max(12,Math.floor(usableWidth/Math.max(1,data.focus.length)/11)));
 return [topSpacer,
  ...(logo?[new Paragraph({children:[new ImageRun({data:logo,type:'png',transformation:{width:Math.round(142*scale),height:Math.round(143*scale)}})],alignment:AlignmentType.CENTER,spacing:{after:space(780)}})]:[]),
  centre(COVER_BRAND.school,19,COVER_BRAND.navy,true,0,150),
  centre(COVER_BRAND.location,12,COVER_BRAND.ink,false,0,350),
  rule(),
  centre(COVER_BRAND.title,36,COVER_BRAND.navy,true,430,390,'Times New Roman'),
  centre(data.focus,focusSize,COVER_BRAND.ink,true,220,580,'Times New Roman'),
  ...data.details.map((item,i)=>centre(item,15,COVER_BRAND.ink,i===0,140,190)),
  rule(850,320),
  centre(data.coverage,11,COVER_BRAND.navy,false,0,0)
 ];
}
function schemeTable(rows:SchemeRow[]){
 const widths=[15,85];
 const cell=(text:string,index:number,bold=false)=>new TableCell({
  width:{size:widths[index],type:WidthType.PERCENTAGE},
  ...(bold?{shading:{fill:'EEF2F5'}}:{}),
  children:[new Paragraph({spacing:{after:80,before:80},children:[run(text,bold)]})]
 });
 return new Table({width:{size:100,type:WidthType.PERCENTAGE},rows:[
  new TableRow({tableHeader:true,children:['Week','Topics'].map((label,i)=>cell(label,i,true))}),
  ...rows.map(row=>new TableRow({cantSplit:true,children:[
    cell(String(row.week),0),
    new TableCell({width:{size:85,type:WidthType.PERCENTAGE},children:[
     ...(row.title?[new Paragraph({spacing:{before:80,after:80},children:[run(row.title,true)]})]:[]),
     ...row.topics.map(topic=>new Paragraph({spacing:{after:80},children:[run(topic)]})),
     ...(!row.title&&!row.topics.length?[new Paragraph({text:''})]:[])
    ]})
  ]}))
 ]});
}
export async function downloadDocx(project:ExportProject,settings:PageSettings):Promise<{warnings:string[]}>{
 const warnings:string[]=[];const dimensions=sizes[settings.paper];const [short,long]=dimensions;const landscape=settings.orientation==='landscape';const width=mm(landscape?long:short),height=mm(landscape?short:long);const margin=mm(settings.marginMm);
 let logoBytes:Uint8Array|undefined;try{const response=await fetch(new URL('assets/sowa-logo.png',document.baseURI));if(response.ok)logoBytes=new Uint8Array(await response.arrayBuffer())}catch{}
 const children:Array<Paragraph|Table|TableOfContents>=coverParagraphs(projectCover(project),logoBytes,width,height,margin);
 if(settings.showTOC){children.push(new Paragraph({text:'Table of Contents',heading:HeadingLevel.TITLE,pageBreakBefore:true}));children.push(new TableOfContents('Contents',{hyperlink:true,headingStyleRange:'1-3'}))}
 if(project.weeks.length){children.push(new Paragraph({text:'Scheme of Work — '+project.term,heading:HeadingLevel.HEADING_1,pageBreakBefore:true}));children.push(schemeTable(lessonSchemeRows(project.weeks)))}
 for(const [i,week] of project.weeks.entries()){children.push(new Paragraph({text:'Week '+(week.weekNumber??i+1)+': '+week.title,heading:HeadingLevel.HEADING_1,pageBreakBefore:true}));if(settings.showGuide)children.push(...guideBlocks(week.plan));children.push(new Paragraph({text:'Part B — Detailed Lesson Content',heading:HeadingLevel.HEADING_2}));children.push(...await htmlBlocks(week.content,week.weekNumber??i+1));if(hasImportedPdf(week.content))warnings.push('Imported PDF pages in Word are high-resolution PNG images. Download PDF for original vector quality.');if(/<img\b/i.test(week.content))warnings.push('Check image sizes in Week '+(week.weekNumber??i+1)+'. Check image proportions and positioning in Word after export.')}
 const doc=new Document({creator:'SOWA Lessons',title:project.name,features:{updateFields:true},styles:{default:{document:{run:{font:settings.fontFamily,size:Math.round(settings.fontSize*2)},paragraph:{spacing:{line:Math.round(settings.lineSpacing*240)}}}}},sections:[{properties:{titlePage:true,page:{size:{width,height},margin:{top:margin,right:margin,bottom:margin,left:margin}}},headers:{first:new Header({children:[new Paragraph({text:""})]}),default:new Header({children:[new Paragraph({children:[...(logoBytes?[new ImageRun({data:logoBytes,type:'png',transformation:{width:25,height:25}})]:[]),run('  SEAT OF WISDOM ACADEMY · '+project.className)],alignment:AlignmentType.RIGHT})]})},footers:{first:new Footer({children:[new Paragraph({text:""})]}),default:new Footer({children:[new Paragraph({children:[run('Page '),new TextRun({children:[PageNumber.CURRENT]})],alignment:AlignmentType.CENTER})]})},children}]});
 const blob=await Packer.toBlob(doc);const a=document.createElement('a');const url=URL.createObjectURL(blob);a.href=url;a.download=clean(project.name).replace(/[^a-z0-9 -]/gi,'').replace(/\s+/g,'-')+'.docx';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);if(settings.showTOC)warnings.push('In Microsoft Word, right-click the table of contents and select Update Field → Update entire table to calculate final page numbers. Some WPS versions may require manual field updating.');return {warnings};
}

export type ClassExportDocument={className:string;session:string;term:string;subjects:SubjectExportGroup[];groupBy?:'subject'|'class'};
export async function downloadClassDocx(input:ClassExportDocument,settings:PageSettings,includeSchemes=false,progress?:(message:string)=>void):Promise<{warnings:string[]}>{
 const subjects=input.subjects.filter(g=>g.projects.some(p=>p.weeks.length));
 if(!subjects.length)throw Error('Select at least one '+(input.groupBy==='class'?'class':'subject')+' with saved lesson notes.');
 const warnings=settings.showTOC?['In Microsoft Word, press Ctrl+A then F9 to update the contents page numbers.']:[];
 const [short,long]=sizes[settings.paper],landscape=settings.orientation==='landscape';
 const width=mm(landscape?long:short),height=mm(landscape?short:long),margin=mm(settings.marginMm);
 let logoBytes:Uint8Array|undefined;try{const response=await fetch('/assets/sowa-logo.png');if(response.ok)logoBytes=new Uint8Array(await response.arrayBuffer())}catch{}
 const title=input.className+' — '+input.term+' — '+input.session+' — Lesson Notes';
 const children:Array<Paragraph|Table|TableOfContents>=coverParagraphs(combinedCover(input),logoBytes,width,height,margin);
 const coverEnd=children.length;
 // Use individually bookmarked headings and Word PAGEREF fields so each
 // subject/class has an independent contents page with continuous numbering.
 const contents:Array<Paragraph>=[];
 let serial=0,completed=0;
 const total=subjects.reduce((n,g)=>n+g.projects.reduce((m,p)=>m+p.weeks.length,0),0);
 const heading=(title:string,level:typeof HeadingLevel.HEADING_1|typeof HeadingLevel.HEADING_2,pageBreakBefore=false,indent=0)=>{
  const id='SowaEntry'+(++serial);
  if(settings.showTOC)contents.push(new Paragraph({
   children:[run(title),new TextRun({children:[new Tab()]}),new SimpleField('PAGEREF '+id+' \\h','—')],
   indent:{left:indent},tabStops:[{type:TabStopType.RIGHT,position:width-2*margin,leader:LeaderType.DOT}],
  }));
  return new Paragraph({children:[new Bookmark({id,children:[run(title)]})],heading:level,pageBreakBefore});
 };
 let containsImages=false;
 progress?.('Preparing Word document…');
 for(const subject of subjects){
  if(settings.showTOC)contents.push(new Paragraph({text:'Table of Contents — '+subject.name,heading:HeadingLevel.TITLE,pageBreakBefore:true}));
  children.push(heading(subject.name,HeadingLevel.HEADING_1,true));
  const projects=subject.projects.filter(p=>p.weeks.length);
  for(const [index,project] of projects.entries()){
   if(projects.length>1)children.push(new Paragraph({children:[run(project.name,true)],spacing:{before:200,after:160},pageBreakBefore:index>0}));
   const hasScheme=Boolean(includeSchemes&&project.weeks.length);
   if(hasScheme){
    children.push(heading('Scheme of Work',HeadingLevel.HEADING_2,false,240));
    children.push(schemeTable(lessonSchemeRows(project.weeks)));
   }
   for(const [i,week] of project.weeks.entries()){
    const number=week.weekNumber??i+1;
    progress?.('Preparing Word lesson '+(++completed)+' of '+total+'…');
    await new Promise(resolve=>setTimeout(resolve,0));
    children.push(heading('Week '+number+': '+week.title,HeadingLevel.HEADING_2,hasScheme||i>0,240));
    if(settings.showGuide)children.push(...guideBlocks(week.plan,true));
    children.push(new Paragraph({text:'Detailed Lesson Content',heading:HeadingLevel.HEADING_3}));
    children.push(...await htmlBlocks(week.content,number,2));if(hasImportedPdf(week.content)&&!warnings.some(w=>w.startsWith('Imported PDF pages')))warnings.push('Imported PDF pages in Word are high-resolution PNG images. Download PDF for original vector quality.');
    if(/<img\b/i.test(week.content))containsImages=true;
   }
  }
 }
 children.splice(coverEnd,0,...contents);
 progress?.('Finalising Word document…');
 await new Promise(resolve=>setTimeout(resolve,0));
 const doc=new Document({creator:'SOWA Lessons',title,features:{updateFields:true},styles:{default:{document:{run:{font:settings.fontFamily,size:Math.round(settings.fontSize*2)},paragraph:{spacing:{line:Math.round(settings.lineSpacing*240)}}}}},sections:[{properties:{titlePage:true,page:{size:{width,height},margin:{top:margin,right:margin,bottom:margin,left:margin}}},headers:{first:new Header({children:[new Paragraph({text:""})]}),default:new Header({children:[new Paragraph({children:[...(logoBytes?[new ImageRun({data:logoBytes,type:'png',transformation:{width:25,height:25}})]:[]),run('  SEAT OF WISDOM ACADEMY · '+input.className+' · '+input.term)],alignment:AlignmentType.RIGHT})]})},footers:{first:new Footer({children:[new Paragraph({text:""})]}),default:new Footer({children:[new Paragraph({children:[run('Page '),new TextRun({children:[PageNumber.CURRENT]})],alignment:AlignmentType.CENTER})]})},children}]});
 const blob=await Packer.toBlob(doc);const a=document.createElement('a');const url=URL.createObjectURL(blob);a.href=url;a.download=clean(title).replace(/[^a-z0-9 -]/gi,'').replace(/\s+/g,'-')+'.docx';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
 if(containsImages)warnings.push('Inspect image proportions and positioning in the downloaded document.');
 return {warnings};
}
