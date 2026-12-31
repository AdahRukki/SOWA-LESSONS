import {mathSourceHTML,renderMathHTML} from './lessonMath.mjs';
import {jsPDF} from 'jspdf';
import DOMPurify from 'dompurify';
import {renderToStaticMarkup} from 'react-dom/server';
import type {ClassExportDocument} from './docxExport';
import {GuidePrint,type PageSettings,type PrintableWeek} from './DocumentSettings';
import {countColumns,lessonContext,lessonHeading,paperGeometry,paperVariables,type LessonDocument} from './paperLayout';
import {formatLessonHTML} from './lessonHeadingFormat.mjs';
import {drawColumns} from './pdfPage';
import './lessonPaper.css';

type Section={title:string;context:string;body:string;inContents?:boolean};
type Progress=(text:string)=>void;
const tags=['a','b','blockquote','br','code','col','colgroup','del','div','em','figcaption','figure','h1','h2','h3','h4','h5','hr','i','img','li','mark','ol','p','pre','s','section','small','span','strong','sub','sup','table','tbody','td','th','thead','tr','u','ul'];
const attributes=['href','src','alt','style','align','colspan','rowspan','start','data-page-break','data-lesson-heading','data-width','data-alignment','class','data-lesson-math','data-math-display','data-math-image'];
const allowedStyles=/^(font-(family|size|weight|style)|text-(align|decoration|decoration-line)|line-height|color|background-color|border(-((top|right|bottom|left)(-(style|color|width))?|style|color|width))?|vertical-align|margin-(left|right)|max-width|width|height|display|break-inside|break-(before|after)|page-break-(before|after))$/;
function content(html:string){
  const fragment=DOMPurify.sanitize(html,{RETURN_DOM_FRAGMENT:true,ALLOWED_TAGS:tags,ALLOWED_ATTR:attributes});
  if(!fragment)throw Error('This lesson could not be prepared for PDF.');
  for(const el of Array.from(fragment.querySelectorAll<HTMLElement>('[style]'))){
    for(const prop of Array.from(el.style)){
      if(!allowedStyles.test(prop)||/url\s*\(|var\s*\(/i.test(el.style.getPropertyValue(prop)))el.style.removeProperty(prop);
    }
    if(el.style.pageBreakBefore==='always'||el.style.breakBefore==='page')el.dataset.pageBreak='true';
  }
  return fragment;
}
function weekSection(project:LessonDocument,w:PrintableWeek,index:number):Section{
  return {title:lessonHeading(w,w.weekNumber??index+1),context:lessonContext(project),body:renderMathHTML(formatLessonHTML(mathSourceHTML(w.content),'export')),inContents:true};
}
function subjectSections(project:LessonDocument,settings:PageSettings,schemes:boolean){
  const sections:Section[]=[],context=lessonContext(project);
  if(schemes&&project.schemeSnapshot?.length){
    sections.push({title:'Scheme of work',context,inContents:true,body:renderToStaticMarkup(<table><thead><tr><th>Week</th><th>Topic</th><th>Content</th></tr></thead><tbody>{project.schemeSnapshot.map((r,i)=><tr key={i}><td>{r.week}</td><td>{r.topic}</td><td>{r.content}</td></tr>)}</tbody></table>)});
  }
  project.weeks.forEach((week,i)=>{
    const note=weekSection(project,week,i);
    if(settings.showGuide&&week.plan)sections.push({title:note.title+' · Teacher’s guide',context,body:renderToStaticMarkup(<GuidePrint plan={week.plan}/>)});
    sections.push(note);
  });
  return sections;
}
function contentsBody(entries:{section:Section;page:number}[]){
  return renderToStaticMarkup(<table><colgroup><col style={{width:'85%'}}/><col style={{width:'15%'}}/></colgroup><tbody>{entries.map(({section,page},i)=><tr key={i}><td>{section.context&&<small>{section.context}<br/></small>}{section.title}</td><td style={{textAlign:'right'}}>{page}</td></tr>)}</tbody></table>);
}

async function writePdf(name:string,sections:Section[],settings:PageSettings,contents:boolean,progress?:Progress){
  if(!sections.length)throw Error('Select at least one lesson.');
  const g=paperGeometry(settings);
  const pdf=new jsPDF({unit:'px',format:[g.width,g.height],orientation:settings.orientation,hotfixes:['px_scaling'],compress:true,putOnlyUsedFonts:true});
  pdf.setProperties({title:name,author:'Seat of Wisdom Academy',creator:'SOWA Lessons'});
  const host=document.createElement('div');
  host.setAttribute('aria-hidden','true');host.inert=true;
  host.style.cssText='position:fixed;left:-100000px;top:0;pointer-events:none;z-index:-1';
  const flow=document.createElement('div');flow.className='sheet-flow';
  Object.entries(paperVariables(settings)).forEach(([key,value])=>host.style.setProperty(key,value));
  host.append(flow);document.body.append(host);
  let pageCount=0;
  const contexts:string[]=[];
  async function layout(section:Section){
    const title=document.createElement('h1');title.className='sheet-title';title.textContent=section.title;
    const body=document.createElement('div');body.className='sheet-content';
    body.append(content(section.body));
    for(const img of Array.from(body.querySelectorAll('img'))){
      if(!img.src.startsWith('data:')&&new URL(img.src,location.href).origin!==location.origin)img.crossOrigin='anonymous';
    }
    flow.replaceChildren(title,body);
    await Promise.all(Array.from(body.querySelectorAll('img'),async img=>{
      try{await img.decode()}catch{throw Error('Could not include '+(img.alt||'an illustration')+' in '+section.title+'. Check the image and retry.')}
    }));
    await document.fonts.ready;
    return countColumns(flow,g.stride);
  }
  function reserve(n:number,context:string){
    const first=pageCount+1;
    for(let i=0;i<n;i++){if(pageCount)pdf.addPage([g.width,g.height],settings.orientation);pageCount++;contexts.push(context)}
    return first;
  }
  async function append(section:Section){
    const count=await layout(section);
    const start=reserve(count,section.context);
    await drawColumns(pdf,flow,g,start,count);
    return start;
  }
  try{
    let tocStart=0,tocLength=0;
    const entries=sections.filter(s=>s.inContents).map(section=>({section,page:0}));
    if(contents){
      await append({title:name,context:'',body:renderToStaticMarkup(<><p>SEAT OF WISDOM ACADEMY</p><img src="/assets/sowa-logo.png" alt="School crest" style={{width:'30%'}}/></>)});
      if(settings.showTOC&&entries.length){
        tocLength=await layout({title:'Contents',context:'',body:contentsBody(entries)});
        tocStart=reserve(tocLength,'Contents');
      }
    }
    const starts=new Map<Section,number>();
    for(const [i,section] of sections.entries()){
      progress?.('Preparing '+(i+1)+' of '+sections.length+'…');
      starts.set(section,await append(section));
      // Allow the browser to update progress, including for large combined books.
      await new Promise(resolve=>setTimeout(resolve,0));
    }
    if(tocStart){
      for(const entry of entries)entry.page=starts.get(entry.section)!;
      const n=await layout({title:'Contents',context:'',body:contentsBody(entries)});
      if(n!==tocLength)throw Error('Contents pagination changed. Retry the download.');
      await drawColumns(pdf,flow,g,tocStart,n);
    }
    for(let p=1;p<=pageCount;p++){
      pdf.setPage(p);pdf.setFont('helvetica','bold');pdf.setFontSize(8);pdf.setTextColor(37,70,90);
      pdf.text('SEAT OF WISDOM ACADEMY',g.margin,g.margin*.55);
      pdf.setFont('helvetica','normal');
      const context=contexts[p-1];
      if(context)pdf.text(context,g.width-g.margin,g.margin*.55,{align:'right',maxWidth:g.innerWidth*.58});
      pdf.setDrawColor(181,196,205);pdf.setLineWidth(.7);pdf.setLineDashPattern([],0);pdf.line(g.margin,g.margin*.76,g.width-g.margin,g.margin*.76);
      pdf.text(String(p),g.width/2,g.height-g.margin*.45,{align:'center'});
    }
    const safeName=(name.trim()||'Lesson notes').replace(/[<>:"/\\|?*\u0000-\u001F]/g,'-').slice(0,160);
    pdf.save(safeName+'.pdf');
    return pageCount;
  }finally{host.remove()}
}

export function downloadWeekPdf(project:LessonDocument,week:PrintableWeek,number:number,settings:PageSettings,progress?:Progress){
  return writePdf([project.className,project.subject||project.name,project.term,'Week '+number].filter(Boolean).join(' - '),[weekSection(project,{...week,weekNumber:number},number-1)],settings,false,progress);
}
export function downloadProjectPdf(project:LessonDocument,settings:PageSettings,progress?:Progress){
  return writePdf(project.name,subjectSections(project,settings,true),settings,true,progress);
}
export function downloadClassPdf(input:ClassExportDocument,settings:PageSettings,schemes=false,progress?:Progress){
  const sections:Section[]=[];
  for(const group of input.subjects){
    if(!group.projects.some(p=>p.weeks.length))continue;
    sections.push({title:group.name,context:[input.className,input.term,input.session].join(' · '),body:'',inContents:true});
    for(const project of group.projects)sections.push(...subjectSections(project,settings,schemes));
  }
  return writePdf([input.className,input.term,input.session,'Lesson notes'].join(' - '),sections,settings,true,progress);
}

