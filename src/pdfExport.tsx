import {jsPDF} from 'jspdf';
import DOMPurify from 'dompurify';
import {renderToStaticMarkup} from 'react-dom/server';
import type {ClassExportDocument} from './docxExport';
import {GuidePrint,type PageSettings,type PrintableWeek} from './DocumentSettings';
import {countColumns,lessonContext,lessonHeading,paperGeometry,paperVariables,type LessonDocument} from './paperLayout';
import {drawColumns} from './pdfPage';
import './lessonPaper.css';
import {lessonSchemeRows} from './exportScheme';
import {COVER_BRAND,projectCover,combinedCover,type ExportCover} from './exportCover';
import {PDF_SELECTOR,hasImportedPdf,pdfAttrs,pdfBytes,selectedPdfBytes,downloadPdfBytes,type ImportedPdf} from './pdfImport';

type Section={title:string;context:string;body:string;inContents?:boolean};
type ContentsGroup={title:string;sections:Section[]};
type Progress=(text:string)=>void;
type Segment={html:string}|{pdf:ImportedPdf};
function segments(html:string):Segment[]{
  const doc=new DOMParser().parseFromString(html,'text/html'),out:Segment[]=[];
  let text='';
  const flush=()=>{if(text){const probe=new DOMParser().parseFromString(text,'text/html');if(probe.body.textContent?.trim()||probe.body.querySelector('img,table,hr,pre'))out.push({html:text});text=''}};
  for(const node of Array.from(doc.body.childNodes)){
    if(node instanceof Element&&node.matches(PDF_SELECTOR)){flush();out.push({pdf:pdfAttrs(node)})}
    else if(node instanceof Element&&node.querySelector(PDF_SELECTOR))throw Error('An imported PDF must be a separate lesson block.');
    else if(node instanceof Element)text+=node.outerHTML;
    else{const holder=doc.createElement('span');holder.textContent=node.textContent||'';text+=holder.innerHTML;}
  }
  flush();return out;
}
const tags=['a','b','blockquote','br','code','col','colgroup','del','div','em','figcaption','figure','h1','h2','h3','h4','h5','hr','i','img','li','mark','ol','p','pre','s','section','small','span','strong','sub','sup','table','tbody','td','th','thead','tr','u','ul'];
const attributes=['href','src','alt','style','colspan','rowspan','start','data-page-break','data-width','data-alignment'];
const allowedStyles=/^(font-(family|size|weight|style)|text-(align|decoration)|line-height|color|background-color|border(-((top|right|bottom|left)(-(style|color|width))?|style|color|width))?|vertical-align|margin-(left|right)|width|height|display|break-(before|after)|page-break-(before|after))$/;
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
  return {title:lessonHeading(w,w.weekNumber??index+1),context:lessonContext(project),body:w.content,inContents:true};
}
function subjectSections(project:LessonDocument,settings:PageSettings,schemes:boolean){
  const sections:Section[]=[],context=lessonContext(project);
  if(schemes&&project.weeks.length){
    const rows=lessonSchemeRows(project.weeks);
    sections.push({title:'Scheme of Work',context,inContents:true,body:renderToStaticMarkup(<table><colgroup><col style={{width:"15%"}}/><col style={{width:"85%"}}/></colgroup><thead><tr><th>Week</th><th>Topics</th></tr></thead><tbody>{rows.map((r,i)=><tr key={i}><td>{r.week}</td><td>{r.title&&<strong>{r.title}</strong>}{r.topics.map((topic,j)=><div key={j}>{topic}</div>)}</td></tr>)}</tbody></table>)});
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

async function writePdf(name:string,sections:Section[],settings:PageSettings,contents:boolean,progress?:Progress,groups?:ContentsGroup[],cover?:ExportCover){
  if(!sections.length)throw Error('Select at least one lesson.');
  // An unmodified single PDF-only week can be returned byte-for-byte.
  if(!contents&&sections.length===1){
    const parts=segments(sections[0].body);
    if(parts.length===1&&'pdf' in parts[0]){
      const original=parts[0].pdf;
      await downloadPdfBytes(await selectedPdfBytes(original),name+'.pdf');
      return original.pages.length;
    }
  }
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
  const imported=new Map<number,{data:ImportedPdf;index:number}>();
  async function layout(section:Section){
    const title=document.createElement('h1');title.className='sheet-title';title.textContent=section.title;
    const body=document.createElement('div');body.className='sheet-content';
    body.append(content(section.body));
    for(const img of Array.from(body.querySelectorAll('img'))){
      if(!img.src.startsWith('data:')&&new URL(img.src,location.href).origin!==location.origin)img.crossOrigin='anonymous';
    }
    flow.replaceChildren(...(section.title?[title,body]:[body]));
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
  async function drawCover(data:ExportCover){
    reserve(1,'');
    const {width,height,margin,innerWidth,innerHeight}=g;
    const cx=width/2, scale=Math.min(1,innerWidth/580,innerHeight/770);
    const colour=(hex:string)=>pdf.setTextColor('#'+hex);
    const rule=(y:number,w:number,hex:string,weight:number)=>{
      pdf.setDrawColor('#'+hex);pdf.setLineWidth(weight*scale);pdf.line(cx-w/2,y,cx+w/2,y);
    };
    const text=(value:string,size:number,y:number,colourHex:string,bold=false,font='helvetica')=>{
      pdf.setFont(font,bold?'bold':'normal');colour(colourHex);
      let pt=size*scale;pdf.setFontSize(pt);
      let lines=pdf.splitTextToSize(value,innerWidth*.87) as string[];
      while(lines.length>2&&pt>7){pt-=.5;pdf.setFontSize(pt);lines=pdf.splitTextToSize(value,innerWidth*.87) as string[]}
      pdf.text(lines,cx,y,{align:'center',baseline:'middle'});
    };
    const top=margin+innerHeight*.085;
    const crest=Math.min(150*scale,innerHeight*.19);
    try{
      const response=await fetch('/assets/sowa-logo.png');
      if(response.ok)pdf.addImage(new Uint8Array(await response.arrayBuffer()),'PNG',cx-crest/2,top,crest,crest*852/845);
    }catch{/* The school name remains available without an image. */}
    text(COVER_BRAND.school,19,margin+innerHeight*.315,COVER_BRAND.navy,true);
    text(COVER_BRAND.location,12,margin+innerHeight*.355,COVER_BRAND.ink);
    rule(margin+innerHeight*.415,innerWidth*.77,COVER_BRAND.gold,1.5);
    text(COVER_BRAND.title,39,margin+innerHeight*.49,COVER_BRAND.navy,true,'times');
    text(data.focus,25,margin+innerHeight*.585,COVER_BRAND.ink,true,'times');
    const detailStart=margin+innerHeight*.675;
    data.details.forEach((item,i)=>text(item,15,detailStart+i*innerHeight*.045,COVER_BRAND.ink,i===0));
    rule(margin+innerHeight*.855,innerWidth*.38,COVER_BRAND.gold,1);
    text(data.coverage,11,margin+innerHeight*.9,COVER_BRAND.navy);
  }
  async function append(section:Section){
    if(!hasImportedPdf(section.body)){
      const count=await layout(section);
      const start=reserve(count,section.context);
      await drawColumns(pdf,flow,g,start,count);
      return start;
    }
    const parts=segments(section.body);
    const first=pageCount+1;
    let firstText=true;
    for(const part of parts){
      if('pdf' in part){
        const start=reserve(part.pdf.pages.length,section.context);
        part.pdf.pages.forEach((index,i)=>imported.set(start+i,{data:part.pdf,index}));
      }else{
        const count=await layout({...section,title:firstText?section.title:'',body:part.html});
        firstText=false;
        const start=reserve(count,section.context);
        await drawColumns(pdf,flow,g,start,count);
      }
    }
    return first;
  }
  try{
    const tables=(groups??[{title:'Contents',sections}]).map(group=>({
      title:group.title,entries:group.sections.filter(s=>s.inContents).map(section=>({section,page:0})),start:0,length:0
    })).filter(table=>table.entries.length);
    progress?.('Preparing cover and contents…');
    if(contents){
      if(!cover)throw Error('Missing export cover details.');
      await drawCover(cover);
      if(settings.showTOC)for(const table of tables){
        table.length=await layout({title:table.title,context:'',body:contentsBody(table.entries)});
        table.start=reserve(table.length,table.title);
      }
    }
    const starts=new Map<Section,number>();
    for(const [i,section] of sections.entries()){
      progress?.('Preparing '+(i+1)+' of '+sections.length+'…');
      starts.set(section,await append(section));
      // Allow the browser to update progress, including for large combined books.
      await new Promise(resolve=>setTimeout(resolve,0));
    }
    progress?.('Adding contents and page numbers…');
    for(const table of tables){
      if(!table.start)continue;
      for(const entry of table.entries)entry.page=starts.get(entry.section)!;
      const n=await layout({title:table.title,context:'',body:contentsBody(table.entries)});
      if(n!==table.length)throw Error('Contents pagination changed. Retry the download.');
      await drawColumns(pdf,flow,g,table.start,n);
    }
    for(let p=1;p<=pageCount;p++){
      if(imported.has(p)||(contents&&p===1))continue;
      pdf.setPage(p);pdf.setFont('helvetica','bold');pdf.setFontSize(8);pdf.setTextColor(37,70,90);
      pdf.text('SEAT OF WISDOM ACADEMY',g.margin,g.margin*.55);
      pdf.setFont('helvetica','normal');
      const context=contexts[p-1];
      if(context)pdf.text(context,g.width-g.margin,g.margin*.55,{align:'right',maxWidth:g.innerWidth*.58});
      pdf.setDrawColor(181,196,205);pdf.setLineWidth(.7);pdf.setLineDashPattern([],0);pdf.line(g.margin,g.margin*.76,g.width-g.margin,g.margin*.76);
      pdf.text(String(p),g.width/2,g.height-g.margin*.45,{align:'center'});
    }
    const safeName=(name.trim()||'Lesson notes').replace(/[<>:"/\\|?*\u0000-\u001F]/g,'-').slice(0,160);
    if(imported.size){
      // Copy PDF page objects, not screenshots. This retains page boxes, rotation,
      // original drawing operators, embedded fonts and image streams.
      const {PDFDocument}=await import('pdf-lib');
      const generated=await PDFDocument.load(pdf.output('arraybuffer'));
      const output=await PDFDocument.create();
      const originals=new Map<string,Array<{position:number;index:number}>>();
      for(const [position,entry] of imported){
        const refs=originals.get(entry.data.source)??[];
        refs.push({position,index:entry.index});originals.set(entry.data.source,refs);
      }
      const copiedOriginals=new Map<number,Awaited<ReturnType<typeof output.copyPages>>[number]>();
      let copiedCount=0;
      for(const [encoded,refs] of originals){
        progress?.('Combining original PDF '+(++copiedCount)+' of '+originals.size+'…');
        await new Promise(resolve=>setTimeout(resolve,0));
        const source=await PDFDocument.load(pdfBytes(encoded));
        if(refs.some(ref=>ref.index>=source.getPageCount()))throw Error('An original PDF page is missing. Nothing was downloaded.');
        const copied=await output.copyPages(source,refs.map(ref=>ref.index));
        refs.forEach((ref,i)=>copiedOriginals.set(ref.position,copied[i]));
      }
      // Copy normal pages together to preserve shared resources.
      const ordinary=Array.from({length:pageCount},(_,i)=>i).filter(i=>!imported.has(i+1));
      const ordinaryPages=await output.copyPages(generated,ordinary);
      let normalIndex=0;
      for(let p=1;p<=pageCount;p++){
        const entry=imported.get(p);
        if(!entry){output.addPage(ordinaryPages[normalIndex++]);continue}
        output.addPage(copiedOriginals.get(p)!);
      }
      progress?.('Finalising PDF…');
      await new Promise(resolve=>setTimeout(resolve,0));
      downloadPdfBytes(new Uint8Array(await output.save()),safeName+'.pdf');
    }else {
      progress?.('Finalising PDF…');
      await new Promise(resolve=>setTimeout(resolve,0));
      pdf.save(safeName+'.pdf');
    }
    return pageCount;
  }finally{host.remove()}
}

export function downloadWeekPdf(project:LessonDocument,week:PrintableWeek,number:number,settings:PageSettings,progress?:Progress){
  return writePdf([project.className,project.subject||project.name,project.term,'Week '+number].filter(Boolean).join(' - '),[weekSection(project,{...week,weekNumber:number},number-1)],settings,false,progress);
}
export function downloadProjectPdf(project:LessonDocument,settings:PageSettings,progress?:Progress){
  return writePdf(project.name,subjectSections(project,settings,true),settings,true,progress,undefined,projectCover(project));
}
export function downloadClassPdf(input:ClassExportDocument,settings:PageSettings,schemes=false,progress?:Progress){
  const sections:Section[]=[],groups:ContentsGroup[]=[];
  for(const group of input.subjects){
    if(!group.projects.some(p=>p.weeks.length))continue;
    const start=sections.length;
    sections.push({title:group.name,context:[input.className,input.term,input.session].join(' · '),body:'',inContents:true});
    for(const project of group.projects)sections.push(...subjectSections(project,settings,schemes));
    groups.push({title:"Contents — "+group.name,sections:sections.slice(start)});
  }
  return writePdf([input.className,input.term,input.session,'Lesson notes'].join(' - '),sections,settings,true,progress,groups,combinedCover(input));
}
