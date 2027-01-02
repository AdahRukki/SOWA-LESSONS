import {prepareWeeks,prepareProjectScheme} from './catalogue';
import type {ClassExportProject} from './classExportSelection';
import type {AcademicLibrary,SchemeOfWork} from './academic';
import {flushSync} from 'react-dom';
import {useDetail,DetailNotice} from './useDetail';
import React,{lazy,Suspense,useMemo,useState} from 'react';
import type {LessonPlan} from './TeacherGuide';

import {inspectProject} from './exportPreflight';
import {hasImportedPdf} from './pdfImport';
const PdfAwarePreview=lazy(()=>import('./PdfAwarePreview').then(m=>({default:m.PdfAwarePreview})));
import type {CoverageReport} from './schemeCoverage';
export type PageSettings={paper:'A4'|'A5'|'Letter'|'Legal';orientation:'portrait'|'landscape';fontFamily:string;fontSize:number;lineSpacing:number;marginMm:number;showGuide:boolean;showTOC:boolean};
export const DEFAULT_SETTINGS:PageSettings={paper:'A4',orientation:'portrait',fontFamily:'Georgia',fontSize:12,lineSpacing:1.4,marginMm:18,showGuide:true,showTOC:true};
export type PrintableWeek={deferredWeek?:string;id:string;title:string;content:string;plan?:LessonPlan;weekNumber?:number};
type Props={library?:AcademicLibrary;linkedScheme?:SchemeOfWork;settings:PageSettings;onChange:(value:PageSettings)=>void;project:ClassExportProject;coverage?:CoverageReport;currentWeekId?:string;onPrintSelection?:(weekIds:string[],project:ClassExportProject)=>void};
export function DocumentSettings({settings,onChange,project,coverage,currentWeekId,onPrintSelection,library,linkedScheme}:Props){
 const [showPreview,setShowPreview]=useState(false);
 const [exporting,setExporting]=useState(false);
 const [exportMessage,setExportMessage]=useState('');
 const [showChecks,setShowChecks]=useState(false);
 const [exportScope,setExportScope]=useState<'all'|'current'|'selected'>('all');
 const [selectedWeekIds,setSelectedWeekIds]=useState<string[]>(()=>project.weeks.map(w=>w.id));
 const selectedPrintIds=useMemo(()=>exportScope==='current'?[currentWeekId??project.weeks[0]?.id].filter(Boolean) as string[]:exportScope==='selected'?selectedWeekIds:project.weeks.map(w=>w.id),[exportScope,currentWeekId,selectedWeekIds,project.weeks]);
 const missing=project.weeks.filter(w=>w.deferredWeek&&selectedPrintIds.includes(w.id));
 const preview=useDetail((showPreview||showChecks)&&missing.length?JSON.stringify([project.id,missing.map(w=>w.id)]):null,
  signal=>prepareWeeks(project,selectedPrintIds,undefined,signal));
 const prepared={...project,weeks:project.weeks.map(w=>w.deferredWeek&&preview.data?
  preview.data.weeks.find(item=>item.id===w.id)??w:w)};
 function selection(full:ClassExportProject){
  return {...full,weeks:full.weeks.flatMap((w,i)=>selectedPrintIds.includes(w.id)?[{...w,weekNumber:i+1}]:[]),
   schemeSnapshot:exportScope==='all'?full.schemeSnapshot:full.schemeSnapshot?.filter(row=>selectedPrintIds.includes(full.weeks[row.week-1]?.id??''))};
 }
 const ready=!missing.length||!!preview.data;
 const exportProject=selection(prepared);
 const issues=ready?inspectProject(exportProject,settings):[];
 const coverageWarning=coverage&&coverage.missing.length?coverage.missing.length+' scheme items are not mentioned in the lesson notes. Review coverage before exporting.':'';
 async function exportFile(format:'pdf'|'word'|'print'){
  if(exporting)return;
  if(!exportProject.weeks.length){setExportMessage('Select at least one week to export.');return}
  setExporting(true);setExportMessage('');
  try{
   const loaded=await prepareWeeks(prepared,selectedPrintIds,setExportMessage);
   setExportMessage('Loading scheme of work…');
   const full=await prepareProjectScheme(loaded,library,linkedScheme);
   const output=selection(full);
   const notice=output.schemeSnapshot?.length?'':' No saved scheme of work for the selected weeks.';
   const errors=inspectProject(output,settings).filter(x=>x.severity==='error');
   if(errors.length){setShowChecks(true);setExportMessage('Fix required export errors before downloading.');return}
   if(format==='print'){
    if(output.weeks.some(w=>hasImportedPdf(w.content))){
     const {downloadProjectPdf}=await import('./pdfExport');
     await downloadProjectPdf(output,settings,setExportMessage);
     setExportMessage('Original PDF pages preserved. Open the downloaded PDF to print.');
     return;
    }
    flushSync(()=>onPrintSelection?.(selectedPrintIds,full));
    window.print();setExportMessage('');return;
   }
   if(format==='pdf'){
    const {downloadProjectPdf}=await import('./pdfExport');
    await downloadProjectPdf(output,settings,setExportMessage);setExportMessage('PDF downloaded.'+notice);return;
   }
   const {downloadDocx}=await import('./docxExport');
   const result=await downloadDocx(output,settings);
   setExportMessage((result.warnings.length?result.warnings.join(' '):'Word document generated.')+notice);
  }catch(e){setExportMessage('Export failed. '+(e instanceof Error?e.message:String(e)))}
  finally{setExporting(false)}
 }
 function set<K extends keyof PageSettings>(key:K,value:PageSettings[K]){onChange({...settings,[key]:value})}
 return <section className="print-settings"><div className="print-settings-title"><div><strong>Document-wide Formatting</strong><p>These settings apply to every week when printing. Original lesson text stays unchanged.</p></div><button onClick={()=>setShowPreview(v=>!v)}>{showPreview?'Hide':'Show'} contents preview</button></div>
 <div className="print-settings-grid">
 <label>Paper size<select value={settings.paper} onChange={e=>set('paper',e.target.value as PageSettings['paper'])}>{['A4','A5','Letter','Legal'].map(v=><option key={v}>{v}</option>)}</select></label>
 <label>Orientation<select value={settings.orientation} onChange={e=>set('orientation',e.target.value as PageSettings['orientation'])}><option value="portrait">Portrait</option><option value="landscape">Landscape</option></select></label>
 <label>Font family<select value={settings.fontFamily} onChange={e=>set('fontFamily',e.target.value)}>{['Georgia','Arial','Times New Roman','Calibri','Cambria'].map(v=><option key={v}>{v}</option>)}</select></label>
 <label>Body font size<select value={settings.fontSize} onChange={e=>set('fontSize',Number(e.target.value))}>{[9,10,11,12,13,14,16,18].map(v=><option value={v} key={v}>{v} pt</option>)}</select></label>
 <label>Line spacing<select value={settings.lineSpacing} onChange={e=>set('lineSpacing',Number(e.target.value))}>{[1,1.15,1.3,1.4,1.5,2].map(v=><option value={v} key={v}>{v}</option>)}</select></label>
 <label>Margins<select value={settings.marginMm} onChange={e=>set('marginMm',Number(e.target.value))}><option value={12}>Narrow — 12 mm</option><option value={18}>Normal — 18 mm</option><option value={25}>Wide — 25 mm</option></select></label>
 </div>
 <div className="print-checks"><label><input type="checkbox" checked={settings.showGuide} onChange={e=>set('showGuide',e.target.checked)}/> Include teacher's guide</label><label><input type="checkbox" checked={settings.showTOC} onChange={e=>set('showTOC',e.target.checked)}/> Include contents page</label></div>
 {coverageWarning&&<p role="status" className="export-message">{coverageWarning}</p>}
 <div className="export-scope"><label>Export scope<select value={exportScope} onChange={e=>setExportScope(e.target.value as typeof exportScope)}><option value="all">Whole subject and term</option><option value="current">Current week only</option><option value="selected">Choose weeks</option></select></label>{exportScope==='selected'&&<div className="export-week-list">{project.weeks.map((w,i)=><label key={w.id}><input type="checkbox" checked={selectedWeekIds.includes(w.id)} onChange={e=>setSelectedWeekIds(ids=>e.target.checked?[...ids,w.id]:ids.filter(id=>id!==w.id))}/>Week {i+1}: {w.title}</label>)}</div>}</div>
 <DetailNotice label="selected weeks" request={preview}/>
 {ready&&showPreview&&<div className="toc-preview"><strong>Preview · {exportProject.weeks.length} week(s)</strong>{exportProject.weeks.map((w,i)=><article className="export-week-preview" key={w.id}><b>Week {w.weekNumber}: {w.title}</b>{hasImportedPdf(w.content)?<Suspense fallback={<p>Loading PDF preview…</p>}><PdfAwarePreview html={w.content}/></Suspense>:<div dangerouslySetInnerHTML={{__html:w.content}}/>}</article>)}<small>Preview shows lesson content and week selection. Final page breaks can vary between Word and browser PDF.</small></div>}
 <button type="button" className="preflight-button" onClick={()=>setShowChecks(v=>!v)}>{showChecks?'Hide':'Run'} export checks{ready?' ('+issues.length+')':''}</button>{ready&&showChecks&&<div className="preflight-results">{issues.length===0?<p>No export issues detected by basic checks. Inspect the finished Word/PDF manually.</p>:issues.map((issue,i)=><p key={i}><strong>{issue.severity.toUpperCase()}{issue.week?' · Week '+issue.week:''}</strong> — {issue.message}</p>)}</div>}<div className="export-actions"><button className="print-action" type="button" onClick={()=>void exportFile('pdf')} disabled={exporting}>{exporting?'Preparing…':'Download PDF'}</button><button type="button" onClick={()=>void exportFile('word')} disabled={exporting}>{exporting?"Creating Word file…":"Download Word (.docx)"}</button><button className="print-action" type="button" disabled={exporting} onClick={()=>void exportFile('print')}>Print</button></div>{exportMessage&&<p role="status" className="export-message">{exportMessage}</p>}
 <p className="print-disclaimer">Export the current week, selected weeks, or the whole subject and term.  Word export preserves editable text, headings and tables. For Word contents page numbers, update the table of contents in Microsoft Word.</p>
 </section>
}
export function GuidePrint({plan}:{plan?:LessonPlan}){if(!plan)return null;const fields:[string,string][]=[['Duration',plan.duration],['Previous Knowledge',plan.previousKnowledge],['Instructional Materials',plan.materials],['Teaching Methods',plan.methods],['Learning Objectives',plan.objectives],['Introduction',plan.introduction]];return <section className="print-guide"><h2>Part A — Teacher's Lesson Guide</h2>{fields.filter(([,value])=>value).map(([key,value])=><p key={key}><strong>{key}: </strong>{value}</p>)}{plan.presentation.length>0&&<><h3>Lesson Presentation</h3><table><thead><tr><th>Stage</th><th>Teacher's Activities</th><th>Pupils' Activities</th></tr></thead><tbody>{plan.presentation.map(p=><tr key={p.id}><td>{p.stage}</td><td>{p.teacher}</td><td>{p.pupils}</td></tr>)}</tbody></table></>}{([['Class Activity',plan.activity],['Conclusion',plan.conclusion],['Differentiated Learning',plan.differentiation],['References',plan.references],["Teacher's Reflection",plan.reflection]] as [string,string][]).filter(([,value])=>value).map(([k,v])=><p key={k}><strong>{k}: </strong>{v}</p>)}</section>}
export function PrintableDocument({settings,project,printWeekIds}:Omit<Props,'onChange'|'coverage'|'currentWeekId'|'onPrintSelection'> & {printWeekIds?:string[]}){
 const pageSize=settings.paper+' '+settings.orientation;
 const printableWeeks=printWeekIds?project.weeks.filter(w=>printWeekIds.includes(w.id)):project.weeks;
 const printableNumbers=new Set(printableWeeks.map(w=>project.weeks.findIndex(x=>x.id===w.id)+1));
 const schemeRows=project.schemeSnapshot?.filter(r=>printableWeeks.length===project.weeks.length||printableNumbers.has(r.week))??[];
 return <><style>{'@media print{@page{size:'+pageSize+';margin:'+settings.marginMm+'mm;@bottom-center{content:"Page " counter(page);font-size:9pt}}body{background:white!important}}'}</style>
 <div className="print-only" style={{fontFamily:settings.fontFamily,fontSize:settings.fontSize+'pt',lineHeight:settings.lineSpacing}}>
 <header className="print-cover"><img className="print-logo" src="/assets/sowa-logo.png" alt="Seat of Wisdom Academy logo"/><h1>SEAT OF WISDOM ACADEMY</h1><h2>{project.subject||project.name}</h2><p>{project.className} — {project.term}</p><p>Lesson Notes and Teacher's Guide</p></header>
 {settings.showTOC&&<section className="print-toc"><div className="print-section-title"><img src="/assets/sowa-logo.png" alt=""/><h2>Table of Contents</h2></div>{schemeRows.length>0&&<p>Scheme of Work</p>}{printableWeeks.map(w=><p key={w.id}>Week {project.weeks.findIndex(x=>x.id===w.id)+1} — {w.title}</p>)}</section>}
 {schemeRows.length>0?<section className="print-scheme"><div className="print-section-title"><img src="/assets/sowa-logo.png" alt=""/><h2>Scheme of Work — {project.term}</h2></div><table><thead><tr><th>Week</th><th>Topic</th><th>Content</th></tr></thead><tbody>{schemeRows.map((r,i)=><tr key={i}><td>{r.week}</td><td>{r.topic}</td><td>{r.content}</td></tr>)}</tbody></table></section>:null}
 {printableWeeks.map(week=><article className="print-week" key={week.id}><header className="print-running"><img src="/assets/sowa-logo.png" alt=""/>SEAT OF WISDOM ACADEMY · {project.className} · {project.term}</header><h1>Week {project.weeks.findIndex(x=>x.id===week.id)+1}: {week.title}</h1>{settings.showGuide&&<GuidePrint plan={week.plan}/>}<h2>Part B — Detailed Lesson Content</h2><div className="print-lesson-body" dangerouslySetInnerHTML={{__html:week.content}}/></article>)}
 </div></>
}
